export interface RawImportStudentRow {
  admissionNo?: string;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
  email?: string;
  guardianName?: string;
  guardianPhone?: string;
}

export interface ValidatedImportRow {
  row: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: 'Male' | 'Female' | 'Other';
  email: string;
  guardianName: string;
  guardianPhone: string;
  valid: boolean;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d || y < 1990 || y > new Date().getFullYear()) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeGender(raw: string): { value: 'Male' | 'Female' | 'Other'; valid: boolean } {
  const g = raw.trim().toLowerCase();
  if (!g) return { value: 'Other', valid: true };
  if (g === 'male' || g === 'm') return { value: 'Male', valid: true };
  if (g === 'female' || g === 'f') return { value: 'Female', valid: true };
  if (g === 'other' || g === 'o') return { value: 'Other', valid: true };
  return { value: 'Other', valid: false };
}

export function validateStudentImportRows(
  rawRows: RawImportStudentRow[],
  existingAdmissionNos: Set<string>,
): { validCount: number; errorCount: number; preview: ValidatedImportRow[] } {
  const seenInBatch = new Map<string, number>();
  const preview: ValidatedImportRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowNo = i + 1;
    const admissionNo = (r.admissionNo ?? '').trim();
    const firstName = (r.firstName ?? '').trim();
    const lastName = (r.lastName ?? '').trim();
    const dateOfBirth = (r.dateOfBirth ?? '').trim();
    const email = (r.email ?? '').trim();
    const guardianName = (r.guardianName ?? '').trim();
    const guardianPhone = (r.guardianPhone ?? '').trim();
    const genderCheck = normalizeGender(r.gender ?? '');
    const errors: string[] = [];

    if (!admissionNo) {
      errors.push('Admission number is required.');
    } else if (admissionNo.length < 3 || admissionNo.length > 40) {
      errors.push('Admission number must be 3–40 characters.');
    } else {
      const key = admissionNo.toUpperCase();
      if (existingAdmissionNos.has(key)) {
        errors.push(`Admission number "${admissionNo}" already exists in this school.`);
      } else if (seenInBatch.has(key)) {
        errors.push(`Duplicate admission number in file (first seen on row ${seenInBatch.get(key)}).`);
      } else {
        seenInBatch.set(key, rowNo);
      }
    }

    if (!firstName) errors.push('First name is required.');
    if (!lastName) errors.push('Last name is required.');

    if (!dateOfBirth) {
      errors.push('Date of birth is required (YYYY-MM-DD).');
    } else if (!isValidCalendarDate(dateOfBirth)) {
      errors.push(`Invalid date of birth "${dateOfBirth}" (expected valid YYYY-MM-DD).`);
    }

    if (!genderCheck.valid) {
      errors.push(`Invalid gender "${(r.gender ?? '').trim()}" (use Male, Female, or Other).`);
    }

    if (email && !EMAIL_RE.test(email)) {
      errors.push(`Invalid email address "${email}".`);
    }

    if ((guardianName && !guardianPhone) || (!guardianName && guardianPhone)) {
      errors.push('Provide both guardian name and phone, or leave both blank.');
    }

    preview.push({
      row: rowNo,
      admissionNo,
      firstName,
      lastName,
      dateOfBirth,
      gender: genderCheck.value,
      email,
      guardianName,
      guardianPhone,
      valid: errors.length === 0,
      errors,
    });
  }

  const validCount = preview.filter((p) => p.valid).length;
  return {
    validCount,
    errorCount: preview.length - validCount,
    preview,
  };
}
