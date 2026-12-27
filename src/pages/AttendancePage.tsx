import React, { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Plus, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { Modal } from '../components/Modal.tsx';

interface AttendanceRow {
  id: number;
  studentId: number;
  sectionId: number;
  admissionNo: string;
  studentName: string;
  className: string;
  sectionName: string;
  date: string;
  status: string;
  remarks: string | null;
}

interface AssignmentRow {
  id: number;
  sectionId: number;
  className: string;
  sectionName: string;
  subjectName: string;
  teacherName: string;
  title: string;
  instructions: string;
  dueDate: string;
  maxMarks: number;
  submissions: Array<{
    id: number;
    studentName: string;
    content: string;
    marksAwarded: number | null;
    feedback: string | null;
    status: string;
  }>;
}

interface LessonPlanRow {
  id: number;
  className: string;
  sectionName: string;
  subjectName: string;
  teacherName: string;
  title: string;
  objectives: string;
  lessonDate: string;
  status: string;
}

export function AttendancePage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [tab, setTab] = useState<'attendance' | 'assignments' | 'lessons'>('attendance');
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [lessons, setLessons] = useState<LessonPlanRow[]>([]);
  const [sections, setSections] = useState<Array<{ id: number; name: string; classId: number }>>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [markSectionId, setMarkSectionId] = useState<number>(0);
  const [markDate, setMarkDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [roster, setRoster] = useState<Array<{ studentId: number; studentName: string; admissionNo: string }>>([]);
  const [draft, setDraft] = useState<Record<number, 'present' | 'absent' | 'late' | 'excused'>>({});
  const [attSearch, setAttSearch] = useState('');
  const [attFilter, setAttFilter] = useState<'all' | 'present' | 'absent' | 'late' | 'excused'>('all');
  const [hadSavedRecords, setHadSavedRecords] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [savingAtt, setSavingAtt] = useState(false);
  const [subText, setSubText] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [asgOpen, setAsgOpen] = useState(false);
  const [asgForm, setAsgForm] = useState({
    sectionId: 0,
    subjectId: 0,
    title: '',
    instructions: '',
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    maxMarks: 100,
  });

  const [gradeTarget, setGradeTarget] = useState<{ id: number; studentName: string; maxMarks: number } | null>(null);
  const [gradeForm, setGradeForm] = useState({ marksAwarded: '', feedback: '' });

  const [lessonOpen, setLessonOpen] = useState(false);
  const [lessonForm, setLessonForm] = useState({
    sectionId: 0,
    subjectId: 0,
    title: '',
    objectives: '',
    lessonDate: new Date().toISOString().slice(0, 10),
  });

  const canMark = hasPermission('attendance.mark');
  const canManageLearning = hasPermission('assignments.manage');

  const load = useCallback(async () => {
    try {
      const [att, asg, lp, ac] = await Promise.all([
        apiFetch<{ items: AttendanceRow[] }>('/api/attendance'),
        apiFetch<{ items: AssignmentRow[] }>('/api/assignments'),
        apiFetch<{ items: LessonPlanRow[] }>('/api/lesson-plans'),
        apiFetch<{ sections: typeof sections; classes: typeof classes; subjects: typeof subjects }>('/api/academics/overview'),
      ]);
      setRecords(att.items);
      setAssignments(asg.items);
      setLessons(lp.items);
      setSections(ac.sections);
      setClasses(ac.classes);
      setSubjects(ac.subjects);
      if (ac.sections[0]) {
        setMarkSectionId((cur) => cur || ac.sections[0].id);
        setAsgForm((f) => ({
          ...f,
          sectionId: f.sectionId || ac.sections[0].id,
          subjectId: f.subjectId || (ac.subjects[0]?.id ?? 0),
        }));
        setLessonForm((f) => ({
          ...f,
          sectionId: f.sectionId || ac.sections[0].id,
          subjectId: f.subjectId || (ac.subjects[0]?.id ?? 0),
        }));
      }
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Unable to load records.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  // Load section roster AND hydrate any existing saved statuses for the chosen date
  useEffect(() => {
    if (!canMark || !markSectionId) return;
    let active = true;
    Promise.all([
      apiFetch<{ items: Array<{ studentId: number; studentName: string; admissionNo: string }> }>(
        `/api/enrollments/by-section/${markSectionId}`,
      ),
      apiFetch<{ items: AttendanceRow[] }>(`/api/attendance?sectionId=${markSectionId}&date=${markDate}`),
    ])
      .then(([rosterRes, existingRes]) => {
        if (!active) return;
        setRoster(rosterRes.items);
        const existingMap = new Map<number, 'present' | 'absent' | 'late' | 'excused'>();
        for (const rec of existingRes.items) {
          if (rec.status === 'present' || rec.status === 'absent' || rec.status === 'late' || rec.status === 'excused') {
            existingMap.set(rec.studentId, rec.status);
          }
        }
        const init: Record<number, 'present' | 'absent' | 'late' | 'excused'> = {};
        rosterRes.items.forEach((s) => {
          init[s.studentId] = existingMap.get(s.studentId) ?? 'present';
        });
        setDraft(init);
        setHadSavedRecords(existingMap.size > 0);
        setIsDirty(false);
      })
      .catch(() => {
        if (active) {
          setRoster([]);
          setHadSavedRecords(false);
          setIsDirty(false);
        }
      });
    return () => {
      active = false;
    };
  }, [canMark, markSectionId, markDate, apiFetch]);

  const setStudentStatus = (studentId: number, status: 'present' | 'absent' | 'late' | 'excused') => {
    setDraft((p) => ({ ...p, [studentId]: status }));
    setIsDirty(true);
  };

  const markAllPresent = () => {
    const next: Record<number, 'present' | 'absent' | 'late' | 'excused'> = {};
    roster.forEach((s) => {
      next[s.studentId] = 'present';
    });
    setDraft(next);
    setIsDirty(true);
  };

  const saveAttendance = async () => {
    if (savingAtt || roster.length === 0) return;
    setMsg(null);
    setSavingAtt(true);
    try {
      await apiFetch('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          sectionId: markSectionId,
          date: markDate,
          periodNo: 0,
          entries: roster.map((s) => ({ studentId: s.studentId, status: draft[s.studentId] ?? 'present' })),
        }),
      });
      setHadSavedRecords(true);
      setIsDirty(false);
      setMsg({ type: 'ok', text: `Attendance saved for ${roster.length} student(s) on ${markDate}.` });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Failed to save attendance.' });
    } finally {
      setSavingAtt(false);
    }
  };

  const attCounts = roster.reduce(
    (acc, s) => {
      const st = draft[s.studentId] ?? 'present';
      acc[st] += 1;
      return acc;
    },
    { present: 0, absent: 0, late: 0, excused: 0 },
  );

  const visibleRoster = roster.filter((st) => {
    const status = draft[st.studentId] ?? 'present';
    if (attFilter !== 'all' && status !== attFilter) return false;
    const q = attSearch.trim().toLowerCase();
    if (!q) return true;
    return st.studentName.toLowerCase().includes(q) || st.admissionNo.toLowerCase().includes(q);
  });

  const statusActiveClass = (status: 'present' | 'absent' | 'late' | 'excused') => {
    switch (status) {
      case 'present':
        return 'bg-emerald-600 text-white border-emerald-600 shadow-sm';
      case 'absent':
        return 'bg-red-600 text-white border-red-600 shadow-sm';
      case 'late':
        return 'bg-amber-500 text-white border-amber-500 shadow-sm';
      case 'excused':
        return 'bg-sky-600 text-white border-sky-600 shadow-sm';
    }
  };

  const handleSubmitHomework = async (assignmentId: number) => {
    const content = (subText[assignmentId] ?? '').trim();
    if (!content) return;
    setMsg(null);
    try {
      await apiFetch(`/api/assignments/${assignmentId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setMsg({ type: 'ok', text: 'Assignment submitted.' });
      setSubText((p) => ({ ...p, [assignmentId]: '' }));
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Submission failed.' });
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/assignments', { method: 'POST', body: JSON.stringify(asgForm) });
      setAsgOpen(false);
      setAsgForm((f) => ({ ...f, title: '', instructions: '' }));
      setMsg({ type: 'ok', text: 'Assignment published to class section.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create assignment.' });
    }
  };

  const handleGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradeTarget) return;
    setMsg(null);
    try {
      await apiFetch(`/api/submissions/${gradeTarget.id}/grade`, {
        method: 'PATCH',
        body: JSON.stringify({
          marksAwarded: Number(gradeForm.marksAwarded),
          feedback: gradeForm.feedback || undefined,
        }),
      });
      setGradeTarget(null);
      setMsg({ type: 'ok', text: 'Submission graded.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save grade.' });
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/lesson-plans', { method: 'POST', body: JSON.stringify(lessonForm) });
      setLessonOpen(false);
      setLessonForm((f) => ({ ...f, title: '', objectives: '' }));
      setMsg({ type: 'ok', text: 'Lesson plan added.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add lesson plan.' });
    }
  };

  return (
    <div className="space-y-5 pb-24 sm:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Attendance, Homework &amp; Lessons</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Daily registers with saved-date hydration, assignments, grading feedback, and lesson plans.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageLearning && tab === 'assignments' && (
            <button type="button" onClick={() => setAsgOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> New Assignment
            </button>
          )}
          {canManageLearning && tab === 'lessons' && (
            <button type="button" onClick={() => setLessonOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> New Lesson Plan
            </button>
          )}
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button type="button" onClick={() => setTab('attendance')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${tab === 'attendance' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}>
              Attendance Register
            </button>
            <button type="button" onClick={() => setTab('assignments')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${tab === 'assignments' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}>
              Assignments ({assignments.length})
            </button>
            <button type="button" onClick={() => setTab('lessons')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${tab === 'lessons' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}>
              Lesson Plans ({lessons.length})
            </button>
          </div>
        </div>
      </div>

      {msg && (
        <div className={`rounded-lg border px-4 py-3 text-sm ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          {msg.text}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-6">
          {canMark && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Mark Daily Attendance</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isDirty
                      ? 'Unsaved changes ready to submit'
                      : hadSavedRecords
                        ? `Loaded saved register for ${markDate}`
                        : `Ready to mark ${roster.length} student(s)`}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                  <select
                    value={markSectionId}
                    onChange={(e) => setMarkSectionId(Number(e.target.value))}
                    className="col-span-2 sm:col-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs min-h-[40px]"
                  >
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>{classes.find((c) => c.id === s.classId)?.name} · Section {s.name}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={markDate}
                    onChange={(e) => setMarkDate(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs min-h-[40px]"
                  />
                  <button
                    type="button"
                    disabled={roster.length === 0}
                    onClick={markAllPresent}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium disabled:opacity-40 whitespace-nowrap min-h-[40px]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" /> All Present
                  </button>
                  <button
                    type="button"
                    disabled={roster.length === 0 || savingAtt}
                    onClick={saveAttendance}
                    className="hidden sm:inline-flex items-center justify-center rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap min-h-[40px]"
                  >
                    {savingAtt ? 'Saving...' : 'Save Attendance'}
                  </button>
                </div>
              </div>

              {roster.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={attSearch}
                      onChange={(e) => setAttSearch(e.target.value)}
                      placeholder="Filter student or admission no..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-2 text-xs min-h-[38px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums">
                    {([
                      ['all', `All (${roster.length})`],
                      ['present', `Present (${attCounts.present})`],
                      ['absent', `Absent (${attCounts.absent})`],
                      ['late', `Late (${attCounts.late})`],
                      ['excused', `Excused (${attCounts.excused})`],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setAttFilter(key)}
                        className={`rounded-md px-2.5 py-1.5 border transition-colors whitespace-nowrap ${
                          attFilter === key
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {roster.length === 0 ? (
                <p className="text-xs text-slate-500">Select an assigned section to load students.</p>
              ) : visibleRoster.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">No students match the current filter.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleRoster.map((st) => {
                    const current = draft[st.studentId] ?? 'present';
                    return (
                      <div key={st.studentId} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{st.studentName}</p>
                          <p className="text-xs text-slate-500 font-mono">{st.admissionNo}</p>
                        </div>
                        <div className="grid grid-cols-4 sm:flex items-center gap-1.5">
                          {(['present', 'absent', 'late', 'excused'] as const).map((status) => {
                            const active = current === status;
                            const shortLabel = status === 'present' ? 'P' : status === 'absent' ? 'A' : status === 'late' ? 'L' : 'E';
                            return (
                              <button
                                key={status}
                                type="button"
                                aria-label={`Mark ${st.studentName} as ${status}`}
                                onClick={() => setStudentStatus(st.studentId, status)}
                                className={`min-h-[44px] sm:min-h-[34px] rounded-lg sm:rounded-md border px-2 sm:px-3 py-1.5 text-xs font-semibold capitalize transition-colors active:scale-[0.98] ${
                                  active
                                    ? statusActiveClass(status)
                                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                <span className="sm:hidden">{shortLabel}</span>
                                <span className="hidden sm:inline">{status}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Mobile sticky bottom save bar */}
              {roster.length > 0 && (
                <div className="sm:hidden fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-3">
                  <div className="text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300 flex items-center gap-2">
                    <span className="text-emerald-700 dark:text-emerald-400">P:{attCounts.present}</span>
                    <span className="text-red-600 dark:text-red-400">A:{attCounts.absent}</span>
                    <span className="text-amber-600 dark:text-amber-400">L:{attCounts.late}</span>
                    <span className="text-sky-600 dark:text-sky-400">E:{attCounts.excused}</span>
                  </div>
                  <button
                    type="button"
                    disabled={savingAtt}
                    onClick={saveAttendance}
                    className="rounded-lg bg-slate-900 dark:bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-40 whitespace-nowrap min-h-[42px]"
                  >
                    {savingAtt ? 'Saving...' : isDirty ? 'Save Changes' : 'Save Register'}
                  </button>
                </div>
              )}
            </section>
          )}

          <DataTable
            rows={records}
            exportFileName="attendance-history"
            searchPlaceholder="Search student or date..."
            searchText={(r) => `${r.studentName} ${r.admissionNo} ${r.date} ${r.status}`}
            columns={[
              { key: 'date', label: 'Date', sortValue: (r) => r.date, exportValue: (r) => r.date, render: (r) => <span className="font-mono text-xs">{r.date}</span> },
              { key: 'student', label: 'Student', sortValue: (r) => r.studentName, exportValue: (r) => r.studentName, render: (r) => r.studentName },
              { key: 'class', label: 'Class', exportValue: (r) => `${r.className} ${r.sectionName}`, render: (r) => `${r.className} · ${r.sectionName}` },
              {
                key: 'status',
                label: 'Status',
                exportValue: (r) => r.status,
                render: (r) => (
                  <span className={`text-xs font-semibold capitalize ${r.status === 'present' ? 'text-emerald-700 dark:text-emerald-400' : r.status === 'absent' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {r.status}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === 'assignments' && (
        <div className="space-y-4">
          {assignments.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              No assignments posted for your assigned sections yet.
            </div>
          ) : (
            assignments.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">{a.className} {a.sectionName} · {a.subjectName} · {a.teacherName}</p>
                    <h3 className="text-base font-semibold mt-0.5">{a.title}</h3>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">Due {a.dueDate} · {a.maxMarks} pts</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300">{a.instructions}</p>

                {profile?.activeRole === 'student' && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <input value={subText[a.id] ?? ''} onChange={(e) => setSubText((p) => ({ ...p, [a.id]: e.target.value }))} placeholder="Enter your assignment response..." className="flex-1 min-w-[220px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm" />
                    <button type="button" onClick={() => handleSubmitHomework(a.id)} className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white">Submit Work</button>
                  </div>
                )}

                {a.submissions.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {a.submissions.map((s) => (
                      <div key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div>
                          <span className="font-medium text-slate-900 dark:text-slate-100">{s.studentName}</span>
                          <span className="text-slate-500 ml-2">{s.content}</span>
                          {s.feedback && <p className="text-slate-500 mt-0.5">Feedback: {s.feedback}</p>}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums font-medium">
                            {s.marksAwarded != null ? `${s.marksAwarded}/${a.maxMarks}` : s.status}
                          </span>
                          {canManageLearning && (
                            <button
                              type="button"
                              onClick={() => {
                                setGradeTarget({ id: s.id, studentName: s.studentName, maxMarks: a.maxMarks });
                                setGradeForm({ marksAwarded: s.marksAwarded != null ? String(s.marksAwarded) : '', feedback: s.feedback ?? '' });
                              }}
                              className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Grade
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'lessons' && (
        <div className="space-y-3">
          {lessons.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              No lesson plans logged yet.
            </div>
          ) : (
            lessons.map((lp) => (
              <div key={lp.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">{lp.className} {lp.sectionName} · {lp.subjectName} · {lp.teacherName}</p>
                    <h3 className="text-sm font-semibold mt-0.5">{lp.title}</h3>
                  </div>
                  <span className="text-xs font-mono text-slate-500">{lp.lessonDate} · {lp.status}</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{lp.objectives}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* New Assignment Modal */}
      <Modal open={asgOpen} onClose={() => setAsgOpen(false)} title="Create Assignment">
        <form onSubmit={handleCreateAssignment} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select value={asgForm.sectionId} onChange={(e) => setAsgForm({ ...asgForm, sectionId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {sections.map((s) => <option key={s.id} value={s.id}>{classes.find((c) => c.id === s.classId)?.name} · {s.name}</option>)}
            </select>
            <select value={asgForm.subjectId} onChange={(e) => setAsgForm({ ...asgForm, subjectId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <input required placeholder="Assignment title" value={asgForm.title} onChange={(e) => setAsgForm({ ...asgForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <textarea required rows={3} placeholder="Instructions..." value={asgForm.instructions} onChange={(e) => setAsgForm({ ...asgForm, instructions: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required type="date" value={asgForm.dueDate} onChange={(e) => setAsgForm({ ...asgForm, dueDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input required type="number" min={1} max={500} value={asgForm.maxMarks} onChange={(e) => setAsgForm({ ...asgForm, maxMarks: Number(e.target.value) })} placeholder="Max Marks" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setAsgOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Publish</button></div>
        </form>
      </Modal>

      {/* Grade Submission Modal */}
      <Modal open={Boolean(gradeTarget)} onClose={() => setGradeTarget(null)} title={gradeTarget ? `Grade — ${gradeTarget.studentName}` : 'Grade'}>
        {gradeTarget && (
          <form onSubmit={handleGrade} className="space-y-3">
            <input required type="number" min={0} max={gradeTarget.maxMarks} value={gradeForm.marksAwarded} onChange={(e) => setGradeForm({ ...gradeForm, marksAwarded: e.target.value })} placeholder={`Marks (max ${gradeTarget.maxMarks})`} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            <textarea rows={2} value={gradeForm.feedback} onChange={(e) => setGradeForm({ ...gradeForm, feedback: e.target.value })} placeholder="Feedback for student..." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setGradeTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Grade</button></div>
          </form>
        )}
      </Modal>

      {/* New Lesson Plan Modal */}
      <Modal open={lessonOpen} onClose={() => setLessonOpen(false)} title="Create Lesson Plan">
        <form onSubmit={handleCreateLesson} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select value={lessonForm.sectionId} onChange={(e) => setLessonForm({ ...lessonForm, sectionId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {sections.map((s) => <option key={s.id} value={s.id}>{classes.find((c) => c.id === s.classId)?.name} · {s.name}</option>)}
            </select>
            <select value={lessonForm.subjectId} onChange={(e) => setLessonForm({ ...lessonForm, subjectId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <input required placeholder="Lesson topic" value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <textarea required rows={3} placeholder="Learning objectives..." value={lessonForm.objectives} onChange={(e) => setLessonForm({ ...lessonForm, objectives: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <input required type="date" value={lessonForm.lessonDate} onChange={(e) => setLessonForm({ ...lessonForm, lessonDate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setLessonOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Plan</button></div>
        </form>
      </Modal>
    </div>
  );
}
