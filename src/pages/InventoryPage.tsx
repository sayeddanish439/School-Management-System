import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatMoney } from '../shared/types.ts';

interface InventoryPayload {
  assets: Array<{ id: number; assetCode: string; name: string; category: string; quantity: number; minThreshold: number; location: string | null; condition: string; unitValueCents: number }>;
  movements: Array<{ id: number; assetName: string; movementType: string; quantityDelta: number; notes: string | null; createdAt: string }>;
}

export function InventoryPage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [data, setData] = useState<InventoryPayload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const cur = profile?.currencyCode ?? 'USD';
  const canManage = hasPermission('inventory.manage');

  const load = useCallback(async () => {
    const res = await apiFetch<InventoryPayload>('/api/inventory/overview');
    setData(res);
  }, [apiFetch]);

  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const adjust = async (assetId: number, movementType: 'in' | 'out', delta: number) => {
    await apiFetch('/api/inventory/movements', {
      method: 'POST',
      body: JSON.stringify({ assetId, movementType, quantityDelta: delta, notes: movementType === 'in' ? 'Restocked' : 'Issued' }),
    });
    setMsg('Stock movement recorded.');
    await load();
  };

  if (!data) return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Inventory &amp; Assets</h2>
        <p className="text-sm text-slate-500">Asset tracking, stock levels, low-stock alerts, and audit movements.</p>
      </div>
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 px-4 py-3 text-sm">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-500">
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Asset</th>
              <th className="px-4 py-2.5">Location</th>
              <th className="px-4 py-2.5 text-right">Unit Value</th>
              <th className="px-4 py-2.5 text-right">Stock</th>
              {canManage && <th className="px-4 py-2.5 text-right">Adjust</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.assets.map((a) => {
              const low = a.quantity <= a.minThreshold;
              return (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-mono text-xs">{a.assetCode}</td>
                  <td className="px-4 py-3"><p className="font-medium">{a.name}</p><p className="text-xs text-slate-500">{a.category}</p></td>
                  <td className="px-4 py-3 text-slate-500 text-xs">{a.location ?? '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatMoney(a.unitValueCents, cur)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className={low ? 'text-red-600 dark:text-red-400 font-semibold' : 'font-semibold'}>{a.quantity}</span>
                    {low && <span className="ml-1.5 text-xs text-red-600 dark:text-red-400">(Low)</span>}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button type="button" onClick={() => adjust(a.id, 'in', 1)} className="rounded border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-xs">+1</button>
                      <button type="button" disabled={a.quantity === 0} onClick={() => adjust(a.id, 'out', -1)} className="rounded border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-xs disabled:opacity-40">-1</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="text-sm font-semibold mb-3">Recent Stock Movements</h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.movements.map((m) => (
            <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
              <div>
                <span className="font-medium text-slate-900 dark:text-slate-100">{m.assetName}</span>
                <span className="ml-2 text-slate-500">{m.movementType} · {m.notes ?? ''}</span>
              </div>
              <span className="font-mono tabular-nums font-semibold">
                {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
