import type { NextFunction, Request, Response } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import {
  guardians,
  permissions,
  rolePermissions,
  roles,
  schools,
  staff,
  studentGuardians,
  students,
  teacherAssignments,
  userRoles,
  users,
} from '../../db/schema.ts';
import { ensureSeeded } from '../../db/seed-data.ts';
import {
  ROLE_KEYS,
  type AuthUserProfile,
  type PermissionKey,
  type RoleKey,
} from '../../shared/types.ts';

export interface AuthContext {
  profile: AuthUserProfile;
  firebaseUid: string;
  isRealSuperAdmin: boolean;
  schoolId: number;
  actorUserId: number;
}

export interface AuthRequest extends Request {
  auth?: AuthContext;
}

async function getPermissionsForRoles(roleKeys: RoleKey[]): Promise<PermissionKey[]> {
  if (roleKeys.length === 0) return [];
  const rows = await db
    .select({ permKey: permissions.key })
    .from(rolePermissions)
    .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(inArray(roles.key, roleKeys));
  return Array.from(new Set(rows.map((r) => r.permKey as PermissionKey)));
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    await ensureSeeded();

    const email = decoded.email ?? `${decoded.uid}@unknown.local`;
    const fullName = decoded.name ?? email.split('@')[0] ?? 'School User';

    const [defaultSchool] = await db.select().from(schools).where(eq(schools.code, 'OAK-01')).limit(1);
    if (!defaultSchool) {
      res.status(500).json({ error: 'School tenant configuration missing.' });
      return;
    }

    // Look up existing user by Firebase UID
    let [dbUser] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);

    if (!dbUser) {
      // Atomic upsert avoiding concurrent sign-in race conditions
      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          schoolId: defaultSchool.id,
          email,
          fullName,
          isActive: true,
          isDemoAccount: false,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, lastLoginAt: new Date() },
        })
        .returning();
      dbUser = inserted[0];
    } else {
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, dbUser.id));
    }

    if (!dbUser.isActive) {
      res.status(403).json({ error: 'Account is disabled. Contact school administration.' });
      return;
    }

    // Check assigned roles
    let assignedRoleRows = await db
      .select({ roleKey: roles.key })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, dbUser.id), eq(userRoles.schoolId, dbUser.schoolId)));

    // Bootstrap first non-demo user as super_admin so fresh installs can manage the school immediately
    if (assignedRoleRows.length === 0) {
      const existingAdmins = await db
        .select({ id: userRoles.id })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(roles.key, 'super_admin'))
        .limit(1);

      const grantKey: RoleKey = existingAdmins.length === 0 ? 'super_admin' : 'student';
      const [roleRow] = await db.select().from(roles).where(eq(roles.key, grantKey)).limit(1);
      if (roleRow) {
        await db
          .insert(userRoles)
          .values({ userId: dbUser.id, roleId: roleRow.id, schoolId: dbUser.schoolId })
          .onConflictDoNothing();
        assignedRoleRows = [{ roleKey: grantKey }];
      }
    }

    const dbRoleKeys = assignedRoleRows
      .map((r) => r.roleKey as RoleKey)
      .filter((k): k is RoleKey => (ROLE_KEYS as readonly string[]).includes(k));

    const isRealSuperAdmin = dbRoleKeys.includes('super_admin');
    const allowDemoSwitch = process.env['ALLOW_DEMO_ACCOUNTS'] !== 'false';

    // Determine effective active role
    const requestedRole = String(req.headers['x-active-role'] ?? '').trim() as RoleKey;
    let activeRole: RoleKey = dbRoleKeys[0] ?? 'student';
    if (requestedRole && (ROLE_KEYS as readonly string[]).includes(requestedRole)) {
      if (dbRoleKeys.includes(requestedRole) || (isRealSuperAdmin && allowDemoSwitch)) {
        activeRole = requestedRole;
      } else {
        res.status(403).json({ error: 'Forbidden: Requested role is not assigned to this account.' });
        return;
      }
    }

    // Super admin in a different school can optionally inspect another school via X-School-Id
    let schoolId = dbUser.schoolId;
    const reqSchoolIdHeader = req.headers['x-school-id'];
    if (isRealSuperAdmin && activeRole === 'super_admin' && reqSchoolIdHeader) {
      const parsed = Number(reqSchoolIdHeader);
      if (Number.isInteger(parsed) && parsed > 0) {
        schoolId = parsed;
      }
    }

    const [activeSchool] = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
    if (!activeSchool) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    // Resolve effective permissions strictly for the activeRole
    const effectivePerms = await getPermissionsForRoles([activeRole]);

    // Resolve record ownership bindings (studentId / guardianId / staffId)
    let studentId: number | null = null;
    let guardianId: number | null = null;
    let staffId: number | null = null;

    if (activeRole === 'student') {
      const [own] = await db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.schoolId, schoolId), eq(students.userId, dbUser.id)))
        .limit(1);
      if (own) {
        studentId = own.id;
      } else if (isRealSuperAdmin && allowDemoSwitch) {
        const [demo] = await db
          .select({ id: students.id })
          .from(students)
          .where(and(eq(students.schoolId, schoolId), eq(students.admissionNo, 'OAK-2025-001')))
          .limit(1);
        studentId = demo?.id ?? null;
      }
    }

    if (activeRole === 'parent') {
      const [own] = await db
        .select({ id: guardians.id })
        .from(guardians)
        .where(and(eq(guardians.schoolId, schoolId), eq(guardians.userId, dbUser.id)))
        .limit(1);
      if (own) {
        guardianId = own.id;
      } else if (isRealSuperAdmin && allowDemoSwitch) {
        const [demo] = await db
          .select({ id: guardians.id })
          .from(guardians)
          .where(and(eq(guardians.schoolId, schoolId), eq(guardians.email, 'kwame.osei@parent.oakridge.edu.local')))
          .limit(1);
        guardianId = demo?.id ?? null;
      }
    }

    if (activeRole === 'teacher') {
      const [own] = await db
        .select({ id: staff.id })
        .from(staff)
        .where(and(eq(staff.schoolId, schoolId), eq(staff.userId, dbUser.id)))
        .limit(1);
      if (own) {
        staffId = own.id;
      } else if (isRealSuperAdmin && allowDemoSwitch) {
        const [demo] = await db
          .select({ id: staff.id })
          .from(staff)
          .where(and(eq(staff.schoolId, schoolId), eq(staff.employeeCode, 'EMP-1002')))
          .limit(1);
        staffId = demo?.id ?? null;
      }
    }

    req.auth = {
      firebaseUid: decoded.uid,
      isRealSuperAdmin,
      schoolId,
      actorUserId: dbUser.id,
      profile: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        schoolId,
        schoolName: activeSchool.name,
        currencyCode: activeSchool.currencyCode,
        roles: isRealSuperAdmin && allowDemoSwitch ? [...ROLE_KEYS] : dbRoleKeys,
        activeRole,
        permissions: effectivePerms,
        studentId,
        guardianId,
        staffId,
        isDemoAccount: isRealSuperAdmin && activeRole !== 'super_admin' && allowDemoSwitch,
      },
    };

    next();
  } catch (error) {
    console.error('Authentication check failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired authentication token.' });
  }
};

export function requirePermission(...required: PermissionKey[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const granted = new Set(req.auth.profile.permissions);
    const ok = required.some((p) => granted.has(p));
    if (!ok) {
      res.status(403).json({
        error: `Forbidden: Missing required permission (${required.join(' or ')}).`,
      });
      return;
    }
    next();
  };
}

export async function getAllowedSectionIds(auth: AuthContext): Promise<number[] | null> {
  if (auth.profile.activeRole !== 'teacher') return null;
  if (!auth.profile.staffId) return [];
  const rows = await db
    .select({ sectionId: teacherAssignments.sectionId })
    .from(teacherAssignments)
    .where(
      and(
        eq(teacherAssignments.schoolId, auth.schoolId),
        eq(teacherAssignments.staffId, auth.profile.staffId),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.sectionId)));
}

export async function getAllowedStudentIds(auth: AuthContext): Promise<number[] | null> {
  const role = auth.profile.activeRole;
  if (role === 'student') {
    return auth.profile.studentId ? [auth.profile.studentId] : [];
  }
  if (role === 'parent') {
    if (!auth.profile.guardianId) return [];
    const rows = await db
      .select({ studentId: studentGuardians.studentId })
      .from(studentGuardians)
      .where(eq(studentGuardians.guardianId, auth.profile.guardianId));
    return rows.map((r) => r.studentId);
  }
  return null;
}

export function isDbUniqueError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}
