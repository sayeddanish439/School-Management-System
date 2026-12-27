import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicYears,
  admissionApplications,
  assets,
  attendanceRecords,
  books,
  bookCopies,
  classes,
  collectionTargets,
  enrollments,
  examSubjects,
  exams,
  expenses,
  fines,
  invoices,
  leaveRequests,
  loans,
  marks,
  payments,
  refunds,
  sections,
  staff,
  staffAttendance,
  students,
  subjects,
  submissions,
  teacherAssignments,
  terms,
} from '../../db/schema.ts';
import { getAllowedSectionIds, getAllowedStudentIds, type AuthContext } from '../middleware/auth.ts';
import {
  canAccessIntelligenceDomain,
  computeAcademicSummary,
  computeAttendanceSummary,
  computeCollectionForecast,
  computeFeeSummary,
  safePercent,
  type ActiveSectionRef,
  type AnalyticsFilters,
  type DataCoverage,
  type FeeInvoiceRow,
  type RawAttendanceRow,
  type RawMarkRow,
} from './analytics-calc.ts';

export class IntelligenceForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntelligenceForbiddenError';
  }
}

export interface AnalyticsMetadata {
  dataCoverage: DataCoverage;
  filtersApplied: AnalyticsFilters;
  sources: string[];
  reportLinks: Array<{ label: string; path: string }>;
}

async function resolveCurrentAcademicYear(schoolId: number, requestedId?: number | null) {
  if (requestedId && requestedId > 0) {
    const [yr] = await db
      .select()
      .from(academicYears)
      .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.id, requestedId)))
      .limit(1);
    return yr ?? null;
  }
  const [current] = await db
    .select()
    .from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)))
    .limit(1);
  if (current) return current;
  const [latest] = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.schoolId, schoolId))
    .orderBy(desc(academicYears.startDate))
    .limit(1);
  return latest ?? null;
}

export async function getFilterOptions(auth: AuthContext) {
  const role = auth.profile.activeRole;
  const [yearRows, classRows, sectionRows] = await Promise.all([
    db
      .select({ id: academicYears.id, name: academicYears.name, isCurrent: academicYears.isCurrent })
      .from(academicYears)
      .where(eq(academicYears.schoolId, auth.schoolId))
      .orderBy(desc(academicYears.startDate)),
    db
      .select({ id: classes.id, name: classes.name, academicYearId: classes.academicYearId })
      .from(classes)
      .where(eq(classes.schoolId, auth.schoolId))
      .orderBy(classes.levelOrder),
    db
      .select({
        id: sections.id,
        classId: sections.classId,
        name: sections.name,
      })
      .from(sections)
      .where(eq(sections.schoolId, auth.schoolId)),
  ]);

  let filteredSections = sectionRows;
  if (role === 'teacher') {
    const allowed = await getAllowedSectionIds(auth);
    filteredSections = allowed ? sectionRows.filter((s) => allowed.includes(s.id)) : [];
  }

  return {
    academicYears: yearRows,
    classes: classRows,
    sections: filteredSections,
  };
}

// ============================================================================
// A. FEE ANALYTICS
// ============================================================================

export async function getFeeAnalytics(auth: AuthContext, filters: AnalyticsFilters = {}) {
  const role = auth.profile.activeRole;
  if (!canAccessIntelligenceDomain(role, 'fees')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access fee analytics.');
  }

  const allowedStudentIds = await getAllowedStudentIds(auth);
  if (allowedStudentIds !== null && allowedStudentIds.length === 0) {
    return {
      ...computeFeeSummary([]),
      targets: [],
      monthlyPayments: [] as Array<{ period: string; collectedCents: number }>,
      forecast: computeCollectionForecast([]),
      meta: {
        dataCoverage: {
          generatedAt: new Date().toISOString(),
          dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
          recordCount: 0,
          notes: ['No linked students were found for this account.'],
        },
        filtersApplied: filters,
        sources: ['invoices (0 rows)'],
        reportLinks: [{ label: 'Fees & Finance', path: '/finance' }],
      } satisfies AnalyticsMetadata,
    };
  }

  const conditions = [eq(invoices.schoolId, auth.schoolId)];
  if (filters.academicYearId) {
    conditions.push(eq(invoices.academicYearId, filters.academicYearId));
  }
  if (filters.startDate) {
    conditions.push(gte(invoices.issueDate, filters.startDate));
  }
  if (filters.endDate) {
    conditions.push(lte(invoices.issueDate, filters.endDate));
  }
  if (allowedStudentIds !== null) {
    conditions.push(inArray(invoices.studentId, allowedStudentIds));
  }

  const invRows = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      studentId: invoices.studentId,
      admissionNo: students.admissionNo,
      firstName: students.firstName,
      lastName: students.lastName,
      academicYearId: invoices.academicYearId,
      termId: invoices.termId,
      termName: terms.name,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      periodKey: invoices.periodKey,
      subtotalCents: invoices.subtotalCents,
      discountCents: invoices.discountCents,
      lateFeeCents: invoices.lateFeeCents,
      totalCents: invoices.totalCents,
      paidCents: invoices.paidCents,
      balanceCents: invoices.balanceCents,
      status: invoices.status,
      classId: enrollments.classId,
      className: classes.name,
      sectionId: enrollments.sectionId,
      sectionName: sections.name,
    })
    .from(invoices)
    .innerJoin(students, eq(invoices.studentId, students.id))
    .leftJoin(terms, eq(invoices.termId, terms.id))
    .leftJoin(
      enrollments,
      and(
        eq(enrollments.studentId, invoices.studentId),
        eq(enrollments.academicYearId, invoices.academicYearId),
      ),
    )
    .leftJoin(classes, eq(enrollments.classId, classes.id))
    .leftJoin(sections, eq(enrollments.sectionId, sections.id))
    .where(and(...conditions));

  const invoiceIds = invRows.map((r) => r.id);
  const refundMap = new Map<number, number>();
  if (invoiceIds.length > 0) {
    const refundRows = await db
      .select({
        invoiceId: refunds.invoiceId,
        totalRefunded: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int`,
      })
      .from(refunds)
      .where(and(eq(refunds.schoolId, auth.schoolId), inArray(refunds.invoiceId, invoiceIds)))
      .groupBy(refunds.invoiceId);
    for (const rf of refundRows) {
      refundMap.set(rf.invoiceId, Number(rf.totalRefunded) || 0);
    }
  }

  let rows: FeeInvoiceRow[] = invRows.map((r) => ({
    id: r.id,
    invoiceNo: r.invoiceNo,
    studentId: r.studentId,
    admissionNo: r.admissionNo,
    studentName: `${r.firstName} ${r.lastName}`.trim(),
    classId: r.classId ?? 0,
    className: r.className ?? 'Unassigned',
    sectionId: r.sectionId ?? 0,
    sectionName: r.sectionName ?? '—',
    academicYearId: r.academicYearId,
    termId: r.termId,
    termName: r.termName,
    issueDate: r.issueDate,
    dueDate: r.dueDate,
    periodKey: r.periodKey,
    subtotalCents: r.subtotalCents,
    discountCents: r.discountCents,
    lateFeeCents: r.lateFeeCents,
    totalCents: r.totalCents,
    paidCents: r.paidCents,
    balanceCents: r.balanceCents,
    refundedCents: refundMap.get(r.id) ?? 0,
    status: r.status,
  }));

  if (filters.classId) {
    rows = rows.filter((r) => r.classId === filters.classId);
  }
  if (filters.sectionId) {
    rows = rows.filter((r) => r.sectionId === filters.sectionId);
  }

  const summary = computeFeeSummary(rows);

  // Actual collections from payments for monthly forecast (staff only)
  const monthlyPayments: Array<{ period: string; collectedCents: number }> = [];
  if (role === 'principal' || role === 'accountant' || role === 'super_admin') {
    const payConditions = [eq(payments.schoolId, auth.schoolId)];
    if (filters.startDate) payConditions.push(gte(payments.paidDate, filters.startDate));
    if (filters.endDate) payConditions.push(lte(payments.paidDate, filters.endDate));
    const payRows = await db
      .select({
        period: sql<string>`substring(${payments.paidDate} from 1 for 7)`,
        collectedCents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int`,
      })
      .from(payments)
      .where(and(...payConditions))
      .groupBy(sql`substring(${payments.paidDate} from 1 for 7)`)
      .orderBy(sql`substring(${payments.paidDate} from 1 for 7)`);
    for (const p of payRows) {
      monthlyPayments.push({ period: p.period, collectedCents: Number(p.collectedCents) || 0 });
    }
  }

  // Collection targets comparison (school-wide staff)
  const targetComparisons: Array<{
    id: number;
    periodKey: string;
    label: string;
    targetCents: number;
    actualCents: number;
    varianceCents: number;
    attainmentPercent: number | null;
  }> = [];

  if (role === 'principal' || role === 'accountant' || role === 'super_admin') {
    const tConds = [eq(collectionTargets.schoolId, auth.schoolId)];
    if (filters.academicYearId) tConds.push(eq(collectionTargets.academicYearId, filters.academicYearId));
    const targetRows = await db.select().from(collectionTargets).where(and(...tConds));
    for (const t of targetRows) {
      const matching = rows.filter((r) =>
        t.periodKey.length === 7 ? r.issueDate.startsWith(t.periodKey) : r.periodKey === t.periodKey,
      );
      const actualCents = matching.reduce((sum, r) => sum + r.paidCents, 0);
      targetComparisons.push({
        id: t.id,
        periodKey: t.periodKey,
        label: t.label,
        targetCents: t.targetCents,
        actualCents,
        varianceCents: actualCents - t.targetCents,
        attainmentPercent: safePercent(actualCents, t.targetCents),
      });
    }
  }

  const notes: string[] = [];
  if (rows.length === 0) {
    notes.push('Zero matching invoices in the selected scope.');
  } else {
    notes.push(`Aggregated across ${rows.length} invoice(s) and ${summary.byClass.length} class group(s).`);
  }
  if (role === 'parent') {
    notes.push('Scoped strictly to your linked child account(s).');
  }

  const forecast = computeCollectionForecast(monthlyPayments);

  return {
    ...summary,
    // Hide overdue student rows from non-finance roles except parent viewing own child
    overdueInvoices:
      role === 'principal' || role === 'accountant' || role === 'super_admin' || role === 'parent'
        ? summary.overdueInvoices
        : [],
    targets: targetComparisons,
    monthlyPayments,
    forecast,
    meta: {
      dataCoverage: {
        generatedAt: new Date().toISOString(),
        dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
        recordCount: rows.length,
        notes,
      },
      filtersApplied: filters,
      sources: [
        `invoices (${rows.length} rows)`,
        `refunds (${refundMap.size} invoice link(s))`,
        `payments (${monthlyPayments.length} period(s))`,
      ],
      reportLinks: [{ label: 'Fees & Finance', path: '/finance' }],
    } satisfies AnalyticsMetadata,
  };
}

// ============================================================================
// B. ACADEMIC ANALYTICS
// ============================================================================

export async function getAcademicAnalytics(auth: AuthContext, filters: AnalyticsFilters = {}) {
  const role = auth.profile.activeRole;
  if (!canAccessIntelligenceDomain(role, 'academics')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access academic analytics.');
  }

  const allowedStudentIds = await getAllowedStudentIds(auth);
  const allowedSectionIds = role === 'teacher' ? await getAllowedSectionIds(auth) : null;

  if (
    (allowedStudentIds !== null && allowedStudentIds.length === 0) ||
    (allowedSectionIds !== null && allowedSectionIds.length === 0)
  ) {
    return {
      ...computeAcademicSummary([]),
      meta: {
        dataCoverage: {
          generatedAt: new Date().toISOString(),
          dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
          recordCount: 0,
          notes: ['No assigned classes or linked students were found for this account.'],
        },
        filtersApplied: filters,
        sources: ['marks (0 rows)'],
        reportLinks: [{ label: 'Exams & Results', path: '/exams' }],
      } satisfies AnalyticsMetadata,
    };
  }

  const conds = [eq(marks.schoolId, auth.schoolId)];
  if (filters.academicYearId) conds.push(eq(exams.academicYearId, filters.academicYearId));
  if (filters.classId) conds.push(eq(examSubjects.classId, filters.classId));
  if (filters.startDate) conds.push(gte(examSubjects.examDate, filters.startDate));
  if (filters.endDate) conds.push(lte(examSubjects.examDate, filters.endDate));
  if (allowedStudentIds !== null) conds.push(inArray(marks.studentId, allowedStudentIds));

  // If teacher, also scope to assigned subjects
  let teacherSubjectIds: number[] | null = null;
  if (role === 'teacher' && auth.profile.staffId) {
    const assigns = await db
      .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId })
      .from(teacherAssignments)
      .where(
        and(
          eq(teacherAssignments.schoolId, auth.schoolId),
          eq(teacherAssignments.staffId, auth.profile.staffId),
        ),
      );
    teacherSubjectIds = Array.from(new Set(assigns.map((a) => a.subjectId)));
  }

  // Parents & students only see published or locked exams
  if (role === 'student' || role === 'parent') {
    conds.push(inArray(exams.status, ['published', 'locked']));
  }

  const markRows = await db
    .select({
      studentId: marks.studentId,
      admissionNo: students.admissionNo,
      firstName: students.firstName,
      lastName: students.lastName,
      classId: examSubjects.classId,
      className: classes.name,
      sectionId: enrollments.sectionId,
      sectionName: sections.name,
      academicYearId: exams.academicYearId,
      academicYearName: academicYears.name,
      examId: exams.id,
      examName: exams.name,
      examDate: examSubjects.examDate,
      subjectId: examSubjects.subjectId,
      subjectName: subjects.name,
      theoryMarks: marks.theoryMarks,
      practicalMarks: marks.practicalMarks,
      maxTheoryMarks: examSubjects.maxTheoryMarks,
      maxPracticalMarks: examSubjects.maxPracticalMarks,
      isAbsent: marks.isAbsent,
      passPercent: exams.passPercent,
    })
    .from(marks)
    .innerJoin(examSubjects, eq(marks.examSubjectId, examSubjects.id))
    .innerJoin(exams, eq(examSubjects.examId, exams.id))
    .innerJoin(academicYears, eq(exams.academicYearId, academicYears.id))
    .innerJoin(students, eq(marks.studentId, students.id))
    .innerJoin(classes, eq(examSubjects.classId, classes.id))
    .innerJoin(subjects, eq(examSubjects.subjectId, subjects.id))
    .leftJoin(
      enrollments,
      and(eq(enrollments.studentId, marks.studentId), eq(enrollments.academicYearId, exams.academicYearId)),
    )
    .leftJoin(sections, eq(enrollments.sectionId, sections.id))
    .where(and(...conds));

  let normalized: RawMarkRow[] = markRows.map((m) => ({
    studentId: m.studentId,
    admissionNo: m.admissionNo,
    studentName: `${m.firstName} ${m.lastName}`.trim(),
    classId: m.classId,
    className: m.className,
    sectionId: m.sectionId ?? 0,
    sectionName: m.sectionName ?? '—',
    academicYearId: m.academicYearId,
    academicYearName: m.academicYearName,
    examId: m.examId,
    examName: m.examName,
    examDate: m.examDate,
    subjectId: m.subjectId,
    subjectName: m.subjectName,
    obtained: (m.theoryMarks ?? 0) + (m.practicalMarks ?? 0),
    possible: m.maxTheoryMarks + m.maxPracticalMarks,
    isAbsent: m.isAbsent,
    passPercent: m.passPercent,
  }));

  if (allowedSectionIds !== null) {
    normalized = normalized.filter((r) => allowedSectionIds.includes(r.sectionId));
  }
  if (teacherSubjectIds !== null && teacherSubjectIds.length > 0) {
    normalized = normalized.filter((r) => teacherSubjectIds!.includes(r.subjectId));
  }
  if (filters.sectionId) {
    normalized = normalized.filter((r) => r.sectionId === filters.sectionId);
  }

  const summary = computeAcademicSummary(normalized);
  const examIds = new Set(normalized.map((r) => r.examId));
  const notes: string[] = [];
  if (normalized.length === 0) {
    notes.push('No marks recorded for the selected filters.');
  } else {
    notes.push(`Analyzed ${normalized.length} mark entry/entries across ${examIds.size} exam(s).`);
    if (examIds.size < 2) {
      notes.push('Trend comparison requires at least 2 distinct exams; declining-trend detection is currently limited.');
    }
  }
  if (role === 'teacher') notes.push('Scoped to your assigned section(s) and subject(s).');
  if (role === 'student' || role === 'parent') notes.push('Includes published exam results only.');

  return {
    ...summary,
    meta: {
      dataCoverage: {
        generatedAt: new Date().toISOString(),
        dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
        recordCount: normalized.length,
        notes,
      },
      filtersApplied: filters,
      sources: [`marks (${normalized.length} rows)`, `exams (${examIds.size} exam(s))`],
      reportLinks: [{ label: 'Exams & Results', path: '/exams' }],
    } satisfies AnalyticsMetadata,
  };
}

// ============================================================================
// C. ATTENDANCE ANALYTICS
// ============================================================================

export async function getAttendanceAnalytics(auth: AuthContext, filters: AnalyticsFilters = {}) {
  const role = auth.profile.activeRole;
  if (!canAccessIntelligenceDomain(role, 'attendance')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access attendance analytics.');
  }

  const allowedStudentIds = await getAllowedStudentIds(auth);
  const allowedSectionIds = role === 'teacher' ? await getAllowedSectionIds(auth) : null;

  const year = await resolveCurrentAcademicYear(auth.schoolId, filters.academicYearId);
  const secConds = [eq(sections.schoolId, auth.schoolId)];
  if (year) secConds.push(eq(classes.academicYearId, year.id));
  if (filters.classId) secConds.push(eq(sections.classId, filters.classId));
  if (filters.sectionId) secConds.push(eq(sections.id, filters.sectionId));

  const sectionRows = await db
    .select({
      sectionId: sections.id,
      classId: classes.id,
      className: classes.name,
      sectionName: sections.name,
    })
    .from(sections)
    .innerJoin(classes, eq(sections.classId, classes.id))
    .where(and(...secConds));

  let activeSections: ActiveSectionRef[] = sectionRows.map((s) => ({
    sectionId: s.sectionId,
    classId: s.classId,
    className: s.className,
    sectionName: s.sectionName,
    sectionLabel: `${s.className} - ${s.sectionName}`,
  }));

  if (allowedSectionIds !== null) {
    activeSections = activeSections.filter((s) => allowedSectionIds.includes(s.sectionId));
  }

  const canReadStudentAttendance = role !== 'hr_manager';
  let studentAttRows: RawAttendanceRow[] = [];

  if (
    canReadStudentAttendance &&
    !(allowedStudentIds !== null && allowedStudentIds.length === 0) &&
    !(allowedSectionIds !== null && allowedSectionIds.length === 0)
  ) {
    const conds = [eq(attendanceRecords.schoolId, auth.schoolId), eq(attendanceRecords.periodNo, 0)];
    if (filters.startDate) conds.push(gte(attendanceRecords.date, filters.startDate));
    if (filters.endDate) conds.push(lte(attendanceRecords.date, filters.endDate));
    if (filters.sectionId) conds.push(eq(attendanceRecords.sectionId, filters.sectionId));
    if (allowedStudentIds !== null) conds.push(inArray(attendanceRecords.studentId, allowedStudentIds));
    if (allowedSectionIds !== null) conds.push(inArray(attendanceRecords.sectionId, allowedSectionIds));

    const rows = await db
      .select({
        studentId: attendanceRecords.studentId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        sectionId: attendanceRecords.sectionId,
        sectionName: sections.name,
        classId: classes.id,
        className: classes.name,
        date: attendanceRecords.date,
        status: attendanceRecords.status,
      })
      .from(attendanceRecords)
      .innerJoin(students, eq(attendanceRecords.studentId, students.id))
      .innerJoin(sections, eq(attendanceRecords.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(and(...conds));

    studentAttRows = rows
      .filter((r) => (!filters.classId ? true : r.classId === filters.classId))
      .map((r) => ({
        studentId: r.studentId,
        admissionNo: r.admissionNo,
        studentName: `${r.firstName} ${r.lastName}`.trim(),
        sectionId: r.sectionId,
        sectionLabel: `${r.className} - ${r.sectionName}`,
        classId: r.classId,
        className: r.className,
        date: r.date,
        status: r.status,
      }));
  }

  const summary = computeAttendanceSummary(
    studentAttRows,
    role === 'student' || role === 'parent' || role === 'hr_manager' ? [] : activeSections,
  );

  // Staff attendance trend (Principal, HR, Super Admin only)
  const staffTrend: Array<{ date: string; present: number; late: number; absent: number; onLeave: number; ratePercent: number | null }> = [];
  if (role === 'principal' || role === 'hr_manager' || role === 'super_admin') {
    const stConds = [eq(staffAttendance.schoolId, auth.schoolId)];
    if (filters.startDate) stConds.push(gte(staffAttendance.date, filters.startDate));
    if (filters.endDate) stConds.push(lte(staffAttendance.date, filters.endDate));
    const stRows = await db.select().from(staffAttendance).where(and(...stConds));
    const map = new Map<string, { present: number; late: number; absent: number; onLeave: number }>();
    for (const sr of stRows) {
      const bucket = map.get(sr.date) ?? { present: 0, late: 0, absent: 0, onLeave: 0 };
      if (sr.status === 'present') bucket.present += 1;
      else if (sr.status === 'late') bucket.late += 1;
      else if (sr.status === 'absent') bucket.absent += 1;
      else if (sr.status === 'on_leave') bucket.onLeave += 1;
      map.set(sr.date, bucket);
    }
    for (const [date, b] of Array.from(map.entries()).sort(([a], [b2]) => a.localeCompare(b2))) {
      const total = b.present + b.late + b.absent + b.onLeave;
      staffTrend.push({
        date,
        ...b,
        ratePercent: safePercent(b.present + b.late, total),
      });
    }
  }

  const notes: string[] = [];
  if (studentAttRows.length === 0 && staffTrend.length === 0) {
    notes.push('No attendance records found for the selected range.');
  } else {
    notes.push(`Analyzed ${studentAttRows.length} student record(s) across ${summary.dates.length} day(s).`);
  }
  if (summary.missingSubmissions.length > 0) {
    notes.push(`${summary.missingSubmissions.length} active section(s) are missing daily attendance submissions.`);
  }

  return {
    ...summary,
    staffTrend,
    meta: {
      dataCoverage: {
        generatedAt: new Date().toISOString(),
        dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
        recordCount: studentAttRows.length,
        notes,
      },
      filtersApplied: filters,
      sources: [
        `attendance_records (${studentAttRows.length} rows)`,
        ...(staffTrend.length > 0 ? [`staff_attendance (${staffTrend.length} date(s))`] : []),
      ],
      reportLinks: [{ label: 'Attendance & Homework', path: '/attendance' }],
    } satisfies AnalyticsMetadata,
  };
}

// ============================================================================
// D. FINANCIAL & OPERATIONAL INTELLIGENCE
// ============================================================================

export async function getOperationalAnalytics(auth: AuthContext, filters: AnalyticsFilters = {}) {
  const role = auth.profile.activeRole;
  if (!canAccessIntelligenceDomain(role, 'operations')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access operational analytics.');
  }

  const isFinancialOnly = role === 'accountant';
  const feeData = await getFeeAnalytics(auth, filters);

  // Expenses grouped by month & category
  const expConds = [eq(expenses.schoolId, auth.schoolId)];
  if (filters.startDate) expConds.push(gte(expenses.expenseDate, filters.startDate));
  if (filters.endDate) expConds.push(lte(expenses.expenseDate, filters.endDate));
  const expRows = await db.select().from(expenses).where(and(...expConds));

  const totalExpensesCents = expRows.reduce((acc, e) => acc + e.amountCents, 0);
  const netCashFlowCents = feeData.totals.collectedCents - feeData.totals.refundedCents - totalExpensesCents;

  const expenseByCategoryMap = new Map<string, number>();
  const cashFlowMap = new Map<string, { period: string; incomeCents: number; expenseCents: number }>();

  for (const mp of feeData.monthlyPayments) {
    cashFlowMap.set(mp.period, { period: mp.period, incomeCents: mp.collectedCents, expenseCents: 0 });
  }
  for (const ex of expRows) {
    expenseByCategoryMap.set(ex.category, (expenseByCategoryMap.get(ex.category) ?? 0) + ex.amountCents);
    const period = ex.expenseDate.slice(0, 7) || 'unknown';
    const cur = cashFlowMap.get(period) ?? { period, incomeCents: 0, expenseCents: 0 };
    cur.expenseCents += ex.amountCents;
    cashFlowMap.set(period, cur);
  }

  const monthlyCashFlow = Array.from(cashFlowMap.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((m) => ({ ...m, netCents: m.incomeCents - m.expenseCents }));

  const expensesByCategory = Array.from(expenseByCategoryMap.entries())
    .map(([category, amountCents]) => ({ category, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);

  // Admissions, withdrawals & capacity (excluded for accountant-only financial slice)
  let admissionsSummary = {
    totalApplications: 0,
    submitted: 0,
    underReview: 0,
    approved: 0,
    enrolled: 0,
    rejected: 0,
    withdrawnStudents: 0,
    transferredStudents: 0,
  };
  let classCapacity: Array<{
    classId: number;
    className: string;
    enrolled: number;
    capacity: number;
    utilizationPercent: number | null;
  }> = [];
  let pendingTasks: Array<{ key: string; label: string; count: number; path: string }> = [];

  if (!isFinancialOnly) {
    const year = await resolveCurrentAcademicYear(auth.schoolId, filters.academicYearId);
    const [appRows, studentRows, clsRows, enrRows, leaveRows, subRows, loanRows, assetRows] =
      await Promise.all([
        db.select({ status: admissionApplications.status }).from(admissionApplications).where(eq(admissionApplications.schoolId, auth.schoolId)),
        db.select({ status: students.status }).from(students).where(eq(students.schoolId, auth.schoolId)),
        year
          ? db.select().from(classes).where(and(eq(classes.schoolId, auth.schoolId), eq(classes.academicYearId, year.id))).orderBy(classes.levelOrder)
          : db.select().from(classes).where(eq(classes.schoolId, auth.schoolId)).orderBy(classes.levelOrder),
        year
          ? db.select({ classId: enrollments.classId, status: enrollments.status }).from(enrollments).where(and(eq(enrollments.schoolId, auth.schoolId), eq(enrollments.academicYearId, year.id)))
          : db.select({ classId: enrollments.classId, status: enrollments.status }).from(enrollments).where(eq(enrollments.schoolId, auth.schoolId)),
        db.select({ status: leaveRequests.status }).from(leaveRequests).where(and(eq(leaveRequests.schoolId, auth.schoolId), eq(leaveRequests.status, 'pending'))),
        db.select({ status: submissions.status }).from(submissions).where(and(eq(submissions.schoolId, auth.schoolId), eq(submissions.status, 'submitted'))),
        db.select({ status: loans.status, dueDate: loans.dueDate }).from(loans).where(and(eq(loans.schoolId, auth.schoolId), inArray(loans.status, ['active', 'overdue']))),
        db.select({ quantity: assets.quantity, minThreshold: assets.minThreshold }).from(assets).where(eq(assets.schoolId, auth.schoolId)),
      ]);

    admissionsSummary = {
      totalApplications: appRows.length,
      submitted: appRows.filter((a) => a.status === 'submitted').length,
      underReview: appRows.filter((a) => a.status === 'under_review').length,
      approved: appRows.filter((a) => a.status === 'approved').length,
      enrolled: appRows.filter((a) => a.status === 'enrolled').length,
      rejected: appRows.filter((a) => a.status === 'rejected').length,
      withdrawnStudents: studentRows.filter((s) => s.status === 'withdrawn').length,
      transferredStudents: studentRows.filter((s) => s.status === 'transferred').length,
    };

    const enrolledByClass = new Map<number, number>();
    for (const e of enrRows) {
      if (e.status === 'enrolled' || e.status === 'promoted') {
        enrolledByClass.set(e.classId, (enrolledByClass.get(e.classId) ?? 0) + 1);
      }
    }

    classCapacity = clsRows.map((c) => {
      const enrolled = enrolledByClass.get(c.id) ?? 0;
      return {
        classId: c.id,
        className: c.name,
        enrolled,
        capacity: c.capacity,
        utilizationPercent: safePercent(enrolled, c.capacity),
      };
    });

    const today = new Date().toISOString().slice(0, 10);
    const overdueLoansCount = loanRows.filter((l) => l.status === 'overdue' || l.dueDate < today).length;
    const lowStockCount = assetRows.filter((a) => a.quantity <= a.minThreshold).length;

    pendingTasks = [
      {
        key: 'admissions',
        label: 'Admissions awaiting review',
        count: admissionsSummary.submitted + admissionsSummary.underReview,
        path: '/admissions',
      },
      { key: 'leave', label: 'Staff leave requests pending', count: leaveRows.length, path: '/hr' },
      { key: 'submissions', label: 'Homework submissions ungraded', count: subRows.length, path: '/attendance' },
      { key: 'overdue_loans', label: 'Overdue library loans', count: overdueLoansCount, path: '/library' },
      { key: 'low_stock', label: 'Inventory items at/below min stock', count: lowStockCount, path: '/inventory' },
      { key: 'overdue_fees', label: 'Overdue student fee invoices', count: feeData.overdueInvoices.length, path: '/finance' },
    ];
  } else {
    pendingTasks = [
      { key: 'overdue_fees', label: 'Overdue student fee invoices', count: feeData.overdueInvoices.length, path: '/finance' },
    ];
  }

  return {
    financials: {
      invoicedCents: feeData.totals.invoicedCents,
      collectedCents: feeData.totals.collectedCents,
      refundedCents: feeData.totals.refundedCents,
      outstandingCents: feeData.totals.outstandingCents,
      overdueCents: feeData.totals.overdueCents,
      totalExpensesCents,
      netCashFlowCents,
      monthlyCashFlow,
      expensesByCategory,
      targets: feeData.targets,
      forecast: feeData.forecast,
    },
    admissionsSummary: isFinancialOnly ? null : admissionsSummary,
    classCapacity: isFinancialOnly ? [] : classCapacity,
    pendingTasks,
    meta: {
      dataCoverage: {
        generatedAt: new Date().toISOString(),
        dateRange: { startDate: filters.startDate ?? null, endDate: filters.endDate ?? null },
        recordCount: feeData.meta.dataCoverage.recordCount + expRows.length,
        notes: [
          `Combined ${feeData.meta.dataCoverage.recordCount} invoice(s) and ${expRows.length} expense record(s).`,
          ...(feeData.forecast.available
            ? []
            : [feeData.forecast.reason ?? 'Forecast unavailable due to limited historical data.']),
        ],
      },
      filtersApplied: filters,
      sources: [
        ...feeData.meta.sources,
        `expenses (${expRows.length} rows)`,
        ...(!isFinancialOnly ? ['admission_applications', 'students', 'classes', 'leave_requests', 'loans', 'assets'] : []),
      ],
      reportLinks: [
        { label: 'Fees & Finance', path: '/finance' },
        ...(!isFinancialOnly
          ? [
              { label: 'Admissions', path: '/admissions' },
              { label: 'Library', path: '/library' },
            ]
          : []),
      ],
    } satisfies AnalyticsMetadata,
  };
}

// ============================================================================
// E. LIBRARY & ADMISSIONS SUMMARY (FOR READ-ONLY AI TOOLS)
// ============================================================================

export async function getLibrarySummary(auth: AuthContext) {
  if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'library')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access library analytics.');
  }
  const [bookRows, copyRows, loanRows, fineRows] = await Promise.all([
    db.select({ id: books.id }).from(books).where(eq(books.schoolId, auth.schoolId)),
    db.select({ status: bookCopies.status }).from(bookCopies).where(eq(bookCopies.schoolId, auth.schoolId)),
    db.select({ status: loans.status, dueDate: loans.dueDate }).from(loans).where(eq(loans.schoolId, auth.schoolId)),
    db.select({ status: fines.status, amountCents: fines.amountCents }).from(fines).where(eq(fines.schoolId, auth.schoolId)),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const overdueCount = loanRows.filter((l) => l.status === 'overdue' || (l.status === 'active' && l.dueDate < today)).length;
  const unpaidFinesCents = fineRows.filter((f) => f.status === 'unpaid').reduce((a, b) => a + b.amountCents, 0);

  return {
    totalTitles: bookRows.length,
    totalCopies: copyRows.length,
    availableCopies: copyRows.filter((c) => c.status === 'available').length,
    loanedCopies: copyRows.filter((c) => c.status === 'loaned').length,
    activeLoans: loanRows.filter((l) => l.status === 'active').length,
    overdueLoans: overdueCount,
    unpaidFinesCents,
  };
}

export async function getAdmissionsSummary(auth: AuthContext) {
  if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'admissions')) {
    throw new IntelligenceForbiddenError('Your role is not authorized to access admissions analytics.');
  }
  const [appRows, studentRows] = await Promise.all([
    db.select({ status: admissionApplications.status }).from(admissionApplications).where(eq(admissionApplications.schoolId, auth.schoolId)),
    db.select({ status: students.status }).from(students).where(eq(students.schoolId, auth.schoolId)),
  ]);
  return {
    totalApplications: appRows.length,
    submitted: appRows.filter((a) => a.status === 'submitted').length,
    underReview: appRows.filter((a) => a.status === 'under_review').length,
    approved: appRows.filter((a) => a.status === 'approved').length,
    enrolled: appRows.filter((a) => a.status === 'enrolled').length,
    rejected: appRows.filter((a) => a.status === 'rejected').length,
    activeStudents: studentRows.filter((s) => s.status === 'active').length,
    withdrawnStudents: studentRows.filter((s) => s.status === 'withdrawn').length,
  };
}
