import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { ROLE_LABELS, formatMoney } from '../shared/types.ts';

interface DashboardData {
  role: string;
  currencyCode: string;
  metrics: {
    activeStudents: number;
    activeStaff: number;
    attendanceRate: number;
    pendingAdmissions: number;
    pendingLeaves: number;
    booksCount: number;
    overdueLoans: number;
    transportRoutes: number;
    examsCount: number;
    schoolsCount: number;
    teacherClasses: number;
    pendingGrading: number;
    scopedResultsCount: number;
  };
  financeSummary: {
    billedCents: number;
    collectedCents: number;
    outstandingCents: number;
    expensesCents: number;
    paymentsCount: number;
  } | null;
  scopedInvoices: Array<{
    id: number;
    invoiceNo: string;
    title: string;
    balanceCents: number;
    status: string;
  }>;
  teacherPortal: {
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
  } | null;
  familyPortal: {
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
  } | null;
  principalOps: {
    totalSections: number;
    sectionsMarkedToday: number;
    unmarkedSectionsToday: number;
    overdueInvoicesCount: number;
    overdueCents: number;
  } | null;
  accountantOps: {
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
  } | null;
  attendanceTrend: Array<{ date: string; present: number; absent: number; late: number }>;
  recentNotices: Array<{ id: number; title: string; priority: string; targetRole: string; publishedAt: string }>;
  upcomingEvents: Array<{ id: number; title: string; eventType: string; eventDate: string; location: string | null }>;
}

function MetricCard({ label, value, helper }: { label: string; value: string | number; helper: string }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{helper}</p>
    </div>
  );
}

export function DashboardPage() {
  const { apiFetch, profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, profile?.activeRole, profile?.schoolId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
        {error ?? 'Dashboard data unavailable.'}
      </div>
    );
  }

  const m = data.metrics;
  const cur = data.currencyCode;
  const fin = data.financeSummary;

  const cards = (() => {
    switch (profile?.activeRole) {
      case 'teacher':
        return [
          { label: 'Scheduled Periods', value: m.teacherClasses, helper: 'Assigned weekly classes' },
          { label: 'Pending Grading', value: m.pendingGrading, helper: 'Student submissions awaiting review' },
          { label: 'School Attendance', value: `${m.attendanceRate}%`, helper: 'Present & late rate' },
          { label: 'Active Exams', value: m.examsCount, helper: 'Scheduled assessments' },
        ];
      case 'parent':
      case 'student': {
        const due = data.scopedInvoices.reduce((s, i) => s + i.balanceCents, 0);
        return [
          { label: 'Attendance Rate', value: `${m.attendanceRate}%`, helper: 'Linked student attendance' },
          { label: 'Published Results', value: m.scopedResultsCount, helper: 'Locked report cards available' },
          { label: 'Outstanding Dues', value: formatMoney(due, cur), helper: `${data.scopedInvoices.length} invoice(s)` },
          { label: 'Upcoming Events', value: data.upcomingEvents.length, helper: 'School calendar' },
        ];
      }
      case 'accountant':
        return [
          { label: 'Total Billed', value: formatMoney(fin?.billedCents ?? 0, cur), helper: `${data.accountantOps?.collectionRate ?? 0}% collection rate` },
          { label: 'Collected Revenue', value: formatMoney(fin?.collectedCents ?? 0, cur), helper: `${fin?.paymentsCount ?? 0} receipts recorded` },
          { label: 'Overdue Fees', value: formatMoney(data.accountantOps?.overdueCents ?? 0, cur), helper: `${data.accountantOps?.overdueInvoicesCount ?? 0} overdue invoice(s)` },
          { label: 'Operating Expenses', value: formatMoney(fin?.expensesCents ?? 0, cur), helper: `${formatMoney(fin?.outstandingCents ?? 0, cur)} total outstanding` },
        ];
      case 'librarian':
        return [
          { label: 'Catalog Titles', value: m.booksCount, helper: 'Registered ISBN titles' },
          { label: 'Overdue Loans', value: m.overdueLoans, helper: 'Require follow-up' },
          { label: 'Active Students', value: m.activeStudents, helper: 'Eligible borrowers' },
          { label: 'Active Staff', value: m.activeStaff, helper: 'Faculty borrowers' },
        ];
      case 'transport_manager':
        return [
          { label: 'Active Routes', value: m.transportRoutes, helper: 'Configured bus corridors' },
          { label: 'Active Students', value: m.activeStudents, helper: 'Enrolled this year' },
          { label: 'Upcoming Events', value: data.upcomingEvents.length, helper: 'Schedule coordination' },
          { label: 'Active Staff', value: m.activeStaff, helper: 'Campus staff count' },
        ];
      case 'admission_officer':
        return [
          { label: 'Pending Applications', value: m.pendingAdmissions, helper: 'Submitted & under review' },
          { label: 'Active Students', value: m.activeStudents, helper: 'Currently enrolled' },
          { label: 'Upcoming Events', value: data.upcomingEvents.length, helper: 'Open houses & PTM' },
          { label: 'Attendance Rate', value: `${m.attendanceRate}%`, helper: 'Campus average' },
        ];
      case 'hr_manager':
        return [
          { label: 'Active Staff', value: m.activeStaff, helper: 'Faculty & operations' },
          { label: 'Pending Leave Requests', value: m.pendingLeaves, helper: 'Awaiting approval' },
          { label: 'Active Students', value: m.activeStudents, helper: 'Enrolled student body' },
          { label: 'Upcoming Events', value: data.upcomingEvents.length, helper: 'School calendar' },
        ];
      default:
        return [
          { label: 'Active Students', value: m.activeStudents, helper: `${m.pendingAdmissions} admissions pending` },
          { label: 'Attendance Rate', value: `${m.attendanceRate}%`, helper: 'Recorded school sessions' },
          { label: 'Fee Collected', value: formatMoney(fin?.collectedCents ?? 0, cur), helper: `${formatMoney(fin?.outstandingCents ?? 0, cur)} outstanding` },
          { label: 'Active Staff', value: m.activeStaff, helper: `${m.pendingLeaves} leave request(s) pending` },
        ];
    }
  })();

  const financeChartData = fin
    ? [
        { name: 'Billed', amount: fin.billedCents / 100 },
        { name: 'Collected', amount: fin.collectedCents / 100 },
        { name: 'Outstanding', amount: fin.outstandingCents / 100 },
        { name: 'Expenses', amount: fin.expensesCents / 100 },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {profile ? ROLE_LABELS[profile.activeRole] : 'Workspace'} · Live School Snapshot
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome back, {profile?.fullName}
          </h2>
        </div>
        {profile?.activeRole === 'principal' || profile?.activeRole === 'super_admin' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/students"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Import Students
            </Link>
            <Link
              to="/admissions"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Review Admissions
            </Link>
            <Link
              to="/exams"
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              Exams &amp; Results
            </Link>
          </div>
        ) : profile?.activeRole === 'accountant' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/intelligence"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Fee Analytics
            </Link>
            <Link
              to="/finance"
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              Billing &amp; Receipts
            </Link>
          </div>
        ) : profile?.activeRole === 'teacher' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/exams"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Enter Marks
            </Link>
            <Link
              to="/attendance"
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              Mark Attendance
            </Link>
          </div>
        ) : profile?.activeRole === 'student' || profile?.activeRole === 'parent' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/attendance"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Homework &amp; Attendance
            </Link>
            <Link
              to="/exams"
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              Report Cards
            </Link>
          </div>
        ) : null}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <MetricCard key={c.label} label={c.label} value={c.value} helper={c.helper} />
        ))}
      </div>

      {/* Role-Specific Actionable Portal Panels */}
      {data.teacherPortal && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">My Assigned Classes</h3>
              <Link to="/attendance" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Register</Link>
            </div>
            {data.teacherPortal.assignedSections.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No sections assigned yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.teacherPortal.assignedSections.map((s, idx) => (
                  <div key={`${s.sectionId}-${idx}`} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{s.className} · Sec {s.sectionName}</p>
                      <p className="text-slate-500">{s.subjectName}</p>
                    </div>
                    <span className={`font-medium whitespace-nowrap ${s.markedToday ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {s.markedToday ? 'Marked' : 'Due today'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Today&apos;s Teaching Schedule</h3>
              <Link to="/timetable" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Timetable</Link>
            </div>
            {data.teacherPortal.todaySchedule.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No scheduled periods today.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.teacherPortal.todaySchedule.map((p, idx) => (
                  <div key={idx} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">P{p.periodNo} · {p.subjectName}</p>
                      <p className="text-slate-500">{p.className} · Sec {p.sectionName}</p>
                    </div>
                    <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">{p.startTime}–{p.endTime}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Submissions to Grade</h3>
              <Link to="/attendance" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Grade all</Link>
            </div>
            {data.teacherPortal.pendingSubmissions.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">All caught up on grading.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.teacherPortal.pendingSubmissions.map((sub) => (
                  <div key={sub.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{sub.studentName}</span>
                      <span className="font-mono text-slate-500 whitespace-nowrap">Due {sub.dueDate}</span>
                    </div>
                    <p className="text-slate-500 truncate mt-0.5">{sub.assignmentTitle} · {sub.className} {sub.sectionName}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {data.familyPortal && (
        <div className="space-y-6">
          {data.familyPortal.children.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.familyPortal.children.map((ch) => (
                <div key={ch.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ch.fullName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{ch.className} · Sec {ch.sectionName}</p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">{ch.admissionNo}</span>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span>Attendance: <strong className="tabular-nums">{ch.attendanceRate}%</strong></span>
                    <span>Due: <strong className="tabular-nums">{formatMoney(ch.outstandingCents, cur)}</strong></span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Homework &amp; Deadlines</h3>
                <Link to="/attendance" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Open</Link>
              </div>
              {data.familyPortal.upcomingHomework.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No homework assigned for linked sections.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.familyPortal.upcomingHomework.map((hw) => (
                    <div key={hw.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{hw.title}</p>
                        <p className="text-slate-500">{hw.subjectName} · Due {hw.dueDate}</p>
                      </div>
                      <span className={`font-medium capitalize whitespace-nowrap ${hw.status === 'graded' ? 'text-emerald-700 dark:text-emerald-400' : hw.status === 'submitted' ? 'text-blue-600 dark:text-blue-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {hw.marksAwarded != null ? `${hw.marksAwarded}/${hw.maxMarks}` : hw.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Latest Published Results</h3>
                <Link to="/exams" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Report cards</Link>
              </div>
              {data.familyPortal.latestResults.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No published exam results yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.familyPortal.latestResults.map((res) => (
                    <div key={res.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{res.examName}</p>
                        <p className="text-slate-500">{res.studentName}{res.rankInClass != null ? ` · Rank #${res.rankInClass}` : ''}</p>
                      </div>
                      <span className={`font-mono tabular-nums font-semibold whitespace-nowrap ${res.isPass ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {(res.percentage / 100).toFixed(1)}% ({res.gradeLabel})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {(data.principalOps || data.accountantOps) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {data.principalOps && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Today&apos;s Operations Watch</h3>
                <Link to="/intelligence" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Intelligence</Link>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                  <p className="text-slate-500">Attendance Submitted</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {data.principalOps.sectionsMarkedToday} / {data.principalOps.totalSections}
                  </p>
                  <p className="text-slate-500 mt-0.5">{data.principalOps.unmarkedSectionsToday} section(s) remaining</p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                  <p className="text-slate-500">Overdue Invoices</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(data.principalOps.overdueCents, cur)}
                  </p>
                  <p className="text-slate-500 mt-0.5">{data.principalOps.overdueInvoicesCount} invoice(s) past due</p>
                </div>
              </div>
            </section>
          )}

          {data.accountantOps && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Fee Receipts</h3>
                <Link to="/finance" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Manage billing</Link>
              </div>
              {data.accountantOps.recentPayments.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No fee payments recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.accountantOps.recentPayments.map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{p.studentName}</p>
                        <p className="text-slate-500 font-mono">{p.receiptNo} · {p.paidDate}</p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatMoney(p.amountCents, cur)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Daily Attendance Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recent marked sessions from PostgreSQL records
              </p>
            </div>
          </div>
          {data.attendanceTrend.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">No attendance marked yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.attendanceTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Bar dataKey="present" name="Present" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="late" name="Late" fill="#d97706" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {fin ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Financial Summary ({cur})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Computed from minor-unit invoice and payment ledgers
              </p>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={financeChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val) => formatMoney(Number(val) * 100, cur)} />
                  <Bar dataKey="amount" name="Amount" fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Linked Fee Invoices
            </h3>
            {data.scopedInvoices.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                No invoices linked to this account.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.scopedInvoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between py-3 gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {inv.title}
                      </p>
                      <p className="text-xs text-slate-500 font-mono">{inv.invoiceNo}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold tabular-nums">
                        {formatMoney(inv.balanceCents, cur)}
                      </p>
                      <p className="text-xs text-slate-500 capitalize">{inv.status}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Notices & Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Notices</h3>
            <Link to="/communication" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentNotices.map((n) => (
              <div key={n.id} className="py-3">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{n.title}</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Audience: {n.targetRole} · Priority: {n.priority}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Upcoming Events</h3>
            <Link to="/communication" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">
              Calendar
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.upcomingEvents.map((ev) => (
              <div key={ev.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{ev.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {ev.location ?? 'Campus'} · {ev.eventType.toUpperCase()}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {ev.eventDate}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
