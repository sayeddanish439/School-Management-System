export const ROLE_KEYS = [
  'super_admin',
  'principal',
  'teacher',
  'student',
  'parent',
  'accountant',
  'admission_officer',
  'librarian',
  'transport_manager',
  'hr_manager',
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  super_admin: 'Super Admin',
  principal: 'Principal / Admin',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent / Guardian',
  accountant: 'Accountant',
  admission_officer: 'Admission Officer',
  librarian: 'Librarian',
  transport_manager: 'Transport Manager',
  hr_manager: 'HR / Staff Manager',
};

export const PERMISSIONS = [
  'school.manage',
  'settings.manage',
  'roles.manage',
  'audit.read',
  'academic.read',
  'academic.manage',
  'admissions.read',
  'admissions.manage',
  'students.read',
  'students.manage',
  'students.promote',
  'staff.read',
  'staff.manage',
  'timetable.read',
  'timetable.manage',
  'attendance.read',
  'attendance.mark',
  'leave.manage',
  'assignments.read',
  'assignments.manage',
  'assignments.submit',
  'exams.read',
  'exams.manage',
  'marks.enter',
  'results.publish',
  'results.correct',
  'finance.read',
  'finance.manage',
  'expenses.manage',
  'library.read',
  'library.manage',
  'transport.read',
  'transport.manage',
  'payroll.read',
  'payroll.manage',
  'inventory.read',
  'inventory.manage',
  'communication.read',
  'communication.manage',
  'events.read',
  'events.manage',
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, PermissionKey[]> = {
  super_admin: [...PERMISSIONS],
  principal: [
    'settings.manage',
    'audit.read',
    'academic.read',
    'academic.manage',
    'admissions.read',
    'admissions.manage',
    'students.read',
    'students.manage',
    'students.promote',
    'staff.read',
    'staff.manage',
    'timetable.read',
    'timetable.manage',
    'attendance.read',
    'attendance.mark',
    'leave.manage',
    'assignments.read',
    'exams.read',
    'exams.manage',
    'results.publish',
    'results.correct',
    'finance.read',
    'expenses.manage',
    'library.read',
    'transport.read',
    'payroll.read',
    'inventory.read',
    'inventory.manage',
    'communication.read',
    'communication.manage',
    'events.read',
    'events.manage',
  ],
  teacher: [
    'academic.read',
    'students.read',
    'timetable.read',
    'attendance.read',
    'attendance.mark',
    'assignments.read',
    'assignments.manage',
    'exams.read',
    'marks.enter',
    'library.read',
    'communication.read',
    'events.read',
  ],
  student: [
    'academic.read',
    'timetable.read',
    'attendance.read',
    'assignments.read',
    'assignments.submit',
    'exams.read',
    'library.read',
    'transport.read',
    'communication.read',
    'events.read',
  ],
  parent: [
    'academic.read',
    'timetable.read',
    'attendance.read',
    'assignments.read',
    'exams.read',
    'finance.read',
    'transport.read',
    'communication.read',
    'events.read',
  ],
  accountant: [
    'students.read',
    'finance.read',
    'finance.manage',
    'expenses.manage',
    'transport.read',
    'communication.read',
    'events.read',
  ],
  admission_officer: [
    'academic.read',
    'admissions.read',
    'admissions.manage',
    'students.read',
    'students.manage',
    'communication.read',
    'events.read',
  ],
  librarian: [
    'students.read',
    'staff.read',
    'library.read',
    'library.manage',
    'communication.read',
    'events.read',
  ],
  transport_manager: [
    'students.read',
    'transport.read',
    'transport.manage',
    'communication.read',
    'events.read',
  ],
  hr_manager: [
    'staff.read',
    'staff.manage',
    'leave.manage',
    'payroll.read',
    'payroll.manage',
    'inventory.read',
    'communication.read',
    'events.read',
  ],
};

export interface AuthUserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  schoolId: number;
  schoolName: string;
  currencyCode: string;
  roles: RoleKey[];
  activeRole: RoleKey;
  permissions: PermissionKey[];
  studentId?: number | null;
  guardianId?: number | null;
  staffId?: number | null;
  isDemoAccount?: boolean;
}

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function formatMoney(cents: number | null | undefined, currencyCode = 'USD'): string {
  const value = (cents ?? 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currencyCode} ${value.toFixed(2)}`;
  }
}

export function computeLetterGrade(
  percentage: number,
  bands: Array<{ label: string; minPercent: number; maxPercent: number; gpaPoints: number; isPass: boolean }>,
): { label: string; gpaPoints: number; isPass: boolean } {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  for (const band of sorted) {
    if (percentage >= band.minPercent && percentage <= band.maxPercent) {
      return { label: band.label, gpaPoints: band.gpaPoints, isPass: band.isPass };
    }
  }
  if (sorted.length > 0) {
    const lowest = sorted[sorted.length - 1];
    return { label: lowest.label, gpaPoints: lowest.gpaPoints, isPass: lowest.isPass };
  }
  if (percentage >= 90) return { label: 'A', gpaPoints: 4.0, isPass: true };
  if (percentage >= 80) return { label: 'B', gpaPoints: 3.0, isPass: true };
  if (percentage >= 70) return { label: 'C', gpaPoints: 2.0, isPass: true };
  if (percentage >= 60) return { label: 'D', gpaPoints: 1.0, isPass: true };
  return { label: 'F', gpaPoints: 0.0, isPass: false };
}

export function csvCell(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
