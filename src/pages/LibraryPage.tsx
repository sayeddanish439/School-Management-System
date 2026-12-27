import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookPlus, Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';
import { formatMoney } from '../shared/types.ts';

interface LibraryPayload {
  books: Array<{
    id: number;
    isbn: string;
    title: string;
    author: string;
    category: string;
    shelfLocation: string | null;
    copies: Array<{ id: number; barcode: string; status: string }>;
  }>;
  loans: Array<{
    id: number;
    barcode: string;
    bookTitle: string;
    borrowerName: string;
    issuedDate: string;
    dueDate: string;
    returnedDate: string | null;
    status: string;
  }>;
  fines: Array<{ id: number; loanId: number; amountCents: number; reason: string; status: string }>;
}

interface StudentOpt {
  id: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
}

export function LibraryPage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [data, setData] = useState<LibraryPayload | null>(null);
  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [loanOpen, setLoanOpen] = useState(false);

  const [bookForm, setBookForm] = useState({
    isbn: '',
    title: '',
    author: '',
    category: 'General',
    shelfLocation: '',
    initialCopies: 2,
  });

  const defaultDue = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const [loanForm, setLoanForm] = useState({
    copyId: 0,
    studentId: 0,
    dueDate: defaultDue,
  });

  const canManage = hasPermission('library.manage');
  const cur = profile?.currencyCode ?? 'USD';

  const load = useCallback(async () => {
    const res = await apiFetch<LibraryPayload>('/api/library/overview');
    setData(res);
    if (canManage) {
      try {
        const st = await apiFetch<{ items: StudentOpt[] }>('/api/students');
        setStudents(st.items);
        setLoanForm((f) => ({ ...f, studentId: f.studentId || (st.items[0]?.id ?? 0) }));
      } catch {
        // Librarian may rely on existing students list if restricted
      }
    }
  }, [apiFetch, canManage]);

  useEffect(() => {
    void load().catch((err) =>
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load library.' }),
    );
  }, [load]);

  const availableCopies = useMemo(() => {
    if (!data) return [];
    const list: Array<{ id: number; label: string }> = [];
    for (const b of data.books) {
      for (const c of b.copies) {
        if (c.status === 'available') {
          list.push({ id: c.id, label: `${b.title} — ${c.barcode}` });
        }
      }
    }
    return list;
  }, [data]);

  useEffect(() => {
    if (availableCopies.length > 0 && !availableCopies.some((c) => c.id === loanForm.copyId)) {
      setLoanForm((f) => ({ ...f, copyId: availableCopies[0].id }));
    }
  }, [availableCopies, loanForm.copyId]);

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          ...bookForm,
          initialCopies: Number(bookForm.initialCopies),
        }),
      });
      setBookOpen(false);
      setBookForm({ isbn: '', title: '', author: '', category: 'General', shelfLocation: '', initialCopies: 2 });
      setMsg({ type: 'ok', text: 'Book title and barcoded copies added to catalog.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add book.' });
    }
  };

  const handleIssueLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/library/loans', {
        method: 'POST',
        body: JSON.stringify(loanForm),
      });
      setLoanOpen(false);
      setMsg({ type: 'ok', text: 'Book loan issued.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to issue loan.' });
    }
  };

  const handleReturn = async (loanId: number) => {
    setMsg(null);
    try {
      const res = await apiFetch<{ overdueDays: number }>(`/api/library/loans/${loanId}/return`, { method: 'POST' });
      setMsg({
        type: 'ok',
        text: res.overdueDays > 0 ? `Book returned (${res.overdueDays} day overdue fine assessed).` : 'Book returned cleanly.',
      });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Return failed.' });
    }
  };

  if (!data) {
    return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Library Management</h2>
          <p className="text-sm text-slate-500">Catalog titles, physical barcoded copies, active loans, returns, and overdue fines.</p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={availableCopies.length === 0 || students.length === 0}
              onClick={() => setLoanOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45 whitespace-nowrap"
            >
              <BookPlus className="h-3.5 w-3.5" />
              Issue Loan
            </button>
            <button
              type="button"
              onClick={() => setBookOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Book
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-700 dark:bg-red-950/30 dark:border-red-900 dark:text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 font-semibold text-sm">Catalog ({data.books.length} titles)</div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-500">
              <th className="px-4 py-2.5">Title &amp; Author</th>
              <th className="px-4 py-2.5">ISBN</th>
              <th className="px-4 py-2.5">Shelf</th>
              <th className="px-4 py-2.5 text-right">Available / Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.books.map((b) => {
              const avail = b.copies.filter((c) => c.status === 'available').length;
              return (
                <tr key={b.id}>
                  <td className="px-4 py-3"><p className="font-medium">{b.title}</p><p className="text-xs text-slate-500">{b.author} · {b.category}</p></td>
                  <td className="px-4 py-3 font-mono text-xs">{b.isbn}</td>
                  <td className="px-4 py-3 text-xs">{b.shelfLocation ?? '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{avail} / {b.copies.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-3">Active &amp; Recent Loans</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.loans.map((l) => (
              <div key={l.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">{l.bookTitle}</p>
                  <p className="text-xs text-slate-500 tabular-nums">{l.borrowerName} · {l.barcode} · Due {l.dueDate}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold capitalize ${l.status === 'overdue' ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>{l.status}</span>
                  {canManage && l.status !== 'returned' && (
                    <button type="button" onClick={() => handleReturn(l.id)} className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium">
                      Return
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-3">Overdue Fines</h3>
          {data.fines.length === 0 ? (
            <p className="text-sm text-slate-500">No fines recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.fines.map((f) => (
                <div key={f.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium">{f.reason}</p>
                    <p className="text-xs text-slate-500 capitalize">Status: {f.status}</p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatMoney(f.amountCents, cur)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Add Book Modal */}
      <Modal open={bookOpen} onClose={() => setBookOpen(false)} title="Add Book to Catalog">
        <form onSubmit={handleAddBook} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ISBN</label>
              <input required minLength={4} value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} placeholder="978-0-13-110362-7" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Category</label>
              <input required value={bookForm.category} onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })} placeholder="Science" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Title</label>
            <input required minLength={2} value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Author</label>
            <input required minLength={2} value={bookForm.author} onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Shelf Location</label>
              <input value={bookForm.shelfLocation} onChange={(e) => setBookForm({ ...bookForm, shelfLocation: e.target.value })} placeholder="A-12" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Initial Copies</label>
              <input required type="number" min={1} max={20} value={bookForm.initialCopies} onChange={(e) => setBookForm({ ...bookForm, initialCopies: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBookOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Add Book</button>
          </div>
        </form>
      </Modal>

      {/* Issue Loan Modal */}
      <Modal open={loanOpen} onClose={() => setLoanOpen(false)} title="Issue Book Loan">
        <form onSubmit={handleIssueLoan} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Available Copy</label>
            <select
              value={loanForm.copyId}
              onChange={(e) => setLoanForm({ ...loanForm, copyId: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {availableCopies.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Student</label>
            <select
              value={loanForm.studentId}
              onChange={(e) => setLoanForm({ ...loanForm, studentId: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNo})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Due Date</label>
            <input required type="date" value={loanForm.dueDate} onChange={(e) => setLoanForm({ ...loanForm, dueDate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLoanOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Issue Loan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
