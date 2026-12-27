import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLetterGrade,
  csvCell,
  DEFAULT_ROLE_PERMISSIONS,
  formatMoney,
} from '../src/shared/types.ts';
import {
  generateOpaqueToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../src/server/services/auth-crypto.ts';

test('money formatting uses integer minor units accurately', () => {
  assert.equal(formatMoney(120000, 'USD'), '$1,200.00');
  assert.equal(formatMoney(0, 'USD'), '$0.00');
  assert.equal(formatMoney(550, 'USD'), '$5.50');
  // Partial payment balance check (no floating-point drift)
  const totalCents = 200000;
  const part1 = 120000;
  const part2 = 33333;
  assert.equal(totalCents - part1 - part2, 46667);
});

test('grading scale resolves letter grade, GPA, and pass outcome', () => {
  const bands = [
    { label: 'A+', minPercent: 93, maxPercent: 100, gpaPoints: 4.0, isPass: true },
    { label: 'A', minPercent: 85, maxPercent: 92, gpaPoints: 3.7, isPass: true },
    { label: 'B', minPercent: 70, maxPercent: 84, gpaPoints: 3.0, isPass: true },
    { label: 'F', minPercent: 0, maxPercent: 39, gpaPoints: 0.0, isPass: false },
  ];
  assert.deepEqual(computeLetterGrade(88, bands), { label: 'A', gpaPoints: 3.7, isPass: true });
  assert.deepEqual(computeLetterGrade(32, bands), { label: 'F', gpaPoints: 0.0, isPass: false });
});

test('scrypt password hashing and verification rejects invalid passwords', () => {
  const hash = hashPassword('Str0ng!SchoolPass');
  assert.notEqual(hash, 'Str0ng!SchoolPass');
  assert.equal(verifyPassword('Str0ng!SchoolPass', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);
});

test('opaque session tokens produce deterministic SHA-256 hashes', () => {
  const token = generateOpaqueToken(24);
  assert.equal(token.length, 48);
  assert.equal(hashSessionToken(token), hashSessionToken(token));
  assert.notEqual(hashSessionToken(token), token);
});

test('RBAC matrix isolates privileged permissions from student and parent roles', () => {
  assert.equal(DEFAULT_ROLE_PERMISSIONS.student.includes('finance.manage'), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.student.includes('payroll.read'), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.parent.includes('marks.enter'), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.teacher.includes('results.publish'), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.accountant.includes('finance.manage'), true);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.super_admin.includes('school.manage'), true);
});

test('CSV export cell escaping handles commas and quotes safely', () => {
  assert.equal(csvCell('Osei, Amara'), '"Osei, Amara"');
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell('OAK-2025-001'), 'OAK-2025-001');
});
