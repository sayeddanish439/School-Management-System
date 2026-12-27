import { Router } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  classes,
  classrooms,
  enrollments,
  gradingScales,
  holidays,
  sections,
  staff,
  students,
  subjects,
  teacherAssignments,
  terms,
  timetableEntries,
} from '../../db/schema.ts';
import {
  isDbUniqueError,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { recordAuditLog } from '../services/audit.ts';
import { recordExistsInSchool } from '../services/fk-checks.ts';

export const academicsRouter = Router();

academicsRouter.get('/academics/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const [years, termList, holidayList, classList, sectionList, subjectList, roomList, scales, assignmentList] =
      await Promise.all([
        db.select().from(academicYears).where(eq(academicYears.schoolId, schoolId)).orderBy(academicYears.startDate),
        db.select().from(terms).where(eq(terms.schoolId, schoolId)).orderBy(terms.startDate),
        db.select().from(holidays).where(eq(holidays.schoolId, schoolId)).orderBy(holidays.startDate),
        db.select().from(classes).where(eq(classes.schoolId, schoolId)).orderBy(classes.levelOrder),
        db.select().from(sections).where(eq(sections.schoolId, schoolId)).orderBy(sections.classId, sections.name),
        db.select().from(subjects).where(eq(subjects.schoolId, schoolId)).orderBy(subjects.code),
        db.select().from(classrooms).where(eq(classrooms.schoolId, schoolId)).orderBy(classrooms.code),
        db.select().from(gradingScales).where(eq(gradingScales.schoolId, schoolId)).orderBy(gradingScales.minPercent),
        db
          .select({
            id: teacherAssignments.id,
            staffId: teacherAssignments.staffId,
            staffName: staff.fullName,
            sectionId: teacherAssignments.sectionId,
            sectionName: sections.name,
            classId: sections.classId,
            className: classes.name,
            subjectId: teacherAssignments.subjectId,
            subjectName: subjects.name,
            isClassTeacher: teacherAssignments.isClassTeacher,
            academicYearId: teacherAssignments.academicYearId,
          })
          .from(teacherAssignments)
          .innerJoin(staff, eq(teacherAssignments.staffId, staff.id))
          .innerJoin(sections, eq(teacherAssignments.sectionId, sections.id))
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id))
          .where(eq(teacherAssignments.schoolId, schoolId)),
      ]);

    res.json({
      academicYears: years,
      terms: termList,
      holidays: holidayList,
      classes: classList,
      sections: sectionList,
      subjects: subjectList,
      classrooms: roomList,
      gradingScales: scales,
      teacherAssignments: assignmentList,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch academic overview.');
  }
});

academicsRouter.post('/academics/years', requireAuth, requirePermission('academic.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(4).max(30),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isCurrent: z.boolean().default(false),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const created = await db.transaction(async (tx) => {
      if (data.isCurrent) {
        await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.schoolId, schoolId));
      }
      const [yr] = await tx.insert(academicYears).values({ schoolId, ...data }).returning();
      return yr;
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Academic year with that name already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create academic year.');
  }
});

academicsRouter.post('/academics/classes', requireAuth, requirePermission('academic.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    academicYearId: z.number().int().positive(),
    name: z.string().min(2).max(60),
    levelOrder: z.number().int().min(1).max(20),
    capacity: z.number().int().min(5).max(500).default(40),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    if (!(await recordExistsInSchool(academicYears, data.academicYearId, schoolId))) {
      res.status(404).json({ error: 'Academic year not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(classes)
      .values({ schoolId, ...data })
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'class.create',
      entityType: 'class',
      entityId: created.id,
      summary: `Created class ${created.name}`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Class already exists for that academic year.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create class.');
  }
});

academicsRouter.post('/academics/sections', requireAuth, requirePermission('academic.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    classId: z.number().int().positive(),
    classroomId: z.number().int().positive().optional(),
    name: z.string().min(1).max(20),
    capacity: z.number().int().min(5).max(120).default(35),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [cls] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, data.classId), eq(classes.schoolId, req.auth!.schoolId)))
      .limit(1);
    if (!cls) {
      res.status(404).json({ error: 'Class not found in this school.' });
      return;
    }
    if (data.classroomId && !(await recordExistsInSchool(classrooms, data.classroomId, req.auth!.schoolId))) {
      res.status(404).json({ error: 'Classroom not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(sections)
      .values({ schoolId: req.auth!.schoolId, ...data, classroomId: data.classroomId ?? null })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Section already exists in that class.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create section.');
  }
});

academicsRouter.post('/academics/subjects', requireAuth, requirePermission('academic.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    code: z.string().min(2).max(20),
    name: z.string().min(2).max(100),
    department: z.string().max(80).optional(),
    hasPractical: z.boolean().default(false),
    credits: z.number().int().min(1).max(12).default(1),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(subjects)
      .values({ schoolId: req.auth!.schoolId, ...data })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Subject code already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create subject.');
  }
});

academicsRouter.post('/academics/teacher-assignments', requireAuth, requirePermission('academic.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    staffId: z.number().int().positive(),
    sectionId: z.number().int().positive(),
    subjectId: z.number().int().positive(),
    academicYearId: z.number().int().positive(),
    isClassTeacher: z.boolean().default(false),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const [okStaff, okSec, okSubj, okYr] = await Promise.all([
      recordExistsInSchool(staff, data.staffId, schoolId),
      recordExistsInSchool(sections, data.sectionId, schoolId),
      recordExistsInSchool(subjects, data.subjectId, schoolId),
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
    ]);
    if (!okStaff || !okSec || !okSubj || !okYr) {
      res.status(404).json({ error: 'Staff, section, subject, or academic year not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(teacherAssignments)
      .values({ schoolId, ...data })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Teacher is already assigned to this section and subject.' });
      return;
    }
    handleRouteError(res, error, 'Failed to assign teacher.');
  }
});

// Non-destructive promotion to next academic year
academicsRouter.post('/academics/promote', requireAuth, requirePermission('students.promote'), async (req: AuthRequest, res) => {
  const schema = z.object({
    studentIds: z.array(z.number().int().positive()).min(1),
    fromAcademicYearId: z.number().int().positive(),
    toAcademicYearId: z.number().int().positive(),
    toClassId: z.number().int().positive(),
    toSectionId: z.number().int().positive(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  if (data.fromAcademicYearId === data.toAcademicYearId) {
    res.status(400).json({ error: 'Target academic year must be different from source year.' });
    return;
  }
  try {
    const schoolId = req.auth!.schoolId;
    const [okFrom, okTo, okClass, targetSec] = await Promise.all([
      recordExistsInSchool(academicYears, data.fromAcademicYearId, schoolId),
      recordExistsInSchool(academicYears, data.toAcademicYearId, schoolId),
      recordExistsInSchool(classes, data.toClassId, schoolId),
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(eq(sections.id, data.toSectionId), eq(sections.schoolId, schoolId)))
        .limit(1),
    ]);
    if (!okFrom || !okTo || !okClass || !targetSec[0] || targetSec[0].classId !== data.toClassId) {
      res.status(404).json({ error: 'Source year, target year, class, or matching section not found in this school.' });
      return;
    }
    let promotedCount = 0;
    await db.transaction(async (tx) => {
      await tx
        .update(enrollments)
        .set({ status: 'promoted' })
        .where(
          and(
            eq(enrollments.schoolId, schoolId),
            eq(enrollments.academicYearId, data.fromAcademicYearId),
            inArray(enrollments.studentId, data.studentIds),
          ),
        );
      for (const sid of data.studentIds) {
        const [st] = await tx
          .select({ id: students.id })
          .from(students)
          .where(and(eq(students.id, sid), eq(students.schoolId, schoolId)))
          .limit(1);
        if (!st) continue;
        await tx
          .insert(enrollments)
          .values({
            schoolId,
            studentId: sid,
            academicYearId: data.toAcademicYearId,
            classId: data.toClassId,
            sectionId: data.toSectionId,
            status: 'enrolled',
          })
          .onConflictDoNothing();
        promotedCount += 1;
      }
    });
    await recordAuditLog({
      schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'students.promote',
      entityType: 'academic_year',
      entityId: data.toAcademicYearId,
      summary: `Promoted ${promotedCount} student(s) preserving historical enrollment records`,
    });
    res.json({ promotedCount });
  } catch (error) {
    handleRouteError(res, error, 'Failed to promote students.');
  }
});

// Timetable with conflict detection
academicsRouter.get('/timetable', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const sectionFilter = parsePositiveInt(String(req.query['sectionId'] ?? ''));
    const rows = await db
      .select({
        id: timetableEntries.id,
        academicYearId: timetableEntries.academicYearId,
        sectionId: timetableEntries.sectionId,
        className: classes.name,
        sectionName: sections.name,
        subjectId: timetableEntries.subjectId,
        subjectName: subjects.name,
        subjectCode: subjects.code,
        staffId: timetableEntries.staffId,
        teacherName: staff.fullName,
        classroomId: timetableEntries.classroomId,
        classroomName: classrooms.name,
        dayOfWeek: timetableEntries.dayOfWeek,
        periodNo: timetableEntries.periodNo,
        startTime: timetableEntries.startTime,
        endTime: timetableEntries.endTime,
      })
      .from(timetableEntries)
      .innerJoin(sections, eq(timetableEntries.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .innerJoin(subjects, eq(timetableEntries.subjectId, subjects.id))
      .innerJoin(staff, eq(timetableEntries.staffId, staff.id))
      .innerJoin(classrooms, eq(timetableEntries.classroomId, classrooms.id))
      .where(
        sectionFilter
          ? and(eq(timetableEntries.schoolId, schoolId), eq(timetableEntries.sectionId, sectionFilter))
          : eq(timetableEntries.schoolId, schoolId),
      )
      .orderBy(timetableEntries.dayOfWeek, timetableEntries.periodNo);

    res.json({ items: rows });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch timetable.');
  }
});

academicsRouter.post('/timetable', requireAuth, requirePermission('timetable.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    academicYearId: z.number().int().positive(),
    sectionId: z.number().int().positive(),
    subjectId: z.number().int().positive(),
    staffId: z.number().int().positive(),
    classroomId: z.number().int().positive(),
    dayOfWeek: z.number().int().min(1).max(6),
    periodNo: z.number().int().min(1).max(10),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const [okYr, okSec, okSubj, okStaff, okRoom] = await Promise.all([
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
      recordExistsInSchool(sections, data.sectionId, schoolId),
      recordExistsInSchool(subjects, data.subjectId, schoolId),
      recordExistsInSchool(staff, data.staffId, schoolId),
      recordExistsInSchool(classrooms, data.classroomId, schoolId),
    ]);
    if (!okYr || !okSec || !okSubj || !okStaff || !okRoom) {
      res.status(404).json({ error: 'Academic year, section, subject, teacher, or classroom not found in this school.' });
      return;
    }
    // Explicit tenant-scoped conflict checks for section, teacher, and classroom
    const [secConflict, teacherConflict, roomConflict] = await Promise.all([
      db.select({ id: timetableEntries.id }).from(timetableEntries).where(
        and(
          eq(timetableEntries.schoolId, schoolId),
          eq(timetableEntries.academicYearId, data.academicYearId),
          eq(timetableEntries.sectionId, data.sectionId),
          eq(timetableEntries.dayOfWeek, data.dayOfWeek),
          eq(timetableEntries.periodNo, data.periodNo),
        ),
      ).limit(1),
      db.select({ id: timetableEntries.id }).from(timetableEntries).where(
        and(
          eq(timetableEntries.schoolId, schoolId),
          eq(timetableEntries.academicYearId, data.academicYearId),
          eq(timetableEntries.staffId, data.staffId),
          eq(timetableEntries.dayOfWeek, data.dayOfWeek),
          eq(timetableEntries.periodNo, data.periodNo),
        ),
      ).limit(1),
      db.select({ id: timetableEntries.id }).from(timetableEntries).where(
        and(
          eq(timetableEntries.schoolId, schoolId),
          eq(timetableEntries.academicYearId, data.academicYearId),
          eq(timetableEntries.classroomId, data.classroomId),
          eq(timetableEntries.dayOfWeek, data.dayOfWeek),
          eq(timetableEntries.periodNo, data.periodNo),
        ),
      ).limit(1),
    ]);

    if (secConflict.length > 0) {
      res.status(409).json({ error: 'Schedule conflict: This section already has a class in that period.' });
      return;
    }
    if (teacherConflict.length > 0) {
      res.status(409).json({ error: 'Schedule conflict: Selected teacher is already booked in that period.' });
      return;
    }
    if (roomConflict.length > 0) {
      res.status(409).json({ error: 'Schedule conflict: Selected classroom is occupied in that period.' });
      return;
    }

    const [created] = await db
      .insert(timetableEntries)
      .values({ schoolId, ...data })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to add timetable slot.');
  }
});

academicsRouter.delete('/timetable/:id', requireAuth, requirePermission('timetable.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid timetable ID.' });
    return;
  }
  try {
    await db
      .delete(timetableEntries)
      .where(and(eq(timetableEntries.id, id), eq(timetableEntries.schoolId, req.auth!.schoolId)));
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to remove timetable slot.');
  }
});
