import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  assignments,
  attendanceRecords,
  classes,
  enrollments,
  exams,
  examSubjects,
  gradingScales,
  lessonPlans,
  marks,
  publishedResults,
  sections,
  staff,
  students,
  subjects,
  submissions,
  terms,
} from '../../db/schema.ts';
import { computeLetterGrade } from '../../shared/types.ts';
import {
  getAllowedSectionIds,
  getAllowedStudentIds,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { recordAuditLog } from '../services/audit.ts';
import {
  areStudentsValidInSchool,
  getAllowedExamSubjectIdsForTeacher,
  recordExistsInSchool,
} from '../services/fk-checks.ts';

export const learningRouter = Router();

// Attendance
learningRouter.get('/attendance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const dateFilter = String(req.query['date'] ?? '').trim();
    const sectionFilter = parsePositiveInt(String(req.query['sectionId'] ?? ''));

    const allowedStudentIds = await getAllowedStudentIds(auth);
    const allowedSectionIds = await getAllowedSectionIds(auth);

    if (allowedStudentIds !== null && allowedStudentIds.length === 0) {
      res.json({ items: [] });
      return;
    }
    if (allowedSectionIds !== null && allowedSectionIds.length === 0) {
      res.json({ items: [] });
      return;
    }

    const conditions = [eq(attendanceRecords.schoolId, schoolId)];
    if (dateFilter) conditions.push(eq(attendanceRecords.date, dateFilter));
    if (sectionFilter) conditions.push(eq(attendanceRecords.sectionId, sectionFilter));
    if (allowedStudentIds !== null) conditions.push(inArray(attendanceRecords.studentId, allowedStudentIds));
    if (allowedSectionIds !== null) conditions.push(inArray(attendanceRecords.sectionId, allowedSectionIds));

    const rows = await db
      .select({
        id: attendanceRecords.id,
        studentId: attendanceRecords.studentId,
        admissionNo: students.admissionNo,
        studentName: students.firstName,
        studentLastName: students.lastName,
        sectionId: attendanceRecords.sectionId,
        className: classes.name,
        sectionName: sections.name,
        date: attendanceRecords.date,
        periodNo: attendanceRecords.periodNo,
        status: attendanceRecords.status,
        remarks: attendanceRecords.remarks,
      })
      .from(attendanceRecords)
      .innerJoin(students, eq(attendanceRecords.studentId, students.id))
      .innerJoin(sections, eq(attendanceRecords.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(and(...conditions))
      .orderBy(desc(attendanceRecords.date), students.admissionNo)
      .limit(200);

    res.json({
      items: rows.map((r) => ({
        ...r,
        studentName: `${r.studentName} ${r.studentLastName}`,
      })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch attendance records.');
  }
});

learningRouter.post('/attendance/bulk', requireAuth, requirePermission('attendance.mark'), async (req: AuthRequest, res) => {
  const schema = z.object({
    sectionId: z.number().int().positive(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodNo: z.number().int().min(0).max(10).default(0),
    entries: z.array(
      z.object({
        studentId: z.number().int().positive(),
        status: z.enum(['present', 'absent', 'late', 'excused']),
        remarks: z.string().max(200).optional(),
      }),
    ).min(1),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && !allowedSections.includes(data.sectionId)) {
      res.status(403).json({ error: 'Forbidden: You are not assigned to mark attendance for this section.' });
      return;
    }
    if (!(await recordExistsInSchool(sections, data.sectionId, auth.schoolId))) {
      res.status(404).json({ error: 'Section not found in this school.' });
      return;
    }
    const validStudents = await areStudentsValidInSchool(
      auth.schoolId,
      data.entries.map((e) => e.studentId),
      data.sectionId,
    );
    if (!validStudents) {
      res.status(400).json({ error: 'One or more students are not enrolled in this section for this school.' });
      return;
    }

    await db.transaction(async (tx) => {
      for (const e of data.entries) {
        await tx
          .insert(attendanceRecords)
          .values({
            schoolId: auth.schoolId,
            studentId: e.studentId,
            sectionId: data.sectionId,
            date: data.date,
            periodNo: data.periodNo,
            status: e.status,
            remarks: e.remarks ?? null,
            markedByUserId: auth.actorUserId,
          })
          .onConflictDoUpdate({
            target: [
              attendanceRecords.studentId,
              attendanceRecords.sectionId,
              attendanceRecords.date,
              attendanceRecords.periodNo,
            ],
            set: {
              status: e.status,
              remarks: e.remarks ?? null,
              markedByUserId: auth.actorUserId,
            },
          });
      }
    });

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'attendance.mark',
      entityType: 'section',
      entityId: data.sectionId,
      summary: `Marked attendance for ${data.entries.length} student(s) on ${data.date}`,
    });
    res.json({ ok: true, count: data.entries.length });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save attendance.');
  }
});

// Lesson Plans
learningRouter.get('/lesson-plans', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && allowedSections.length === 0) {
      res.json({ items: [] });
      return;
    }

    const allowedStudents = await getAllowedStudentIds(auth);
    let studentSectionIds: number[] | null = null;
    if (allowedStudents !== null) {
      if (allowedStudents.length === 0) {
        res.json({ items: [] });
        return;
      }
      const enr = await db
        .select({ sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.schoolId, auth.schoolId), inArray(enrollments.studentId, allowedStudents)));
      studentSectionIds = Array.from(new Set(enr.map((e) => e.sectionId)));
      if (studentSectionIds.length === 0) {
        res.json({ items: [] });
        return;
      }
    }

    const conds = [eq(lessonPlans.schoolId, auth.schoolId)];
    if (allowedSections !== null) conds.push(inArray(lessonPlans.sectionId, allowedSections));
    if (studentSectionIds !== null) conds.push(inArray(lessonPlans.sectionId, studentSectionIds));

    const rows = await db
      .select({
        id: lessonPlans.id,
        sectionId: lessonPlans.sectionId,
        title: lessonPlans.title,
        objectives: lessonPlans.objectives,
        lessonDate: lessonPlans.lessonDate,
        status: lessonPlans.status,
        className: classes.name,
        sectionName: sections.name,
        subjectName: subjects.name,
        teacherName: staff.fullName,
      })
      .from(lessonPlans)
      .innerJoin(sections, eq(lessonPlans.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .innerJoin(subjects, eq(lessonPlans.subjectId, subjects.id))
      .innerJoin(staff, eq(lessonPlans.staffId, staff.id))
      .where(and(...conds))
      .orderBy(desc(lessonPlans.lessonDate));
    res.json({ items: rows });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch lesson plans.');
  }
});

learningRouter.post('/lesson-plans', requireAuth, requirePermission('assignments.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    sectionId: z.number().int().positive(),
    subjectId: z.number().int().positive(),
    staffId: z.number().int().positive().optional(),
    title: z.string().min(2).max(160),
    objectives: z.string().min(5).max(1000),
    lessonDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && !allowedSections.includes(data.sectionId)) {
      res.status(403).json({ error: 'Forbidden: Not assigned to this section.' });
      return;
    }
    const [sec] = await db
      .select({ id: sections.id })
      .from(sections)
      .where(and(eq(sections.id, data.sectionId), eq(sections.schoolId, auth.schoolId)))
      .limit(1);
    const [subj] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, data.subjectId), eq(subjects.schoolId, auth.schoolId)))
      .limit(1);
    if (!sec || !subj) {
      res.status(404).json({ error: 'Section or subject not found in this school.' });
      return;
    }
    let teacherId = data.staffId ?? auth.profile.staffId;
    if (data.staffId && !(await recordExistsInSchool(staff, data.staffId, auth.schoolId))) {
      res.status(404).json({ error: 'Staff member not found in this school.' });
      return;
    }
    if (!teacherId) {
      const [firstStaff] = await db.select({ id: staff.id }).from(staff).where(eq(staff.schoolId, auth.schoolId)).limit(1);
      teacherId = firstStaff?.id ?? null;
    }
    if (!teacherId) {
      res.status(400).json({ error: 'No staff member specified.' });
      return;
    }
    const [created] = await db
      .insert(lessonPlans)
      .values({
        schoolId: auth.schoolId,
        sectionId: data.sectionId,
        subjectId: data.subjectId,
        staffId: teacherId,
        title: data.title,
        objectives: data.objectives,
        lessonDate: data.lessonDate,
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create lesson plan.');
  }
});

// Assignments & Submissions
learningRouter.get('/assignments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    const allowedStudents = await getAllowedStudentIds(auth);

    if (allowedSections !== null && allowedSections.length === 0) {
      res.json({ items: [] });
      return;
    }
    if (allowedStudents !== null && allowedStudents.length === 0) {
      res.json({ items: [] });
      return;
    }

    let scopedSectionIds = allowedSections;
    if (allowedStudents !== null) {
      const enr = await db
        .select({ sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.schoolId, auth.schoolId), inArray(enrollments.studentId, allowedStudents)));
      scopedSectionIds = Array.from(new Set(enr.map((e) => e.sectionId)));
      if (scopedSectionIds.length === 0) {
        res.json({ items: [] });
        return;
      }
    }

    const asgConds = [eq(assignments.schoolId, auth.schoolId)];
    if (scopedSectionIds !== null) {
      asgConds.push(inArray(assignments.sectionId, scopedSectionIds));
    }

    const rows = await db
      .select({
        id: assignments.id,
        sectionId: assignments.sectionId,
        className: classes.name,
        sectionName: sections.name,
        subjectName: subjects.name,
        teacherName: staff.fullName,
        title: assignments.title,
        instructions: assignments.instructions,
        dueDate: assignments.dueDate,
        maxMarks: assignments.maxMarks,
        attachmentName: assignments.attachmentName,
      })
      .from(assignments)
      .innerJoin(sections, eq(assignments.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .innerJoin(subjects, eq(assignments.subjectId, subjects.id))
      .innerJoin(staff, eq(assignments.staffId, staff.id))
      .where(and(...asgConds))
      .orderBy(desc(assignments.dueDate));

    const assignmentIds = rows.map((r) => r.id);
    const subRows =
      assignmentIds.length === 0
        ? []
        : await db
            .select({
              id: submissions.id,
              assignmentId: submissions.assignmentId,
              studentId: submissions.studentId,
              firstName: students.firstName,
              lastName: students.lastName,
              content: submissions.content,
              marksAwarded: submissions.marksAwarded,
              feedback: submissions.feedback,
              status: submissions.status,
              submittedAt: submissions.submittedAt,
            })
            .from(submissions)
            .innerJoin(students, eq(submissions.studentId, students.id))
            .where(
              allowedStudents !== null
                ? and(
                    eq(submissions.schoolId, auth.schoolId),
                    inArray(submissions.assignmentId, assignmentIds),
                    inArray(submissions.studentId, allowedStudents),
                  )
                : and(eq(submissions.schoolId, auth.schoolId), inArray(submissions.assignmentId, assignmentIds)),
            );

    res.json({
      items: rows.map((a) => ({
        ...a,
        submissions: subRows
          .filter((s) => s.assignmentId === a.id)
          .map((s) => ({ ...s, studentName: `${s.firstName} ${s.lastName}` })),
      })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch assignments.');
  }
});

learningRouter.post('/assignments', requireAuth, requirePermission('assignments.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    sectionId: z.number().int().positive(),
    subjectId: z.number().int().positive(),
    title: z.string().min(2).max(160),
    instructions: z.string().min(5).max(2000),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    maxMarks: z.number().int().min(1).max(500).default(100),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && !allowedSections.includes(data.sectionId)) {
      res.status(403).json({ error: 'Forbidden: Not assigned to this section.' });
      return;
    }
    const [okSec, okSubj] = await Promise.all([
      recordExistsInSchool(sections, data.sectionId, auth.schoolId),
      recordExistsInSchool(subjects, data.subjectId, auth.schoolId),
    ]);
    if (!okSec || !okSubj) {
      res.status(404).json({ error: 'Section or subject not found in this school.' });
      return;
    }
    let staffId = auth.profile.staffId;
    if (!staffId) {
      const [s] = await db.select({ id: staff.id }).from(staff).where(eq(staff.schoolId, auth.schoolId)).limit(1);
      staffId = s?.id ?? null;
    }
    if (!staffId) {
      res.status(400).json({ error: 'No staff profile available.' });
      return;
    }
    const [created] = await db
      .insert(assignments)
      .values({ schoolId: auth.schoolId, staffId, ...data })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create assignment.');
  }
});

learningRouter.post('/assignments/:id/submit', requireAuth, requirePermission('assignments.submit'), async (req: AuthRequest, res) => {
  const assignmentId = parsePositiveInt(req.params['id']);
  if (!assignmentId) {
    res.status(400).json({ error: 'Invalid assignment ID.' });
    return;
  }
  const schema = z.object({
    content: z.string().min(3).max(4000),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  const studentId = req.auth!.profile.studentId;
  if (!studentId) {
    res.status(403).json({ error: 'No student profile linked to this account.' });
    return;
  }
  try {
    const auth = req.auth!;
    const [asg] = await db
      .select({ id: assignments.id, sectionId: assignments.sectionId })
      .from(assignments)
      .where(and(eq(assignments.id, assignmentId), eq(assignments.schoolId, auth.schoolId)))
      .limit(1);
    if (!asg) {
      res.status(404).json({ error: 'Assignment not found in this school.' });
      return;
    }
    const [enrolled] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.schoolId, auth.schoolId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.sectionId, asg.sectionId),
        ),
      )
      .limit(1);
    if (!enrolled) {
      res.status(403).json({ error: 'Forbidden: You are not enrolled in this assignment section.' });
      return;
    }

    const [sub] = await db
      .insert(submissions)
      .values({
        schoolId: auth.schoolId,
        assignmentId,
        studentId,
        content: data.content,
        status: 'submitted',
      })
      .onConflictDoUpdate({
        target: [submissions.assignmentId, submissions.studentId],
        set: { content: data.content, status: 'submitted', submittedAt: new Date() },
      })
      .returning();
    res.json({ item: sub });
  } catch (error) {
    handleRouteError(res, error, 'Failed to submit assignment.');
  }
});

learningRouter.patch('/submissions/:id/grade', requireAuth, requirePermission('assignments.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }
  const schema = z.object({
    marksAwarded: z.number().int().min(0).max(500),
    feedback: z.string().max(1000).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const [existing] = await db
      .select({
        id: submissions.id,
        sectionId: assignments.sectionId,
        maxMarks: assignments.maxMarks,
      })
      .from(submissions)
      .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
      .where(and(eq(submissions.id, id), eq(submissions.schoolId, auth.schoolId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && !allowedSections.includes(existing.sectionId)) {
      res.status(403).json({ error: 'Forbidden: Not assigned to grade this section.' });
      return;
    }
    if (data.marksAwarded > existing.maxMarks) {
      res.status(400).json({ error: `Marks cannot exceed assignment max (${existing.maxMarks}).` });
      return;
    }

    const [updated] = await db
      .update(submissions)
      .set({
        marksAwarded: data.marksAwarded,
        feedback: data.feedback ?? null,
        gradedByUserId: auth.actorUserId,
        status: 'graded',
      })
      .where(and(eq(submissions.id, id), eq(submissions.schoolId, auth.schoolId)))
      .returning();
    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to grade submission.');
  }
});

// Exams, Marks, Publishing & Printable Report Cards
learningRouter.get('/exams', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const examList = await db
      .select({
        id: exams.id,
        name: exams.name,
        termId: exams.termId,
        termName: terms.name,
        academicYearId: exams.academicYearId,
        startDate: exams.startDate,
        endDate: exams.endDate,
        passPercent: exams.passPercent,
        status: exams.status,
        publishedAt: exams.publishedAt,
      })
      .from(exams)
      .innerJoin(terms, eq(exams.termId, terms.id))
      .where(eq(exams.schoolId, schoolId))
      .orderBy(desc(exams.startDate));

    const esList = await db
      .select({
        id: examSubjects.id,
        examId: examSubjects.examId,
        classId: examSubjects.classId,
        className: classes.name,
        subjectId: examSubjects.subjectId,
        subjectName: subjects.name,
        examDate: examSubjects.examDate,
        maxTheoryMarks: examSubjects.maxTheoryMarks,
        maxPracticalMarks: examSubjects.maxPracticalMarks,
        weightPercent: examSubjects.weightPercent,
      })
      .from(examSubjects)
      .innerJoin(classes, eq(examSubjects.classId, classes.id))
      .innerJoin(subjects, eq(examSubjects.subjectId, subjects.id))
      .where(eq(examSubjects.schoolId, schoolId));

    res.json({
      items: examList.map((e) => ({
        ...e,
        subjects: esList.filter((es) => es.examId === e.id),
      })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch exams.');
  }
});

learningRouter.post('/exams', requireAuth, requirePermission('exams.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    academicYearId: z.number().int().positive(),
    termId: z.number().int().positive(),
    name: z.string().min(3).max(120),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    passPercent: z.number().int().min(10).max(90).default(40),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const [okYr, okTerm] = await Promise.all([
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
      recordExistsInSchool(terms, data.termId, schoolId),
    ]);
    if (!okYr || !okTerm) {
      res.status(404).json({ error: 'Academic year or term not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(exams)
      .values({ schoolId, ...data, status: 'draft' })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create exam.');
  }
});

learningRouter.post('/exams/:id/subjects', requireAuth, requirePermission('exams.manage'), async (req: AuthRequest, res) => {
  const examId = parsePositiveInt(req.params['id']);
  if (!examId) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  const schema = z.object({
    classId: z.number().int().positive(),
    subjectId: z.number().int().positive(),
    examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    maxTheoryMarks: z.number().int().min(10).max(200).default(80),
    maxPracticalMarks: z.number().int().min(0).max(100).default(20),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const [ex] = await db
      .select({ id: exams.id })
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.schoolId, auth.schoolId)))
      .limit(1);
    const [cls] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, data.classId), eq(classes.schoolId, auth.schoolId)))
      .limit(1);
    const [subj] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, data.subjectId), eq(subjects.schoolId, auth.schoolId)))
      .limit(1);
    if (!ex || !cls || !subj) {
      res.status(404).json({ error: 'Exam, class, or subject not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(examSubjects)
      .values({
        schoolId: auth.schoolId,
        examId,
        classId: data.classId,
        subjectId: data.subjectId,
        examDate: data.examDate,
        maxTheoryMarks: data.maxTheoryMarks,
        maxPracticalMarks: data.maxPracticalMarks,
      })
      .onConflictDoUpdate({
        target: [examSubjects.examId, examSubjects.classId, examSubjects.subjectId],
        set: {
          examDate: data.examDate,
          maxTheoryMarks: data.maxTheoryMarks,
          maxPracticalMarks: data.maxPracticalMarks,
        },
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to schedule exam subject.');
  }
});

learningRouter.get('/marks', requireAuth, async (req: AuthRequest, res) => {
  const examSubjectId = parsePositiveInt(String(req.query['examSubjectId'] ?? ''));
  if (!examSubjectId) {
    res.status(400).json({ error: 'examSubjectId is required.' });
    return;
  }
  try {
    const auth = req.auth!;
    const allowedTeacherEsIds = await getAllowedExamSubjectIdsForTeacher(auth, auth.schoolId);
    if (allowedTeacherEsIds !== null && !allowedTeacherEsIds.includes(examSubjectId)) {
      res.status(403).json({ error: 'Forbidden: You are not assigned to view marks for this class and subject.' });
      return;
    }
    const allowedStudents = await getAllowedStudentIds(auth);
    if (allowedStudents !== null && allowedStudents.length === 0) {
      res.json({ items: [] });
      return;
    }
    const rows = await db
      .select({
        id: marks.id,
        examSubjectId: marks.examSubjectId,
        studentId: marks.studentId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        theoryMarks: marks.theoryMarks,
        practicalMarks: marks.practicalMarks,
        isAbsent: marks.isAbsent,
        isRetake: marks.isRetake,
        remarks: marks.remarks,
      })
      .from(marks)
      .innerJoin(students, eq(marks.studentId, students.id))
      .where(
        allowedStudents !== null
          ? and(eq(marks.schoolId, auth.schoolId), eq(marks.examSubjectId, examSubjectId), inArray(marks.studentId, allowedStudents))
          : and(eq(marks.schoolId, auth.schoolId), eq(marks.examSubjectId, examSubjectId)),
      );
    res.json({
      items: rows.map((r) => ({ ...r, studentName: `${r.firstName} ${r.lastName}` })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to load marks.');
  }
});

learningRouter.post('/marks', requireAuth, requirePermission('marks.enter', 'results.correct'), async (req: AuthRequest, res) => {
  const schema = z.object({
    examSubjectId: z.number().int().positive(),
    studentId: z.number().int().positive(),
    theoryMarks: z.number().int().min(0).max(200).nullable(),
    practicalMarks: z.number().int().min(0).max(100).nullable().default(0),
    isAbsent: z.boolean().default(false),
    isRetake: z.boolean().default(false),
    remarks: z.string().max(200).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const [es] = await db
      .select({
        id: examSubjects.id,
        examId: examSubjects.examId,
        classId: examSubjects.classId,
        maxTheory: examSubjects.maxTheoryMarks,
        maxPractical: examSubjects.maxPracticalMarks,
        examStatus: exams.status,
      })
      .from(examSubjects)
      .innerJoin(exams, eq(examSubjects.examId, exams.id))
      .where(and(eq(examSubjects.id, data.examSubjectId), eq(examSubjects.schoolId, auth.schoolId)))
      .limit(1);
    if (!es) {
      res.status(404).json({ error: 'Exam subject not found.' });
      return;
    }
    const allowedTeacherEsIds = await getAllowedExamSubjectIdsForTeacher(auth, auth.schoolId);
    if (allowedTeacherEsIds !== null && !allowedTeacherEsIds.includes(es.id)) {
      res.status(403).json({ error: 'Forbidden: You are not assigned to enter marks for this class and subject.' });
      return;
    }
    const [studentInClass] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(
        and(
          eq(enrollments.schoolId, auth.schoolId),
          eq(enrollments.studentId, data.studentId),
          eq(enrollments.classId, es.classId),
          eq(students.schoolId, auth.schoolId),
        ),
      )
      .limit(1);
    if (!studentInClass) {
      res.status(400).json({ error: 'Selected student is not enrolled in this exam paper class.' });
      return;
    }
    if (es.examStatus === 'locked' && !auth.profile.permissions.includes('results.correct')) {
      res.status(403).json({ error: 'Exam results are locked. Authorized correction permission required.' });
      return;
    }
    if (!data.isAbsent && (data.theoryMarks ?? 0) > es.maxTheory) {
      res.status(400).json({ error: `Theory marks cannot exceed ${es.maxTheory}.` });
      return;
    }
    if (!data.isAbsent && (data.practicalMarks ?? 0) > es.maxPractical) {
      res.status(400).json({ error: `Practical marks cannot exceed ${es.maxPractical}.` });
      return;
    }

    const [saved] = await db
      .insert(marks)
      .values({
        schoolId: auth.schoolId,
        examSubjectId: data.examSubjectId,
        studentId: data.studentId,
        theoryMarks: data.isAbsent ? null : data.theoryMarks,
        practicalMarks: data.isAbsent ? null : data.practicalMarks,
        isAbsent: data.isAbsent,
        isRetake: data.isRetake,
        remarks: data.remarks ?? null,
        enteredByUserId: auth.actorUserId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [marks.examSubjectId, marks.studentId],
        set: {
          theoryMarks: data.isAbsent ? null : data.theoryMarks,
          practicalMarks: data.isAbsent ? null : data.practicalMarks,
          isAbsent: data.isAbsent,
          isRetake: data.isRetake,
          remarks: data.remarks ?? null,
          enteredByUserId: auth.actorUserId,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (es.examStatus === 'locked' || es.examStatus === 'published') {
      await recordAuditLog({
        schoolId: auth.schoolId,
        actorUserId: auth.actorUserId,
        action: 'marks.correction',
        entityType: 'marks',
        entityId: saved.id,
        summary: `Authorized mark correction for student #${data.studentId} in exam subject #${data.examSubjectId}`,
      });
    }

    res.json({ item: saved });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save marks.');
  }
});

// Publish exam results transactionally & compute merit list / rankings
learningRouter.post('/exams/:id/publish', requireAuth, requirePermission('results.publish'), async (req: AuthRequest, res) => {
  const examId = parsePositiveInt(req.params['id']);
  if (!examId) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;

    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId)))
      .limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }

    const esRows = await db
      .select({
        id: examSubjects.id,
        classId: examSubjects.classId,
        subjectName: subjects.name,
        maxTheory: examSubjects.maxTheoryMarks,
        maxPractical: examSubjects.maxPracticalMarks,
      })
      .from(examSubjects)
      .innerJoin(subjects, eq(examSubjects.subjectId, subjects.id))
      .where(eq(examSubjects.examId, examId));

    const scales = await db
      .select()
      .from(gradingScales)
      .where(eq(gradingScales.schoolId, schoolId));

    const gradeBands = scales.map((s) => ({
      label: s.label,
      minPercent: s.minPercent,
      maxPercent: s.maxPercent,
      gpaPoints: s.gpaPoints / 100,
      isPass: s.isPass,
    }));

    let publishedCount = 0;
    await db.transaction(async (tx) => {
      const esIds = esRows.map((e) => e.id);
      if (esIds.length === 0) return;

      const allMarks = await tx
        .select()
        .from(marks)
        .where(and(eq(marks.schoolId, schoolId), inArray(marks.examSubjectId, esIds)));

      const byStudent = new Map<number, { classId: number; obtained: number; possible: number; breakdown: Array<Record<string, unknown>> }>();

      for (const m of allMarks) {
        const es = esRows.find((e) => e.id === m.examSubjectId);
        if (!es) continue;
        const maxTotal = es.maxTheory + es.maxPractical;
        const got = m.isAbsent ? 0 : (m.theoryMarks ?? 0) + (m.practicalMarks ?? 0);
        const cur = byStudent.get(m.studentId) ?? { classId: es.classId, obtained: 0, possible: 0, breakdown: [] };
        cur.obtained += got;
        cur.possible += maxTotal;
        cur.breakdown.push({
          subjectName: es.subjectName,
          theory: m.theoryMarks ?? 0,
          practical: m.practicalMarks ?? 0,
          total: got,
          max: maxTotal,
          isAbsent: m.isAbsent,
        });
        byStudent.set(m.studentId, cur);
      }

      const computed = Array.from(byStudent.entries()).map(([studentId, info]) => {
        const pct = info.possible > 0 ? (info.obtained / info.possible) * 100 : 0;
        const g = computeLetterGrade(pct, gradeBands);
        return {
          studentId,
          ...info,
          pct,
          grade: g.label,
          gpaPoints: Math.round(g.gpaPoints * 100),
          isPass: pct >= exam.passPercent && g.isPass,
        };
      });

      // Rank students strictly within their own classId (never mixing Grade 9 and Grade 10)
      const byClass = new Map<number, typeof computed>();
      for (const row of computed) {
        const list = byClass.get(row.classId) ?? [];
        list.push(row);
        byClass.set(row.classId, list);
      }

      for (const classRows of byClass.values()) {
        classRows.sort((a, b) => b.pct - a.pct);
        for (let i = 0; i < classRows.length; i++) {
          const r = classRows[i];
          await tx
            .insert(publishedResults)
            .values({
              schoolId,
              examId,
              studentId: r.studentId,
              classId: r.classId,
              totalObtained: r.obtained,
              totalPossible: r.possible,
              percentage: Math.round(r.pct * 100),
              gradeLabel: r.grade,
              gpaPoints: r.gpaPoints,
              rankInClass: i + 1,
              isPass: r.isPass,
              isLocked: true,
              snapshotJson: r.breakdown,
              publishedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [publishedResults.examId, publishedResults.studentId],
              set: {
                totalObtained: r.obtained,
                totalPossible: r.possible,
                percentage: Math.round(r.pct * 100),
                gradeLabel: r.grade,
                gpaPoints: r.gpaPoints,
                rankInClass: i + 1,
                isPass: r.isPass,
                snapshotJson: r.breakdown,
                publishedAt: new Date(),
              },
            });
          publishedCount += 1;
        }
      }

      await tx
        .update(exams)
        .set({ status: 'published', publishedAt: new Date(), publishedByUserId: auth.actorUserId })
        .where(eq(exams.id, examId));
    });

    await recordAuditLog({
      schoolId,
      actorUserId: auth.actorUserId,
      action: 'exam.publish',
      entityType: 'exam',
      entityId: examId,
      summary: `Published exam ${exam.name} (${publishedCount} student report cards generated)`,
    });

    res.json({ ok: true, publishedCount });
  } catch (error) {
    handleRouteError(res, error, 'Failed to publish exam results.');
  }
});

learningRouter.get('/results', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const allowedStudents = await getAllowedStudentIds(auth);
    if (allowedStudents !== null && allowedStudents.length === 0) {
      res.json({ items: [] });
      return;
    }

    const rows = await db
      .select({
        id: publishedResults.id,
        examId: publishedResults.examId,
        examName: exams.name,
        studentId: publishedResults.studentId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        className: classes.name,
        totalObtained: publishedResults.totalObtained,
        totalPossible: publishedResults.totalPossible,
        percentage: publishedResults.percentage,
        gradeLabel: publishedResults.gradeLabel,
        gpaPoints: publishedResults.gpaPoints,
        rankInClass: publishedResults.rankInClass,
        isPass: publishedResults.isPass,
        snapshotJson: publishedResults.snapshotJson,
        publishedAt: publishedResults.publishedAt,
      })
      .from(publishedResults)
      .innerJoin(exams, eq(publishedResults.examId, exams.id))
      .innerJoin(students, eq(publishedResults.studentId, students.id))
      .innerJoin(classes, eq(publishedResults.classId, classes.id))
      .where(
        allowedStudents !== null
          ? and(eq(publishedResults.schoolId, auth.schoolId), inArray(publishedResults.studentId, allowedStudents))
          : eq(publishedResults.schoolId, auth.schoolId),
      )
      .orderBy(publishedResults.rankInClass);

    res.json({
      items: rows.map((r) => ({ ...r, studentName: `${r.firstName} ${r.lastName}` })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch published results.');
  }
});

learningRouter.get('/enrollments/by-section/:sectionId', requireAuth, async (req: AuthRequest, res) => {
  const sectionId = parsePositiveInt(req.params['sectionId']);
  if (!sectionId) {
    res.status(400).json({ error: 'Invalid section ID.' });
    return;
  }
  try {
    const auth = req.auth!;
    const allowedSections = await getAllowedSectionIds(auth);
    if (allowedSections !== null && !allowedSections.includes(sectionId)) {
      res.status(403).json({ error: 'Forbidden: Not assigned to this section.' });
      return;
    }
    const rows = await db
      .select({
        studentId: students.id,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        rollNo: enrollments.rollNo,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(and(eq(enrollments.schoolId, auth.schoolId), eq(enrollments.sectionId, sectionId), eq(students.status, 'active')))
      .orderBy(students.admissionNo);
    res.json({ items: rows.map((r) => ({ ...r, studentName: `${r.firstName} ${r.lastName}` })) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch section roster.');
  }
});
