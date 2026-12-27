import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { Modal } from '../components/Modal.tsx';

interface ApplicationRow {
  id: number;
  applicationNo: string;
  academicYearId: number;
  academicYearName: string;
  targetClassId: number;
  targetClassName: string;
  applicantName: string;
  dateOfBirth: string;
  gender: string;
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  documentsVerified: boolean;
  status: string;
  enrolledStudentId: number | null;
}

interface AcademicMeta {
  academicYears: Array<{ id: number; name: string; isCurrent: boolean }>;
  classes: Array<{ id: number; name: string; academicYearId: number }>;
  sections: Array<{ id: number; name: string; classId: number }>;
}

export function AdmissionsPage() {
  const { apiFetch, hasPermission } = useAuth();
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [meta, setMeta] = useState<AcademicMeta>({ academicYears: [], classes: [], sections: [] });
  const [filter, setFilter] = useState('all');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [enrollTarget, setEnrollTarget] = useState<ApplicationRow | null>(null);
  const [enrollSectionId, setEnrollSectionId] = useState<number>(0);

  const [form, setForm] = useState({
    academicYearId: 0,
    targetClassId: 0,
    applicantName: '',
    dateOfBirth: '2012-05-10',
    gender: 'Female',
    guardianName: '',
    guardianEmail: '',
    guardianPhone: '',
    previousSchool: '',
    notes: '',
  });

  const load = useCallback(async () => {
    try {
      const [apps, ac] = await Promise.all([
        apiFetch<{ items: ApplicationRow[] }>('/api/admissions'),
        apiFetch<AcademicMeta>('/api/academics/overview'),
      ]);
      setRows(apps.items);
      setMeta(ac);
      const curYear = ac.academicYears.find((y) => y.isCurrent) ?? ac.academicYears[0];
      if (curYear) {
        const cls = ac.classes.find((c) => c.academicYearId === curYear.id);
        setForm((f) => ({
          ...f,
          academicYearId: f.academicYearId || curYear.id,
          targetClassId: f.targetClassId || (cls?.id ?? 0),
        }));
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load applications.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/admissions', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setCreateOpen(false);
      setMsg({ type: 'ok', text: 'Admission application submitted.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to submit application.' });
    }
  };

  const handleDecision = async (id: number, status: 'under_review' | 'approved' | 'rejected', documentsVerified?: boolean) => {
    setMsg(null);
    try {
      await apiFetch(`/api/admissions/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ status, documentsVerified }),
      });
      setMsg({ type: 'ok', text: `Application updated to ${status.replace('_', ' ')}.` });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update decision.' });
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollTarget || !enrollSectionId) return;
    setMsg(null);
    try {
      const res = await apiFetch<{ student: { admissionNo: string } }>(`/api/admissions/${enrollTarget.id}/enroll`, {
        method: 'POST',
        body: JSON.stringify({ sectionId: enrollSectionId }),
      });
      setEnrollTarget(null);
      setMsg({ type: 'ok', text: `Applicant enrolled successfully as ${res.student.admissionNo}.` });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Enrollment failed.' });
    }
  };

  const visible = filter === 'all' ? rows : rows.filter((r) => r.status === filter);
  const canManage = hasPermission('admissions.manage');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Admissions Pipeline</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Review applications, verify documents, approve, and enroll into active classes.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Application
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <DataTable
        rows={visible}
        exportFileName="admissions-pipeline"
        searchPlaceholder="Search applicant or guardian..."
        searchText={(r) => `${r.applicationNo} ${r.applicantName} ${r.guardianName} ${r.targetClassName}`}
        filterSlot={
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(['all', 'submitted', 'under_review', 'approved', 'enrolled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  filter === st
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        }
        columns={[
          {
            key: 'applicationNo',
            label: 'App No.',
            sortValue: (r) => r.applicationNo,
            exportValue: (r) => r.applicationNo,
            render: (r) => <span className="font-mono text-xs">{r.applicationNo}</span>,
          },
          {
            key: 'applicantName',
            label: 'Applicant',
            sortValue: (r) => r.applicantName,
            exportValue: (r) => r.applicantName,
            render: (r) => (
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">{r.applicantName}</p>
                <p className="text-xs text-slate-500">DOB {r.dateOfBirth} · {r.gender}</p>
              </div>
            ),
          },
          {
            key: 'targetClass',
            label: 'Target Class',
            exportValue: (r) => r.targetClassName,
            render: (r) => `${r.targetClassName} (${r.academicYearName})`,
          },
          {
            key: 'guardian',
            label: 'Guardian',
            exportValue: (r) => r.guardianName,
            render: (r) => (
              <div>
                <p className="text-sm">{r.guardianName}</p>
                <p className="text-xs text-slate-500">{r.guardianPhone}</p>
              </div>
            ),
          },
          {
            key: 'docs',
            label: 'Documents',
            exportValue: (r) => (r.documentsVerified ? 'Verified' : 'Pending'),
            render: (r) => (
              <span className={r.documentsVerified ? 'text-emerald-700 dark:text-emerald-400 text-xs font-medium' : 'text-amber-700 dark:text-amber-400 text-xs font-medium'}>
                {r.documentsVerified ? 'Verified' : 'Pending review'}
              </span>
            ),
          },
          {
            key: 'status',
            label: 'Stage',
            exportValue: (r) => r.status,
            render: (r) => <span className="text-xs font-semibold capitalize">{r.status.replace('_', ' ')}</span>,
          },
          {
            key: 'actions',
            label: 'Actions',
            align: 'right',
            render: (r) =>
              canManage ? (
                <div className="flex items-center justify-end gap-2">
                  {r.status === 'submitted' && (
                    <button
                      type="button"
                      onClick={() => handleDecision(r.id, 'under_review', false)}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      Start Review
                    </button>
                  )}
                  {(r.status === 'submitted' || r.status === 'under_review') && (
                    <button
                      type="button"
                      onClick={() => handleDecision(r.id, 'approved', true)}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      Approve
                    </button>
                  )}
                  {r.status === 'approved' && (
                    <button
                      type="button"
                      onClick={() => {
                        const secs = meta.sections.filter((s) => s.classId === r.targetClassId);
                        setEnrollSectionId(secs[0]?.id ?? 0);
                        setEnrollTarget(r);
                      }}
                      className="rounded-md bg-slate-900 dark:bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      Enroll Student
                    </button>
                  )}
                </div>
              ) : null,
          },
        ]}
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New Admission Application">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select
                value={form.academicYearId}
                onChange={(e) => setForm({ ...form, academicYearId: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                required
              >
                {meta.academicYears.map((y) => (
                  <option key={y.id} value={y.id}>{y.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Target Class</label>
              <select
                value={form.targetClassId}
                onChange={(e) => setForm({ ...form, targetClassId: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                required
              >
                {meta.classes.filter((c) => c.academicYearId === form.academicYearId).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Applicant Full Name</label>
            <input
              type="text"
              required
              value={form.applicantName}
              onChange={(e) => setForm({ ...form, applicantName: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
              <input
                type="date"
                required
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Gender</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Name</label>
              <input
                type="text"
                required
                value={form.guardianName}
                onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Phone</label>
              <input
                type="text"
                required
                value={form.guardianPhone}
                onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Email</label>
            <input
              type="email"
              required
              value={form.guardianEmail}
              onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Submit Application</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(enrollTarget)}
        onClose={() => setEnrollTarget(null)}
        title="Convert Approved Applicant to Student"
        description={enrollTarget ? `Enrolling ${enrollTarget.applicantName} into ${enrollTarget.targetClassName}` : ''}
      >
        <form onSubmit={handleEnroll} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Assign Section</label>
            <select
              value={enrollSectionId}
              onChange={(e) => setEnrollSectionId(Number(e.target.value))}
              required
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {meta.sections
                .filter((s) => s.classId === enrollTarget?.targetClassId)
                .map((s) => (
                  <option key={s.id} value={s.id}>Section {s.name}</option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEnrollTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Confirm Enrollment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
