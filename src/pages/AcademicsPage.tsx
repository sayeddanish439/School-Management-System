import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightCircle, Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';

interface AcademicsOverview {
  academicYears: Array<{ id: number; name: string; startDate: string; endDate: string; isCurrent: boolean }>;
  terms: Array<{ id: number; academicYearId: number; name: string; startDate: string; endDate: string; isCurrent: boolean }>;
  holidays: Array<{ id: number; title: string; startDate: string; endDate: string }>;
  classes: Array<{ id: number; name: string; academicYearId: number; levelOrder: number; capacity: number }>;
  sections: Array<{ id: number; classId: number; name: string; capacity: number }>;
  subjects: Array<{ id: number; code: string; name: string; department: string | null; hasPractical: boolean; credits: number }>;
  gradingScales: Array<{ id: number; label: string; minPercent: number; maxPercent: number; gpaPoints: number; isPass: boolean }>;
  teacherAssignments: Array<{ id: number; staffName: string; className: string; sectionName: string; subjectName: string; isClassTeacher: boolean }>;
}

interface StaffOption {
  id: number;
  fullName: string;
}

interface StudentOption {
  id: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
  currentClass: string;
  currentSection: string;
  status: string;
}

export function AcademicsPage() {
  const { apiFetch, hasPermission } = useAuth();
  const [data, setData] = useState<AcademicsOverview | null>(null);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [studentList, setStudentList] = useState<StudentOption[]>([]);
  const [tab, setTab] = useState<'structure' | 'subjects' | 'assignments' | 'grading' | 'promote'>('structure');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [modal, setModal] = useState<null | 'year' | 'class' | 'section' | 'subject' | 'assign'>(null);

  const [yearForm, setYearForm] = useState({ name: '2027-2028', startDate: '2027-08-20', endDate: '2028-06-15', isCurrent: false });
  const [classForm, setClassForm] = useState({ academicYearId: 0, name: '', levelOrder: 1, capacity: 40 });
  const [sectionForm, setSectionForm] = useState({ classId: 0, name: 'A', capacity: 35 });
  const [subjectForm, setSubjectForm] = useState({ code: '', name: '', department: '', hasPractical: false, credits: 1 });
  const [assignForm, setAssignForm] = useState({ staffId: 0, sectionId: 0, subjectId: 0, academicYearId: 0, isClassTeacher: false });

  const [promoForm, setPromoForm] = useState({
    fromAcademicYearId: 0,
    toAcademicYearId: 0,
    toClassId: 0,
    toSectionId: 0,
  });
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);

  const canManage = hasPermission('academic.manage');
  const canPromote = hasPermission('students.promote');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<AcademicsOverview>('/api/academics/overview');
      setData(res);
      const curY = res.academicYears.find((y) => y.isCurrent) ?? res.academicYears[0];
      const nextY = res.academicYears.find((y) => y.id !== curY?.id) ?? res.academicYears[0];
      const firstClass = res.classes[0];
      const firstSec = firstClass ? res.sections.find((s) => s.classId === firstClass.id) : res.sections[0];
      setClassForm((f) => ({ ...f, academicYearId: f.academicYearId || (curY?.id ?? 0) }));
      setSectionForm((f) => ({ ...f, classId: f.classId || (firstClass?.id ?? 0) }));
      setAssignForm((f) => ({
        ...f,
        academicYearId: f.academicYearId || (curY?.id ?? 0),
        sectionId: f.sectionId || (firstSec?.id ?? 0),
        subjectId: f.subjectId || (res.subjects[0]?.id ?? 0),
      }));
      setPromoForm((f) => ({
        ...f,
        fromAcademicYearId: f.fromAcademicYearId || (curY?.id ?? 0),
        toAcademicYearId: f.toAcademicYearId || (nextY?.id ?? 0),
        toClassId: f.toClassId || (firstClass?.id ?? 0),
        toSectionId: f.toSectionId || (firstSec?.id ?? 0),
      }));

      if (canManage) {
        apiFetch<{ items: StaffOption[] }>('/api/staff')
          .then((st) => {
            setStaffList(st.items);
            if (st.items[0]) {
              setAssignForm((f) => ({ ...f, staffId: f.staffId || st.items[0].id }));
            }
          })
          .catch(() => {});
      }
      if (canPromote) {
        apiFetch<{ items: StudentOption[] }>('/api/students')
          .then((st) => setStudentList(st.items.filter((s) => s.status === 'active')))
          .catch(() => {});
      }
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Unable to load academic structure.' });
    }
  }, [apiFetch, canManage, canPromote]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitForm = async (url: string, body: unknown, successText: string) => {
    setMsg(null);
    try {
      await apiFetch(url, { method: 'POST', body: JSON.stringify(body) });
      setModal(null);
      setMsg({ type: 'ok', text: successText });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Action failed.' });
    }
  };

  const handlePromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0) {
      setMsg({ type: 'err', text: 'Select at least one student to promote.' });
      return;
    }
    setMsg(null);
    try {
      const res = await apiFetch<{ promotedCount: number }>('/api/academics/promote', {
        method: 'POST',
        body: JSON.stringify({ ...promoForm, studentIds: selectedStudentIds }),
      });
      setSelectedStudentIds([]);
      setMsg({
        type: 'ok',
        text: `Promoted ${res.promotedCount} student(s). Historical enrollment records remain preserved.`,
      });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Promotion failed.' });
    }
  };

  if (!data) return <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Academic Structure &amp; Promotion</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage years, classes, sections, subjects, teacher allocations, and non-destructive promotions.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setModal('year')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Year
            </button>
            <button type="button" onClick={() => setModal('class')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Class
            </button>
            <button type="button" onClick={() => setModal('section')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Section
            </button>
            <button type="button" onClick={() => setModal('subject')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Subject
            </button>
            <button type="button" onClick={() => setModal('assign')} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Assign Teacher
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div className={`rounded-lg border px-4 py-3 text-sm ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          {msg.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 w-fit">
        {([
          ['structure', 'Classes & Years'],
          ['subjects', 'Subjects'],
          ['assignments', 'Teacher Assignments'],
          ['grading', 'Grading Scale'],
          ...(canPromote ? [['promote', 'Promote Students'] as const] : []),
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'structure' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-semibold mb-3">Academic Years &amp; Terms</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.academicYears.map((y) => (
                <div key={y.id} className="py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">{y.name}</span>
                    <span className="text-xs text-slate-500">{y.isCurrent ? 'Current Year' : 'Archived / Planned'}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{y.startDate} to {y.endDate}</p>
                  <div className="mt-2 space-y-1">
                    {data.terms.filter((t) => t.academicYearId === y.id).map((t) => (
                      <p key={t.id} className="text-xs text-slate-600 dark:text-slate-400 pl-3">
                        {t.name} · {t.startDate} – {t.endDate} {t.isCurrent ? '(Active)' : ''}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-semibold mb-3">Classes &amp; Sections</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.classes.map((c) => {
                const secs = data.sections.filter((s) => s.classId === c.id);
                const yr = data.academicYears.find((y) => y.id === c.academicYearId);
                return (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-sm">{c.name}</p>
                      <p className="text-xs text-slate-500">{yr?.name ?? ''} · Capacity {c.capacity}</p>
                    </div>
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Sections: {secs.map((s) => s.name).join(', ') || 'None'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'subjects' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Department</th>
                <th className="px-4 py-2.5">Practical Lab</th>
                <th className="px-4 py-2.5 text-right">Credits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {data.subjects.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono text-xs">{s.code}</td>
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 text-slate-500">{s.department ?? '—'}</td>
                  <td className="px-4 py-3 text-xs">{s.hasPractical ? 'Yes' : 'Theory only'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{s.credits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'assignments' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="px-4 py-2.5">Teacher</th>
                <th className="px-4 py-2.5">Class &amp; Section</th>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {data.teacherAssignments.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-medium">{a.staffName}</td>
                  <td className="px-4 py-3">{a.className} · {a.sectionName}</td>
                  <td className="px-4 py-3">{a.subjectName}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{a.isClassTeacher ? 'Class Teacher' : 'Subject Teacher'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'grading' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="px-4 py-2.5">Grade</th>
                <th className="px-4 py-2.5 text-right">Range (%)</th>
                <th className="px-4 py-2.5 text-right">GPA Points</th>
                <th className="px-4 py-2.5">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {data.gradingScales.map((g) => (
                <tr key={g.id}>
                  <td className="px-4 py-3 font-semibold">{g.label}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{g.minPercent}% – {g.maxPercent}%</td>
                  <td className="px-4 py-3 text-right tabular-nums">{(g.gpaPoints / 100).toFixed(2)}</td>
                  <td className={`px-4 py-3 text-xs font-medium ${g.isPass ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {g.isPass ? 'Pass' : 'Fail'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'promote' && canPromote && (
        <form onSubmit={handlePromote} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Non-Destructive Student Promotion</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Promotes selected students to a different academic year while preserving past enrollment history and exam transcripts.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 block">From Academic Year</span>
              <select value={promoForm.fromAcademicYearId} onChange={(e) => setPromoForm({ ...promoForm, fromAcademicYearId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs">
                {data.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 block">To Academic Year</span>
              <select value={promoForm.toAcademicYearId} onChange={(e) => setPromoForm({ ...promoForm, toAcademicYearId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs">
                {data.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 block">Target Class</span>
              <select value={promoForm.toClassId} onChange={(e) => {
                const cid = Number(e.target.value);
                const firstSec = data.sections.find((s) => s.classId === cid);
                setPromoForm({ ...promoForm, toClassId: cid, toSectionId: firstSec?.id ?? 0 });
              }} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs">
                {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 block">Target Section</span>
              <select value={promoForm.toSectionId} onChange={(e) => setPromoForm({ ...promoForm, toSectionId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs">
                {data.sections.filter((s) => s.classId === promoForm.toClassId).map((s) => <option key={s.id} value={s.id}>Section {s.name}</option>)}
              </select>
            </label>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-64 overflow-y-auto">
            {studentList.map((st) => {
              const checked = selectedStudentIds.includes(st.id);
              return (
                <label key={st.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedStudentIds((prev) =>
                          checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                        )
                      }
                    />
                    <span className="font-medium">{st.firstName} {st.lastName}</span>
                    <span className="font-mono text-slate-500">{st.admissionNo}</span>
                  </span>
                  <span className="text-slate-500">{st.currentClass} {st.currentSection}</span>
                </label>
              );
            })}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 tabular-nums">{selectedStudentIds.length} student(s) selected</span>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white">
              <ArrowRightCircle className="h-3.5 w-3.5" />
              Promote Selected
            </button>
          </div>
        </form>
      )}

      {/* Modals */}
      <Modal open={modal === 'year'} onClose={() => setModal(null)} title="Create Academic Year">
        <form onSubmit={(e) => { e.preventDefault(); void submitForm('/api/academics/years', yearForm, 'Academic year created.'); }} className="space-y-3">
          <input required placeholder="2027-2028" value={yearForm.name} onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required type="date" value={yearForm.startDate} onChange={(e) => setYearForm({ ...yearForm, startDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required type="date" value={yearForm.endDate} onChange={(e) => setYearForm({ ...yearForm, endDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={yearForm.isCurrent} onChange={(e) => setYearForm({ ...yearForm, isCurrent: e.target.checked })} /> Set as current academic year</label>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Year</button></div>
        </form>
      </Modal>

      <Modal open={modal === 'class'} onClose={() => setModal(null)} title="Add Class">
        <form onSubmit={(e) => { e.preventDefault(); void submitForm('/api/academics/classes', classForm, 'Class created.'); }} className="space-y-3">
          <select value={classForm.academicYearId} onChange={(e) => setClassForm({ ...classForm, academicYearId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {data.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
          </select>
          <input required placeholder="e.g., Grade 12" value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" min={1} max={20} placeholder="Level order" value={classForm.levelOrder} onChange={(e) => setClassForm({ ...classForm, levelOrder: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required type="number" min={5} max={500} placeholder="Capacity" value={classForm.capacity} onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Class</button></div>
        </form>
      </Modal>

      <Modal open={modal === 'section'} onClose={() => setModal(null)} title="Add Section">
        <form onSubmit={(e) => { e.preventDefault(); void submitForm('/api/academics/sections', sectionForm, 'Section created.'); }} className="space-y-3">
          <select value={sectionForm.classId} onChange={(e) => setSectionForm({ ...sectionForm, classId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Section name (e.g., C)" value={sectionForm.name} onChange={(e) => setSectionForm({ ...sectionForm, name: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required type="number" min={5} max={120} value={sectionForm.capacity} onChange={(e) => setSectionForm({ ...sectionForm, capacity: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Section</button></div>
        </form>
      </Modal>

      <Modal open={modal === 'subject'} onClose={() => setModal(null)} title="Add Subject">
        <form onSubmit={(e) => { e.preventDefault(); void submitForm('/api/academics/subjects', subjectForm, 'Subject created.'); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Code (e.g., CS-201)" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required placeholder="Subject Name" value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Department" value={subjectForm.department} onChange={(e) => setSubjectForm({ ...subjectForm, department: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required type="number" min={1} max={12} value={subjectForm.credits} onChange={(e) => setSubjectForm({ ...subjectForm, credits: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={subjectForm.hasPractical} onChange={(e) => setSubjectForm({ ...subjectForm, hasPractical: e.target.checked })} /> Includes practical / lab assessment</label>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Subject</button></div>
        </form>
      </Modal>

      <Modal open={modal === 'assign'} onClose={() => setModal(null)} title="Assign Teacher to Section & Subject">
        <form onSubmit={(e) => { e.preventDefault(); void submitForm('/api/academics/teacher-assignments', assignForm, 'Teacher assigned.'); }} className="space-y-3">
          <select value={assignForm.staffId} onChange={(e) => setAssignForm({ ...assignForm, staffId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {staffList.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
          </select>
          <select value={assignForm.sectionId} onChange={(e) => setAssignForm({ ...assignForm, sectionId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {data.sections.map((s) => <option key={s.id} value={s.id}>{data.classes.find((c) => c.id === s.classId)?.name} · Section {s.name}</option>)}
          </select>
          <select value={assignForm.subjectId} onChange={(e) => setAssignForm({ ...assignForm, subjectId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={assignForm.isClassTeacher} onChange={(e) => setAssignForm({ ...assignForm, isClassTeacher: e.target.checked })} /> Designate as Class Teacher</label>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Assign Teacher</button></div>
        </form>
      </Modal>
    </div>
  );
}
