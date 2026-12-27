import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Download, Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import {
  IntelligenceAssistantPanel,
  ReminderDraftsPanel,
  type AssistantMessage,
  type DraftItem,
} from '../components/IntelligenceAssistantPanel.tsx';
import { csvCell, formatMoney, type RoleKey } from '../shared/types.ts';

type TabKey = 'fees' | 'academics' | 'attendance' | 'operations' | 'assistant' | 'drafts';

interface StatusResponse {
  provider: {
    configuredProvider: 'ollama' | 'gemini';
    cloudEnabled: boolean;
    modelName: string;
    endpointValid: boolean;
    note: string;
  };
  allowedDomains: string[];
  filters: {
    academicYears: Array<{ id: number; name: string; isCurrent: boolean }>;
    classes: Array<{ id: number; name: string; academicYearId: number }>;
    sections: Array<{ id: number; classId: number; name: string }>;
  };
  currencyCode: string;
  role: RoleKey;
}

interface FeeBucket {
  key: string;
  label: string;
  invoiceCount: number;
  invoicedCents: number;
  collectedCents: number;
  outstandingCents: number;
  overdueCents: number;
  discountedCents: number;
  refundedCents: number;
  collectionRatePercent: number | null;
}

interface OverdueInvoice {
  id: number;
  invoiceNo: string;
  admissionNo: string;
  studentName: string;
  className: string;
  sectionName: string;
  dueDate: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
}

interface FeeAnalyticsData {
  totals: FeeBucket;
  byClass: FeeBucket[];
  bySection: FeeBucket[];
  byMonth: FeeBucket[];
  byTerm: FeeBucket[];
  rankings: {
    highestCollectedClass: FeeBucket | null;
    lowestCollectedClass: FeeBucket | null;
    highestRateClass: FeeBucket | null;
    lowestRateClass: FeeBucket | null;
  };
  overdueInvoices: OverdueInvoice[];
  targets: Array<{
    id: number;
    periodKey: string;
    label: string;
    targetCents: number;
    actualCents: number;
    varianceCents: number;
    attainmentPercent: number | null;
  }>;
  forecast: {
    available: boolean;
    reason: string | null;
    forecastPeriodLabel: string | null;
    forecastCents: number | null;
    lowCents: number | null;
    highCents: number | null;
    assumptions: string[];
    uncertainty: string | null;
  };
  meta: {
    dataCoverage: { generatedAt: string; recordCount: number; notes: string[] };
    sources: string[];
  };
}

interface AcademicAnalyticsData {
  overallAveragePercent: number | null;
  overallPassRatePercent: number | null;
  classAverages: Array<{ key: string; label: string; averagePercent: number | null; passRatePercent: number | null; entries: number }>;
  subjectAverages: Array<{ key: string; label: string; averagePercent: number | null; passRatePercent: number | null; entries: number; absentCount: number }>;
  sectionComparison: Array<{ key: string; label: string; averagePercent: number | null; passRatePercent: number | null }>;
  decliningTrends: Array<{ studentId: number; studentName: string; sectionLabel: string; fromExam: string; toExam: string; deltaPercent: number; evidence: string }>;
  studentsNeedingSupport: Array<{ studentId: number; admissionNo: string; studentName: string; sectionLabel: string; averagePercent: number; evidence: string }>;
  revisionRecommendations: Array<{ subject: string; priority: string; averagePercent: number; recommendation: string; evidence: string }>;
  meta: { dataCoverage: { generatedAt: string; recordCount: number; notes: string[] } };
}

interface AttendanceAnalyticsData {
  overallRatePercent: number | null;
  dates: string[];
  bySection: Array<{ sectionId: number; label: string; present: number; late: number; absent: number; excused: number; total: number; attendanceRatePercent: number | null }>;
  lowAttendanceClasses: Array<{ sectionId: number; label: string; attendanceRatePercent: number | null; absent: number }>;
  repeatedIssues: Array<{ studentId: number; admissionNo: string; studentName: string; sectionLabel: string; issueSummary: string; attendanceRatePercent: number | null }>;
  missingSubmissions: Array<{ sectionId: number; sectionLabel: string; missingDates: string[] }>;
  heatmap: Array<{ sectionId: number; sectionLabel: string; cells: Array<{ date: string; ratePercent: number | null; total: number }> }>;
  dailySummary: Array<{ date: string; present: number; late: number; absent: number; attendanceRatePercent: number | null }>;
  staffTrend: Array<{ date: string; present: number; late: number; absent: number; onLeave: number; ratePercent: number | null }>;
  meta: { dataCoverage: { generatedAt: string; recordCount: number; notes: string[] } };
}

interface OperationalAnalyticsData {
  financials: {
    invoicedCents: number;
    collectedCents: number;
    refundedCents: number;
    outstandingCents: number;
    totalExpensesCents: number;
    netCashFlowCents: number;
    monthlyCashFlow: Array<{ period: string; incomeCents: number; expenseCents: number; netCents: number }>;
    expensesByCategory: Array<{ category: string; amountCents: number }>;
    targets: FeeAnalyticsData['targets'];
    forecast: FeeAnalyticsData['forecast'];
  };
  admissionsSummary: {
    totalApplications: number;
    submitted: number;
    underReview: number;
    approved: number;
    enrolled: number;
    withdrawnStudents: number;
  } | null;
  classCapacity: Array<{ classId: number; className: string; enrolled: number; capacity: number; utilizationPercent: number | null }>;
  pendingTasks: Array<{ key: string; label: string; count: number; path: string }>;
  meta: { dataCoverage: { generatedAt: string; recordCount: number; notes: string[] } };
}

function heatColor(rate: number | null): string {
  if (rate === null) return 'bg-slate-100 dark:bg-slate-800 text-slate-400';
  if (rate >= 92) return 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300';
  if (rate >= 80) return 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300';
  return 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300';
}

export function IntelligencePage() {
  const { apiFetch, profile } = useAuth();
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('assistant');
  const [academicYearId, setAcademicYearId] = useState<string>('');
  const [classId, setClassId] = useState<string>('');
  const [sectionId, setSectionId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [feeData, setFeeData] = useState<FeeAnalyticsData | null>(null);
  const [academicData, setAcademicData] = useState<AcademicAnalyticsData | null>(null);
  const [attendanceData, setAttendanceData] = useState<AttendanceAnalyticsData | null>(null);
  const [opsData, setOpsData] = useState<OperationalAnalyticsData | null>(null);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);

  const [loading, setLoading] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [draftBusyId, setDraftBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [targetLabel, setTargetLabel] = useState('Term 1 Target');
  const [targetPeriodKey, setTargetPeriodKey] = useState('2026-12');
  const [targetAmount, setTargetAmount] = useState('10000');

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (academicYearId) p.set('academicYearId', academicYearId);
    if (classId) p.set('classId', classId);
    if (sectionId) p.set('sectionId', sectionId);
    if (startDate) p.set('startDate', startDate);
    if (endDate) p.set('endDate', endDate);
    const s = p.toString();
    return s ? `?${s}` : '';
  }, [academicYearId, classId, sectionId, startDate, endDate]);

  const currency = status?.currencyCode ?? profile?.currencyCode ?? 'USD';
  const allowedDomains = status?.allowedDomains ?? [];

  const availableTabs = useMemo(() => {
    const tabs: Array<{ key: TabKey; label: string }> = [];
    if (allowedDomains.includes('fees')) tabs.push({ key: 'fees', label: 'Fee Analytics' });
    if (allowedDomains.includes('academics')) tabs.push({ key: 'academics', label: 'Academics' });
    if (allowedDomains.includes('attendance')) tabs.push({ key: 'attendance', label: 'Attendance' });
    if (allowedDomains.includes('operations')) tabs.push({ key: 'operations', label: 'Operations' });
    tabs.push({ key: 'assistant', label: 'AI Assistant' });
    if (allowedDomains.includes('drafts')) tabs.push({ key: 'drafts', label: 'Reminder Drafts' });
    return tabs;
  }, [allowedDomains]);

  useEffect(() => {
    apiFetch<StatusResponse>('/api/intelligence/status')
      .then((res) => {
        setStatus(res);
        const preferred: TabKey = res.allowedDomains.includes('fees')
          ? 'fees'
          : res.allowedDomains.includes('academics')
            ? 'academics'
            : res.allowedDomains.includes('attendance')
              ? 'attendance'
              : 'assistant';
        setActiveTab(preferred);
        const curYear = res.filters.academicYears.find((y) => y.isCurrent);
        if (curYear) setAcademicYearId(String(curYear.id));
      })
      .catch((err: Error) => setFeedback({ kind: 'error', text: err.message }));
  }, [apiFetch, profile?.activeRole, profile?.schoolId]);

  const loadActiveTab = useCallback(async () => {
    if (!status) return;
    setLoading(true);
    setFeedback(null);
    try {
      if (activeTab === 'fees' && allowedDomains.includes('fees')) {
        setFeeData(await apiFetch<FeeAnalyticsData>(`/api/intelligence/fees${queryParams}`));
      } else if (activeTab === 'academics' && allowedDomains.includes('academics')) {
        setAcademicData(await apiFetch<AcademicAnalyticsData>(`/api/intelligence/academics${queryParams}`));
      } else if (activeTab === 'attendance' && allowedDomains.includes('attendance')) {
        setAttendanceData(await apiFetch<AttendanceAnalyticsData>(`/api/intelligence/attendance${queryParams}`));
      } else if (activeTab === 'operations' && allowedDomains.includes('operations')) {
        setOpsData(await apiFetch<OperationalAnalyticsData>(`/api/intelligence/operations${queryParams}`));
      } else if (activeTab === 'drafts' && allowedDomains.includes('drafts')) {
        const res = await apiFetch<{ items: DraftItem[] }>('/api/intelligence/drafts');
        setDrafts(res.items);
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load analytics.' });
    } finally {
      setLoading(false);
    }
  }, [status, activeTab, allowedDomains, apiFetch, queryParams]);

  useEffect(() => {
    loadActiveTab();
  }, [loadActiveTab]);

  const handleAskAssistant = async (question: string, language: 'en' | 'ur') => {
    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      language,
    };
    setMessages((prev) => [...prev, userMsg]);
    setAssistantBusy(true);
    try {
      const res = await apiFetch<{
        answer: string;
        language: 'en' | 'ur';
        providerUsed: 'ollama' | 'gemini' | 'fallback';
        modelName: string;
        providerNotice: string | null;
        sources: string[];
        reportLinks: Array<{ label: string; path: string }>;
        dateRange: { startDate: string | null; endDate: string | null };
        dataCoverage: { recordCount: number; notes: string[] };
        insufficientData: boolean;
        promptInjectionBlocked: boolean;
      }>('/api/intelligence/assistant', {
        method: 'POST',
        body: JSON.stringify({
          question,
          language,
          filters: {
            academicYearId: academicYearId ? Number(academicYearId) : null,
            classId: classId ? Number(classId) : null,
            sectionId: sectionId ? Number(sectionId) : null,
            startDate: startDate || null,
            endDate: endDate || null,
          },
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          language: res.language,
          providerUsed: res.providerUsed,
          modelName: res.modelName,
          providerNotice: res.providerNotice,
          sources: res.sources,
          reportLinks: res.reportLinks,
          dateRange: res.dateRange,
          recordCount: res.dataCoverage.recordCount,
          notes: res.dataCoverage.notes,
          insufficientData: res.insufficientData,
          promptInjectionBlocked: res.promptInjectionBlocked,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to complete assistant query.',
          language: 'en',
          providerUsed: 'fallback',
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  };

  const handleDraftReminder = async (invoiceId: number, language: 'en' | 'ur') => {
    setDraftBusyId(invoiceId);
    setFeedback(null);
    try {
      await apiFetch('/api/intelligence/drafts/fee-reminder', {
        method: 'POST',
        body: JSON.stringify({ invoiceId, language, channel: 'in_app' }),
      });
      setFeedback({
        kind: 'success',
        text: `Draft created in ${language === 'ur' ? 'Urdu' : 'English'} and queued under Reminder Drafts for staff approval.`,
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to create draft.' });
    } finally {
      setDraftBusyId(null);
    }
  };

  const handleReviewDraft = async (id: number, decision: 'approved' | 'rejected') => {
    setDraftBusyId(id);
    setFeedback(null);
    try {
      const res = await apiFetch<{ notifiedGuardian?: boolean }>(`/api/intelligence/drafts/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, status: decision } : d)));
      setFeedback({
        kind: 'success',
        text:
          decision === 'approved'
            ? res.notifiedGuardian
              ? 'Draft approved and in-app notification sent to linked guardian.'
              : 'Draft approved and logged in audit history (no linked portal guardian account found).'
            : 'Draft rejected and logged in audit history.',
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to review draft.' });
    } finally {
      setDraftBusyId(null);
    }
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const yr = academicYearId ? Number(academicYearId) : status?.filters.academicYears[0]?.id;
    const cents = Math.round(Number(targetAmount) * 100);
    if (!yr || !Number.isFinite(cents) || cents <= 0) return;
    try {
      await apiFetch('/api/intelligence/targets', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: yr,
          periodKey: targetPeriodKey.trim(),
          label: targetLabel.trim(),
          targetCents: cents,
        }),
      });
      setFeedback({ kind: 'success', text: 'Collection target updated.' });
      await loadActiveTab();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to save target.' });
    }
  };

  const exportSummaryCsv = () => {
    if (!feeData) return;
    const header = ['Class', 'Invoices', 'Invoiced', 'Collected', 'Outstanding', 'Overdue', 'Discounts', 'Refunds', 'Collection Rate %'].join(',');
    const lines = feeData.byClass.map((c) =>
      [
        c.label,
        c.invoiceCount,
        (c.invoicedCents / 100).toFixed(2),
        (c.collectedCents / 100).toFixed(2),
        (c.outstandingCents / 100).toFixed(2),
        (c.overdueCents / 100).toFixed(2),
        (c.discountedCents / 100).toFixed(2),
        (c.refundedCents / 100).toFixed(2),
        c.collectionRatePercent ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fee-intelligence-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const overdueColumns: ColumnDef<OverdueInvoice>[] = [
    { key: 'invoiceNo', label: 'Invoice', sortValue: (r) => r.invoiceNo, exportValue: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-xs">{r.invoiceNo}</span> },
    { key: 'student', label: 'Student', sortValue: (r) => r.studentName, exportValue: (r) => `${r.studentName} (${r.admissionNo})`, render: (r) => <div><p className="font-medium">{r.studentName}</p><p className="text-xs text-slate-500">{r.admissionNo} · {r.className} {r.sectionName}</p></div> },
    { key: 'dueDate', label: 'Due Date', sortValue: (r) => r.dueDate, exportValue: (r) => r.dueDate, render: (r) => <span className="tabular-nums text-xs">{r.dueDate}</span> },
    { key: 'balance', label: 'Balance', align: 'right', sortValue: (r) => r.balanceCents, exportValue: (r) => (r.balanceCents / 100).toFixed(2), render: (r) => <span className="font-semibold text-red-600 dark:text-red-400 tabular-nums">{formatMoney(r.balanceCents, currency)}</span> },
    {
      key: 'actions',
      label: 'Reminder Draft',
      align: 'right',
      render: (r) =>
        allowedDomains.includes('drafts') ? (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={draftBusyId === r.id}
              onClick={() => handleDraftReminder(r.id, 'en')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Draft EN
            </button>
            <button
              type="button"
              disabled={draftBusyId === r.id}
              onClick={() => handleDraftReminder(r.id, 'ur')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Draft UR
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  const activeCoverage =
    activeTab === 'fees'
      ? feeData?.meta.dataCoverage
      : activeTab === 'academics'
        ? academicData?.meta.dataCoverage
        : activeTab === 'attendance'
          ? attendanceData?.meta.dataCoverage
          : activeTab === 'operations'
            ? opsData?.meta.dataCoverage
            : null;

  const filteredSections = useMemo(() => {
    const all = status?.filters.sections ?? [];
    return classId ? all.filter((s) => s.classId === Number(classId)) : all;
  }, [status, classId]);

  const providerLabel = status
    ? status.provider.configuredProvider === 'gemini' && status.provider.cloudEnabled
      ? `Optional Cloud (${status.provider.modelName})`
      : `Local Ollama (${status.provider.modelName}) with DB fallback`
    : 'Loading provider...';

  return (
    <div className="space-y-6">
      {/* Header & actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            School Intelligence
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Role-scoped analytics calculated directly from PostgreSQL records.
            {activeCoverage && (
              <span className="ml-2 text-xs tabular-nums text-slate-400">
                Updated {new Date(activeCoverage.generatedAt).toLocaleTimeString()} · {activeCoverage.recordCount} record(s)
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 no-print">
          {activeTab === 'fees' && feeData && feeData.byClass.length > 0 && (
            <button
              type="button"
              onClick={exportSummaryCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={loadActiveTab}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 no-print">
        <label className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <span className="block">Academic Year</span>
          <select
            value={academicYearId}
            onChange={(e) => setAcademicYearId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">All Years</option>
            {status?.filters.academicYears.map((y) => (
              <option key={y.id} value={y.id}>{y.name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <span className="block">Class</span>
          <select
            value={classId}
            onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">All Classes</option>
            {status?.filters.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <span className="block">Section</span>
          <select
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">All Sections</option>
            {filteredSections.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <span className="block">Start Date</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </label>
        <label className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <span className="block">End Date</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </label>
        {(startDate || endDate || classId || sectionId) && (
          <button
            type="button"
            onClick={() => { setClassId(''); setSectionId(''); setStartDate(''); setEndDate(''); }}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 underline py-1.5 px-2"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 no-print">
        {availableTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? 'border-slate-900 text-slate-900 dark:border-blue-500 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-xs ${
            feedback.kind === 'error'
              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {activeCoverage && activeCoverage.notes.length > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Data coverage: {activeCoverage.notes.join(' ')}
        </p>
      )}

      {/* FEES TAB */}
      {activeTab === 'fees' && feeData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            {[
              { label: 'Invoiced', value: formatMoney(feeData.totals.invoicedCents, currency) },
              { label: 'Collected', value: formatMoney(feeData.totals.collectedCents, currency) },
              { label: 'Outstanding', value: formatMoney(feeData.totals.outstandingCents, currency) },
              { label: 'Overdue', value: formatMoney(feeData.totals.overdueCents, currency) },
              { label: 'Discounts', value: formatMoney(feeData.totals.discountedCents, currency) },
              { label: 'Collection Rate', value: feeData.totals.collectionRatePercent !== null ? `${feeData.totals.collectionRatePercent.toFixed(1)}%` : 'N/A' },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{k.label}</p>
                <p className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
                Fee Comparison by Class
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={feeData.byClass.map((c) => ({
                      name: c.label,
                      Invoiced: c.invoicedCents / 100,
                      Collected: c.collectedCents / 100,
                      Outstanding: c.outstandingCents / 100,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                    <Bar dataKey="Invoiced" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Collected" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Outstanding" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Class Rankings</h3>
              <div className="space-y-3 text-sm">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                  <p className="text-xs text-slate-500">Most Collected</p>
                  <p className="font-medium tabular-nums">
                    {feeData.rankings.highestCollectedClass
                      ? `${feeData.rankings.highestCollectedClass.label} (${formatMoney(feeData.rankings.highestCollectedClass.collectedCents, currency)})`
                      : 'No data'}
                  </p>
                </div>
                <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                  <p className="text-xs text-slate-500">Least Collected</p>
                  <p className="font-medium tabular-nums">
                    {feeData.rankings.lowestCollectedClass
                      ? `${feeData.rankings.lowestCollectedClass.label} (${formatMoney(feeData.rankings.lowestCollectedClass.collectedCents, currency)})`
                      : 'No data'}
                  </p>
                </div>
                <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                  <p className="text-xs text-slate-500">Highest Collection Rate</p>
                  <p className="font-medium tabular-nums">
                    {feeData.rankings.highestRateClass
                      ? `${feeData.rankings.highestRateClass.label} (${feeData.rankings.highestRateClass.collectionRatePercent?.toFixed(1)}%)`
                      : 'No data'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Lowest Collection Rate</p>
                  <p className="font-medium tabular-nums">
                    {feeData.rankings.lowestRateClass
                      ? `${feeData.rankings.lowestRateClass.label} (${feeData.rankings.lowestRateClass.collectionRatePercent?.toFixed(1)}%)`
                      : 'No data'}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Refunds recorded: {formatMoney(feeData.totals.refundedCents, currency)}
              </p>
            </div>
          </div>

          <DataTable
            rows={feeData.overdueInvoices}
            columns={overdueColumns}
            searchPlaceholder="Search overdue student or invoice..."
            exportFileName="overdue-fee-invoices"
            emptyTitle="No overdue invoices"
            emptyDescription="All authorized invoices matching the current filters are settled or not yet overdue."
          />
        </div>
      )}

      {/* ACADEMICS TAB */}
      {activeTab === 'academics' && academicData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Overall Average</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">
                {academicData.overallAveragePercent !== null ? `${academicData.overallAveragePercent.toFixed(1)}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Pass Rate</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">
                {academicData.overallPassRatePercent !== null ? `${academicData.overallPassRatePercent.toFixed(1)}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Students Needing Support</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{academicData.studentsNeedingSupport.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Declining Trends</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{academicData.decliningTrends.length}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold mb-4">Subject Averages (%)</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={academicData.subjectAverages}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(val) => `${Number(val ?? 0).toFixed(1)}%`} />
                    <Bar dataKey="averagePercent" name="Average %" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-semibold">Revision Topic Recommendations &amp; Evidence</h3>
              {academicData.revisionRecommendations.length === 0 ? (
                <p className="text-xs text-slate-500">Not enough marks recorded yet to generate recommendations.</p>
              ) : (
                academicData.revisionRecommendations.map((r) => (
                  <div key={r.subject} className="border-b border-slate-100 dark:border-slate-800 last:border-0 pb-3 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{r.subject}</span>
                      <span className="text-xs uppercase text-slate-500">{r.priority} priority</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{r.recommendation}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{r.evidence}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold">Students Needing Academic Support</h3>
            {academicData.studentsNeedingSupport.length === 0 ? (
              <p className="text-xs text-slate-500">No students currently fall below the 65% support benchmark in this scope.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {academicData.studentsNeedingSupport.map((s) => (
                  <div key={s.studentId} className="py-2.5 flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{s.studentName} <span className="text-xs text-slate-500">({s.admissionNo} · {s.sectionLabel})</span></p>
                      <p className="text-xs text-slate-500">{s.evidence}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{s.averagePercent.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ATTENDANCE TAB */}
      {activeTab === 'attendance' && attendanceData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Student Attendance Rate</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">
                {attendanceData.overallRatePercent !== null ? `${attendanceData.overallRatePercent.toFixed(1)}%` : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Low Attendance Classes (&lt;85%)</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{attendanceData.lowAttendanceClasses.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Missing Submissions</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{attendanceData.missingSubmissions.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Repeated Absence/Late Flags</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{attendanceData.repeatedIssues.length}</p>
            </div>
          </div>

          {attendanceData.heatmap.length > 0 && attendanceData.dates.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
              <h3 className="text-sm font-semibold mb-3">Section Attendance Heatmap</h3>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr>
                    <th className="text-left py-2 pr-4 font-medium text-slate-500 whitespace-nowrap">Section</th>
                    {attendanceData.dates.map((d) => (
                      <th key={d} className="px-2 py-2 font-medium text-slate-500 tabular-nums whitespace-nowrap">{d.slice(5)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attendanceData.heatmap.map((row) => (
                    <tr key={row.sectionId}>
                      <td className="py-2 pr-4 font-medium whitespace-nowrap">{row.sectionLabel}</td>
                      {row.cells.map((cell) => (
                        <td key={cell.date} className="p-1">
                          <div className={`rounded px-2 py-1.5 text-center tabular-nums font-medium ${heatColor(cell.ratePercent)}`}>
                            {cell.ratePercent !== null ? `${cell.ratePercent.toFixed(0)}%` : 'Miss'}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
              <h3 className="text-sm font-semibold">Missing Attendance Submissions</h3>
              {attendanceData.missingSubmissions.length === 0 ? (
                <p className="text-xs text-slate-500">All active sections have complete attendance entries for recorded dates.</p>
              ) : (
                attendanceData.missingSubmissions.map((m) => (
                  <div key={m.sectionId} className="flex justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800 last:border-0 py-2">
                    <span className="font-medium">{m.sectionLabel}</span>
                    <span className="text-amber-700 dark:text-amber-400 tabular-nums">{m.missingDates.length} missing date(s)</span>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
              <h3 className="text-sm font-semibold">Repeated Absences &amp; Lateness</h3>
              {attendanceData.repeatedIssues.length === 0 ? (
                <p className="text-xs text-slate-500">No repeated absence or lateness patterns flagged.</p>
              ) : (
                attendanceData.repeatedIssues.map((st) => (
                  <div key={st.studentId} className="flex justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800 last:border-0 py-2">
                    <div>
                      <p className="font-medium">{st.studentName} ({st.admissionNo})</p>
                      <p className="text-slate-500">{st.sectionLabel} · {st.issueSummary}</p>
                    </div>
                    <span className="tabular-nums font-medium">{st.attendanceRatePercent?.toFixed(0) ?? '0'}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* OPERATIONS TAB */}
      {activeTab === 'operations' && opsData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Income Collected</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{formatMoney(opsData.financials.collectedCents, currency)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Recorded Expenses</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{formatMoney(opsData.financials.totalExpensesCents, currency)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Net Cash Flow</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">{formatMoney(opsData.financials.netCashFlowCents, currency)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500">Pending Tasks</p>
              <p className="mt-1.5 text-lg font-semibold tabular-nums">
                {opsData.pendingTasks.reduce((a, b) => a + b.count, 0)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold mb-4">Monthly Income vs Expenses</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={opsData.financials.monthlyCashFlow.map((m) => ({
                      period: m.period,
                      Income: m.incomeCents / 100,
                      Expenses: m.expenseCents / 100,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                    <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                    <Line type="monotone" dataKey="Income" stroke="#059669" strokeWidth={2} />
                    <Line type="monotone" dataKey="Expenses" stroke="#dc2626" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-semibold">Fee Collection Forecast</h3>
              {opsData.financials.forecast.available ? (
                <div className="space-y-2 text-sm">
                  <p className="text-lg font-semibold tabular-nums">
                    {formatMoney(opsData.financials.forecast.forecastCents, currency)}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      projected for {opsData.financials.forecast.forecastPeriodLabel}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    Range: {formatMoney(opsData.financials.forecast.lowCents, currency)} to{' '}
                    {formatMoney(opsData.financials.forecast.highCents, currency)}
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {opsData.financials.forecast.uncertainty}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {opsData.financials.forecast.reason}
                </p>
              )}
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                {opsData.financials.forecast.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
              <h3 className="text-sm font-semibold">Pending Administrative Tasks</h3>
              {opsData.pendingTasks.map((t) => (
                <Link
                  key={t.key}
                  to={t.path}
                  className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs hover:text-blue-600 dark:hover:text-blue-400"
                >
                  <span>{t.label}</span>
                  <span className="font-semibold tabular-nums">{t.count}</span>
                </Link>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-semibold">Collection Target Setup</h3>
              <form onSubmit={handleSaveTarget} className="grid grid-cols-1 sm:grid-cols-3 gap-2 no-print">
                <input
                  value={targetLabel}
                  onChange={(e) => setTargetLabel(e.target.value)}
                  placeholder="Label"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={targetPeriodKey}
                  onChange={(e) => setTargetPeriodKey(e.target.value)}
                  placeholder="YYYY-MM"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    placeholder="Amount"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0"
                  >
                    Save
                  </button>
                </div>
              </form>
              {opsData.financials.targets.map((tg) => (
                <div key={tg.id} className="flex items-center justify-between text-xs border-t border-slate-100 dark:border-slate-800 pt-2 tabular-nums">
                  <span>{tg.label} ({tg.periodKey})</span>
                  <span>
                    {formatMoney(tg.actualCents, currency)} / {formatMoney(tg.targetCents, currency)}{' '}
                    ({tg.attainmentPercent !== null ? `${tg.attainmentPercent.toFixed(0)}%` : 'N/A'})
                  </span>
                </div>
              ))}
            </div>
          </div>

          {opsData.classCapacity.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold mb-3">Class Capacity &amp; Utilization</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {opsData.classCapacity.map((c) => (
                  <div key={c.classId} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{c.className}</p>
                    <p className="mt-1 text-slate-500 tabular-nums">
                      {c.enrolled} / {c.capacity} enrolled ({c.utilizationPercent !== null ? `${c.utilizationPercent.toFixed(1)}%` : 'N/A'})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ASSISTANT TAB */}
      {activeTab === 'assistant' && profile && (
        <IntelligenceAssistantPanel
          role={profile.activeRole}
          providerLabel={providerLabel}
          messages={messages}
          loading={assistantBusy}
          onAsk={handleAskAssistant}
        />
      )}

      {/* DRAFTS TAB */}
      {activeTab === 'drafts' && (
        <ReminderDraftsPanel
          drafts={drafts}
          currencyCode={currency}
          busyId={draftBusyId}
          onReview={handleReviewDraft}
        />
      )}
    </div>
  );
}
