import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardEdit, Download, Plus, Printer } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';

interface ExamSubject {
  id: number;
  classId: number;
  className: string;
  subjectId: number;
  subjectName: string;
  examDate: string;
  maxTheoryMarks: number;
  maxPracticalMarks: number;
}

interface ExamRow {
  id: number;
  name: string;
  termName: string;
  startDate: string;
  endDate: string;
  passPercent: number;
  status: string;
  subjects: ExamSubject[];
}

interface PublishedResult {
  id: number;
  examName: string;
  admissionNo: string;
  studentName: string;
  className: string;
  totalObtained: number;
  totalPossible: number;
  percentage: number;
  gradeLabel: string;
  gpaPoints: number;
  rankInClass: number | null;
  isPass: boolean;
  snapshotJson: Array<{ subjectName: string; theory: number; practical: number; total: number; max: number; isAbsent: boolean }>;
}

interface AcademicOptions {
  academicYears: Array<{ id: number; name: string; isCurrent: boolean }>;
  terms: Array<{ id: number; academicYearId: number; name: string; isCurrent: boolean }>;
  classes: Array<{ id: number; name: string }>;
  subjects: Array<{ id: number; name: string }>;
}

interface StudentOpt {
  id: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
  currentClassId: number | null;
}

interface ExistingMark {
  id: number;
  studentId: number;
  studentName: string;
  admissionNo: string;
  theoryMarks: number | null;
  practicalMarks: number | null;
  isAbsent: boolean;
  isRetake: boolean;
  remarks: string | null;
}

export function ExamsPage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [results, setResults] = useState<PublishedResult[]>([]);
  const [options, setOptions] = useState<AcademicOptions>({ academicYears: [], terms: [], classes: [], subjects: [] });
  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [reportCard, setReportCard] = useState<PublishedResult | null>(null);
  const [tab, setTab] = useState<'results' | 'marksheet' | 'exams'>('results');
  const [sheetExam, setSheetExam] = useState<string>('');
  const [sheetClass, setSheetClass] = useState<string>('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [examOpen, setExamOpen] = useState(false);
  const [examForm, setExamForm] = useState({ academicYearId: 0, termId: 0, name: '', startDate: '2027-03-10', endDate: '2027-03-18', passPercent: 40 });

  const [subjTargetExamId, setSubjTargetExamId] = useState<number | null>(null);
  const [subjForm, setSubjForm] = useState({ classId: 0, subjectId: 0, examDate: '2027-03-10', maxTheoryMarks: 80, maxPracticalMarks: 20 });

  const [markTarget, setMarkTarget] = useState<ExamSubject | null>(null);
  const [existingMarks, setExistingMarks] = useState<ExistingMark[]>([]);
  const [markForm, setMarkForm] = useState({ studentId: 0, theoryMarks: '0', practicalMarks: '0', isAbsent: false, isRetake: false, remarks: '' });

  const canManageExams = hasPermission('exams.manage');
  const canEnterMarks = hasPermission('marks.enter') || hasPermission('results.correct');
  const canPublish = hasPermission('results.publish');

  const load = useCallback(async () => {
    try {
      const [ex, res] = await Promise.all([
        apiFetch<{ items: ExamRow[] }>('/api/exams'),
        apiFetch<{ items: PublishedResult[] }>('/api/results'),
      ]);
      setExams(ex.items);
      setResults(res.items);

      if (canManageExams || canEnterMarks) {
        const [ac, st] = await Promise.all([
          apiFetch<AcademicOptions>('/api/academics/overview'),
          apiFetch<{ items: StudentOpt[] }>('/api/students'),
        ]);
        setOptions(ac);
        setStudents(st.items);
        const curY = ac.academicYears.find((y) => y.isCurrent) ?? ac.academicYears[0];
        const curT = ac.terms.find((t) => t.isCurrent) ?? ac.terms[0];
        setExamForm((f) => ({
          ...f,
          academicYearId: f.academicYearId || (curY?.id ?? 0),
          termId: f.termId || (curT?.id ?? 0),
        }));
        setSubjForm((f) => ({
          ...f,
          classId: f.classId || (ac.classes[0]?.id ?? 0),
          subjectId: f.subjectId || (ac.subjects[0]?.id ?? 0),
        }));
      }
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Unable to load exams.' });
    }
  }, [apiFetch, canManageExams, canEnterMarks]);

  useEffect(() => {
    void load();
  }, [load]);

  const openMarkModal = async (es: ExamSubject) => {
    setMarkTarget(es);
    const classStudents = students.filter((s) => s.currentClassId === es.classId);
    const fallbackStudent = classStudents[0] ?? students[0];
    setMarkForm({
      studentId: fallbackStudent?.id ?? 0,
      theoryMarks: '0',
      practicalMarks: '0',
      isAbsent: false,
      isRetake: false,
      remarks: '',
    });
    try {
      const m = await apiFetch<{ items: ExistingMark[] }>(`/api/marks?examSubjectId=${es.id}`);
      setExistingMarks(m.items);
    } catch {
      setExistingMarks([]);
    }
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/exams', { method: 'POST', body: JSON.stringify(examForm) });
      setExamOpen(false);
      setExamForm((f) => ({ ...f, name: '' }));
      setMsg({ type: 'ok', text: 'Exam created in draft mode.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create exam.' });
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjTargetExamId) return;
    setMsg(null);
    try {
      await apiFetch(`/api/exams/${subjTargetExamId}/subjects`, { method: 'POST', body: JSON.stringify(subjForm) });
      setSubjTargetExamId(null);
      setMsg({ type: 'ok', text: 'Exam paper scheduled.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add exam subject.' });
    }
  };

  const handleSaveMark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markTarget) return;
    setMsg(null);
    try {
      await apiFetch('/api/marks', {
        method: 'POST',
        body: JSON.stringify({
          examSubjectId: markTarget.id,
          studentId: markForm.studentId,
          theoryMarks: markForm.isAbsent ? null : Number(markForm.theoryMarks),
          practicalMarks: markForm.isAbsent ? null : Number(markForm.practicalMarks),
          isAbsent: markForm.isAbsent,
          isRetake: markForm.isRetake,
          remarks: markForm.remarks || undefined,
        }),
      });
      const m = await apiFetch<{ items: ExistingMark[] }>(`/api/marks?examSubjectId=${markTarget.id}`);
      setExistingMarks(m.items);
      setMsg({ type: 'ok', text: 'Student mark saved.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save marks.' });
    }
  };

  const handlePublish = async (examId: number) => {
    setMsg(null);
    try {
      const res = await apiFetch<{ publishedCount: number }>(`/api/exams/${examId}/publish`, { method: 'POST' });
      setMsg({ type: 'ok', text: `Published ${res.publishedCount} report card(s) with per-class merit rankings.` });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Publish failed.' });
    }
  };

  const resultExamNames = useMemo(() => Array.from(new Set(results.map((r) => r.examName))), [results]);
  const resultClassNames = useMemo(() => Array.from(new Set(results.map((r) => r.className))).sort(), [results]);

  useEffect(() => {
    if (!sheetExam && resultExamNames[0]) setSheetExam(resultExamNames[0]);
    if (!sheetClass && resultClassNames[0]) setSheetClass(resultClassNames[0]);
  }, [resultExamNames, resultClassNames, sheetExam, sheetClass]);

  const marksheetRows = useMemo(
    () =>
      results
        .filter((r) => (!sheetExam || r.examName === sheetExam) && (!sheetClass || r.className === sheetClass))
        .sort((a, b) => (a.rankInClass ?? 999) - (b.rankInClass ?? 999)),
    [results, sheetExam, sheetClass],
  );

  const marksheetSubjects = useMemo(() => {
    const names = new Set<string>();
    for (const r of marksheetRows) {
      for (const s of r.snapshotJson) names.add(s.subjectName);
    }
    return Array.from(names);
  }, [marksheetRows]);

  const marksheetAvgPercent = useMemo(() => {
    if (marksheetRows.length === 0) return 0;
    return marksheetRows.reduce((acc, r) => acc + r.percentage, 0) / marksheetRows.length / 100;
  }, [marksheetRows]);

  const marksheetPassRate = useMemo(() => {
    if (marksheetRows.length === 0) return 0;
    const passed = marksheetRows.filter((r) => r.isPass).length;
    return (passed / marksheetRows.length) * 100;
  }, [marksheetRows]);

  const exportMarksheetCsv = () => {
    const esc = (v: string | number | null) => {
      const s = v == null ? '' : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['Rank', 'Admission No', 'Student', ...marksheetSubjects, 'Total', 'Max', 'Percent', 'Grade', 'Status'];
    const lines = [
      header.map(esc).join(','),
      ...marksheetRows.map((r) => {
        const subCells = marksheetSubjects.map((sn) => {
          const found = r.snapshotJson.find((s) => s.subjectName === sn);
          return found ? (found.isAbsent ? 'ABS' : found.total) : '';
        });
        return [
          r.rankInClass ?? '',
          r.admissionNo,
          r.studentName,
          ...subCells,
          r.totalObtained,
          r.totalPossible,
          `${(r.percentage / 100).toFixed(2)}%`,
          r.gradeLabel,
          r.isPass ? 'Pass' : 'Fail',
        ]
          .map(esc)
          .join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `marksheet-${sheetClass || 'all'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Exams, Marks &amp; Report Cards</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Schedule papers, enter theory/practical marks, publish per-class rankings, and print transcripts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageExams && (
            <button
              type="button"
              onClick={() => setExamOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Exam
            </button>
          )}
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setTab('results')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'results' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}
            >
              Published Results ({results.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('marksheet')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'marksheet' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}
            >
              Class Marksheet
            </button>
            <button
              type="button"
              onClick={() => setTab('exams')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${tab === 'exams' ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}
            >
              Exam Schedules ({exams.length})
            </button>
          </div>
        </div>
      </div>

      {msg && (
        <div className={`rounded-lg border px-4 py-3 text-sm no-print ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'}`}>
          {msg.text}
        </div>
      )}

      {tab === 'results' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto no-print">
          {results.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">No published results available for your account yet.</p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <th className="px-4 py-2.5">Rank</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Exam</th>
                  <th className="px-4 py-2.5 text-right">Marks</th>
                  <th className="px-4 py-2.5 text-right">Percent</th>
                  <th className="px-4 py-2.5">Grade</th>
                  <th className="px-4 py-2.5 text-right">Report Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {results.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs">#{r.rankInClass ?? '—'}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{r.studentName}</p>
                      <p className="text-xs text-slate-500 font-mono">{r.admissionNo} · {r.className}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.examName}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.totalObtained}/{r.totalPossible}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">{(r.percentage / 100).toFixed(2)}%</td>
                    <td className="px-4 py-3">
                      <span className={r.isPass ? 'text-emerald-700 dark:text-emerald-400 font-semibold text-xs' : 'text-red-600 dark:text-red-400 font-semibold text-xs'}>
                        {r.gradeLabel} ({r.isPass ? 'Pass' : 'Fail'})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setReportCard(r)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        View / Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'marksheet' && (
        <div className="space-y-4">
          <div className="print-only hidden border-b-2 border-slate-900 pb-3 mb-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                  {profile?.schoolName ?? 'Oakridge Academy'}
                </p>
                <h1 className="text-xl font-bold text-slate-900">Class Tabulation / Marksheet</h1>
                <p className="text-xs text-slate-600 mt-0.5">
                  {sheetExam || 'All Exams'} · {sheetClass || 'All Classes'}
                </p>
              </div>
              <p className="text-xs text-slate-500 tabular-nums">Printed: {new Date().toISOString().slice(0, 10)}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter marksheet exam"
                value={sheetExam}
                onChange={(e) => setSheetExam(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                {resultExamNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <select
                aria-label="Filter marksheet class"
                value={sheetClass}
                onChange={(e) => setSheetClass(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
              >
                {resultClassNames.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={marksheetRows.length === 0}
                onClick={exportMarksheetCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium disabled:opacity-45 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                disabled={marksheetRows.length === 0}
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-45 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Marksheet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
              <p className="text-slate-500">Students</p>
              <p className="text-lg font-semibold tabular-nums mt-0.5">{marksheetRows.length}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
              <p className="text-slate-500">Class Average</p>
              <p className="text-lg font-semibold tabular-nums mt-0.5">{marksheetAvgPercent.toFixed(1)}%</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
              <p className="text-slate-500">Pass Rate</p>
              <p className="text-lg font-semibold tabular-nums mt-0.5">{marksheetPassRate.toFixed(0)}%</p>
            </div>
          </div>

          <div className="print-sheet rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto print:overflow-visible">
            {marksheetRows.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No published marks match the selected exam and class.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400">
                    <th className="px-3 py-2.5">Rank</th>
                    <th className="px-3 py-2.5">Student</th>
                    {marksheetSubjects.map((sn) => (
                      <th key={sn} className="px-3 py-2.5 text-right whitespace-nowrap">{sn}</th>
                    ))}
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5 text-right">%</th>
                    <th className="px-3 py-2.5">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {marksheetRows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2.5 font-mono tabular-nums">#{r.rankInClass ?? '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{r.studentName}</p>
                        <p className="font-mono text-[11px] text-slate-400">{r.admissionNo}</p>
                      </td>
                      {marksheetSubjects.map((sn) => {
                        const found = r.snapshotJson.find((s) => s.subjectName === sn);
                        return (
                          <td key={sn} className="px-3 py-2.5 text-right tabular-nums">
                            {found ? (found.isAbsent ? 'ABS' : `${found.total}/${found.max}`) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">{r.totalObtained}/{r.totalPossible}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">{(r.percentage / 100).toFixed(1)}%</td>
                      <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${r.isPass ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {r.gradeLabel} ({r.isPass ? 'P' : 'F'})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="print-only hidden grid-cols-3 gap-6 pt-10 text-center text-xs">
            <div className="border-t border-slate-400 pt-2">Class Teacher</div>
            <div className="border-t border-slate-400 pt-2">Controller of Examinations</div>
            <div className="border-t border-slate-400 pt-2">Principal</div>
          </div>
        </div>
      )}

      {tab === 'exams' && (
        <div className="space-y-4 no-print">
          {exams.map((ex) => (
            <div key={ex.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{ex.name}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {ex.termName} · {ex.startDate} to {ex.endDate} · Pass criteria: {ex.passPercent}% · Status: <span className="capitalize font-medium">{ex.status}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canManageExams && (
                    <button
                      type="button"
                      onClick={() => setSubjTargetExamId(ex.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Paper
                    </button>
                  )}
                  {canPublish && ex.status !== 'published' && ex.status !== 'locked' && (
                    <button
                      type="button"
                      onClick={() => handlePublish(ex.id)}
                      className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white"
                    >
                      Publish &amp; Lock Results
                    </button>
                  )}
                </div>
              </div>
              {ex.subjects.length > 0 && (
                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {ex.subjects.map((s) => (
                    <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium">{s.className} — {s.subjectName}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-500 tabular-nums">
                          {s.examDate} · Theory {s.maxTheoryMarks} + Practical {s.maxPracticalMarks}
                        </span>
                        {canEnterMarks && (
                          <button
                            type="button"
                            onClick={() => void openMarkModal(s)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <ClipboardEdit className="h-3.5 w-3.5" />
                            Enter Marks
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create Exam Modal */}
      <Modal open={examOpen} onClose={() => setExamOpen(false)} title="Create Exam">
        <form onSubmit={handleCreateExam} className="space-y-3">
          <input required placeholder="Exam name (e.g., Term 2 Final Exam)" value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={examForm.academicYearId} onChange={(e) => setExamForm({ ...examForm, academicYearId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {options.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
            </select>
            <select value={examForm.termId} onChange={(e) => setExamForm({ ...examForm, termId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {options.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input required type="date" value={examForm.startDate} onChange={(e) => setExamForm({ ...examForm, startDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
            <input required type="date" value={examForm.endDate} onChange={(e) => setExamForm({ ...examForm, endDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
            <input required type="number" min={10} max={90} value={examForm.passPercent} onChange={(e) => setExamForm({ ...examForm, passPercent: Number(e.target.value) })} placeholder="Pass %" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setExamOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Create Exam</button></div>
        </form>
      </Modal>

      {/* Add Exam Subject Modal */}
      <Modal open={subjTargetExamId !== null} onClose={() => setSubjTargetExamId(null)} title="Schedule Exam Paper">
        <form onSubmit={handleAddSubject} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select value={subjForm.classId} onChange={(e) => setSubjForm({ ...subjForm, classId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {options.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={subjForm.subjectId} onChange={(e) => setSubjForm({ ...subjForm, subjectId: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {options.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input required type="date" value={subjForm.examDate} onChange={(e) => setSubjForm({ ...subjForm, examDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
            <input required type="number" min={10} max={200} value={subjForm.maxTheoryMarks} onChange={(e) => setSubjForm({ ...subjForm, maxTheoryMarks: Number(e.target.value) })} placeholder="Max Theory" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
            <input required type="number" min={0} max={100} value={subjForm.maxPracticalMarks} onChange={(e) => setSubjForm({ ...subjForm, maxPracticalMarks: Number(e.target.value) })} placeholder="Max Practical" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setSubjTargetExamId(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">Cancel</button><button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white">Save Paper</button></div>
        </form>
      </Modal>

      {/* Enter Marks Modal */}
      <Modal
        open={Boolean(markTarget)}
        onClose={() => setMarkTarget(null)}
        title={markTarget ? `Enter Marks — ${markTarget.className} ${markTarget.subjectName}` : 'Enter Marks'}
        description={markTarget ? `Max Theory: ${markTarget.maxTheoryMarks} · Max Practical: ${markTarget.maxPracticalMarks}` : ''}
        maxWidthClass="max-w-xl"
      >
        {markTarget && (
          <div className="space-y-4">
            <form onSubmit={handleSaveMark} className="space-y-3">
              <select
                value={markForm.studentId}
                onChange={(e) => setMarkForm({ ...markForm, studentId: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {students
                  .filter((s) => !markTarget.classId || s.currentClassId === markTarget.classId || students.length <= 10)
                  .map((s) => (
                    <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNo})</option>
                  ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={0}
                  max={markTarget.maxTheoryMarks}
                  disabled={markForm.isAbsent}
                  value={markForm.theoryMarks}
                  onChange={(e) => setMarkForm({ ...markForm, theoryMarks: e.target.value })}
                  placeholder="Theory marks"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  max={markTarget.maxPracticalMarks}
                  disabled={markForm.isAbsent}
                  value={markForm.practicalMarks}
                  onChange={(e) => setMarkForm({ ...markForm, practicalMarks: e.target.value })}
                  placeholder="Practical marks"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={markForm.isAbsent} onChange={(e) => setMarkForm({ ...markForm, isAbsent: e.target.checked })} /> Absent</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={markForm.isRetake} onChange={(e) => setMarkForm({ ...markForm, isRetake: e.target.checked })} /> Retake</label>
              </div>
              <input value={markForm.remarks} onChange={(e) => setMarkForm({ ...markForm, remarks: e.target.value })} placeholder="Remarks (optional)" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
              <div className="flex justify-end">
                <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-1.5 text-xs font-medium text-white">Save Mark</button>
              </div>
            </form>

            {existingMarks.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <h4 className="text-xs font-semibold text-slate-500 mb-2">Recorded Marks ({existingMarks.length})</h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto text-xs">
                  {existingMarks.map((em) => (
                    <div key={em.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span>{em.studentName} <span className="font-mono text-slate-400">({em.admissionNo})</span></span>
                      <span className="font-mono tabular-nums">
                        {em.isAbsent ? 'ABS' : `${em.theoryMarks ?? 0} + ${em.practicalMarks ?? 0}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Printable Report Card Modal */}
      <Modal
        open={Boolean(reportCard)}
        onClose={() => setReportCard(null)}
        title="Official Student Report Card"
        maxWidthClass="max-w-2xl"
        printable
      >
        {reportCard && (
          <div className="space-y-5 print-sheet">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/src/assets/images/school_crest_mark_1798353693828.jpg"
                  alt="School crest"
                  className="h-12 w-12 rounded-md border border-slate-200 bg-white object-cover"
                />
                <div>
                  <h3 className="text-lg font-semibold">{profile?.schoolName}</h3>
                  <p className="text-xs text-slate-500">{reportCard.examName} · Official Transcript</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                Print PDF
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div><p className="text-slate-500">Student</p><p className="font-semibold mt-0.5">{reportCard.studentName}</p></div>
              <div><p className="text-slate-500">Admission No.</p><p className="font-mono font-semibold mt-0.5">{reportCard.admissionNo}</p></div>
              <div><p className="text-slate-500">Class</p><p className="font-semibold mt-0.5">{reportCard.className}</p></div>
              <div><p className="text-slate-500">Class Rank</p><p className="font-mono font-semibold mt-0.5">#{reportCard.rankInClass ?? '—'}</p></div>
            </div>

            <table className="w-full text-left border-collapse text-sm border border-slate-200 dark:border-slate-700">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 text-xs">
                  <th className="p-2.5 border-b border-slate-200 dark:border-slate-700">Subject</th>
                  <th className="p-2.5 border-b border-slate-200 dark:border-slate-700 text-right">Theory</th>
                  <th className="p-2.5 border-b border-slate-200 dark:border-slate-700 text-right">Practical</th>
                  <th className="p-2.5 border-b border-slate-200 dark:border-slate-700 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {reportCard.snapshotJson.map((sub, idx) => (
                  <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="p-2.5">{sub.subjectName}</td>
                    <td className="p-2.5 text-right tabular-nums">{sub.isAbsent ? 'ABS' : sub.theory}</td>
                    <td className="p-2.5 text-right tabular-nums">{sub.isAbsent ? '—' : sub.practical}</td>
                    <td className="p-2.5 text-right tabular-nums font-medium">{sub.isAbsent ? 'ABS' : `${sub.total}/${sub.max}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-700 pt-4 text-sm">
              <span>Aggregate: <strong className="tabular-nums">{reportCard.totalObtained}/{reportCard.totalPossible} ({(reportCard.percentage / 100).toFixed(2)}%)</strong></span>
              <span>Grade: <strong>{reportCard.gradeLabel}</strong> · GPA: <strong className="tabular-nums">{(reportCard.gpaPoints / 100).toFixed(2)}</strong> · {reportCard.isPass ? 'PASS' : 'FAIL'}</span>
            </div>

            <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs">
              <div className="border-t border-slate-400 pt-2">Class Teacher</div>
              <div className="border-t border-slate-400 pt-2">Parent / Guardian</div>
              <div className="border-t border-slate-400 pt-2">Principal</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
