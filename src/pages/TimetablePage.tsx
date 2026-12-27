import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const PERIODS = [1, 2, 3, 4, 5, 6];

interface Slot {
  id: number;
  sectionId: number;
  staffId: number;
  className: string;
  sectionName: string;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  classroomName: string;
  dayOfWeek: number;
  periodNo: number;
  startTime: string;
  endTime: string;
}

export function TimetablePage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [slots, setSlots] = useState<Slot[]>([]);
  const [meta, setMeta] = useState<{
    academicYears: Array<{ id: number; name: string; isCurrent: boolean }>;
    sections: Array<{ id: number; classId: number; name: string }>;
    classes: Array<{ id: number; name: string }>;
    subjects: Array<{ id: number; name: string }>;
    classrooms: Array<{ id: number; name: string }>;
  }>({ academicYears: [], sections: [], classes: [], subjects: [], classrooms: [] });
  const [staffList, setStaffList] = useState<Array<{ id: number; fullName: string }>>([]);
  const [viewMode, setViewMode] = useState<'all' | 'section' | 'teacher'>('all');
  const [sectionFilter, setSectionFilter] = useState<number>(0);
  const [teacherFilter, setTeacherFilter] = useState<number>(0);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [form, setForm] = useState({
    academicYearId: 0,
    sectionId: 0,
    subjectId: 0,
    staffId: 0,
    classroomId: 0,
    dayOfWeek: 1,
    periodNo: 3,
    startTime: '10:25',
    endTime: '11:10',
  });

  const load = useCallback(async () => {
    try {
      const [tt, ac, st] = await Promise.all([
        apiFetch<{ items: Slot[] }>('/api/timetable'),
        apiFetch<typeof meta>('/api/academics/overview'),
        apiFetch<{ items: Array<{ id: number; fullName: string }> }>('/api/staff'),
      ]);
      setSlots(tt.items);
      setMeta(ac);
      setStaffList(st.items);
      const curYear = ac.academicYears.find((y) => y.isCurrent) ?? ac.academicYears[0];
      setSectionFilter((prev) => prev || (ac.sections[0]?.id ?? 0));
      setTeacherFilter((prev) => prev || (st.items[0]?.id ?? 0));
      setForm((f) => ({
        ...f,
        academicYearId: f.academicYearId || (curYear?.id ?? 0),
        sectionId: f.sectionId || (ac.sections[0]?.id ?? 0),
        subjectId: f.subjectId || (ac.subjects[0]?.id ?? 0),
        classroomId: f.classroomId || (ac.classrooms[0]?.id ?? 0),
        staffId: f.staffId || (st.items[0]?.id ?? 0),
      }));
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Unable to load timetable.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/timetable', { method: 'POST', body: JSON.stringify(form) });
      setOpen(false);
      setMsg({ type: 'ok', text: 'Timetable entry scheduled with zero conflicts.' });
      await load();
    } catch (e2) {
      setMsg({ type: 'err', text: e2 instanceof Error ? e2.message : 'Conflict detected.' });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/timetable/${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to delete entry.' });
    }
  };

  const canManage = hasPermission('timetable.manage');

  const visibleSlots = slots.filter((s) => {
    if (viewMode === 'section' && sectionFilter) return s.sectionId === sectionFilter;
    if (viewMode === 'teacher' && teacherFilter) return s.staffId === teacherFilter;
    return true;
  });

  const currentYearName = meta.academicYears.find((y) => y.isCurrent)?.name ?? meta.academicYears[0]?.name ?? '';
  const activeSectionObj = meta.sections.find((s) => s.id === sectionFilter);
  const activeClassObj = activeSectionObj ? meta.classes.find((c) => c.id === activeSectionObj.classId) : undefined;
  const activeTeacherObj = staffList.find((t) => t.id === teacherFilter);

  const printHeading =
    viewMode === 'section' && activeSectionObj
      ? `${activeClassObj?.name ?? 'Class'} · Section ${activeSectionObj.name} — Timetable`
      : viewMode === 'teacher' && activeTeacherObj
      ? `${activeTeacherObj.fullName} — Teaching Timetable`
      : 'Master Weekly Timetable (All Sections)';

  return (
    <div className="space-y-5">
      {/* Print-only Header */}
      <div className="print-only hidden border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
              {profile?.schoolName ?? 'Oakridge Academy'}
            </p>
            <h1 className="text-xl font-bold text-slate-900 mt-0.5">{printHeading}</h1>
          </div>
          <div className="text-right text-xs text-slate-600 tabular-nums">
            {currentYearName && <p>Academic Year: {currentYearName}</p>}
            <p>Printed: {new Date().toISOString().slice(0, 10)}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Timetable Builder</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Enforces automatic conflict detection across teachers, classrooms, and sections.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5">
            {([
              ['all', 'All Sections'],
              ['section', 'By Class'],
              ['teacher', 'By Teacher'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewMode(key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === key
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode === 'section' && (
            <select
              aria-label="Filter by class and section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
            >
              {meta.sections.map((s) => {
                const cls = meta.classes.find((c) => c.id === s.classId);
                return (
                  <option key={s.id} value={s.id}>
                    {cls?.name ?? ''} · Section {s.name}
                  </option>
                );
              })}
            </select>
          )}

          {viewMode === 'teacher' && (
            <select
              aria-label="Filter by teacher"
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
            >
              {staffList.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Timetable
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Schedule Period
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className={`no-print rounded-lg border px-4 py-3 text-sm ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          {msg.text}
        </div>
      )}

      <div className="print-sheet rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[760px] print:min-w-0 text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <th className="px-3 py-2.5 w-24">Period</th>
              {[1, 2, 3, 4, 5].map((d) => (
                <th key={d} className="px-3 py-2.5">{DAYS[d]}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {PERIODS.map((p) => (
              <tr key={p}>
                <td className="px-3 py-4 text-xs font-semibold text-slate-500 tabular-nums align-top whitespace-nowrap">
                  Period {p}
                </td>
                {[1, 2, 3, 4, 5].map((d) => {
                  const cellSlots = visibleSlots.filter((s) => s.dayOfWeek === d && s.periodNo === p);
                  return (
                    <td key={d} className="px-3 py-3 align-top">
                      <div className="space-y-2">
                        {cellSlots.map((s) => (
                          <div key={s.id} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">{s.subjectName}</span>
                              {canManage && (
                                <button type="button" onClick={() => handleDelete(s.id)} aria-label="Remove slot" className="no-print text-slate-400 hover:text-red-600">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="text-slate-500 mt-0.5">{s.className} {s.sectionName} · {s.classroomName}</p>
                            {viewMode !== 'teacher' && <p className="text-slate-500">{s.teacherName}</p>}
                            <p className="text-slate-400 font-mono mt-1 tabular-nums">{s.startTime}–{s.endTime}</p>
                          </div>
                        ))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {visibleSlots.length === 0 && (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            No scheduled periods match this filter.
          </div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Schedule Timetable Slot">
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Day</label>
              <select value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Period</label>
              <select value={form.periodNo} onChange={(e) => setForm({ ...form, periodNo: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {PERIODS.map((p) => <option key={p} value={p}>Period {p}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Section</label>
              <select value={form.sectionId} onChange={(e) => setForm({ ...form, sectionId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {meta.sections.map((s) => <option key={s.id} value={s.id}>{meta.classes.find((c) => c.id === s.classId)?.name} {s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Subject</label>
              <select value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {meta.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Teacher</label>
              <select value={form.staffId} onChange={(e) => setForm({ ...form, staffId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Classroom</label>
              <select value={form.classroomId} onChange={(e) => setForm({ ...form, classroomId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {meta.classrooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Save Slot</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
