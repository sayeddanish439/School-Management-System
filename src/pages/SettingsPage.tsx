import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Download, Plus, ShieldCheck, SlidersHorizontal, History } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';

interface SchoolSettings {
  id: number;
  code: string;
  name: string;
  motto: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  currencyCode: string;
  timezone: string;
}

interface CampusRow {
  id: number;
  name: string;
  code: string | null;
  address: string | null;
  phone: string | null;
}

interface SchoolSummary {
  id: number;
  code: string;
  name: string;
  currencyCode: string;
  subscriptionPlan: string;
  email: string | null;
  phone: string | null;
}

interface RoleRow {
  id: number;
  key: string;
  name: string;
  description: string | null;
}

interface PermissionRow {
  id: number;
  key: string;
  module: string;
  description: string | null;
}

interface RolePermissionMap {
  roleId: number;
  permissionId: number;
}

interface AuditRow {
  id: number;
  action: string;
  entityType: string;
  entityId: number | null;
  summary: string;
  actorName: string | null;
  createdAt: string;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function SettingsPage() {
  const { apiFetch, hasPermission, activeSchoolId, switchSchool, refreshProfile } = useAuth();
  const canManageSettings = hasPermission('settings.manage');
  const canReadAudit = hasPermission('audit.read');
  const canManageRoles = hasPermission('roles.manage');
  const canManageSchools = hasPermission('school.manage');

  const [tab, setTab] = useState<'profile' | 'roles' | 'audit' | 'schools'>('profile');
  const [school, setSchool] = useState<SchoolSettings | null>(null);
  const [campuses, setCampuses] = useState<CampusRow[]>([]);
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');

  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [rolePermRows, setRolePermRows] = useState<RolePermissionMap[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number>(0);
  const [draftPermIds, setDraftPermIds] = useState<number[]>([]);
  const [rolesBusy, setRolesBusy] = useState(false);

  const [schoolsList, setSchoolsList] = useState<SchoolSummary[]>([]);
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [newSchool, setNewSchool] = useState({
    code: '',
    name: '',
    motto: '',
    email: '',
    phone: '',
    address: '',
    currencyCode: 'USD',
    subscriptionPlan: 'standard' as 'standard' | 'growth' | 'enterprise',
  });

  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    const s = await apiFetch<{ school: SchoolSettings; campuses?: CampusRow[] }>('/api/settings');
    setSchool(s.school);
    setCampuses(s.campuses ?? []);
  }, [apiFetch]);

  const loadAudits = useCallback(async () => {
    if (!canReadAudit) return;
    const params = new URLSearchParams({ limit: '250' });
    if (auditEntityFilter) params.set('entityType', auditEntityFilter);
    if (auditActionFilter) params.set('action', auditActionFilter);
    const a = await apiFetch<{ items: AuditRow[] }>(`/api/audit-logs?${params.toString()}`);
    setAudits(a.items);
  }, [apiFetch, canReadAudit, auditEntityFilter, auditActionFilter]);

  const loadRoles = useCallback(async () => {
    if (!canManageRoles && !canReadAudit) return;
    const res = await apiFetch<{
      roles: RoleRow[];
      permissions: PermissionRow[];
      rolePermissions: RolePermissionMap[];
    }>('/api/roles');
    setRoles(res.roles);
    setPermissions(res.permissions);
    setRolePermRows(res.rolePermissions);
    setSelectedRoleId((prev) => prev || (res.roles[0]?.id ?? 0));
  }, [apiFetch, canManageRoles, canReadAudit]);

  const loadSchools = useCallback(async () => {
    if (!canManageSchools) return;
    const res = await apiFetch<{ items: SchoolSummary[] }>('/api/schools');
    setSchoolsList(res.items);
  }, [apiFetch, canManageSchools]);

  useEffect(() => {
    void loadSettings().catch((err) =>
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load school settings.' }),
    );
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'audit') {
      void loadAudits().catch((err) =>
        setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load audit logs.' }),
      );
    }
    if (tab === 'roles') {
      void loadRoles().catch((err) =>
        setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load role matrix.' }),
      );
    }
    if (tab === 'schools') {
      void loadSchools().catch((err) =>
        setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load schools.' }),
      );
    }
  }, [tab, loadAudits, loadRoles, loadSchools]);

  useEffect(() => {
    if (!selectedRoleId) return;
    const assigned = rolePermRows.filter((rp) => rp.roleId === selectedRoleId).map((rp) => rp.permissionId);
    setDraftPermIds(assigned);
  }, [selectedRoleId, rolePermRows]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;

  const originalPermIds = useMemo(
    () => rolePermRows.filter((rp) => rp.roleId === selectedRoleId).map((rp) => rp.permissionId).sort((a, b) => a - b),
    [rolePermRows, selectedRoleId],
  );

  const hasRoleChanges = useMemo(() => {
    const draftSorted = [...draftPermIds].sort((a, b) => a - b);
    if (draftSorted.length !== originalPermIds.length) return true;
    return draftSorted.some((id, idx) => id !== originalPermIds[idx]);
  }, [draftPermIds, originalPermIds]);

  const permsByModule = useMemo(() => {
    const grouped = new Map<string, PermissionRow[]>();
    for (const p of permissions) {
      const mod = p.module || 'General';
      const arr = grouped.get(mod) ?? [];
      arr.push(p);
      grouped.set(mod, arr);
    }
    return Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [permissions]);

  const auditEntities = useMemo(
    () => Array.from(new Set(audits.map((a) => a.entityType))).sort(),
    [audits],
  );

  const auditActions = useMemo(
    () => Array.from(new Set(audits.map((a) => a.action))).sort(),
    [audits],
  );

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return audits;
    return audits.filter((a) =>
      `${a.action} ${a.entityType} ${a.summary} ${a.actorName ?? 'System'}`.toLowerCase().includes(q),
    );
  }, [audits, auditSearch]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!school) return;
    setMsg(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          name: school.name,
          motto: school.motto ?? '',
          email: school.email ?? '',
          phone: school.phone ?? '',
          address: school.address ?? '',
          currencyCode: school.currencyCode,
          timezone: school.timezone,
        }),
      });
      await refreshProfile();
      await loadSettings();
      setMsg({ type: 'ok', text: 'School profile settings saved and audit log recorded.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save settings.' });
    }
  };

  const togglePerm = (permId: number, permKey: string) => {
    if (!canManageRoles) return;
    if (selectedRole?.key === 'super_admin' && permKey === 'roles.manage' && draftPermIds.includes(permId)) {
      setMsg({ type: 'err', text: 'Super Admin must keep roles.manage to prevent admin lockout.' });
      return;
    }
    setDraftPermIds((prev) =>
      prev.includes(permId) ? prev.filter((id) => id !== permId) : [...prev, permId],
    );
  };

  const handleSaveRolePerms = async () => {
    if (!selectedRoleId || !canManageRoles) return;
    setRolesBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/api/roles/${selectedRoleId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds: draftPermIds }),
      });
      await loadRoles();
      await refreshProfile();
      setMsg({ type: 'ok', text: `Saved ${draftPermIds.length} permissions for ${selectedRole?.name ?? 'role'}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save role permissions.' });
    } finally {
      setRolesBusy(false);
    }
  };

  const handleExportAuditCsv = () => {
    const header = ['Timestamp', 'Actor', 'Action', 'Entity Type', 'Entity ID', 'Summary'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...filteredAudits.map((a) =>
        [a.createdAt, a.actorName ?? 'System', a.action, a.entityType, a.entityId ?? '', a.summary]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/schools', {
        method: 'POST',
        body: JSON.stringify(newSchool),
      });
      setSchoolModalOpen(false);
      setNewSchool({
        code: '',
        name: '',
        motto: '',
        email: '',
        phone: '',
        address: '',
        currencyCode: 'USD',
        subscriptionPlan: 'standard',
      });
      await loadSchools();
      setMsg({ type: 'ok', text: `Created school tenant ${newSchool.name}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create school.' });
    }
  };

  if (!school) {
    return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Admin Settings, Roles &amp; Audit Trail</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Institutional profile, role permission matrix, searchable audit logs, and school tenants.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === 'profile' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            School Profile
          </button>
          {(canManageRoles || canReadAudit) && (
            <button
              type="button"
              onClick={() => setTab('roles')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'roles' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Roles &amp; Permissions
            </button>
          )}
          {canReadAudit && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'audit' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Audit Logs
            </button>
          )}
          {canManageSchools && (
            <button
              type="button"
              onClick={() => setTab('schools')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'schools' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              Schools
            </button>
          )}
        </div>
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

      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">School Name</label>
                <input
                  required
                  disabled={!canManageSettings}
                  value={school.name}
                  onChange={(e) => setSchool({ ...school, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">School Code</label>
                <input
                  disabled
                  value={school.code}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 px-3 py-2 text-sm font-mono opacity-70"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-500 mb-1">Motto / Tagline</label>
                <input
                  disabled={!canManageSettings}
                  value={school.motto ?? ''}
                  onChange={(e) => setSchool({ ...school, motto: e.target.value })}
                  placeholder="Excellence in learning and character"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Official Email</label>
                <input
                  type="email"
                  disabled={!canManageSettings}
                  value={school.email ?? ''}
                  onChange={(e) => setSchool({ ...school, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Phone</label>
                <input
                  disabled={!canManageSettings}
                  value={school.phone ?? ''}
                  onChange={(e) => setSchool({ ...school, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Currency (ISO 4217)</label>
                <input
                  maxLength={3}
                  disabled={!canManageSettings}
                  value={school.currencyCode}
                  onChange={(e) => setSchool({ ...school, currencyCode: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Timezone</label>
                <input
                  disabled={!canManageSettings}
                  value={school.timezone}
                  onChange={(e) => setSchool({ ...school, timezone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Address</label>
              <input
                disabled={!canManageSettings}
                value={school.address ?? ''}
                onChange={(e) => setSchool({ ...school, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
            {canManageSettings && (
              <button
                type="submit"
                className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500"
              >
                Save Settings
              </button>
            )}
          </form>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold">Registered Campuses</h3>
            {campuses.length === 0 ? (
              <p className="text-xs text-slate-500">Single main campus configured.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {campuses.map((c) => (
                  <div key={c.id} className="py-2.5 text-xs">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {c.name} {c.code && <span className="font-mono text-slate-400">({c.code})</span>}
                    </p>
                    <p className="text-slate-500 mt-0.5">{c.address || 'Address on file'}</p>
                    {c.phone && <p className="text-slate-400 tabular-nums">{c.phone}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
              System Roles
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {roles.map((r) => {
                const count = rolePermRows.filter((rp) => rp.roleId === r.id).length;
                const active = r.id === selectedRoleId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRoleId(r.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-blue-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{r.name}</span>
                      <span className={`text-xs font-mono tabular-nums ${active ? 'text-slate-200' : 'text-slate-400'}`}>
                        {count}
                      </span>
                    </div>
                    <p className={`text-[11px] font-mono mt-0.5 ${active ? 'text-slate-200' : 'text-slate-400'}`}>
                      {r.key}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-semibold">{selectedRole?.name ?? 'Select a role'}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedRole?.description || 'Toggle fine-grained module permissions for this role.'}
                  {' · '}
                  <span className="font-mono tabular-nums">{draftPermIds.length}/{permissions.length} enabled</span>
                </p>
              </div>
              {canManageRoles && selectedRole && (
                <div className="flex items-center gap-2">
                  {hasRoleChanges && (
                    <button
                      type="button"
                      onClick={() => setDraftPermIds(originalPermIds)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!hasRoleChanges || rolesBusy}
                    onClick={handleSaveRolePerms}
                    className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-45"
                  >
                    {rolesBusy ? 'Saving...' : 'Save Permissions'}
                  </button>
                </div>
              )}
            </div>

            {!canManageRoles && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2">
                Read-only view. Only Super Admin (roles.manage) can modify role permissions.
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {permsByModule.map(([mod, list]) => (
                <div key={mod} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{mod}</h4>
                  <div className="space-y-2">
                    {list.map((p) => {
                      const checked = draftPermIds.includes(p.id);
                      const locked = selectedRole?.key === 'super_admin' && p.key === 'roles.manage';
                      return (
                        <label
                          key={p.id}
                          className={`flex items-start gap-2.5 text-xs ${canManageRoles && !locked ? 'cursor-pointer' : 'opacity-80'}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canManageRoles || locked}
                            onChange={() => togglePerm(p.id, p.key)}
                            className="mt-0.5 rounded border-slate-300 dark:border-slate-600"
                          />
                          <div>
                            <p className="font-mono font-medium text-slate-900 dark:text-slate-100">{p.key}</p>
                            {p.description && <p className="text-slate-500 mt-0.5">{p.description}</p>}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search actor, action, or summary..."
                className="flex-1 min-w-[180px] max-w-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <select
                aria-label="Filter by entity type"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">All entities</option>
                {auditEntities.map((et) => (
                  <option key={et} value={et}>{et}</option>
                ))}
              </select>
              <select
                aria-label="Filter by action"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">All actions</option>
                {auditActions.map((ac) => (
                  <option key={ac} value={ac}>{ac}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV ({filteredAudits.length})
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500">
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAudits.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">No audit entries match your filters.</td>
                  </tr>
                ) : (
                  filteredAudits.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 font-medium whitespace-nowrap">{a.actorName ?? 'System'}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                        {a.entityType}{a.entityId != null ? ` #${a.entityId}` : ''}
                      </td>
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap">{a.action}</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">{a.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'schools' && canManageSchools && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-500">Multi-tenant schools managed by this platform account.</p>
            <button
              type="button"
              onClick={() => setSchoolModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add School
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {schoolsList.map((sc) => {
              const isCurrent = (activeSchoolId ?? school.id) === sc.id;
              return (
                <div key={sc.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-slate-500">{sc.code}</span>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{sc.subscriptionPlan}</span>
                    </div>
                    <h4 className="text-base font-semibold mt-1">{sc.name}</h4>
                    <p className="text-xs text-slate-500 mt-1">
                      Currency: <span className="font-mono">{sc.currencyCode}</span>
                      {sc.email ? ` · ${sc.email}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    {isCurrent ? (
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Active Tenant</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => switchSchool(sc.id)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Switch to School
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal open={schoolModalOpen} onClose={() => setSchoolModalOpen(false)} title="Create School Tenant">
        <form onSubmit={handleCreateSchool} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">School Code</label>
              <input required value={newSchool.code} onChange={(e) => setNewSchool({ ...newSchool, code: e.target.value.toUpperCase() })} placeholder="OAK-02" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Currency</label>
              <input required maxLength={3} value={newSchool.currencyCode} onChange={(e) => setNewSchool({ ...newSchool, currencyCode: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">School Name</label>
            <input required value={newSchool.name} onChange={(e) => setNewSchool({ ...newSchool, name: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Plan</label>
              <select value={newSchool.subscriptionPlan} onChange={(e) => setNewSchool({ ...newSchool, subscriptionPlan: e.target.value as 'standard' | 'growth' | 'enterprise' })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="standard">Standard</option>
                <option value="growth">Growth</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input value={newSchool.phone} onChange={(e) => setNewSchool({ ...newSchool, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Official Email</label>
            <input type="email" value={newSchool.email} onChange={(e) => setNewSchool({ ...newSchool, email: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSchoolModalOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Create School</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
