import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicYears,
  classes,
  classrooms,
  enrollments,
  examSubjects,
  feeCategories,
  sections,
  staff,
  students,
  subjects,
  teacherAssignments,
  terms,
  transportRoutes,
} from '../../db/schema.ts';
import type { AuthContext } from '../middleware/auth.ts';

export async function recordExistsInSchool(
  table:
    | typeof academicYears
    | typeof classes
    | typeof classrooms
    | typeof feeCategories
    | typeof sections
    | typeof staff
    | typeof students
    | typeof subjects
    | typeof terms
    | typeof transportRoutes,
  id: number,
  schoolId: number,
): Promise<boolean> {
  const [row] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.schoolId, schoolId)))
    .limit(1);
  return Boolean(row);
}

/**
 * Returns the list of examSubjectIds a teacher is allowed to view/edit based on
 * teacherAssignments (matching both classId via section and subjectId).
 * Returns null for non-teacher roles (unrestricted within the school).
 */
export async function getAllowedExamSubjectIdsForTeacher(
  auth: AuthContext,
  schoolId: number,
): Promise<number[] | null> {
  if (auth.profile.activeRole !== 'teacher') return null;
  if (!auth.profile.staffId) return [];

  const assigned = await db
    .select({
      classId: sections.classId,
      subjectId: teacherAssignments.subjectId,
    })
    .from(teacherAssignments)
    .innerJoin(sections, eq(teacherAssignments.sectionId, sections.id))
    .where(
      and(
        eq(teacherAssignments.schoolId, schoolId),
        eq(teacherAssignments.staffId, auth.profile.staffId),
      ),
    );

  if (assigned.length === 0) return [];

  const assignedPairs = new Set(assigned.map((a) => `${a.classId}:${a.subjectId}`));
  const allEs = await db
    .select({
      id: examSubjects.id,
      classId: examSubjects.classId,
      subjectId: examSubjects.subjectId,
    })
    .from(examSubjects)
    .where(eq(examSubjects.schoolId, schoolId));

  return allEs
    .filter((es) => assignedPairs.has(`${es.classId}:${es.subjectId}`))
    .map((es) => es.id);
}

/**
 * Returns true if all provided studentIds belong to schoolId and are enrolled
 * in sectionId (when sectionId is specified).
 */
export async function areStudentsValidInSchool(
  schoolId: number,
  studentIds: number[],
  sectionId?: number,
): Promise<boolean> {
  const uniqueIds = Array.from(new Set(studentIds));
  if (uniqueIds.length === 0) return true;

  if (sectionId) {
    const enrolled = await db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(
        and(
          eq(enrollments.schoolId, schoolId),
          eq(enrollments.sectionId, sectionId),
          eq(students.schoolId, schoolId),
          inArray(enrollments.studentId, uniqueIds),
        ),
      );
    const validSet = new Set(enrolled.map((e) => e.studentId));
    return uniqueIds.every((id) => validSet.has(id));
  }

  const found = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.schoolId, schoolId), inArray(students.id, uniqueIds)));
  const validSet = new Set(found.map((s) => s.id));
  return uniqueIds.every((id) => validSet.has(id));
}
