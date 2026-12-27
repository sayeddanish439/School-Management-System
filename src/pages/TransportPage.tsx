import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatMoney } from '../shared/types.ts';

interface TransportPayload {
  routes: Array<{ id: number; code: string; name: string; stopsJson: string[]; monthlyFeeCents: number }>;
  vehicles: Array<{ id: number; registrationNo: string; model: string; capacity: number; status: string }>;
  drivers: Array<{ id: number; fullName: string; licenseNo: string; phone: string }>;
  assignments: Array<{ id: number; studentName: string; admissionNo: string; routeName: string; stopName: string; monthlyFeeCents: number }>;
}

export function TransportPage() {
  const { apiFetch, profile } = useAuth();
  const [data, setData] = useState<TransportPayload | null>(null);
  const cur = profile?.currencyCode ?? 'USD';

  useEffect(() => {
    apiFetch<TransportPayload>('/api/transport/overview').then(setData).catch(() => {});
  }, [apiFetch]);

  if (!data) return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Transport &amp; Fleet</h2>
        <p className="text-sm text-slate-500">Bus routes, stops, vehicles, drivers, and fee-linked student assignments.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-semibold">Routes &amp; Monthly Fees</h3>
          {data.routes.map((r) => (
            <div key={r.id} className="border-t border-slate-100 dark:border-slate-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{r.code} · {r.name}</span>
                <span className="text-sm font-semibold tabular-nums">{formatMoney(r.monthlyFeeCents, cur)}/mo</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">Stops: {r.stopsJson.join(' → ')}</p>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-semibold">Vehicles &amp; Drivers</h3>
          {data.vehicles.map((v) => (
            <div key={v.id} className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between text-sm">
              <div>
                <p className="font-medium font-mono text-xs">{v.registrationNo}</p>
                <p className="text-xs text-slate-500">{v.model} · Capacity {v.capacity}</p>
              </div>
              <span className="text-xs font-medium capitalize text-emerald-700 dark:text-emerald-400">{v.status}</span>
            </div>
          ))}
          <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
            <h4 className="text-xs font-semibold text-slate-500 mb-2">Drivers</h4>
            {data.drivers.map((d) => (
              <p key={d.id} className="text-xs text-slate-600 dark:text-slate-300 py-1">
                {d.fullName} · License {d.licenseNo} · {d.phone}
              </p>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-sm font-semibold">Student Transport Assignments</div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-500">
              <th className="px-4 py-2.5">Student</th>
              <th className="px-4 py-2.5">Route</th>
              <th className="px-4 py-2.5">Pickup Stop</th>
              <th className="px-4 py-2.5 text-right">Monthly Fee</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.assignments.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">{a.studentName} <span className="text-xs text-slate-500 font-mono ml-1">{a.admissionNo}</span></td>
                <td className="px-4 py-3">{a.routeName}</td>
                <td className="px-4 py-3 text-slate-500">{a.stopName}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatMoney(a.monthlyFeeCents, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
