import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express, { type NextFunction, type Response } from 'express';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type PermissionKey,
  type RoleKey,
} from '../src/shared/types.ts';
import { requirePermission, type AuthRequest } from '../src/server/middleware/auth.ts';
import { academicsRouter } from '../src/server/routes/academics.ts';
import { authSettingsRouter } from '../src/server/routes/auth-settings.ts';
import { financeRouter } from '../src/server/routes/finance.ts';
import { intelligenceRouter } from '../src/server/routes/intelligence.ts';
import { learningRouter } from '../src/server/routes/learning.ts';
import { operationsRouter } from '../src/server/routes/operations.ts';
import { peopleRouter } from '../src/server/routes/people.ts';
import { canAccessIntelligenceDomain } from '../src/server/services/analytics-calc.ts';

function injectFakeAuth(role: RoleKey, extraPerms?: PermissionKey[]) {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    const permissions = extraPerms ?? DEFAULT_ROLE_PERMISSIONS[role];
    req.auth = {
      firebaseUid: `test-${role}`,
      isRealSuperAdmin: role === 'super_admin',
      schoolId: 1,
      actorUserId: 99,
      profile: {
        id: 99,
        uid: `test-${role}`,
        email: `${role}@oakridge.test`,
        fullName: `Test ${role}`,
        schoolId: 1,
        schoolName: 'Oakridge Academy',
        currencyCode: 'USD',
        roles: [role],
        activeRole: role,
        permissions,
        studentId: role === 'student' ? 1 : null,
        guardianId: role === 'parent' ? 1 : null,
        staffId: role === 'teacher' ? 2 : null,
        isDemoAccount: false,
      },
    };
    next();
  };
}

function startServer(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert(addr && typeof addr !== 'string');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('Unauthenticated API route protection (401)', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', authSettingsRouter);
    app.use('/api', academicsRouter);
    app.use('/api', peopleRouter);
    app.use('/api', learningRouter);
    app.use('/api', financeRouter);
    app.use('/api', intelligenceRouter);
    app.use('/api', operationsRouter);
    ({ server, baseUrl } = await startServer(app));
  });

  after(async () => {
    await closeServer(server);
  });

  const protectedEndpoints: Array<[string, string]> = [
    ['GET', '/api/students'],
    ['POST', '/api/students'],
    ['PUT', '/api/students/1'],
    ['PATCH', '/api/students/1/status'],
    ['GET', '/api/finance/overview'],
    ['GET', '/api/marks'],
    ['POST', '/api/marks'],
    ['GET', '/api/intelligence/drafts'],
    ['POST', '/api/intelligence/drafts/fee-reminder/bulk'],
    ['PATCH', '/api/intelligence/drafts/1/review'],
    ['GET', '/api/timetable'],
    ['GET', '/api/dashboard'],
    ['GET', '/api/audit-logs'],
    ['POST', '/api/hr/leaves'],
    ['POST', '/api/communication/conversations'],
    ['PUT', '/api/roles/1/permissions'],
  ];

  for (const [method, path] of protectedEndpoints) {
    it(`${method} ${path} returns 401 without bearer token`, async () => {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}, got ${res.status}`);
    });
  }
});

describe('requirePermission RBAC matrix (403 vs 200)', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    const app = express();
    app.use(express.json());

    // Role is read from X-Test-Role header ONLY inside this isolated test server
    app.use((req: AuthRequest, res: Response, next: NextFunction) => {
      const roleHeader = req.headers['x-test-role'];
      if (!roleHeader || typeof roleHeader !== 'string') {
        next();
        return;
      }
      injectFakeAuth(roleHeader as RoleKey)(req, res, next);
    });

    const okHandler = (_req: AuthRequest, res: Response) => {
      res.json({ ok: true });
    };

    app.get('/rbac/finance-manage', requirePermission('finance.manage'), okHandler);
    app.get('/rbac/expenses-manage', requirePermission('expenses.manage'), okHandler);
    app.get('/rbac/students-manage', requirePermission('students.manage'), okHandler);
    app.get('/rbac/exams-manage', requirePermission('exams.manage'), okHandler);
    app.get('/rbac/marks-enter', requirePermission('marks.enter'), okHandler);
    app.get('/rbac/attendance-mark', requirePermission('attendance.mark'), okHandler);
    app.get('/rbac/assignments-manage', requirePermission('assignments.manage'), okHandler);
    app.get('/rbac/results-publish', requirePermission('results.publish'), okHandler);
    app.get('/rbac/payroll-read', requirePermission('payroll.read'), okHandler);
    app.get('/rbac/timetable-manage', requirePermission('timetable.manage'), okHandler);
    app.get('/rbac/finance-or-principal', requirePermission('finance.manage', 'payroll.read'), okHandler);

    ({ server, baseUrl } = await startServer(app));
  });

  after(async () => {
    await closeServer(server);
  });

  const expectStatus = async (path: string, role: RoleKey | null, expected: number) => {
    const headers: Record<string, string> = {};
    if (role) headers['X-Test-Role'] = role;
    const res = await fetch(`${baseUrl}${path}`, { headers });
    assert.equal(res.status, expected, `${role ?? 'anon'} -> ${path}: expected ${expected}, got ${res.status}`);
  };

  it('returns 401 when auth context is missing', async () => {
    await expectStatus('/rbac/students-manage', null, 401);
  });

  it('blocks student and parent from all privileged management endpoints', async () => {
    const deniedPaths = [
      '/rbac/finance-manage',
      '/rbac/students-manage',
      '/rbac/exams-manage',
      '/rbac/marks-enter',
      '/rbac/results-publish',
      '/rbac/payroll-read',
      '/rbac/timetable-manage',
    ];
    for (const role of ['student', 'parent'] as RoleKey[]) {
      for (const path of deniedPaths) {
        await expectStatus(path, role, 403);
      }
    }
  });

  it('allows teacher on classroom actions and blocks finance/admin/publish actions', async () => {
    await expectStatus('/rbac/marks-enter', 'teacher', 200);
    await expectStatus('/rbac/attendance-mark', 'teacher', 200);
    await expectStatus('/rbac/assignments-manage', 'teacher', 200);

    await expectStatus('/rbac/results-publish', 'teacher', 403);
    await expectStatus('/rbac/finance-manage', 'teacher', 403);
    await expectStatus('/rbac/students-manage', 'teacher', 403);
    await expectStatus('/rbac/exams-manage', 'teacher', 403);
    await expectStatus('/rbac/payroll-read', 'teacher', 403);
  });

  it('allows accountant on finance and expenses, blocks academics and marks', async () => {
    await expectStatus('/rbac/finance-manage', 'accountant', 200);
    await expectStatus('/rbac/expenses-manage', 'accountant', 200);
    await expectStatus('/rbac/finance-or-principal', 'accountant', 200);

    await expectStatus('/rbac/marks-enter', 'accountant', 403);
    await expectStatus('/rbac/results-publish', 'accountant', 403);
    await expectStatus('/rbac/students-manage', 'accountant', 403);
    await expectStatus('/rbac/timetable-manage', 'accountant', 403);
  });

  it('allows principal on school operations, publish, and timetable', async () => {
    await expectStatus('/rbac/students-manage', 'principal', 200);
    await expectStatus('/rbac/exams-manage', 'principal', 200);
    await expectStatus('/rbac/results-publish', 'principal', 200);
    await expectStatus('/rbac/timetable-manage', 'principal', 200);
    await expectStatus('/rbac/payroll-read', 'principal', 200);
    await expectStatus('/rbac/finance-or-principal', 'principal', 200);
  });
});

describe('Intelligence domain RBAC boundaries', () => {
  it('blocks student and teacher from fee reminders/drafts', () => {
    assert.equal(canAccessIntelligenceDomain('student', 'fees'), false);
    assert.equal(canAccessIntelligenceDomain('student', 'drafts'), false);
    assert.equal(canAccessIntelligenceDomain('teacher', 'fees'), false);
    assert.equal(canAccessIntelligenceDomain('teacher', 'drafts'), false);
    assert.equal(canAccessIntelligenceDomain('parent', 'drafts'), false);
  });

  it('allows principal, super_admin, and accountant to access fees and drafts', () => {
    for (const role of ['super_admin', 'principal', 'accountant'] as RoleKey[]) {
      assert.equal(canAccessIntelligenceDomain(role, 'fees'), true);
      assert.equal(canAccessIntelligenceDomain(role, 'drafts'), true);
    }
  });

  it('scopes librarian and admission officer to their own domains', () => {
    assert.equal(canAccessIntelligenceDomain('librarian', 'library'), true);
    assert.equal(canAccessIntelligenceDomain('librarian', 'fees'), false);
    assert.equal(canAccessIntelligenceDomain('admission_officer', 'admissions'), true);
    assert.equal(canAccessIntelligenceDomain('admission_officer', 'fees'), false);
  });
});
