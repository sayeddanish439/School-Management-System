import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Boxes,
  Bus,
  Calendar,
  ClipboardCheck,
  CreditCard,
  FileCheck,
  GraduationCap,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sun,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTheme } from '../contexts/ThemeContext.tsx';
import { ROLE_LABELS, type PermissionKey, type RoleKey } from '../shared/types.ts';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: PermissionKey;
  roles?: RoleKey[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admissions', label: 'Admissions', icon: UserPlus, permission: 'admissions.read' },
  { to: '/students', label: 'Students', icon: Users, permission: 'students.read' },
  { to: '/academics', label: 'Academics', icon: GraduationCap, permission: 'academic.read' },
  { to: '/timetable', label: 'Timetable', icon: Calendar, permission: 'timetable.read' },
  { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, permission: 'attendance.read' },
  { to: '/exams', label: 'Exams & Results', icon: FileCheck, permission: 'exams.read' },
  { to: '/finance', label: 'Fees & Finance', icon: CreditCard, permission: 'finance.read' },
  { to: '/library', label: 'Library', icon: BookOpen, permission: 'library.read' },
  { to: '/transport', label: 'Transport', icon: Bus, permission: 'transport.read' },
  { to: '/hr', label: 'HR & Payroll', icon: ShieldCheck, permission: 'staff.read' },
  { to: '/inventory', label: 'Inventory', icon: Boxes, permission: 'inventory.read' },
  { to: '/communication', label: 'Communication', icon: MessageSquare, permission: 'communication.read' },
  {
    to: '/intelligence',
    label: 'School Intelligence',
    icon: LineChart,
    roles: ['super_admin', 'principal', 'accountant', 'teacher', 'parent', 'student', 'admission_officer', 'librarian', 'hr_manager'],
  },
  { to: '/settings', label: 'Settings & Audit', icon: Settings, permission: 'settings.manage' },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/admissions': 'Admissions Pipeline',
  '/students': 'Students & Guardians',
  '/academics': 'Academic Structure & Promotion',
  '/timetable': 'Timetable Builder',
  '/attendance': 'Attendance & Homework',
  '/exams': 'Exams, Marks & Report Cards',
  '/finance': 'Fees, Invoices & Receipts',
  '/library': 'Library Management',
  '/transport': 'Transport & Routes',
  '/hr': 'HR, Leave & Payroll',
  '/inventory': 'Inventory & Assets',
  '/communication': 'Notices, Messages & Events',
  '/intelligence': 'AI School Intelligence & Analytics',
  '/settings': 'School Settings, Roles & Audit',
};

interface NotifRow {
  id: number;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { profile, isRealSuperAdmin, switchRole, signOut, apiFetch, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<NotifRow[]>([]);

  useEffect(() => {
    if (!profile) return;
    apiFetch<{ items: NotifRow[] }>('/api/notifications')
      .then((res) => setNotifs(res.items))
      .catch(() => {});
  }, [profile, apiFetch]);

  const markRead = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  };

  const unreadCount = notifs.filter((n) => !n.isRead).length;

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!profile) return false;
    if (item.to === '/') return true;
    if (item.to === '/hr' && (profile.activeRole === 'hr_manager' || hasPermission('leave.manage') || hasPermission('staff.read'))) {
      return true;
    }
    if (item.roles && !item.roles.includes(profile.activeRole)) return false;
    if (item.permission && !hasPermission(item.permission)) return false;
    return true;
  });

  const currentTitle = ROUTE_TITLES[location.pathname] ?? 'School Workspace';

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/src/assets/images/school_crest_mark_1798353693828.jpg"
            alt="Oakridge crest"
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-md object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
          />
          {!collapsed && (
            <span className="font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 truncate">
              Oakridge SMS
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label="Toggle sidebar"
          className="hidden lg:inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 dark:border-slate-800 p-3">
        {!collapsed && profile && (
          <div className="mb-2 px-2">
            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {profile.fullName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {ROLE_LABELS[profile.activeRole]}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={signOut}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 transition-[width] duration-200 no-print ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden no-print"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 lg:px-6 backdrop-blur-sm no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">
                {profile?.schoolName ?? 'School'}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isRealSuperAdmin && profile && (
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="hidden md:inline whitespace-nowrap">Role View</span>
                <select
                  aria-label="Switch active role view"
                  value={profile.activeRole}
                  onChange={(e) => switchRole(e.target.value as RoleKey)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                >
                  {profile.roles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="sr-only">{unreadCount} unread notifications</span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg z-50">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
                    <span className="text-sm font-semibold">Inbox</span>
                    <span className="text-xs text-slate-500 tabular-nums">{unreadCount} unread</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifs.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markRead(n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                            n.isRead ? 'opacity-65' : ''
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
