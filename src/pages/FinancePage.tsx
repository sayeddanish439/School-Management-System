import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, Copy, Layers, Plus, Printer, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { Modal } from '../components/Modal.tsx';
import { formatMoney } from '../shared/types.ts';

interface InvoiceRow {
  id: number;
  invoiceNo: string;
  studentName: string;
  admissionNo: string;
  title: string;
  periodKey: string;
  issueDate: string;
  dueDate: string;
  subtotalCents: number;
  discountCents: number;
  lateFeeCents: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  status: string;
  items: Array<{ id: number; description: string; quantity?: number; unitAmountCents?: number; lineTotalCents: number }>;
}

interface ReminderDraft {
  id: number;
  studentName: string | null;
  admissionNo: string | null;
  invoiceId: number | null;
  invoiceNo: string | null;
  balanceCents: number | null;
  channel: string;
  language: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
}

interface PaymentRow {
  id: number;
  receiptNo: string;
  studentName: string;
  admissionNo: string;
  amountCents: number;
  method: string;
  referenceNo: string | null;
  paidDate: string;
  notes: string | null;
  allocations?: Array<{ invoiceId: number; allocatedCents: number }>;
}

interface ExpenseRow {
  id: number;
  category: string;
  vendor: string;
  description: string;
  amountCents: number;
  expenseDate: string;
  paymentMethod: string;
}

interface FinancePayload {
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  expenses: ExpenseRow[];
  summary: {
    billedCents: number;
    collectedCents: number;
    outstandingCents: number;
    expensesCents: number;
    netSurplusCents: number;
  };
}

export function FinancePage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [data, setData] = useState<FinancePayload | null>(null);
  const [tab, setTab] = useState<'invoices' | 'payments' | 'expenses' | 'reminders'>('invoices');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [payTarget, setPayTarget] = useState<InvoiceRow | null>(null);
  const [payAmountDollars, setPayAmountDollars] = useState('');
  const [payMethod, setPayMethod] = useState<'bank_transfer' | 'cash' | 'check' | 'manual_pos'>('bank_transfer');
  const [payRef, setPayRef] = useState('');
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);
  const [challan, setChallan] = useState<InvoiceRow | null>(null);

  const [drafts, setDrafts] = useState<ReminderDraft[]>([]);
  const [draftFilter, setDraftFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [draftLang, setDraftLang] = useState<'en' | 'ur'>('en');
  const [reviewTarget, setReviewTarget] = useState<ReminderDraft | null>(null);
  const [reviewForm, setReviewForm] = useState({ subject: '', body: '' });
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [invOpen, setInvOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const [refundTarget, setRefundTarget] = useState<PaymentRow | null>(null);
  const [refundForm, setRefundForm] = useState({ amountDollars: '', reason: '' });

  const [students, setStudents] = useState<Array<{ id: number; firstName: string; lastName: string; admissionNo: string }>>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);
  const [academicYearId, setAcademicYearId] = useState(0);

  const [invForm, setInvForm] = useState({
    studentId: 0,
    title: 'Term 2 Tuition Fee',
    periodKey: '2027-T2-CORE',
    dueDate: '2027-02-15',
    amountDollars: '1850.00',
    discountDollars: '0',
  });
  const [bulkForm, setBulkForm] = useState({
    classId: 0,
    title: 'Term 2 Tuition Fee',
    periodKey: '2027-T2-CORE',
    dueDate: '2027-02-15',
    amountDollars: '1850.00',
    discountDollars: '0',
  });
  const [expForm, setExpForm] = useState({
    category: 'Utilities',
    vendor: '',
    description: '',
    amountDollars: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'bank_transfer' as 'cash' | 'bank_transfer' | 'check' | 'manual_pos',
    referenceNo: '',
  });

  const cur = profile?.currencyCode ?? 'USD';
  const canManage = hasPermission('finance.manage');
  const canExpenses = hasPermission('expenses.manage');
  const canReviewReminders =
    profile?.activeRole === 'super_admin' ||
    profile?.activeRole === 'principal' ||
    profile?.activeRole === 'accountant';

  const load = useCallback(async () => {
    try {
      const fin = await apiFetch<FinancePayload>('/api/finance/overview');
      setData(fin);
      if (canReviewReminders) {
        const dr = await apiFetch<{ items: ReminderDraft[] }>('/api/intelligence/drafts');
        setDrafts(dr.items);
      }
      if (canManage) {
        const [st, ac] = await Promise.all([
          apiFetch<{ items: typeof students }>('/api/students'),
          apiFetch<{ academicYears: Array<{ id: number; isCurrent: boolean }>; classes: typeof classes }>('/api/academics/overview'),
        ]);
        setStudents(st.items);
        setClasses(ac.classes);
        const curY = ac.academicYears.find((y) => y.isCurrent) ?? ac.academicYears[0];
        if (curY) setAcademicYearId(curY.id);
        if (st.items[0]) {
          setInvForm((f) => ({ ...f, studentId: f.studentId || st.items[0].id }));
        }
        if (ac.classes[0]) {
          setBulkForm((f) => ({ ...f, classId: f.classId || ac.classes[0].id }));
        }
      }
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Unable to load financial records.' });
    }
  }, [apiFetch, canManage, canReviewReminders]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleIssueInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const amountCents = Math.round(Number(invForm.amountDollars) * 100);
    const discountCents = Math.round(Number(invForm.discountDollars || '0') * 100);
    try {
      await apiFetch('/api/finance/invoices', {
        method: 'POST',
        body: JSON.stringify({
          studentId: invForm.studentId,
          academicYearId,
          title: invForm.title,
          periodKey: invForm.periodKey,
          dueDate: invForm.dueDate,
          discountCents,
          items: [{ description: invForm.title, quantity: 1, unitAmountCents: amountCents }],
        }),
      });
      setInvOpen(false);
      setMsg({ type: 'ok', text: 'Invoice issued safely (duplicate period protection active).' });
      await load();
    } catch (e2) {
      setMsg({ type: 'err', text: e2 instanceof Error ? e2.message : 'Failed to issue invoice.' });
    }
  };

  const handleBulkInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await apiFetch<{ issuedCount: number; skippedCount: number }>('/api/finance/invoices/bulk', {
        method: 'POST',
        body: JSON.stringify({
          classId: bulkForm.classId,
          academicYearId,
          title: bulkForm.title,
          periodKey: bulkForm.periodKey,
          dueDate: bulkForm.dueDate,
          amountCents: Math.round(Number(bulkForm.amountDollars) * 100),
          discountCents: Math.round(Number(bulkForm.discountDollars || '0') * 100),
        }),
      });
      setBulkOpen(false);
      setMsg({ type: 'ok', text: `Bulk billing complete: ${res.issuedCount} invoice(s) issued, ${res.skippedCount} duplicate(s) skipped.` });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Bulk invoice failed.' });
    }
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/finance/expenses', {
        method: 'POST',
        body: JSON.stringify({
          category: expForm.category,
          vendor: expForm.vendor,
          description: expForm.description,
          amountCents: Math.round(Number(expForm.amountDollars) * 100),
          expenseDate: expForm.expenseDate,
          paymentMethod: expForm.paymentMethod,
          referenceNo: expForm.referenceNo || undefined,
        }),
      });
      setExpOpen(false);
      setExpForm((f) => ({ ...f, vendor: '', description: '', amountDollars: '', referenceNo: '' }));
      setMsg({ type: 'ok', text: 'Operating expense recorded.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to record expense.' });
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const invoiceId = refundTarget.allocations?.[0]?.invoiceId;
    if (!invoiceId) {
      setMsg({ type: 'err', text: 'No invoice allocation found for this payment.' });
      return;
    }
    setMsg(null);
    try {
      await apiFetch('/api/finance/refunds', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: refundTarget.id,
          invoiceId,
          amountCents: Math.round(Number(refundForm.amountDollars) * 100),
          reason: refundForm.reason,
        }),
      });
      setRefundTarget(null);
      setMsg({ type: 'ok', text: 'Refund processed and invoice balance updated atomically.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Refund failed.' });
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setMsg(null);
    const amountCents = Math.round(Number(payAmountDollars) * 100);
    try {
      const res = await apiFetch<{ payment: PaymentRow; invoice: InvoiceRow }>('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: payTarget.id,
          amountCents,
          method: payMethod,
          referenceNo: payRef || undefined,
          idempotencyKey: `ui-pay-${payTarget.id}-${amountCents}-${Date.now()}`,
        }),
      });
      setPayTarget(null);
      setReceipt({
        ...res.payment,
        studentName: payTarget.studentName,
        admissionNo: payTarget.admissionNo,
      });
      setMsg({
        type: 'ok',
        text: `Payment ${res.payment.receiptNo} recorded. Updated balance: ${formatMoney(res.invoice.balanceCents, cur)}.`,
      });
      await load();
    } catch (e2) {
      setMsg({ type: 'err', text: e2 instanceof Error ? e2.message : 'Payment failed.' });
    }
  };

  const handleDraftReminder = async (invoiceId: number) => {
    setMsg(null);
    try {
      await apiFetch('/api/intelligence/drafts/fee-reminder', {
        method: 'POST',
        body: JSON.stringify({ invoiceId, language: draftLang, channel: 'in_app' }),
      });
      setMsg({ type: 'ok', text: 'Reminder drafted and queued for review in the Reminders tab.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to draft reminder.' });
    }
  };

  const handleBulkDraftOverdue = async () => {
    setMsg(null);
    try {
      const res = await apiFetch<{ createdCount: number; skippedCount: number }>('/api/intelligence/drafts/fee-reminder/bulk', {
        method: 'POST',
        body: JSON.stringify({ language: draftLang, channel: 'in_app' }),
      });
      setMsg({
        type: 'ok',
        text: `Drafted ${res.createdCount} overdue reminder(s) (${res.skippedCount} already pending skipped).`,
      });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Bulk draft generation failed.' });
    }
  };

  const handleReviewDraft = async (decision: 'approved' | 'rejected') => {
    if (!reviewTarget) return;
    setMsg(null);
    try {
      const res = await apiFetch<{ notifiedGuardian?: boolean }>(`/api/intelligence/drafts/${reviewTarget.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          subject: reviewForm.subject,
          body: reviewForm.body,
        }),
      });
      setReviewTarget(null);
      setMsg({
        type: 'ok',
        text:
          decision === 'approved'
            ? res.notifiedGuardian
              ? 'Reminder approved and sent as an in-app notification to the linked guardian.'
              : 'Reminder approved and logged (no guardian login account linked yet).'
            : 'Reminder draft rejected.',
      });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save review.' });
    }
  };

  const copyReminderText = async (d: ReminderDraft) => {
    try {
      await navigator.clipboard.writeText(`${d.subject}\n\n${d.body}`);
      setCopiedId(d.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setMsg({ type: 'err', text: 'Clipboard copy blocked by browser.' });
    }
  };

  const pendingCount = drafts.filter((d) => d.status === 'pending').length;
  const visibleDrafts = drafts.filter((d) => (draftFilter === 'all' ? true : d.status === draftFilter));

  if (!data) {
    return <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Fees, Invoices &amp; Receipts</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Bulk class billing, transactional payments &amp; refunds, expense tracking, and printable receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExpenses && (
            <button type="button" onClick={() => setExpOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Record Expense
            </button>
          )}
          {canManage && (
            <>
              <button type="button" onClick={() => setBulkOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium whitespace-nowrap">
                <Layers className="h-3.5 w-3.5" /> Bulk Bill Class
              </button>
              <button type="button" onClick={() => setInvOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap">
                <Plus className="h-3.5 w-3.5" /> Issue Invoice
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Total Billed</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatMoney(data.summary.billedCents, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Collected</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(data.summary.collectedCents, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Outstanding</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatMoney(data.summary.outstandingCents, cur)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Expenses</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatMoney(data.summary.expensesCents, cur)}</p>
        </div>
      </div>

      {msg && (
        <div className={`rounded-lg border px-4 py-3 text-sm no-print ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          {msg.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 w-fit no-print">
        <button type="button" onClick={() => setTab('invoices')} className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'invoices' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          Invoices ({data.invoices.length})
        </button>
        <button type="button" onClick={() => setTab('payments')} className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'payments' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          Receipts ({data.payments.length})
        </button>
        {canReviewReminders && (
          <button type="button" onClick={() => setTab('reminders')} className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'reminders' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            Reminders{pendingCount > 0 ? ` (${pendingCount} pending)` : ` (${drafts.length})`}
          </button>
        )}
        {profile?.activeRole !== 'parent' && (
          <button type="button" onClick={() => setTab('expenses')} className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'expenses' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            Expenses ({data.expenses.length})
          </button>
        )}
      </div>

      {tab === 'invoices' && (
        <DataTable
          rows={data.invoices}
          exportFileName="invoices-ledger"
          searchPlaceholder="Search invoice no or student..."
          searchText={(r) => `${r.invoiceNo} ${r.studentName} ${r.title} ${r.status}`}
          columns={[
            { key: 'invoiceNo', label: 'Invoice', exportValue: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-xs">{r.invoiceNo}</span> },
            { key: 'student', label: 'Student', exportValue: (r) => r.studentName, render: (r) => <div><p className="font-medium">{r.studentName}</p><p className="text-xs text-slate-500">{r.title}</p></div> },
            { key: 'total', label: 'Total', align: 'right', sortValue: (r) => r.totalCents, exportValue: (r) => (r.totalCents / 100).toFixed(2), render: (r) => formatMoney(r.totalCents, cur) },
            { key: 'paid', label: 'Paid', align: 'right', exportValue: (r) => (r.paidCents / 100).toFixed(2), render: (r) => formatMoney(r.paidCents, cur) },
            { key: 'balance', label: 'Balance', align: 'right', sortValue: (r) => r.balanceCents, exportValue: (r) => (r.balanceCents / 100).toFixed(2), render: (r) => <span className="font-semibold">{formatMoney(r.balanceCents, cur)}</span> },
            {
              key: 'status',
              label: 'Status',
              exportValue: (r) => r.status,
              render: (r) => (
                <span className={`text-xs font-semibold capitalize ${r.status === 'paid' ? 'text-emerald-700 dark:text-emerald-400' : r.status === 'overdue' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {r.status}
                </span>
              ),
            },
            {
              key: 'action',
              label: 'Actions',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setChallan(r)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium whitespace-nowrap hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Printer className="h-3.5 w-3.5" /> Challan
                  </button>
                  {canReviewReminders && r.balanceCents > 0 && (
                    <button
                      type="button"
                      onClick={() => handleDraftReminder(r.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap hover:bg-amber-50 dark:hover:bg-amber-950/30"
                    >
                      <BellRing className="h-3.5 w-3.5" /> Remind
                    </button>
                  )}
                  {canManage && r.balanceCents > 0 && (
                    <button type="button" onClick={() => { setPayTarget(r); setPayAmountDollars((r.balanceCents / 100).toFixed(2)); setPayRef(''); }} className="rounded-md bg-slate-900 dark:bg-blue-600 px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap">
                      Record Payment
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {tab === 'payments' && (
        <DataTable
          rows={data.payments}
          exportFileName="payment-receipts"
          searchPlaceholder="Search receipt or student..."
          searchText={(r) => `${r.receiptNo} ${r.studentName} ${r.method} ${r.referenceNo ?? ''}`}
          columns={[
            { key: 'receiptNo', label: 'Receipt No.', exportValue: (r) => r.receiptNo, render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
            { key: 'student', label: 'Student', exportValue: (r) => r.studentName, render: (r) => r.studentName },
            { key: 'method', label: 'Method', exportValue: (r) => r.method, render: (r) => <span className="capitalize text-xs">{r.method.replace('_', ' ')}</span> },
            { key: 'date', label: 'Paid Date', exportValue: (r) => r.paidDate, render: (r) => <span className="font-mono text-xs">{r.paidDate}</span> },
            { key: 'amount', label: 'Amount', align: 'right', exportValue: (r) => (r.amountCents / 100).toFixed(2), render: (r) => <span className="font-semibold">{formatMoney(r.amountCents, cur)}</span> },
            {
              key: 'print',
              label: 'Actions',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center gap-1.5">
                  <button type="button" onClick={() => setReceipt(r)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium">
                    <Printer className="h-3.5 w-3.5" /> Print
                  </button>
                  {canManage && r.allocations && r.allocations.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRefundTarget(r);
                        setRefundForm({ amountDollars: (r.amountCents / 100).toFixed(2), reason: '' });
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Refund
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {tab === 'reminders' && canReviewReminders && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setDraftFilter(st)}
                  className={`rounded-md px-2.5 py-1.5 border capitalize ${
                    draftFilter === st
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={draftLang}
                onChange={(e) => setDraftLang(e.target.value as 'en' | 'ur')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="en">English</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
              <button
                type="button"
                onClick={handleBulkDraftOverdue}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap"
              >
                <BellRing className="h-3.5 w-3.5" /> Draft All Overdue
              </button>
            </div>
          </div>

          {visibleDrafts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              No {draftFilter === 'all' ? '' : draftFilter} fee reminders in queue.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleDrafts.map((d) => (
                <div key={d.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {d.studentName ?? 'Student'} {d.admissionNo ? `(${d.admissionNo})` : ''} · {d.invoiceNo ?? 'Invoice'}{' '}
                        {d.balanceCents != null ? `· Balance ${formatMoney(d.balanceCents, cur)}` : ''} · {d.language.toUpperCase()}
                      </p>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{d.subject}</h4>
                    </div>
                    <span
                      className={`text-xs font-semibold capitalize ${
                        d.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : d.status === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {d.status}
                    </span>
                  </div>
                  <p className={`text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed ${d.language === 'ur' ? 'text-right' : ''}`} dir={d.language === 'ur' ? 'rtl' : 'ltr'}>
                    {d.body}
                  </p>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => copyReminderText(d)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                    >
                      <Copy className="h-3.5 w-3.5" /> {copiedId === d.id ? 'Copied' : 'Copy Text'}
                    </button>
                    {d.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewTarget(d);
                          setReviewForm({ subject: d.subject, body: d.body });
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Review &amp; Approve
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'expenses' && (
        <DataTable
          rows={data.expenses}
          exportFileName="expenses-report"
          searchPlaceholder="Search vendor or category..."
          columns={[
            { key: 'date', label: 'Date', exportValue: (r) => r.expenseDate, render: (r) => <span className="font-mono text-xs">{r.expenseDate}</span> },
            { key: 'vendor', label: 'Vendor', exportValue: (r) => r.vendor, render: (r) => r.vendor },
            { key: 'category', label: 'Category', exportValue: (r) => r.category, render: (r) => r.category },
            { key: 'desc', label: 'Description', exportValue: (r) => r.description, render: (r) => r.description },
            { key: 'amount', label: 'Amount', align: 'right', exportValue: (r) => (r.amountCents / 100).toFixed(2), render: (r) => formatMoney(r.amountCents, cur) },
          ]}
        />
      )}

      {/* Record Payment Modal */}
      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title="Record Manual Payment" description={payTarget ? `${payTarget.invoiceNo} · Remaining balance ${formatMoney(payTarget.balanceCents, cur)}` : ''}>
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <input type="number" step="0.01" min="0.01" max={payTarget ? payTarget.balanceCents / 100 : undefined} required value={payAmountDollars} onChange={(e) => setPayAmountDollars(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          <div className="grid grid-cols-2 gap-3">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="check">Check</option>
              <option value="manual_pos">Manual POS</option>
            </select>
            <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Reference No." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setPayTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Post Payment</button></div>
        </form>
      </Modal>

      {/* Issue Single Invoice Modal */}
      <Modal open={invOpen} onClose={() => setInvOpen(false)} title="Issue Student Invoice">
        <form onSubmit={handleIssueInvoice} className="space-y-3">
          <select value={invForm.studentId} onChange={(e) => setInvForm({ ...invForm, studentId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNo})</option>)}
          </select>
          <input required value={invForm.title} onChange={(e) => setInvForm({ ...invForm, title: e.target.value })} placeholder="Invoice Title" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required value={invForm.periodKey} onChange={(e) => setInvForm({ ...invForm, periodKey: e.target.value })} placeholder="Period Key" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            <input required type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="0.01" min="0.01" value={invForm.amountDollars} onChange={(e) => setInvForm({ ...invForm, amountDollars: e.target.value })} placeholder={`Amount (${cur})`} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            <input type="number" step="0.01" min="0" value={invForm.discountDollars} onChange={(e) => setInvForm({ ...invForm, discountDollars: e.target.value })} placeholder="Discount" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setInvOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Issue Invoice</button></div>
        </form>
      </Modal>

      {/* Bulk Class Invoice Modal */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Generate Class Invoices" description="Automatically skips students who already have an invoice for the same Period Key.">
        <form onSubmit={handleBulkInvoice} className="space-y-3">
          <select value={bulkForm.classId} onChange={(e) => setBulkForm({ ...bulkForm, classId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required value={bulkForm.title} onChange={(e) => setBulkForm({ ...bulkForm, title: e.target.value })} placeholder="Invoice Title" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required value={bulkForm.periodKey} onChange={(e) => setBulkForm({ ...bulkForm, periodKey: e.target.value })} placeholder="Period Key" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            <input required type="date" value={bulkForm.dueDate} onChange={(e) => setBulkForm({ ...bulkForm, dueDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="0.01" min="0.01" value={bulkForm.amountDollars} onChange={(e) => setBulkForm({ ...bulkForm, amountDollars: e.target.value })} placeholder={`Amount (${cur})`} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            <input type="number" step="0.01" min="0" value={bulkForm.discountDollars} onChange={(e) => setBulkForm({ ...bulkForm, discountDollars: e.target.value })} placeholder="Discount" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setBulkOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Generate Class Invoices</button></div>
        </form>
      </Modal>

      {/* Record Expense Modal */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Record Operating Expense">
        <form onSubmit={handleRecordExpense} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Category (e.g., Utilities)" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required placeholder="Vendor" value={expForm.vendor} onChange={(e) => setExpForm({ ...expForm, vendor: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <input required placeholder="Description" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="0.01" min="0.01" placeholder={`Amount (${cur})`} value={expForm.amountDollars} onChange={(e) => setExpForm({ ...expForm, amountDollars: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            <input required type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select value={expForm.paymentMethod} onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value as typeof expForm.paymentMethod })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="check">Check</option>
              <option value="manual_pos">Manual POS</option>
            </select>
            <input placeholder="Reference No." value={expForm.referenceNo} onChange={(e) => setExpForm({ ...expForm, referenceNo: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setExpOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Save Expense</button></div>
        </form>
      </Modal>

      {/* Issue Refund Modal */}
      <Modal open={Boolean(refundTarget)} onClose={() => setRefundTarget(null)} title={refundTarget ? `Issue Refund — ${refundTarget.receiptNo}` : 'Refund'}>
        {refundTarget && (
          <form onSubmit={handleRefund} className="space-y-3">
            <input required type="number" step="0.01" min="0.01" max={refundTarget.amountCents / 100} value={refundForm.amountDollars} onChange={(e) => setRefundForm({ ...refundForm, amountDollars: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            <input required placeholder="Reason for refund" value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setRefundTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button><button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white">Process Refund</button></div>
          </form>
        )}
      </Modal>

      {/* Review & Approve Fee Reminder Modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Review Fee Reminder Draft"
        description={reviewTarget ? `${reviewTarget.studentName ?? 'Student'} · ${reviewTarget.invoiceNo ?? ''}` : ''}
      >
        {reviewTarget && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
              <input
                value={reviewForm.subject}
                onChange={(e) => setReviewForm({ ...reviewForm, subject: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                dir={reviewTarget.language === 'ur' ? 'rtl' : 'ltr'}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Message Body</label>
              <textarea
                rows={6}
                value={reviewForm.body}
                onChange={(e) => setReviewForm({ ...reviewForm, body: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                dir={reviewTarget.language === 'ur' ? 'rtl' : 'ltr'}
              />
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleReviewDraft('rejected')}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900 px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400"
              >
                <X className="h-3.5 w-3.5" /> Reject
              </button>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setReviewTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium">Cancel</button>
                <button
                  type="button"
                  onClick={() => handleReviewDraft('approved')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" /> Approve &amp; Send Notice
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Fee Challan / Invoice Modal */}
      <Modal open={Boolean(challan)} onClose={() => setChallan(null)} title="Fee Challan / Invoice" maxWidthClass="max-w-2xl" printable>
        {challan && (
          <div className="space-y-5 print-sheet">
            <div className="flex items-start justify-between border-b border-slate-300 dark:border-slate-700 pb-4 gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{profile?.schoolName}</h3>
                <p className="text-xs text-slate-500 mt-0.5 uppercase tracking-wide">Official Student Fee Challan / Invoice</p>
              </div>
              <div className="text-right space-y-1">
                <p className="font-mono text-xs font-semibold">{challan.invoiceNo}</p>
                <p className="text-[11px] font-mono text-slate-500">Period: {challan.periodKey}</p>
                <button type="button" onClick={() => window.print()} className="no-print mt-1 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">
                  <Printer className="h-3.5 w-3.5" /> Print Challan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-800/40 rounded-lg p-3.5">
              <div><p className="text-slate-500">Student</p><p className="font-semibold mt-0.5">{challan.studentName}</p></div>
              <div><p className="text-slate-500">Admission No.</p><p className="font-mono font-semibold mt-0.5">{challan.admissionNo}</p></div>
              <div><p className="text-slate-500">Issue Date</p><p className="font-mono mt-0.5">{challan.issueDate}</p></div>
              <div><p className="text-slate-500">Due Date</p><p className="font-mono font-semibold mt-0.5">{challan.dueDate}</p></div>
            </div>

            <table className="w-full text-left text-xs border border-slate-200 dark:border-slate-700">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-700 font-semibold">Description</th>
                  <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-700 font-semibold text-right">Amount ({cur})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {challan.items.length > 0 ? (
                  challan.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">{it.description}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(it.lineTotalCents, cur)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="px-3 py-2">{challan.title}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(challan.subtotalCents || challan.totalCents, cur)}</td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="ml-auto max-w-xs space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="font-mono tabular-nums">{formatMoney(challan.subtotalCents || challan.totalCents, cur)}</span></div>
              {challan.discountCents > 0 && <div className="flex justify-between"><span className="text-slate-500">Discount</span><span className="font-mono tabular-nums">-{formatMoney(challan.discountCents, cur)}</span></div>}
              {challan.lateFeeCents > 0 && <div className="flex justify-between"><span className="text-slate-500">Late Fee</span><span className="font-mono tabular-nums">{formatMoney(challan.lateFeeCents, cur)}</span></div>}
              <div className="flex justify-between border-t border-slate-300 dark:border-slate-700 pt-1.5 font-semibold text-sm"><span>Total Payable</span><span className="font-mono tabular-nums">{formatMoney(challan.totalCents, cur)}</span></div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><span>Paid to Date</span><span className="font-mono tabular-nums">{formatMoney(challan.paidCents, cur)}</span></div>
              <div className="flex justify-between border-t border-slate-300 dark:border-slate-700 pt-1.5 font-bold text-sm"><span>Balance Due</span><span className="font-mono tabular-nums">{formatMoney(challan.balanceCents, cur)}</span></div>
            </div>

            <div className="grid grid-cols-2 gap-8 pt-10 text-xs text-slate-500">
              <div className="border-t border-slate-400 pt-1.5">Accounts Officer Signature</div>
              <div className="border-t border-slate-400 pt-1.5">Bank / Cashier Stamp</div>
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Receipt Modal */}
      <Modal open={Boolean(receipt)} onClose={() => setReceipt(null)} title="Official Payment Receipt" maxWidthClass="max-w-lg" printable>
        {receipt && (
          <div className="space-y-5 print-sheet">
            <div className="flex items-center justify-between border-b border-slate-300 dark:border-slate-700 pb-3">
              <div>
                <h3 className="font-bold text-base">{profile?.schoolName}</h3>
                <p className="text-xs text-slate-500 font-mono">Official Fee Receipt · {receipt.receiptNo}</p>
              </div>
              <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">
                <Printer className="h-3.5 w-3.5" /> Print
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Student</span><span className="font-medium">{receipt.studentName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Admission No.</span><span className="font-mono">{receipt.admissionNo}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Paid Date</span><span className="font-mono">{receipt.paidDate}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="capitalize">{receipt.method.replace('_', ' ')}</span></div>
              {receipt.referenceNo && <div className="flex justify-between"><span className="text-slate-500">Reference</span><span className="font-mono">{receipt.referenceNo}</span></div>}
              <div className="flex justify-between border-t border-slate-300 dark:border-slate-700 pt-3 text-base font-bold">
                <span>Amount Received</span>
                <span className="font-mono tabular-nums">{formatMoney(receipt.amountCents, cur)}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-8 pt-10 text-xs text-slate-500">
              <div className="border-t border-slate-400 pt-1.5">Received By (Accounts)</div>
              <div className="border-t border-slate-400 pt-1.5">Parent / Payer Signature</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
