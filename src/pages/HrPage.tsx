import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Printer } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';
import { formatMoney } from '../shared/types.ts';

interface StaffRow {
  id: number;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  leaveBalanceDays: number;
  baseSalaryCents: number | null;
}

interface PayrollRow {
  id: number;
  staffId: number;
  staffName: string;
  designation: string;
  periodMonth: string;
  baseSalaryCents: number;
  allowancesCents: number;
  deductionsCents: number;
  netPayCents: number;
  status: string;
  paidDate: string | null;
}

interface HrOverview {
  leaves: Array<{
    id: number;
    staffName: string;
    department: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    daysCount: number;
    reason: string;
    status: string;
  }>;
  payroll: PayrollRow[];
  canSeePayroll: boolean;
}

export function HrPage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [hr, setHr] = useState<HrOverview | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [payslip, setPayslip] = useState<PayrollRow | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [leaveForm, setLeaveForm] = useState({
    staffId: 0,
    leaveType: 'casual' as 'sick' | 'casual' | 'annual' | 'unpaid',
    startDate: today,
    endDate: today,
    reason: '',
  });

  const cur = profile?.currencyCode ?? 'USD';
  const canLeave = hasPermission('leave.manage');
  const canPay = hasPermission('payroll.manage');
  const canSubmitLeave = canLeave || Boolean(profile?.staffId);

  const load = useCallback(async () => {
    const [st, ov] = await Promise.all([
      apiFetch<{ items: StaffRow[] }>('/api/staff'),
      apiFetch<HrOverview>('/api/hr/overview'),
    ]);
    setStaff(st.items);
    setHr(ov);
    setLeaveForm((f) => ({
      ...f,
      staffId: f.staffId || (profile?.staffId ?? st.items[0]?.id ?? 0),
    }));
  }, [apiFetch, profile?.staffId]);

  useEffect(() => {
    void load().catch((err) =>
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load HR data.' }),
    );
  }, [load]);

  const computeDays = () => {
    const s = new Date(`${leaveForm.startDate}T00:00:00Z`).getTime();
    const e = new Date(`${leaveForm.endDate}T00:00:00Z`).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
    return Math.floor((e - s) / 86_400_000) + 1;
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/hr/leaves', {
        method: 'POST',
        body: JSON.stringify({
          staffId: canLeave && leaveForm.staffId ? leaveForm.staffId : undefined,
          leaveType: leaveForm.leaveType,
          startDate: leaveForm.startDate,
          endDate: leaveForm.endDate,
          reason: leaveForm.reason,
        }),
      });
      setLeaveOpen(false);
      setLeaveForm((f) => ({ ...f, reason: '' }));
      setMsg({ type: 'ok', text: 'Leave request submitted for review.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to submit leave request.' });
    }
  };

  const decideLeave = async (id: number, status: 'approved' | 'rejected') => {
    setMsg(null);
    try {
      await apiFetch(`/api/hr/leaves/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMsg({ type: 'ok', text: `Leave request ${status}.` });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update leave request.' });
    }
  };

  const markPaid = async (id: number) => {
    setMsg(null);
    try {
      await apiFetch(`/api/hr/payroll/${id}/mark-paid`, { method: 'PATCH' });
      setMsg({ type: 'ok', text: 'Payroll record marked as paid.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update payroll record.' });
    }
  };

  if (!hr) {
    return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">HR, Leave &amp; Payroll</h2>
          <p className="text-sm text-slate-500">Staff records, leave requests and approvals, and printable salary slips.</p>
        </div>
        {canSubmitLeave && (
          <button
            type="button"
            onClick={() => setLeaveOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white whitespace-nowrap"
          >
            <CalendarPlus className="h-4 w-4" />
            Request Leave
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`no-print rounded-lg border px-4 py-3 text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-700 dark:bg-red-950/30 dark:border-red-900 dark:text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto no-print">
        <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-sm font-semibold">Staff Directory</div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-500">
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Department &amp; Role</th>
              <th className="px-4 py-2.5 text-right">Leave Balance</th>
              {hr.canSeePayroll && <th className="px-4 py-2.5 text-right">Base Salary</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {staff.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-mono text-xs">{s.employeeCode}</td>
                <td className="px-4 py-3 font-medium">{s.fullName}</td>
                <td className="px-4 py-3 text-slate-500">{s.department} · {s.designation}</td>
                <td className="px-4 py-3 text-right tabular-nums">{s.leaveBalanceDays} days</td>
                {hr.canSeePayroll && (
                  <td className="px-4 py-3 text-right tabular-nums font-medium">
                    {s.baseSalaryCents != null ? formatMoney(s.baseSalaryCents, cur) : 'Restricted'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 no-print">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold">Leave Requests ({hr.leaves.length})</h3>
        </div>
        {hr.leaves.length === 0 ? (
          <p className="text-sm text-slate-500">No leave requests recorded.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {hr.leaves.map((l) => (
              <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">
                    {l.staffName}{' '}
                    <span className="text-xs text-slate-500 capitalize">({l.leaveType}, {l.daysCount} day{l.daysCount === 1 ? '' : 's'})</span>
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">{l.startDate} – {l.endDate} · {l.reason}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold capitalize ${
                      l.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : l.status === 'rejected'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {l.status}
                  </span>
                  {canLeave && l.status === 'pending' && (
                    <>
                      <button type="button" onClick={() => decideLeave(l.id, 'approved')} className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white">Approve</button>
                      <button type="button" onClick={() => decideLeave(l.id, 'rejected')} className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium">Reject</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {hr.canSeePayroll && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto no-print">
          <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-sm font-semibold">Payroll Ledger (Restricted Access)</div>
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-500">
                <th className="px-4 py-2.5">Month</th>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5 text-right">Base</th>
                <th className="px-4 py-2.5 text-right">Net Pay</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {hr.payroll.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums">{p.periodMonth}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{p.staffName}</p>
                    <p className="text-xs text-slate-500">{p.designation}</p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs text-slate-500">{formatMoney(p.baseSalaryCents, cur)}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold">{formatMoney(p.netPayCents, cur)}</td>
                  <td className="px-4 py-3 text-xs capitalize">
                    <span className={p.status === 'paid' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPayslip(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Payslip
                      </button>
                      {canPay && p.status !== 'paid' && (
                        <button type="button" onClick={() => markPaid(p.id)} className="rounded-md bg-slate-900 dark:bg-blue-600 px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap">
                          Mark Paid
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Submit Leave Request Modal */}
      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Submit Leave Request">
        <form onSubmit={handleSubmitLeave} className="space-y-3">
          {canLeave && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Staff Member</label>
              <select
                value={leaveForm.staffId}
                onChange={(e) => setLeaveForm({ ...leaveForm, staffId: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.department} · {s.leaveBalanceDays}d left)
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Leave Type</label>
            <select
              value={leaveForm.leaveType}
              onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value as 'sick' | 'casual' | 'annual' | 'unpaid' })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="casual">Casual Leave</option>
              <option value="sick">Sick Leave</option>
              <option value="annual">Annual Leave</option>
              <option value="unpaid">Unpaid Leave</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Start Date</label>
              <input required type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Date</label>
              <input required type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            Duration: <strong className="text-slate-900 dark:text-slate-100">{computeDays()} day(s)</strong>
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason</label>
            <textarea required rows={3} minLength={3} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="Briefly describe the reason for leave..." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLeaveOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={computeDays() === 0} className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-45">Submit Request</button>
          </div>
        </form>
      </Modal>

      {/* Printable Salary Slip Modal */}
      <Modal
        open={Boolean(payslip)}
        onClose={() => setPayslip(null)}
        title="Official Salary Slip"
        maxWidthClass="max-w-lg"
        printable
      >
        {payslip && (
          <div className="space-y-5 text-slate-900 dark:text-slate-100">
            <div className="border-b-2 border-slate-900 dark:border-slate-200 pb-3 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Payroll Voucher</p>
                <h3 className="text-lg font-bold mt-0.5">{profile?.schoolName ?? 'Oakridge Academy'}</h3>
                <p className="text-xs text-slate-500">Pay Period: {payslip.periodMonth}</p>
              </div>
              <div className="text-right text-xs font-mono tabular-nums space-y-0.5">
                <p className="font-semibold">Slip #PAY-{payslip.id}</p>
                <p className="capitalize font-sans text-slate-600 dark:text-slate-300">Status: {payslip.status}</p>
                {payslip.paidDate && <p className="text-slate-500">Paid: {payslip.paidDate}</p>}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500 uppercase tracking-wider text-[10px]">Employee</p>
                <p className="text-sm font-semibold mt-0.5">{payslip.staffName}</p>
              </div>
              <div>
                <p className="text-slate-500 uppercase tracking-wider text-[10px]">Designation</p>
                <p className="text-sm font-medium mt-0.5">{payslip.designation}</p>
              </div>
            </div>

            <table className="w-full text-sm border border-slate-200 dark:border-slate-700">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                <tr>
                  <td className="px-3 py-2">Base Salary</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(payslip.baseSalaryCents, cur)}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2">Allowances</td>
                  <td className="px-3 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    +{formatMoney(payslip.allowancesCents, cur)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2">Deductions</td>
                  <td className="px-3 py-2 text-right tabular-nums text-red-600 dark:text-red-400">
                    −{formatMoney(payslip.deductionsCents, cur)}
                  </td>
                </tr>
                <tr className="bg-slate-50 dark:bg-slate-800 font-semibold">
                  <td className="px-3 py-2.5">Net Pay</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-base">{formatMoney(payslip.netPayCents, cur)}</td>
                </tr>
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-8 pt-8 text-center text-xs">
              <div className="border-t border-slate-400 pt-2">Employee Signature</div>
              <div className="border-t border-slate-400 pt-2">Accounts / Principal</div>
            </div>

            <div className="flex justify-end gap-2 pt-1 no-print">
              <button type="button" onClick={() => setPayslip(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Close</button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white"
              >
                <Printer className="h-4 w-4" />
                Print Salary Slip
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
