import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, FileWarning, Pencil, Plus, Printer, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { Modal } from '../components/Modal.tsx';

type StudentStatus = 'active' | 'transferred' | 'withdrawn' | 'graduated';

interface StudentRow {
  id: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  email: string | null;
  phone: string | null;
  address?: string | null;
  bloodGroup?: string | null;
  admissionDate?: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  status: string;
  currentClass: string;
  currentSection: string;
  rollNo: string;
  guardians: Array<{ relationship: string; guardianName: string; guardianPhone: string; guardianEmail: string }>;
  enrollmentHistory: Array<{ academicYearName: string; className: string; sectionName: string; status: string }>;
}

interface AcademicMeta {
  academicYears: Array<{ id: number; name: string; isCurrent: boolean }>;
  classes: Array<{ id: number; name: string; academicYearId: number }>;
  sections: Array<{ id: number; name: string; classId: number }>;
}

export function StudentsPage() {
  const { apiFetch, hasPermission, profile } = useAuth();
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [meta, setMeta] = useState<AcademicMeta>({ academicYears: [], classes: [], sections: [] });
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selected, setSelected] = useState<StudentRow | null>(null);
  const [pendingStatus, setPendingStatus] = useState<StudentStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [editTarget, setEditTarget] = useState<StudentRow | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'Female' as 'Male' | 'Female' | 'Other',
    email: '',
    phone: '',
    address: '',
    bloodGroup: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    relationship: 'Guardian',
  });
  const [certTarget, setCertTarget] = useState<StudentRow | null>(null);
  const [certReason, setCertReason] = useState('Parent request / relocation');
  const [certRemarks, setCertRemarks] = useState('Conduct and academic progress were satisfactory during the period of study.');
  const [certIssueDate, setCertIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'admissionNo,firstName,lastName,dateOfBirth,gender,email,guardianName,guardianPhone\nOAK-2026-101,Maya,Lin,2012-09-01,Female,maya.lin@student.local,Grace Lin,+1-555-0192\nOAK-2026-102,Owen,Grant,bad-date,Male,owen@student.local,Mark Grant,',
  );
  const [importPreview, setImportPreview] = useState<{
    validCount: number;
    errorCount: number;
    preview: Array<{
      row: number;
      admissionNo: string;
      firstName: string;
      lastName: string;
      dateOfBirth: string;
      gender: string;
      email: string;
      guardianName: string;
      guardianPhone: string;
      valid: boolean;
      errors: string[];
    }>;
  } | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'errors'>('all');
  const [importBusy, setImportBusy] = useState(false);
  const [importReport, setImportReport] = useState<{ importedCount: number; errorCount: number; errors: Array<{ row: number; admissionNo: string; message: string }> } | null>(null);

  const [form, setForm] = useState({
    admissionNo: '',
    firstName: '',
    lastName: '',
    dateOfBirth: '2012-04-12',
    gender: 'Female',
    email: '',
    guardianName: '',
    guardianPhone: '',
    academicYearId: 0,
    classId: 0,
    sectionId: 0,
  });

  const load = useCallback(async () => {
    try {
      const [st, ac] = await Promise.all([
        apiFetch<{ items: StudentRow[] }>('/api/students'),
        apiFetch<AcademicMeta>('/api/academics/overview'),
      ]);
      setRows(st.items);
      setMeta(ac);
      const curYear = ac.academicYears.find((y) => y.isCurrent) ?? ac.academicYears[0];
      if (curYear) {
        const cls = ac.classes.find((c) => c.academicYearId === curYear.id);
        const sec = cls ? ac.sections.find((s) => s.classId === cls.id) : undefined;
        setForm((f) => ({
          ...f,
          academicYearId: f.academicYearId || curYear.id,
          classId: f.classId || (cls?.id ?? 0),
          sectionId: f.sectionId || (sec?.id ?? 0),
        }));
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load students.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setCreateOpen(false);
      setMsg({ type: 'ok', text: `Student ${form.admissionNo} registered successfully.` });
      setForm((f) => ({ ...f, admissionNo: '', firstName: '', lastName: '', email: '', guardianName: '', guardianPhone: '' }));
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to register student.' });
    }
  };

  const parseCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const getParsedCsvRows = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
    const hasHeader = firstCols[0] === 'admissionno' || firstCols[0] === 'admission_no' || firstCols[0] === 'admission no';
    const dataLines = hasHeader ? lines.slice(1) : lines;
    return dataLines.map((line) => {
      const [admissionNo = '', firstName = '', lastName = '', dateOfBirth = '', gender = 'Other', email = '', guardianName = '', guardianPhone = ''] = parseCsvLine(line);
      return { admissionNo, firstName, lastName, dateOfBirth, gender, email, guardianName, guardianPhone };
    });
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setImportPreview(null);
        setImportReport(null);
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadTemplate = () => {
    const sample = 'admissionNo,firstName,lastName,dateOfBirth,gender,email,guardianName,guardianPhone\nOAK-2026-201,Amina,Khan,2012-05-14,Female,amina.khan@student.local,Tariq Khan,+1-555-0148\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'students-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreviewImport = async () => {
    setImportReport(null);
    setMsg(null);
    const parsedRows = getParsedCsvRows();
    if (parsedRows.length === 0) {
      setMsg({ type: 'err', text: 'Paste or upload at least one student row to preview.' });
      return;
    }
    setImportBusy(true);
    try {
      const res = await apiFetch<NonNullable<typeof importPreview>>('/api/students/import/preview', {
        method: 'POST',
        body: JSON.stringify({ rows: parsedRows }),
      });
      setImportPreview(res);
      setPreviewFilter(res.errorCount > 0 ? 'all' : 'all');
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Preview validation failed.' });
    } finally {
      setImportBusy(false);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportReport(null);
    const parsedRows = getParsedCsvRows();
    if (parsedRows.length === 0) return;
    setImportBusy(true);
    try {
      const report = await apiFetch<{ importedCount: number; errorCount: number; errors: Array<{ row: number; admissionNo: string; message: string }> }>('/api/students/import', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          classId: form.classId,
          sectionId: form.sectionId,
          rows: parsedRows,
        }),
      });
      setImportReport(report);
      setImportPreview(null);
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setImportBusy(false);
    }
  };

  const canManage = hasPermission('students.manage');

  const openEditProfile = (st: StudentRow) => {
    const g = st.guardians[0];
    setEditForm({
      firstName: st.firstName,
      lastName: st.lastName,
      dateOfBirth: st.dateOfBirth,
      gender: st.gender === 'Male' || st.gender === 'Female' ? st.gender : 'Other',
      email: st.email ?? '',
      phone: st.phone ?? '',
      address: st.address ?? '',
      bloodGroup: st.bloodGroup ?? '',
      emergencyContactName: st.emergencyContactName ?? '',
      emergencyContactPhone: st.emergencyContactPhone ?? '',
      guardianName: g?.guardianName ?? '',
      guardianPhone: g?.guardianPhone ?? '',
      guardianEmail: g?.guardianEmail ?? '',
      relationship: g?.relationship ?? 'Guardian',
    });
    setSelected(null);
    setPendingStatus(null);
    setEditTarget(st);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/api/students/${editTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          firstName: editForm.firstName,
          lastName: editForm.lastName,
          dateOfBirth: editForm.dateOfBirth,
          gender: editForm.gender,
          email: editForm.email || null,
          phone: editForm.phone || null,
          address: editForm.address || null,
          bloodGroup: editForm.bloodGroup || null,
          emergencyContactName: editForm.emergencyContactName || null,
          emergencyContactPhone: editForm.emergencyContactPhone || null,
          guardianName: editForm.guardianName || undefined,
          guardianPhone: editForm.guardianPhone || undefined,
          guardianEmail: editForm.guardianEmail || undefined,
          relationship: editForm.relationship || undefined,
        }),
      });
      setMsg({ type: 'ok', text: `Updated profile for ${editForm.firstName} ${editForm.lastName}.` });
      setEditTarget(null);
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update student profile.' });
    } finally {
      setEditBusy(false);
    }
  };

  const handleUpdateStatus = async () => {
    if (!selected || !pendingStatus) return;
    setStatusBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/api/students/${selected.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: pendingStatus }),
      });
      setSelected({ ...selected, status: pendingStatus });
      setMsg({ type: 'ok', text: `Changed ${selected.admissionNo} status to ${pendingStatus}.` });
      setPendingStatus(null);
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update student status.' });
    } finally {
      setStatusBusy(false);
    }
  };

  const openCertificate = (st: StudentRow) => {
    setCertReason(
      st.status === 'graduated'
        ? 'Completion of academic program'
        : st.status === 'withdrawn'
        ? 'Withdrawn by parent/guardian'
        : 'Transfer to another institution / relocation',
    );
    setCertRemarks('Conduct and academic progress were satisfactory during the period of study.');
    setCertIssueDate(new Date().toISOString().slice(0, 10));
    setSelected(null);
    setPendingStatus(null);
    setCertTarget(st);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Students &amp; Guardians</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Scoped strictly to your school and authorized role ownership.
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportReport(null);
                setImportPreview(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Bulk CSV Import
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Register Student
            </button>
          </div>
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
        rows={rows}
        exportFileName="students-roster"
        searchPlaceholder="Search name, admission no, or class..."
        searchText={(r) => `${r.admissionNo} ${r.firstName} ${r.lastName} ${r.currentClass} ${r.currentSection}`}
        columns={[
          {
            key: 'admissionNo',
            label: 'Admission No.',
            sortValue: (r) => r.admissionNo,
            exportValue: (r) => r.admissionNo,
            render: (r) => <span className="font-mono text-xs">{r.admissionNo}</span>,
          },
          {
            key: 'name',
            label: 'Student',
            sortValue: (r) => `${r.lastName} ${r.firstName}`,
            exportValue: (r) => `${r.firstName} ${r.lastName}`,
            render: (r) => (
              <button
                type="button"
                onClick={() => setSelected(r)}
                className="text-left font-medium text-slate-900 dark:text-slate-100 hover:underline"
              >
                {r.firstName} {r.lastName}
              </button>
            ),
          },
          {
            key: 'class',
            label: 'Class & Section',
            sortValue: (r) => `${r.currentClass} ${r.currentSection}`,
            exportValue: (r) => `${r.currentClass} ${r.currentSection}`.trim(),
            render: (r) => `${r.currentClass}${r.currentSection ? ` · ${r.currentSection}` : ''}`,
          },
          {
            key: 'guardian',
            label: 'Primary Guardian',
            exportValue: (r) => r.guardians[0]?.guardianName ?? '—',
            render: (r) =>
              r.guardians[0] ? (
                <div>
                  <p className="text-sm">{r.guardians[0].guardianName}</p>
                  <p className="text-xs text-slate-500">{r.guardians[0].guardianPhone}</p>
                </div>
              ) : (
                <span className="text-slate-400 text-xs">Not linked</span>
              ),
          },
          {
            key: 'status',
            label: 'Status',
            exportValue: (r) => r.status,
            render: (r) => (
              <span className={r.status === 'active' ? 'text-emerald-700 dark:text-emerald-400 text-xs font-medium capitalize' : 'text-slate-500 text-xs font-medium capitalize'}>
                {r.status}
              </span>
            ),
          },
        ]}
      />

      {/* Profile & Historical Enrollment Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null);
          setPendingStatus(null);
        }}
        title={selected ? `${selected.firstName} ${selected.lastName}` : ''}
        description={selected ? `Admission #${selected.admissionNo} · ${selected.currentClass}${selected.currentSection ? ` · Section ${selected.currentSection}` : ''}` : ''}
      >
        {selected && (
          <div className="space-y-5 text-sm">
            {canManage && (
              <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => openEditProfile(selected)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Profile
                </button>
                <button
                  type="button"
                  onClick={() => openCertificate(selected)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Leaving Certificate
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><span className="text-slate-500">Status:</span> <span className={`font-semibold capitalize ${selected.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{selected.status}</span></div>
              <div><span className="text-slate-500">DOB:</span> <span className="font-medium tabular-nums">{selected.dateOfBirth}</span></div>
              <div><span className="text-slate-500">Gender:</span> <span className="font-medium">{selected.gender}</span></div>
              <div><span className="text-slate-500">Blood Group:</span> <span className="font-medium">{selected.bloodGroup || '—'}</span></div>
              <div><span className="text-slate-500">Email:</span> <span className="font-medium break-all">{selected.email || '—'}</span></div>
              <div><span className="text-slate-500">Phone:</span> <span className="font-medium tabular-nums">{selected.phone || '—'}</span></div>
              <div className="col-span-2"><span className="text-slate-500">Address:</span> <span className="font-medium">{selected.address || '—'}</span></div>
              <div><span className="text-slate-500">Emergency:</span> <span className="font-medium">{selected.emergencyContactName || '—'}</span></div>
              <div><span className="text-slate-500">Emergency Phone:</span> <span className="font-medium tabular-nums">{selected.emergencyContactPhone || '—'}</span></div>
            </div>

            {selected.guardians[0] && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 text-xs space-y-1">
                <p className="font-semibold text-slate-700 dark:text-slate-300">Primary Guardian</p>
                <p className="text-slate-900 dark:text-slate-100 font-medium">
                  {selected.guardians[0].guardianName} <span className="text-slate-500 font-normal">({selected.guardians[0].relationship})</span>
                </p>
                <p className="text-slate-500 tabular-nums">{selected.guardians[0].guardianPhone} · {selected.guardians[0].guardianEmail}</p>
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">Enrollment History</h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {selected.enrollmentHistory.map((h, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="font-medium">{h.academicYearName} · {h.className} {h.sectionName}</span>
                    <span className="capitalize text-slate-500">{h.status}</span>
                  </div>
                ))}
              </div>
            </div>

            {canManage && (
              <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-400">Record Status Workflow</h4>
                <div className="flex flex-wrap gap-2">
                  {(['active', 'transferred', 'withdrawn', 'graduated'] as StudentStatus[]).map((stKey) => {
                    const isCurrent = selected.status === stKey;
                    const isSelected = pendingStatus === stKey;
                    return (
                      <button
                        key={stKey}
                        type="button"
                        disabled={isCurrent || statusBusy}
                        onClick={() => setPendingStatus(stKey)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap disabled:opacity-45 ${
                          isSelected
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-blue-500 dark:bg-blue-600'
                            : isCurrent
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {stKey}
                        {isCurrent ? ' (current)' : ''}
                      </button>
                    );
                  })}
                </div>
                {pendingStatus && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-amber-900 dark:text-amber-200">
                      Mark <strong>{selected.firstName} {selected.lastName}</strong> as <strong className="capitalize">{pendingStatus}</strong>?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => setPendingStatus(null)}
                        className="rounded-md border border-amber-300 dark:border-amber-800 px-2.5 py-1 font-medium text-amber-900 dark:text-amber-200"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={handleUpdateStatus}
                        className="rounded-md bg-slate-900 dark:bg-blue-600 px-2.5 py-1 font-medium text-white disabled:opacity-50"
                      >
                        {statusBusy ? 'Saving...' : 'Confirm'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit Student Profile Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Edit Profile · ${editTarget.admissionNo}` : ''}
        description="Update student contact details and primary guardian record."
        maxWidthClass="max-w-xl"
      >
        {editTarget && (
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">First Name</label>
                <input required value={editForm.firstName} onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Last Name</label>
                <input required value={editForm.lastName} onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
                <input required type="date" value={editForm.dateOfBirth} onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Gender</label>
                <select value={editForm.gender} onChange={(e) => setEditForm({ ...editForm, gender: e.target.value as 'Male' | 'Female' | 'Other' })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Blood Group</label>
                <input value={editForm.bloodGroup} onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })} placeholder="e.g. O+" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Student Email</label>
                <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Student Phone</label>
                <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Address</label>
              <input value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Emergency Contact Name</label>
                <input value={editForm.emergencyContactName} onChange={(e) => setEditForm({ ...editForm, emergencyContactName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Emergency Contact Phone</label>
                <input value={editForm.emergencyContactPhone} onChange={(e) => setEditForm({ ...editForm, emergencyContactPhone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Primary Guardian</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Name</label>
                  <input value={editForm.guardianName} onChange={(e) => setEditForm({ ...editForm, guardianName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Relationship</label>
                  <input value={editForm.relationship} onChange={(e) => setEditForm({ ...editForm, relationship: e.target.value })} placeholder="Father / Mother / Guardian" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Phone</label>
                  <input value={editForm.guardianPhone} onChange={(e) => setEditForm({ ...editForm, guardianPhone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Email</label>
                  <input type="email" value={editForm.guardianEmail} onChange={(e) => setEditForm({ ...editForm, guardianEmail: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
              <button type="submit" disabled={editBusy} className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                {editBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Printable Transfer / Leaving Certificate Modal */}
      <Modal
        open={Boolean(certTarget)}
        onClose={() => setCertTarget(null)}
        title="Transfer / Leaving Certificate"
        description="Official printable school leaving record."
        maxWidthClass="max-w-2xl"
        printable
      >
        {certTarget && (
          <div className="space-y-5 text-slate-900 dark:text-slate-100">
            <div className="border-b-2 border-slate-900 dark:border-slate-200 pb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Official School Record</p>
                <h3 className="text-xl font-bold mt-0.5">{profile?.schoolName ?? 'Oakridge Academy'}</h3>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mt-1">
                  {certTarget.status === 'graduated' ? 'School Leaving Certificate' : 'Transfer / Leaving Certificate'}
                </p>
              </div>
              <div className="text-right text-xs font-mono tabular-nums space-y-0.5">
                <p className="font-semibold">Serial: TC-{certTarget.admissionNo}</p>
                <p className="text-slate-500">Issued: {certIssueDate}</p>
                <p className="capitalize font-sans text-slate-700 dark:text-slate-300 font-semibold">Status: {certTarget.status}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Student Name</p>
                <p className="font-semibold">{certTarget.firstName} {certTarget.lastName}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Admission No.</p>
                <p className="font-mono font-semibold">{certTarget.admissionNo}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Date of Birth</p>
                <p className="font-medium tabular-nums">{certTarget.dateOfBirth}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Gender</p>
                <p className="font-medium">{certTarget.gender}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Last Class &amp; Section</p>
                <p className="font-medium">{certTarget.currentClass}{certTarget.currentSection ? ` · Section ${certTarget.currentSection}` : ''}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Primary Guardian</p>
                <p className="font-medium">{certTarget.guardians[0]?.guardianName ?? '—'}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Admission Date</p>
                <p className="font-medium tabular-nums">{certTarget.admissionDate ?? 'On file'}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Student Status</p>
                <p className="font-medium capitalize">{certTarget.status}</p>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Enrollment History</p>
              <table className="w-full text-left text-xs border border-slate-300 dark:border-slate-700">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold border-b border-slate-300 dark:border-slate-700">Academic Year</th>
                    <th className="px-3 py-1.5 font-semibold border-b border-slate-300 dark:border-slate-700">Class</th>
                    <th className="px-3 py-1.5 font-semibold border-b border-slate-300 dark:border-slate-700">Section</th>
                    <th className="px-3 py-1.5 font-semibold border-b border-slate-300 dark:border-slate-700">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {certTarget.enrollmentHistory.length === 0 ? (
                    <tr><td colSpan={4} className="px-3 py-2 text-slate-500">No historical enrollments recorded.</td></tr>
                  ) : (
                    certTarget.enrollmentHistory.map((h, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5">{h.academicYearName}</td>
                        <td className="px-3 py-1.5">{h.className}</td>
                        <td className="px-3 py-1.5">{h.sectionName}</td>
                        <td className="px-3 py-1.5 capitalize">{h.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 no-print bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Issue Date</label>
                  <input type="date" value={certIssueDate} onChange={(e) => setCertIssueDate(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Reason for Leaving</label>
                  <input value={certReason} onChange={(e) => setCertReason(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Conduct &amp; Remarks</label>
                <textarea rows={2} value={certRemarks} onChange={(e) => setCertRemarks(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            <div className="space-y-2 text-sm border-t border-slate-200 dark:border-slate-800 pt-3">
              <p><span className="font-semibold text-slate-600 dark:text-slate-400">Reason for Leaving:</span> {certReason}</p>
              <p><span className="font-semibold text-slate-600 dark:text-slate-400">Conduct &amp; Remarks:</span> {certRemarks}</p>
            </div>

            <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
              <div className="border-t border-slate-400 pt-2">Prepared By</div>
              <div className="border-t border-slate-400 pt-2">Controller of Examinations</div>
              <div className="border-t border-slate-400 pt-2">Principal / Head of School</div>
            </div>

            <div className="flex justify-end gap-2 pt-2 no-print">
              <button type="button" onClick={() => setCertTarget(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Close</button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500"
              >
                <Printer className="h-4 w-4" />
                Print Certificate
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Register Student Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Register New Student">
        <form onSubmit={handleRegister} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Admission No.</label>
              <input required value={form.admissionNo} onChange={(e) => setForm({ ...form, admissionNo: e.target.value })} placeholder="OAK-2026-019" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">DOB</label>
              <input required type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">First Name</label>
              <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Last Name</label>
              <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Class</label>
              <select
                value={form.classId}
                onChange={(e) => {
                  const cid = Number(e.target.value);
                  const sec = meta.sections.find((s) => s.classId === cid);
                  setForm({ ...form, classId: cid, sectionId: sec?.id ?? 0 });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {meta.classes.filter((c) => c.academicYearId === form.academicYearId).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
              <select value={form.sectionId} onChange={(e) => setForm({ ...form, sectionId: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {meta.sections.filter((s) => s.classId === form.classId).map((s) => (
                  <option key={s.id} value={s.id}>Section {s.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Name</label>
              <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Guardian Phone</label>
              <input value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Register</button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal with Row-Level Error Preview */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Student CSV Import"
        description="Upload or paste CSV rows, preview validation errors per row, then import valid students."
      >
        <form onSubmit={handleImport} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Target Year</label>
              <select
                value={form.academicYearId}
                onChange={(e) => {
                  const yid = Number(e.target.value);
                  const cls = meta.classes.find((c) => c.academicYearId === yid);
                  const sec = cls ? meta.sections.find((s) => s.classId === cls.id) : undefined;
                  setForm({ ...form, academicYearId: yid, classId: cls?.id ?? 0, sectionId: sec?.id ?? 0 });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                {meta.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Target Class</label>
              <select
                value={form.classId}
                onChange={(e) => {
                  const cid = Number(e.target.value);
                  const sec = meta.sections.find((s) => s.classId === cid);
                  setForm({ ...form, classId: cid, sectionId: sec?.id ?? 0 });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                {meta.classes.filter((c) => c.academicYearId === form.academicYearId).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Target Section</label>
              <select
                value={form.sectionId}
                onChange={(e) => setForm({ ...form, sectionId: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                {meta.sections.filter((s) => s.classId === form.classId).map((s) => (
                  <option key={s.id} value={s.id}>Section {s.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" />
              Upload .csv file
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="sr-only" />
            </label>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Download template CSV
            </button>
          </div>

          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setImportPreview(null);
            }}
            placeholder="admissionNo,firstName,lastName,YYYY-MM-DD,gender,email,guardianName,guardianPhone"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs"
          />

          {importPreview && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3 font-medium">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 tabular-nums">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {importPreview.validCount} valid
                  </span>
                  <span className={`inline-flex items-center gap-1 tabular-nums ${importPreview.errorCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>
                    <FileWarning className="h-3.5 w-3.5" />
                    {importPreview.errorCount} with errors
                  </span>
                </div>
                {importPreview.errorCount > 0 && (
                  <div className="flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('all')}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${previewFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
                    >
                      All ({importPreview.preview.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('errors')}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${previewFilter === 'errors' ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400' : 'text-slate-500'}`}
                    >
                      Errors ({importPreview.errorCount})
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-56 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-2.5 py-2 font-medium">#</th>
                      <th className="px-2.5 py-2 font-medium">Adm No</th>
                      <th className="px-2.5 py-2 font-medium">Student</th>
                      <th className="px-2.5 py-2 font-medium">DOB</th>
                      <th className="px-2.5 py-2 font-medium">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {importPreview.preview
                      .filter((r) => (previewFilter === 'errors' ? !r.valid : true))
                      .map((r) => (
                        <tr key={r.row} className={r.valid ? '' : 'bg-red-50/70 dark:bg-red-950/30'}>
                          <td className="px-2.5 py-2 font-mono tabular-nums text-slate-500">{r.row}</td>
                          <td className="px-2.5 py-2 font-mono whitespace-nowrap">{r.admissionNo || '—'}</td>
                          <td className="px-2.5 py-2 whitespace-nowrap">{`${r.firstName} ${r.lastName}`.trim() || '—'}</td>
                          <td className="px-2.5 py-2 font-mono whitespace-nowrap">{r.dateOfBirth || '—'}</td>
                          <td className="px-2.5 py-2">
                            {r.valid ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">Ready</span>
                            ) : (
                              <ul className="space-y-0.5 text-red-700 dark:text-red-300">
                                {r.errors.map((er, idx) => <li key={idx}>{er}</li>)}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {importReport && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Imported: {importReport.importedCount} · Skipped: {importReport.errorCount}
              </p>
              {importReport.errors.map((e, i) => (
                <p key={i} className="text-red-600 dark:text-red-400">
                  Row {e.row} ({e.admissionNo}): {e.message}
                </p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium">Close</button>
            <button
              type="button"
              disabled={importBusy}
              onClick={handlePreviewImport}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              {importBusy && !importPreview ? 'Validating...' : 'Preview & Validate'}
            </button>
            <button
              type="submit"
              disabled={importBusy || (importPreview !== null && importPreview.validCount === 0)}
              className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
            >
              {importPreview ? `Import ${importPreview.validCount} Valid Row${importPreview.validCount === 1 ? '' : 's'}` : 'Validate & Import'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
