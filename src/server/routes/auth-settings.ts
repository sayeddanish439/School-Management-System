import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  admissionApplications,
  announcements,
  assignments,
  attendanceRecords,
  auditLogs,
  books,
  campuses,
  classes,
  enrollments,
  events,
  exams,
  expenses,
  invoices,
  leaveRequests,
  loans,
  notifications,
  payments,
  permissions,
  publishedResults,
  rolePermissions,
  roles,
  schools,
  sections,
  staff,
  students,
  subjects,
  submissions,
  teacherAssignments,
  timetableEntries,
  transportRoutes,
  users,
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

export const authSettingsRouter = Router();

authSettingsRouter.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({
    user: req.auth!.profile,
    isRealSuperAdmin: req.auth!.isRealSuperAdmin,
  });
});

authSettingsRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const role = auth.profile.activeRole;

    const [activeStudentsRes] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(students)
      .where(and(eq(students.schoolId, schoolId), eq(students.status, 'active')));

    const [staffCountRes] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(staff)
      .where(and(eq(staff.schoolId, schoolId), eq(staff.status, 'active')));

    const [invoiceAgg] = await db
      .select({
        billed: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::int`,
        collected: sql<number>`coalesce(sum(${invoices.paidCents}), 0)::int`,
        outstanding: sql<number>`coalesce(sum(${invoices.balanceCents}), 0)::int`,
      })
      .from(invoices)
      .where(eq(invoices.schoolId, schoolId));

    const [expenseAgg] = await db
      .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::int` })
      .from(expenses)
      .where(eq(expenses.schoolId, schoolId));

    const [attendanceAgg] = await db
      .select({
        total: sql<number>`count(*)::int`,
        present: sql<number>`sum(case when ${attendanceRecords.status} in ('present', 'late') then 1 else 0 end)::int`,
      })
      .from(attendanceRecords)
      .where(eq(attendanceRecords.schoolId, schoolId));

    const attendanceTrend = await db
      .select({
        date: attendanceRecords.date,
        present: sql<number>`sum(case when ${attendanceRecords.status} = 'present' then 1 else 0 end)::int`,
        absent: sql<number>`sum(case when ${attendanceRecords.status} = 'absent' then 1 else 0 end)::int`,
        late: sql<number>`sum(case when ${attendanceRecords.status} = 'late' then 1 else 0 end)::int`,
      })
      .from(attendanceRecords)
      .where(eq(attendanceRecords.schoolId, schoolId))
      .groupBy(attendanceRecords.date)
      .orderBy(attendanceRecords.date)
      .limit(10);

    const recentNotices = await db
      .select({
        id: announcements.id,
        title: announcements.title,
        priority: announcements.priority,
        targetRole: announcements.targetRole,
        publishedAt: announcements.publishedAt,
      })
      .from(announcements)
      .where(eq(announcements.schoolId, schoolId))
      .orderBy(desc(announcements.publishedAt))
      .limit(5);

    const upcomingEvents = await db
      .select()
      .from(events)
      .where(eq(events.schoolId, schoolId))
      .orderBy(events.eventDate)
      .limit(5);

    const [pendingAdmissions] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(admissionApplications)
      .where(and(eq(admissionApplications.schoolId, schoolId), inArray(admissionApplications.status, ['submitted', 'under_review'])));

    const [pendingLeaves] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leaveRequests)
      .where(and(eq(leaveRequests.schoolId, schoolId), eq(leaveRequests.status, 'pending')));

    const [bookCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(books)
      .where(eq(books.schoolId, schoolId));

    const [overdueLoans] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(loans)
      .where(and(eq(loans.schoolId, schoolId), eq(loans.status, 'overdue')));

    const [routeCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(transportRoutes)
      .where(eq(transportRoutes.schoolId, schoolId));

    const [examCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(exams)
      .where(eq(exams.schoolId, schoolId));

    const [paymentCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(payments)
      .where(eq(payments.schoolId, schoolId));

    const [schoolCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schools);

    const today = new Date().toISOString().slice(0, 10);
    const jsDay = new Date().getDay(); // 0=Sun..6=Sat
    const todayDow = jsDay === 0 ? 1 : jsDay > 6 ? 1 : jsDay;

    // Role-scoped personalized insights
    let teacherClasses = 0;
    let pendingGrading = 0;
    let scopedInvoices: Array<{ id: number; invoiceNo: string; title: string; balanceCents: number; status: string }> = [];
    let scopedResultsCount = 0;
    let scopedAttendanceRate =
      attendanceAgg && attendanceAgg.total > 0
        ? Math.round((attendanceAgg.present / attendanceAgg.total) * 100)
        : 0;
    let scopedAttendanceTrend = attendanceTrend;

    let teacherPortal: {
      assignedSections: Array<{
        sectionId: number;
        className: string;
        sectionName: string;
        subjectName: string;
        markedToday: boolean;
      }>;
      pendingSubmissions: Array<{
        id: number;
        studentName: string;
        assignmentTitle: string;
        className: string;
        sectionName: string;
        dueDate: string;
      }>;
      todaySchedule: Array<{
        periodNo: number;
        startTime: string;
        endTime: string;
        className: string;
        sectionName: string;
        subjectName: string;
      }>;
    } | null = null;

    let familyPortal: {
      children: Array<{
        id: number;
        fullName: string;
        admissionNo: string;
        className: string;
        sectionName: string;
        attendanceRate: number;
        outstandingCents: number;
      }>;
      upcomingHomework: Array<{
        id: number;
        title: string;
        subjectName: string;
        className: string;
        sectionName: string;
        dueDate: string;
        maxMarks: number;
        status: string;
        marksAwarded: number | null;
      }>;
      latestResults: Array<{
        id: number;
        examName: string;
        studentName: string;
        percentage: number;
        gradeLabel: string;
        rankInClass: number | null;
        isPass: boolean;
      }>;
    } | null = null;

    let principalOps: {
      totalSections: number;
      sectionsMarkedToday: number;
      unmarkedSectionsToday: number;
      overdueInvoicesCount: number;
      overdueCents: number;
    } | null = null;

    let accountantOps: {
      overdueInvoicesCount: number;
      overdueCents: number;
      collectionRate: number;
      recentPayments: Array<{
        id: number;
        receiptNo: string;
        studentName: string;
        amountCents: number;
        method: string;
        paidDate: string;
      }>;
    } | null = null;

    if (role === 'teacher' && auth.profile.staffId) {
      const sectionIds = (await getAllowedSectionIds(auth)) ?? [];
      const [slots, assignedRows] = await Promise.all([
        db
          .select({
            id: timetableEntries.id,
            dayOfWeek: timetableEntries.dayOfWeek,
            periodNo: timetableEntries.periodNo,
            startTime: timetableEntries.startTime,
            endTime: timetableEntries.endTime,
            className: classes.name,
            sectionName: sections.name,
            subjectName: subjects.name,
          })
          .from(timetableEntries)
          .innerJoin(sections, eq(timetableEntries.sectionId, sections.id))
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(subjects, eq(timetableEntries.subjectId, subjects.id))
          .where(and(eq(timetableEntries.schoolId, schoolId), eq(timetableEntries.staffId, auth.profile.staffId)))
          .orderBy(timetableEntries.periodNo),
        db
          .select({
            sectionId: teacherAssignments.sectionId,
            className: classes.name,
            sectionName: sections.name,
            subjectName: subjects.name,
          })
          .from(teacherAssignments)
          .innerJoin(sections, eq(teacherAssignments.sectionId, sections.id))
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id))
          .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.staffId, auth.profile.staffId))),
      ]);
      teacherClasses = slots.length;

      let markedTodaySet = new Set<number>();
      let pendingSubsList: Array<{
        id: number;
        studentName: string;
        assignmentTitle: string;
        className: string;
        sectionName: string;
        dueDate: string;
      }> = [];

      if (sectionIds.length > 0) {
        const [todayMarks, subs, tAttAgg, tTrend] = await Promise.all([
          db
            .select({ sectionId: attendanceRecords.sectionId })
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.schoolId, schoolId),
                eq(attendanceRecords.date, today),
                inArray(attendanceRecords.sectionId, sectionIds),
              ),
            ),
          db
            .select({
              id: submissions.id,
              firstName: students.firstName,
              lastName: students.lastName,
              assignmentTitle: assignments.title,
              className: classes.name,
              sectionName: sections.name,
              dueDate: assignments.dueDate,
            })
            .from(submissions)
            .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
            .innerJoin(students, eq(submissions.studentId, students.id))
            .innerJoin(sections, eq(assignments.sectionId, sections.id))
            .innerJoin(classes, eq(sections.classId, classes.id))
            .where(
              and(
                eq(submissions.schoolId, schoolId),
                eq(submissions.status, 'submitted'),
                inArray(assignments.sectionId, sectionIds),
              ),
            )
            .orderBy(assignments.dueDate),
          db
            .select({
              total: sql<number>`count(*)::int`,
              present: sql<number>`sum(case when ${attendanceRecords.status} in ('present', 'late') then 1 else 0 end)::int`,
            })
            .from(attendanceRecords)
            .where(and(eq(attendanceRecords.schoolId, schoolId), inArray(attendanceRecords.sectionId, sectionIds))),
          db
            .select({
              date: attendanceRecords.date,
              present: sql<number>`sum(case when ${attendanceRecords.status} = 'present' then 1 else 0 end)::int`,
              absent: sql<number>`sum(case when ${attendanceRecords.status} = 'absent' then 1 else 0 end)::int`,
              late: sql<number>`sum(case when ${attendanceRecords.status} = 'late' then 1 else 0 end)::int`,
            })
            .from(attendanceRecords)
            .where(and(eq(attendanceRecords.schoolId, schoolId), inArray(attendanceRecords.sectionId, sectionIds)))
            .groupBy(attendanceRecords.date)
            .orderBy(attendanceRecords.date)
            .limit(10),
        ]);
        markedTodaySet = new Set(todayMarks.map((r) => r.sectionId));
        pendingGrading = subs.length;
        pendingSubsList = subs.slice(0, 6).map((s) => ({
          id: s.id,
          studentName: `${s.firstName} ${s.lastName}`,
          assignmentTitle: s.assignmentTitle,
          className: s.className,
          sectionName: s.sectionName,
          dueDate: s.dueDate,
        }));
        const agg = tAttAgg[0];
        scopedAttendanceRate = agg && agg.total > 0 ? Math.round((agg.present / agg.total) * 100) : 0;
        scopedAttendanceTrend = tTrend;
      } else {
        scopedAttendanceRate = 0;
        scopedAttendanceTrend = [];
      }

      teacherPortal = {
        assignedSections: assignedRows.map((a) => ({
          ...a,
          markedToday: markedTodaySet.has(a.sectionId),
        })),
        pendingSubmissions: pendingSubsList,
        todaySchedule: slots
          .filter((s) => s.dayOfWeek === todayDow)
          .map((s) => ({
            periodNo: s.periodNo,
            startTime: s.startTime,
            endTime: s.endTime,
            className: s.className,
            sectionName: s.sectionName,
            subjectName: s.subjectName,
          })),
      };
    }

    if (role === 'student' || role === 'parent') {
      const allowedIds = (await getAllowedStudentIds(auth)) ?? [];
      if (allowedIds.length > 0) {
        const [invRows, resRows, attAll, childRows, enrRows, fTrend] = await Promise.all([
          db
            .select({
              id: invoices.id,
              studentId: invoices.studentId,
              invoiceNo: invoices.invoiceNo,
              title: invoices.title,
              balanceCents: invoices.balanceCents,
              status: invoices.status,
            })
            .from(invoices)
            .where(and(eq(invoices.schoolId, schoolId), inArray(invoices.studentId, allowedIds))),
          db
            .select({
              id: publishedResults.id,
              examName: exams.name,
              firstName: students.firstName,
              lastName: students.lastName,
              percentage: publishedResults.percentage,
              gradeLabel: publishedResults.gradeLabel,
              rankInClass: publishedResults.rankInClass,
              isPass: publishedResults.isPass,
            })
            .from(publishedResults)
            .innerJoin(exams, eq(publishedResults.examId, exams.id))
            .innerJoin(students, eq(publishedResults.studentId, students.id))
            .where(and(eq(publishedResults.schoolId, schoolId), inArray(publishedResults.studentId, allowedIds)))
            .orderBy(desc(publishedResults.publishedAt)),
          db
            .select({
              studentId: attendanceRecords.studentId,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords)
            .where(and(eq(attendanceRecords.schoolId, schoolId), inArray(attendanceRecords.studentId, allowedIds))),
          db
            .select({
              id: students.id,
              firstName: students.firstName,
              lastName: students.lastName,
              admissionNo: students.admissionNo,
            })
            .from(students)
            .where(and(eq(students.schoolId, schoolId), inArray(students.id, allowedIds))),
          db
            .select({
              studentId: enrollments.studentId,
              sectionId: enrollments.sectionId,
              className: classes.name,
              sectionName: sections.name,
            })
            .from(enrollments)
            .innerJoin(classes, eq(enrollments.classId, classes.id))
            .innerJoin(sections, eq(enrollments.sectionId, sections.id))
            .where(and(eq(enrollments.schoolId, schoolId), inArray(enrollments.studentId, allowedIds))),
          db
            .select({
              date: attendanceRecords.date,
              present: sql<number>`sum(case when ${attendanceRecords.status} = 'present' then 1 else 0 end)::int`,
              absent: sql<number>`sum(case when ${attendanceRecords.status} = 'absent' then 1 else 0 end)::int`,
              late: sql<number>`sum(case when ${attendanceRecords.status} = 'late' then 1 else 0 end)::int`,
            })
            .from(attendanceRecords)
            .where(and(eq(attendanceRecords.schoolId, schoolId), inArray(attendanceRecords.studentId, allowedIds)))
            .groupBy(attendanceRecords.date)
            .orderBy(attendanceRecords.date)
            .limit(10),
        ]);

        scopedInvoices = invRows.map((i) => ({
          id: i.id,
          invoiceNo: i.invoiceNo,
          title: i.title,
          balanceCents: i.balanceCents,
          status: i.status,
        }));
        scopedResultsCount = resRows.length;
        const presentTotal = attAll.filter((a) => a.status === 'present' || a.status === 'late').length;
        scopedAttendanceRate = attAll.length > 0 ? Math.round((presentTotal / attAll.length) * 100) : 0;
        scopedAttendanceTrend = fTrend;

        const enrolledSectionIds = Array.from(new Set(enrRows.map((e) => e.sectionId)));
        let upcomingHomework: Array<{
          id: number;
          title: string;
          subjectName: string;
          className: string;
          sectionName: string;
          dueDate: string;
          maxMarks: number;
          status: string;
          marksAwarded: number | null;
        }> = [];
        if (enrolledSectionIds.length > 0) {
          const hwRows = await db
            .select({
              id: assignments.id,
              title: assignments.title,
              subjectName: subjects.name,
              className: classes.name,
              sectionName: sections.name,
              dueDate: assignments.dueDate,
              maxMarks: assignments.maxMarks,
            })
            .from(assignments)
            .innerJoin(subjects, eq(assignments.subjectId, subjects.id))
            .innerJoin(sections, eq(assignments.sectionId, sections.id))
            .innerJoin(classes, eq(sections.classId, classes.id))
            .where(and(eq(assignments.schoolId, schoolId), inArray(assignments.sectionId, enrolledSectionIds)))
            .orderBy(desc(assignments.dueDate))
            .limit(6);

          const hwIds = hwRows.map((h) => h.id);
          const ownSubs =
            hwIds.length === 0
              ? []
              : await db
                  .select({
                    assignmentId: submissions.assignmentId,
                    status: submissions.status,
                    marksAwarded: submissions.marksAwarded,
                  })
                  .from(submissions)
                  .where(
                    and(
                      eq(submissions.schoolId, schoolId),
                      inArray(submissions.assignmentId, hwIds),
                      inArray(submissions.studentId, allowedIds),
                    ),
                  );
          const subMap = new Map(ownSubs.map((s) => [s.assignmentId, s]));
          upcomingHomework = hwRows.map((h) => {
            const sub = subMap.get(h.id);
            return {
              ...h,
              status: sub?.status ?? 'pending',
              marksAwarded: sub?.marksAwarded ?? null,
            };
          });
        }

        familyPortal = {
          children: childRows.map((c) => {
            const childEnr = enrRows.filter((e) => e.studentId === c.id);
            const latestEnr = childEnr[childEnr.length - 1];
            const childAtt = attAll.filter((a) => a.studentId === c.id);
            const childPresent = childAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
            const childDue = invRows
              .filter((i) => i.studentId === c.id)
              .reduce((sum, i) => sum + i.balanceCents, 0);
            return {
              id: c.id,
              fullName: `${c.firstName} ${c.lastName}`,
              admissionNo: c.admissionNo,
              className: latestEnr?.className ?? 'Unassigned',
              sectionName: latestEnr?.sectionName ?? '',
              attendanceRate: childAtt.length > 0 ? Math.round((childPresent / childAtt.length) * 100) : 0,
              outstandingCents: childDue,
            };
          }),
          upcomingHomework,
          latestResults: resRows.slice(0, 5).map((r) => ({
            id: r.id,
            examName: r.examName,
            studentName: `${r.firstName} ${r.lastName}`,
            percentage: r.percentage,
            gradeLabel: r.gradeLabel,
            rankInClass: r.rankInClass,
            isPass: r.isPass,
          })),
        };
      } else {
        scopedAttendanceRate = 0;
        scopedAttendanceTrend = [];
        familyPortal = { children: [], upcomingHomework: [], latestResults: [] };
      }
    }

    // Fee breakdown for chart (only shown to authorized roles)
    const canSeeFinance = auth.profile.permissions.includes('finance.read') && role !== 'student' && role !== 'parent';
    const financeSummary = canSeeFinance
      ? {
          billedCents: invoiceAgg?.billed ?? 0,
          collectedCents: invoiceAgg?.collected ?? 0,
          outstandingCents: invoiceAgg?.outstanding ?? 0,
          expensesCents: expenseAgg?.total ?? 0,
          paymentsCount: paymentCount?.count ?? 0,
        }
      : null;

    if (role === 'principal' || role === 'super_admin' || role === 'accountant') {
      const [overdueRow] = await db
        .select({
          count: sql<number>`count(*)::int`,
          total: sql<number>`coalesce(sum(${invoices.balanceCents}), 0)::int`,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.schoolId, schoolId),
            sql`${invoices.balanceCents} > 0`,
            sql`${invoices.dueDate} < ${today}`,
          ),
        );

      if (role === 'principal' || role === 'super_admin') {
        const [allSecRes, markedSecRes] = await Promise.all([
          db.select({ count: sql<number>`count(*)::int` }).from(sections).where(eq(sections.schoolId, schoolId)),
          db
            .select({ count: sql<number>`count(distinct ${attendanceRecords.sectionId})::int` })
            .from(attendanceRecords)
            .where(and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.date, today))),
        ]);
        const totalSections = allSecRes[0]?.count ?? 0;
        const sectionsMarkedToday = markedSecRes[0]?.count ?? 0;
        principalOps = {
          totalSections,
          sectionsMarkedToday,
          unmarkedSectionsToday: Math.max(0, totalSections - sectionsMarkedToday),
          overdueInvoicesCount: overdueRow?.count ?? 0,
          overdueCents: overdueRow?.total ?? 0,
        };
      }

      if (role === 'accountant' || role === 'principal' || role === 'super_admin') {
        const recentPayRows = await db
          .select({
            id: payments.id,
            receiptNo: payments.receiptNo,
            firstName: students.firstName,
            lastName: students.lastName,
            amountCents: payments.amountCents,
            method: payments.method,
            paidDate: payments.paidDate,
          })
          .from(payments)
          .innerJoin(students, eq(payments.studentId, students.id))
          .where(eq(payments.schoolId, schoolId))
          .orderBy(desc(payments.paidDate), desc(payments.id))
          .limit(5);
        const billed = invoiceAgg?.billed ?? 0;
        const collected = invoiceAgg?.collected ?? 0;
        accountantOps = {
          overdueInvoicesCount: overdueRow?.count ?? 0,
          overdueCents: overdueRow?.total ?? 0,
          collectionRate: billed > 0 ? Math.round((collected / billed) * 100) : 0,
          recentPayments: recentPayRows.map((p) => ({
            id: p.id,
            receiptNo: p.receiptNo,
            studentName: `${p.firstName} ${p.lastName}`,
            amountCents: p.amountCents,
            method: p.method,
            paidDate: p.paidDate,
          })),
        };
      }
    }

    res.json({
      role,
      currencyCode: auth.profile.currencyCode,
      metrics: {
        activeStudents: activeStudentsRes?.count ?? 0,
        activeStaff: staffCountRes?.count ?? 0,
        attendanceRate: scopedAttendanceRate,
        pendingAdmissions: pendingAdmissions?.count ?? 0,
        pendingLeaves: pendingLeaves?.count ?? 0,
        booksCount: bookCount?.count ?? 0,
        overdueLoans: overdueLoans?.count ?? 0,
        transportRoutes: routeCount?.count ?? 0,
        examsCount: examCount?.count ?? 0,
        schoolsCount: schoolCount?.count ?? 1,
        teacherClasses,
        pendingGrading,
        scopedResultsCount,
      },
      financeSummary,
      scopedInvoices,
      teacherPortal,
      familyPortal,
      principalOps,
      accountantOps,
      attendanceTrend: scopedAttendanceTrend,
      recentNotices,
      upcomingEvents,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to load dashboard summary.');
  }
});

authSettingsRouter.get('/schools', requireAuth, requirePermission('school.manage'), async (_req, res) => {
  try {
    const items = await db.select().from(schools).orderBy(schools.id);
    res.json({ items });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch schools.');
  }
});

authSettingsRouter.post('/schools', requireAuth, requirePermission('school.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    code: z.string().min(2).max(20),
    name: z.string().min(2).max(120),
    motto: z.string().max(200).optional(),
    email: z.string().email().optional().or(z.literal('')),
    phone: z.string().max(40).optional(),
    address: z.string().max(250).optional(),
    currencyCode: z.string().length(3).default('USD'),
    subscriptionPlan: z.enum(['standard', 'growth', 'enterprise']).default('standard'),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(schools)
      .values({ ...data, email: data.email || null })
      .returning();
    await recordAuditLog({
      schoolId: created.id,
      actorUserId: req.auth!.actorUserId,
      action: 'school.create',
      entityType: 'school',
      entityId: created.id,
      summary: `Created school ${created.name} (${created.code})`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'School code already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create school.');
  }
});

authSettingsRouter.get('/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const [school] = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
    const campusList = await db.select().from(campuses).where(eq(campuses.schoolId, schoolId)).orderBy(campuses.id);
    res.json({ school, campuses: campusList });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch school settings.');
  }
});

authSettingsRouter.put('/settings', requireAuth, requirePermission('settings.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    motto: z.string().max(200).optional(),
    email: z.string().email().optional().or(z.literal('')),
    phone: z.string().max(40).optional(),
    address: z.string().max(250).optional(),
    currencyCode: z.string().length(3),
    timezone: z.string().min(2).max(60),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [updated] = await db
      .update(schools)
      .set({ ...data, email: data.email || null, updatedAt: new Date() })
      .where(eq(schools.id, req.auth!.schoolId))
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'settings.update',
      entityType: 'school',
      entityId: req.auth!.schoolId,
      summary: `Updated school profile settings for ${updated.name}`,
    });
    res.json({ school: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update school settings.');
  }
});

authSettingsRouter.get('/roles', requireAuth, requirePermission('roles.manage', 'audit.read'), async (_req, res) => {
  try {
    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allPerms = await db.select().from(permissions).orderBy(permissions.module, permissions.key);
    const mappings = await db.select().from(rolePermissions);
    res.json({ roles: allRoles, permissions: allPerms, rolePermissions: mappings });
  } catch (error) {
    handleRouteError(res, error, 'Failed to load roles and permissions.');
  }
});

authSettingsRouter.put('/roles/:roleId/permissions', requireAuth, requirePermission('roles.manage'), async (req: AuthRequest, res) => {
  const roleId = parsePositiveInt(req.params['roleId']);
  if (!roleId) {
    res.status(400).json({ error: 'Invalid role ID.' });
    return;
  }
  const schema = z.object({
    permissionIds: z.array(z.number().int().positive()),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [targetRole] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }

    const uniqueIds = Array.from(new Set(data.permissionIds));
    if (uniqueIds.length > 0) {
      const validPerms = await db
        .select({ id: permissions.id, key: permissions.key })
        .from(permissions)
        .where(inArray(permissions.id, uniqueIds));
      if (validPerms.length !== uniqueIds.length) {
        res.status(400).json({ error: 'One or more selected permission IDs are invalid.' });
        return;
      }
      if (targetRole.key === 'super_admin' && !validPerms.some((p) => p.key === 'roles.manage')) {
        res.status(400).json({ error: 'Super Admin must retain the roles.manage permission to prevent lockout.' });
        return;
      }
    } else if (targetRole.key === 'super_admin') {
      res.status(400).json({ error: 'Cannot remove all permissions from Super Admin.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (uniqueIds.length > 0) {
        await tx.insert(rolePermissions).values(
          uniqueIds.map((pid) => ({ roleId, permissionId: pid })),
        );
      }
    });
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'role.permissions.update',
      entityType: 'role',
      entityId: roleId,
      summary: `Updated permission matrix for role ${targetRole.name} (${uniqueIds.length} permissions)`,
    });
    res.json({ ok: true, updatedCount: uniqueIds.length });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update role permissions.');
  }
});

authSettingsRouter.get('/audit-logs', requireAuth, requirePermission('audit.read'), async (req: AuthRequest, res) => {
  try {
    const entityType = String(req.query['entityType'] ?? '').trim();
    const actionFilter = String(req.query['action'] ?? '').trim();
    const rawLimit = Number(req.query['limit'] ?? 150);
    const limit = Number.isFinite(rawLimit) ? Math.min(300, Math.max(20, Math.floor(rawLimit))) : 150;

    const conditions = [eq(auditLogs.schoolId, req.auth!.schoolId)];
    if (entityType) conditions.push(eq(auditLogs.entityType, entityType));
    if (actionFilter) conditions.push(eq(auditLogs.action, actionFilter));

    const rows = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        summary: auditLogs.summary,
        createdAt: auditLogs.createdAt,
        actorName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    res.json({ items: rows });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch audit logs.');
  }
});

authSettingsRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.schoolId, req.auth!.schoolId), eq(notifications.userId, req.auth!.actorUserId)))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    res.json({ items: rows });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch notifications.');
  }
});

authSettingsRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.auth!.actorUserId)));
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to mark notification as read.');
  }
});
