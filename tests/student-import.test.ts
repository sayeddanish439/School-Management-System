import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStudentImportRows } from '../src/server/services/student-import.ts';

test('validateStudentImportRows accepts valid rows and normalizes gender', () => {
  const result = validateStudentImportRows(
    [
      {
        admissionNo: 'OAK-2026-301',
        firstName: 'Amina',
        lastName: 'Khan',
        dateOfBirth: '2012-05-14',
        gender: 'f',
        email: 'amina@student.local',
        guardianName: 'Tariq Khan',
        guardianPhone: '+1-555-0101',
      },
    ],
    new Set(),
  );
  assert.equal(result.validCount, 1);
  assert.equal(result.errorCount, 0);
  assert.equal(result.preview[0].gender, 'Female');
  assert.equal(result.preview[0].valid, true);
});

test('validateStudentImportRows flags DB duplicates, batch duplicates, bad dates, and partial guardian fields', () => {
  const result = validateStudentImportRows(
    [
      {
        admissionNo: 'OAK-2025-001',
        firstName: 'Dup',
        lastName: 'Existing',
        dateOfBirth: '2012-02-30',
        gender: 'unknown',
        email: 'not-an-email',
        guardianName: 'Only Name',
        guardianPhone: '',
      },
      {
        admissionNo: 'OAK-2026-400',
        firstName: 'First',
        lastName: 'Row',
        dateOfBirth: '2013-01-10',
        gender: 'Male',
      },
      {
        admissionNo: 'oak-2026-400',
        firstName: 'Second',
        lastName: 'Dup',
        dateOfBirth: '2013-01-11',
        gender: 'Male',
      },
    ],
    new Set(['OAK-2025-001']),
  );

  assert.equal(result.validCount, 1);
  assert.equal(result.errorCount, 2);

  const row1Errors = result.preview[0].errors.join(' ');
  assert.match(row1Errors, /already exists/i);
  assert.match(row1Errors, /Invalid date/i);
  assert.match(row1Errors, /Invalid gender/i);
  assert.match(row1Errors, /Invalid email/i);
  assert.match(row1Errors, /guardian/i);

  assert.equal(result.preview[1].valid, true);
  assert.equal(result.preview[2].valid, false);
  assert.match(result.preview[2].errors.join(' '), /Duplicate admission number in file/i);
});
