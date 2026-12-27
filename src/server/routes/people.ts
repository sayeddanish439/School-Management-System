import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  admissionApplications,
  classes,
  enrollments,
  guardians,
  sections,
  staff,
  studentGuardians,
  students,
} from '../../db/schema.ts';
import {
  getAllowedSectionIds,
  getAllowedStudentIds,
  isDbUniqueError,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { recordAuditLog } from '../services/audit.ts';
import { recordExistsInSchool } from '../services/fk-checks.ts';
import { validateStudentImportRows } from '../services/student-import.ts';

export const peopleRouter = Router();

// Students with strict school + role ownership scoping
peopleRouter.get('/students', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const role = auth.profile.activeRole;

    const allowedStudentIds = await getAllowedStudentIds(auth);
    if (allowedStudentIds !== null && allowedStudentIds.length === 0) {
      res.json({ items: [] });
      return;
    }

    let teacherStudentIds: number[] | null = null;
    if (role === 'teacher') {
      const allowedSections = (await getAllowedSectionIds(auth)) ?? [];
      if (allowedSections.length === 0) {
        res.json({ items: [] });
        return;
      }
      const enr = await db
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .where(and(eq(enrollments.schoolId, schoolId), inArray(enrollments.sectionId, allowedSections)));
      teacherStudentIds = Array.from(new Set(enr.map((e) => e.studentId)));
      if (teacherStudentIds.length === 0) {
        res.json({ items: [] });
        return;
      }
    }

    const baseStudents = await db
      .select()
      .from(students)
      .where(
        allowedStudentIds !== null
          ? and(eq(students.schoolId, schoolId), inArray(students.id, allowedStudentIds))
          : teacherStudentIds !== null
          ? and(eq(students.schoolId, schoolId), inArray(students.id, teacherStudentIds))
          : eq(students.schoolId, schoolId),
      )
      .orderBy(students.admissionNo);

    const enrRows = await db
      .select({
        studentId: enrollments.studentId,
        classId: enrollments.classId,
        className: classes.name,
        sectionId: enrollments.sectionId,
        sectionName: sections.name,
        academicYearName: academicYears.name,
        rollNo: enrollments.rollNo,
        status: enrollments.status,
        isCurrent: academicYears.isCurrent,
      })
      .from(enrollments)
      .innerJoin(classes, eq(enrollments.classId, classes.id))
      .innerJoin(sections, eq(enrollments.sectionId, sections.id))
      .innerJoin(academicYears, eq(enrollments.academicYearId, academicYears.id))
      .where(eq(enrollments.schoolId, schoolId));

    const guardianRows = await db
      .select({
        studentId: studentGuardians.studentId,
        relationship: studentGuardians.relationship,
        guardianName: guardians.fullName,
        guardianEmail: guardians.email,
        guardianPhone: guardians.phone,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(eq(guardians.schoolId, schoolId));

    const items = baseStudents.map((s) => {
      const history = enrRows.filter((e) => e.studentId === s.id);
      const currentEnr = history.find((e) => e.isCurrent) ?? history[history.length - 1] ?? null;
      const gList = guardianRows.filter((g) => g.studentId === s.id);
      return {
        ...s,
        currentClass: currentEnr?.className ?? 'Unassigned',
        currentSection: currentEnr?.sectionName ?? '',
        currentSectionId: currentEnr?.sectionId ?? null,
        currentClassId: currentEnr?.classId ?? null,
        rollNo: currentEnr?.rollNo ?? '',
        guardians: gList,
        enrollmentHistory: history,
      };
    });

    res.json({ items });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch students.');
  }
});

peopleRouter.post('/students', requireAuth, requirePermission('students.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    admissionNo: z.string().min(3).max(40),
    firstName: z.string().min(1).max(60),
    lastName: z.string().min(1).max(60),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    gender: z.enum(['Male', 'Female', 'Other']),
    email: z.string().email().optional().or(z.literal('')),
    phone: z.string().max(40).optional(),
    address: z.string().max(250).optional(),
    emergencyContactName: z.string().max(100).optional(),
    emergencyContactPhone: z.string().max(40).optional(),
    bloodGroup: z.string().max(10).optional(),
    academicYearId: z.number().int().positive(),
    classId: z.number().int().positive(),
    sectionId: z.number().int().positive(),
    guardianName: z.string().min(2).max(100).optional(),
    guardianEmail: z.string().email().optional().or(z.literal('')),
    guardianPhone: z.string().max(40).optional(),
    relationship: z.string().max(40).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const schoolId = req.auth!.schoolId;
    const [okYr, okClass, secRows] = await Promise.all([
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
      recordExistsInSchool(classes, data.classId, schoolId),
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(eq(sections.id, data.sectionId), eq(sections.schoolId, schoolId)))
        .limit(1),
    ]);
    if (!okYr || !okClass || !secRows[0] || secRows[0].classId !== data.classId) {
      res.status(404).json({ error: 'Academic year, class, or matching section not found in this school.' });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const created = await db.transaction(async (tx) => {
      const [st] = await tx
        .insert(students)
        .values({
          schoolId,
          admissionNo: data.admissionNo.trim(),
          firstName: data.firstName.trim(),
          lastName: data.lastName.trim(),
          dateOfBirth: data.dateOfBirth,
          gender: data.gender,
          email: data.email || null,
          phone: data.phone ?? null,
          address: data.address ?? null,
          emergencyContactName: data.emergencyContactName ?? null,
          emergencyContactPhone: data.emergencyContactPhone ?? null,
          bloodGroup: data.bloodGroup ?? null,
          admissionDate: today,
          status: 'active',
        })
        .returning();

      await tx.insert(enrollments).values({
        schoolId,
        studentId: st.id,
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId,
        status: 'enrolled',
      });

      if (data.guardianName && data.guardianPhone) {
        const [g] = await tx
          .insert(guardians)
          .values({
            schoolId,
            fullName: data.guardianName,
            email: data.guardianEmail || `${st.admissionNo.toLowerCase()}@guardian.local`,
            phone: data.guardianPhone,
          })
          .returning();
        await tx.insert(studentGuardians).values({
          studentId: st.id,
          guardianId: g.id,
          relationship: data.relationship || 'Guardian',
          isPrimary: true,
        });
      }
      return st;
    });

    await recordAuditLog({
      schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'student.create',
      entityType: 'student',
      entityId: created.id,
      summary: `Registered student ${created.firstName} ${created.lastName} (${created.admissionNo})`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Admission number already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to register student.');
  }
});

peopleRouter.patch('/students/:id/status', requireAuth, requirePermission('students.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['active', 'transferred', 'withdrawn', 'graduated']),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [updated] = await db
      .update(students)
      .set({ status: data.status, updatedAt: new Date() })
      .where(and(eq(students.id, id), eq(students.schoolId, req.auth!.schoolId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'student.status',
      entityType: 'student',
      entityId: id,
      summary: `Changed status of ${updated.admissionNo} to ${data.status}`,
    });
    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update student status.');
  }
});

peopleRouter.put('/students/:id', requireAuth, requirePermission('students.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const schema = z.object({
    firstName: z.string().min(1).max(60),
    lastName: z.string().min(1).max(60),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    gender: z.enum(['Male', 'Female', 'Other']),
    email: z.string().email().optional().or(z.literal('')).nullable(),
    phone: z.string().max(40).optional().nullable(),
    address: z.string().max(250).optional().nullable(),
    bloodGroup: z.string().max(10).optional().nullable(),
    emergencyContactName: z.string().max(100).optional().nullable(),
    emergencyContactPhone: z.string().max(40).optional().nullable(),
    guardianName: z.string().max(100).optional(),
    guardianPhone: z.string().max(40).optional(),
    guardianEmail: z.string().email().optional().or(z.literal('')),
    relationship: z.string().max(40).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const schoolId = req.auth!.schoolId;
    const updated = await db.transaction(async (tx) => {
      const [st] = await tx
        .update(students)
        .set({
          firstName: data.firstName.trim(),
          lastName: data.lastName.trim(),
          dateOfBirth: data.dateOfBirth,
          gender: data.gender,
          email: data.email?.trim() || null,
          phone: data.phone?.trim() || null,
          address: data.address?.trim() || null,
          bloodGroup: data.bloodGroup?.trim() || null,
          emergencyContactName: data.emergencyContactName?.trim() || null,
          emergencyContactPhone: data.emergencyContactPhone?.trim() || null,
          updatedAt: new Date(),
        })
        .where(and(eq(students.id, id), eq(students.schoolId, schoolId)))
        .returning();

      if (!st) return null;

      if (data.guardianName?.trim() && data.guardianPhone?.trim()) {
        const [existingLink] = await tx
          .select({ guardianId: studentGuardians.guardianId })
          .from(studentGuardians)
          .where(and(eq(studentGuardians.studentId, id), eq(studentGuardians.isPrimary, true)))
          .limit(1);

        if (existingLink) {
          await tx
            .update(guardians)
            .set({
              fullName: data.guardianName.trim(),
              phone: data.guardianPhone.trim(),
              ...(data.guardianEmail?.trim() ? { email: data.guardianEmail.trim() } : {}),
            })
            .where(and(eq(guardians.id, existingLink.guardianId), eq(guardians.schoolId, schoolId)));
          if (data.relationship?.trim()) {
            await tx
              .update(studentGuardians)
              .set({ relationship: data.relationship.trim() })
              .where(and(eq(studentGuardians.studentId, id), eq(studentGuardians.guardianId, existingLink.guardianId)));
          }
        } else {
          const [g] = await tx
            .insert(guardians)
            .values({
              schoolId,
              fullName: data.guardianName.trim(),
              email: data.guardianEmail?.trim() || `${st.admissionNo.toLowerCase()}@guardian.local`,
              phone: data.guardianPhone.trim(),
            })
            .returning();
          await tx.insert(studentGuardians).values({
            studentId: st.id,
            guardianId: g.id,
            relationship: data.relationship?.trim() || 'Guardian',
            isPrimary: true,
          });
        }
      }
      return st;
    });

    if (!updated) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }

    await recordAuditLog({
      schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'student.update',
      entityType: 'student',
      entityId: id,
      summary: `Updated profile for student ${updated.firstName} ${updated.lastName} (${updated.admissionNo})`,
    });

    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update student profile.');
  }
});

// Bulk CSV import dry-run preview with row-level validation
peopleRouter.post('/students/import/preview', requireAuth, requirePermission('students.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    rows: z
      .array(
        z.object({
          admissionNo: z.string().optional(),
          firstName: z.string().optional(),
          lastName: z.string().optional(),
          dateOfBirth: z.string().optional(),
          gender: z.string().optional(),
          email: z.string().optional(),
          guardianName: z.string().optional(),
          guardianPhone: z.string().optional(),
        }),
      )
      .min(1)
      .max(200),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const schoolId = req.auth!.schoolId;
    const existingRows = await db
      .select({ admissionNo: students.admissionNo })
      .from(students)
      .where(eq(students.schoolId, schoolId));
    const existingSet = new Set(existingRows.map((r) => r.admissionNo.trim().toUpperCase()));
    const result = validateStudentImportRows(data.rows, existingSet);
    res.json(result);
  } catch (error) {
    handleRouteError(res, error, 'Failed to validate import rows.');
  }
});

// Bulk CSV import with validation report and optional skipInvalid mode
peopleRouter.post('/students/import', requireAuth, requirePermission('students.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    academicYearId: z.number().int().positive(),
    classId: z.number().int().positive(),
    sectionId: z.number().int().positive(),
    rows: z
      .array(
        z.object({
          admissionNo: z.string().optional(),
          firstName: z.string().optional(),
          lastName: z.string().optional(),
          dateOfBirth: z.string().optional(),
          gender: z.string().optional(),
          email: z.string().optional(),
          guardianName: z.string().optional(),
          guardianPhone: z.string().optional(),
        }),
      )
      .min(1)
      .max(200),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const schoolId = req.auth!.schoolId;
    const [okYr, okClass, secRows] = await Promise.all([
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
      recordExistsInSchool(classes, data.classId, schoolId),
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(eq(sections.id, data.sectionId), eq(sections.schoolId, schoolId)))
        .limit(1),
    ]);
    if (!okYr || !okClass || !secRows[0] || secRows[0].classId !== data.classId) {
      res.status(404).json({ error: 'Academic year, class, or matching section not found in this school.' });
      return;
    }

    const existingRows = await db
      .select({ admissionNo: students.admissionNo })
      .from(students)
      .where(eq(students.schoolId, schoolId));
    const existingSet = new Set(existingRows.map((r) => r.admissionNo.trim().toUpperCase()));
    const validation = validateStudentImportRows(data.rows, existingSet);

    const imported: string[] = [];
    const errors: Array<{ row: number; admissionNo: string; message: string }> = [];
    const today = new Date().toISOString().slice(0, 10);

    for (const vr of validation.preview) {
      if (!vr.valid) {
        errors.push({ row: vr.row, admissionNo: vr.admissionNo || '—', message: vr.errors.join(' ') });
        continue;
      }
      try {
        await db.transaction(async (tx) => {
          const [st] = await tx
            .insert(students)
            .values({
              schoolId,
              admissionNo: vr.admissionNo,
              firstName: vr.firstName,
              lastName: vr.lastName,
              dateOfBirth: vr.dateOfBirth,
              gender: vr.gender,
              email: vr.email || null,
              admissionDate: today,
              status: 'active',
            })
            .returning();
          await tx.insert(enrollments).values({
            schoolId,
            studentId: st.id,
            academicYearId: data.academicYearId,
            classId: data.classId,
            sectionId: data.sectionId,
            status: 'enrolled',
          });
          if (vr.guardianName && vr.guardianPhone) {
            const [g] = await tx
              .insert(guardians)
              .values({
                schoolId,
                fullName: vr.guardianName,
                email: `${st.admissionNo.toLowerCase()}@guardian.local`,
                phone: vr.guardianPhone,
              })
              .returning();
            await tx.insert(studentGuardians).values({
              studentId: st.id,
              guardianId: g.id,
              relationship: 'Guardian',
              isPrimary: true,
            });
          }
        });
        imported.push(vr.admissionNo);
      } catch (err) {
        errors.push({
          row: vr.row,
          admissionNo: vr.admissionNo,
          message: isDbUniqueError(err) ? 'Duplicate admission number.' : 'Failed to save row.',
        });
      }
    }

    await recordAuditLog({
      schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'student.bulk_import',
      entityType: 'student',
      summary: `Bulk import completed: ${imported.length} imported, ${errors.length} rejected`,
    });

    res.json({ importedCount: imported.length, errorCount: errors.length, errors });
  } catch (error) {
    handleRouteError(res, error, 'Bulk import failed.');
  }
});

// Admissions pipeline
peopleRouter.get('/admissions', requireAuth, requirePermission('admissions.read'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: admissionApplications.id,
        applicationNo: admissionApplications.applicationNo,
        academicYearId: admissionApplications.academicYearId,
        academicYearName: academicYears.name,
        targetClassId: admissionApplications.targetClassId,
        targetClassName: classes.name,
        applicantName: admissionApplications.applicantName,
        dateOfBirth: admissionApplications.dateOfBirth,
        gender: admissionApplications.gender,
        guardianName: admissionApplications.guardianName,
        guardianEmail: admissionApplications.guardianEmail,
        guardianPhone: admissionApplications.guardianPhone,
        previousSchool: admissionApplications.previousSchool,
        documentsVerified: admissionApplications.documentsVerified,
        notes: admissionApplications.notes,
        status: admissionApplications.status,
        enrolledStudentId: admissionApplications.enrolledStudentId,
        createdAt: admissionApplications.createdAt,
      })
      .from(admissionApplications)
      .innerJoin(academicYears, eq(admissionApplications.academicYearId, academicYears.id))
      .innerJoin(classes, eq(admissionApplications.targetClassId, classes.id))
      .where(eq(admissionApplications.schoolId, req.auth!.schoolId))
      .orderBy(desc(admissionApplications.createdAt));
    res.json({ items: rows });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch admission applications.');
  }
});

peopleRouter.post('/admissions', requireAuth, requirePermission('admissions.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    academicYearId: z.number().int().positive(),
    targetClassId: z.number().int().positive(),
    applicantName: z.string().min(2).max(120),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    gender: z.enum(['Male', 'Female', 'Other']),
    guardianName: z.string().min(2).max(120),
    guardianEmail: z.string().email(),
    guardianPhone: z.string().min(5).max(40),
    previousSchool: z.string().max(150).optional(),
    notes: z.string().max(500).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const [okYr, okClass] = await Promise.all([
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
      recordExistsInSchool(classes, data.targetClassId, schoolId),
    ]);
    if (!okYr || !okClass) {
      res.status(404).json({ error: 'Academic year or target class not found in this school.' });
      return;
    }
    const appNo = `APP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const [created] = await db
      .insert(admissionApplications)
      .values({
        schoolId,
        applicationNo: appNo,
        ...data,
        status: 'submitted',
      })
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'admission.create',
      entityType: 'admission',
      entityId: created.id,
      summary: `Submitted application ${appNo} for ${data.applicantName}`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create admission application.');
  }
});

peopleRouter.patch('/admissions/:id/decision', requireAuth, requirePermission('admissions.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid application ID.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['under_review', 'approved', 'rejected']),
    documentsVerified: z.boolean().optional(),
    notes: z.string().max(500).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [updated] = await db
      .update(admissionApplications)
      .set({
        status: data.status,
        ...(data.documentsVerified !== undefined ? { documentsVerified: data.documentsVerified } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        reviewedByUserId: req.auth!.actorUserId,
        updatedAt: new Date(),
      })
      .where(and(eq(admissionApplications.id, id), eq(admissionApplications.schoolId, req.auth!.schoolId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'admission.decision',
      entityType: 'admission',
      entityId: id,
      summary: `Updated application ${updated.applicationNo} to ${data.status}`,
    });
    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update admission decision.');
  }
});

peopleRouter.post('/admissions/:id/enroll', requireAuth, requirePermission('admissions.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid application ID.' });
    return;
  }
  const schema = z.object({
    sectionId: z.number().int().positive(),
    admissionNo: z.string().min(3).max(40).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const result = await db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(admissionApplications)
        .where(and(eq(admissionApplications.id, id), eq(admissionApplications.schoolId, schoolId)))
        .limit(1);
      if (!app) throw new Error('NOT_FOUND');
      if (app.status !== 'approved') throw new Error('NOT_APPROVED');
      if (app.enrolledStudentId) throw new Error('ALREADY_ENROLLED');

      const [sec] = await tx
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(eq(sections.id, data.sectionId), eq(sections.schoolId, schoolId)))
        .limit(1);
      if (!sec || sec.classId !== app.targetClassId) {
        throw new Error('INVALID_SECTION');
      }

      const nameParts = app.applicantName.trim().split(/\s+/);
      const firstName = nameParts[0] ?? 'Student';
      const lastName = nameParts.slice(1).join(' ') || 'Applicant';
      const admNo = data.admissionNo?.trim() || `OAK-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

      const [st] = await tx
        .insert(students)
        .values({
          schoolId,
          admissionNo: admNo,
          firstName,
          lastName,
          dateOfBirth: app.dateOfBirth,
          gender: app.gender,
          emergencyContactName: app.guardianName,
          emergencyContactPhone: app.guardianPhone,
          admissionDate: new Date().toISOString().slice(0, 10),
          status: 'active',
        })
        .returning();

      const [g] = await tx
        .insert(guardians)
        .values({
          schoolId,
          fullName: app.guardianName,
          email: app.guardianEmail,
          phone: app.guardianPhone,
        })
        .returning();

      await tx.insert(studentGuardians).values({
        studentId: st.id,
        guardianId: g.id,
        relationship: 'Guardian',
        isPrimary: true,
      });

      await tx.insert(enrollments).values({
        schoolId,
        studentId: st.id,
        academicYearId: app.academicYearId,
        classId: app.targetClassId,
        sectionId: data.sectionId,
        status: 'enrolled',
      });

      await tx
        .update(admissionApplications)
        .set({ status: 'enrolled', enrolledStudentId: st.id, updatedAt: new Date() })
        .where(eq(admissionApplications.id, id));

      return { student: st, applicationNo: app.applicationNo };
    });

    await recordAuditLog({
      schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'admission.enroll',
      entityType: 'student',
      entityId: result.student.id,
      summary: `Enrolled approved applicant ${result.applicationNo} as ${result.student.admissionNo}`,
    });
    res.status(201).json({ student: result.student });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      if (error.message === 'NOT_APPROVED') {
        res.status(400).json({ error: 'Only approved applications can be enrolled.' });
        return;
      }
      if (error.message === 'ALREADY_ENROLLED') {
        res.status(409).json({ error: 'Application has already been enrolled.' });
        return;
      }
      if (error.message === 'INVALID_SECTION') {
        res.status(400).json({ error: 'Selected section does not belong to the approved target class.' });
        return;
      }
    }
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Admission number already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to enroll applicant.');
  }
});

// Staff directory (salary hidden unless authorized for payroll.read / staff.manage)
peopleRouter.get('/staff', requireAuth, async (req: AuthRequest, res) => {
  try {
    const canSeeSalary =
      req.auth!.profile.permissions.includes('payroll.read') ||
      req.auth!.profile.permissions.includes('staff.manage');
    const rows = await db
      .select()
      .from(staff)
      .where(eq(staff.schoolId, req.auth!.schoolId))
      .orderBy(staff.employeeCode);

    const items = rows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      email: r.email,
      phone: r.phone,
      department: r.department,
      designation: r.designation,
      contractType: r.contractType,
      hireDate: r.hireDate,
      leaveBalanceDays: r.leaveBalanceDays,
      status: r.status,
      baseSalaryCents: canSeeSalary ? r.baseSalaryCents : null,
    }));
    res.json({ items, canSeeSalary });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch staff records.');
  }
});

peopleRouter.post('/staff', requireAuth, requirePermission('staff.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    employeeCode: z.string().min(3).max(30),
    fullName: z.string().min(2).max(120),
    email: z.string().email(),
    phone: z.string().max(40).optional(),
    department: z.string().min(2).max(80),
    designation: z.string().min(2).max(80),
    contractType: z.enum(['full_time', 'part_time', 'contract']).default('full_time'),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    baseSalaryCents: z.number().int().min(0).default(0),
    leaveBalanceDays: z.number().int().min(0).max(90).default(18),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(staff)
      .values({ schoolId: req.auth!.schoolId, ...data })
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'staff.create',
      entityType: 'staff',
      entityId: created.id,
      summary: `Added staff member ${created.fullName} (${created.employeeCode})`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Employee code already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create staff record.');
  }
});
