import { formatMoney, type RoleKey } from '../../shared/types.ts';

// ============================================================================
// INTELLIGENCE DOMAIN TYPES & ROLE ACCESS POLICY
// ============================================================================

export type IntelligenceDomain =
  | 'fees'
  | 'academics'
  | 'attendance'
  | 'operations'
  | 'library'
  | 'admissions'
  | 'drafts';

export type AssistantLanguage = 'en' | 'ur';

export interface AnalyticsFilters {
  academicYearId?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  classId?: number | null;
  sectionId?: number | null;
}

export interface DataCoverage {
  generatedAt: string;
  dateRange: { startDate: string | null; endDate: string | null };
  recordCount: number;
  notes: string[];
}

export interface FeeInvoiceRow {
  id: number;
  invoiceNo: string;
  studentId: number;
  admissionNo: string;
  studentName: string;
  classId: number;
  className: string;
  sectionId: number;
  sectionName: string;
  academicYearId: number;
  termId: number | null;
  termName: string | null;
  issueDate: string;
  dueDate: string;
  periodKey: string;
  subtotalCents: number;
  discountCents: number;
  lateFeeCents: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  refundedCents: number;
  status: string;
}

export interface FeeBucketSummary {
  key: string;
  label: string;
  classId?: number;
  sectionId?: number;
  invoiceCount: number;
  invoicedCents: number;
  collectedCents: number;
  outstandingCents: number;
  overdueCents: number;
  discountedCents: number;
  refundedCents: number;
  collectionRatePercent: number | null;
}

export interface FeeForecast {
  available: boolean;
  reason: string | null;
  periodsAnalyzed: number;
  forecastPeriodLabel: string | null;
  forecastCents: number | null;
  lowCents: number | null;
  highCents: number | null;
  assumptions: string[];
  uncertainty: string | null;
}

export interface RawMarkRow {
  studentId: number;
  admissionNo: string;
  studentName: string;
  classId: number;
  className: string;
  sectionId: number;
  sectionName: string;
  academicYearId: number;
  academicYearName: string;
  examId: number;
  examName: string;
  examDate: string;
  subjectId: number;
  subjectName: string;
  obtained: number;
  possible: number;
  isAbsent: boolean;
  passPercent: number;
}

export interface RawAttendanceRow {
  studentId: number;
  admissionNo: string;
  studentName: string;
  sectionId: number;
  sectionLabel: string;
  classId: number;
  className: string;
  date: string;
  status: string;
}

export interface ActiveSectionRef {
  sectionId: number;
  classId: number;
  className: string;
  sectionName: string;
  sectionLabel: string;
}

// Role-based allowlist enforced BEFORE retrieving any DB records
export const ROLE_ALLOWED_DOMAINS: Record<RoleKey, IntelligenceDomain[]> = {
  super_admin: ['fees', 'academics', 'attendance', 'operations', 'library', 'admissions', 'drafts'],
  principal: ['fees', 'academics', 'attendance', 'operations', 'library', 'admissions', 'drafts'],
  accountant: ['fees', 'operations', 'drafts'],
  teacher: ['academics', 'attendance'],
  parent: ['academics', 'attendance', 'fees'],
  student: ['academics', 'attendance'],
  admission_officer: ['admissions'],
  librarian: ['library'],
  transport_manager: [],
  hr_manager: ['attendance'],
};

export function canAccessIntelligenceDomain(role: RoleKey, domain: IntelligenceDomain): boolean {
  return ROLE_ALLOWED_DOMAINS[role]?.includes(domain) ?? false;
}

// ============================================================================
// SAFE MATH & FEE AGGREGATIONS
// ============================================================================

export function safePercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function computeFeeBucket(key: string, label: string, rows: FeeInvoiceRow[]): FeeBucketSummary {
  let invoicedCents = 0;
  let collectedCents = 0;
  let outstandingCents = 0;
  let overdueCents = 0;
  let discountedCents = 0;
  let refundedCents = 0;

  for (const r of rows) {
    if (r.status === 'cancelled') continue;
    invoicedCents += r.totalCents;
    collectedCents += r.paidCents;
    outstandingCents += Math.max(0, r.balanceCents);
    if (r.status === 'overdue' && r.balanceCents > 0) {
      overdueCents += r.balanceCents;
    }
    discountedCents += r.discountCents;
    refundedCents += r.refundedCents;
  }

  const netCollected = Math.max(0, collectedCents - refundedCents);
  return {
    key,
    label,
    invoiceCount: rows.filter((r) => r.status !== 'cancelled').length,
    invoicedCents,
    collectedCents,
    outstandingCents,
    overdueCents,
    discountedCents,
    refundedCents,
    collectionRatePercent: safePercent(netCollected, invoicedCents),
  };
}

export function computeFeeSummary(rows: FeeInvoiceRow[]) {
  const active = rows.filter((r) => r.status !== 'cancelled');
  const totals = computeFeeBucket('total', 'Total', active);

  const classMap = new Map<number, { label: string; rows: FeeInvoiceRow[] }>();
  const sectionMap = new Map<number, { classId: number; sectionId: number; label: string; rows: FeeInvoiceRow[] }>();
  const monthMap = new Map<string, FeeInvoiceRow[]>();
  const termMap = new Map<string, FeeInvoiceRow[]>();
  const yearMap = new Map<string, FeeInvoiceRow[]>();

  for (const r of active) {
    const c = classMap.get(r.classId) ?? { label: r.className, rows: [] };
    c.rows.push(r);
    classMap.set(r.classId, c);

    const sLabel = `${r.className} - ${r.sectionName}`;
    const s = sectionMap.get(r.sectionId) ?? {
      classId: r.classId,
      sectionId: r.sectionId,
      label: sLabel,
      rows: [],
    };
    s.rows.push(r);
    sectionMap.set(r.sectionId, s);

    const monthKey = r.issueDate.slice(0, 7) || 'unknown';
    const mArr = monthMap.get(monthKey) ?? [];
    mArr.push(r);
    monthMap.set(monthKey, mArr);

    const termKey = r.termName ?? 'Unassigned Term';
    const tArr = termMap.get(termKey) ?? [];
    tArr.push(r);
    termMap.set(termKey, tArr);

    const yearKey = String(r.academicYearId);
    const yArr = yearMap.get(yearKey) ?? [];
    yArr.push(r);
    yearMap.set(yearKey, yArr);
  }

  const byClass = Array.from(classMap.entries()).map(([classId, entry]) => ({
    ...computeFeeBucket(String(classId), entry.label, entry.rows),
    classId,
  }));

  const bySection = Array.from(sectionMap.values()).map((entry) => ({
    ...computeFeeBucket(`${entry.classId}-${entry.sectionId}`, entry.label, entry.rows),
    classId: entry.classId,
    sectionId: entry.sectionId,
  }));

  const byMonth = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, mRows]) => computeFeeBucket(month, month, mRows));

  const byTerm = Array.from(termMap.entries()).map(([termName, tRows]) =>
    computeFeeBucket(termName, termName, tRows),
  );

  const byYear = Array.from(yearMap.entries()).map(([yearKey, yRows]) =>
    computeFeeBucket(yearKey, yearKey, yRows),
  );

  const rankedByCollected = [...byClass].sort((a, b) => b.collectedCents - a.collectedCents);
  const highestCollectedClass = rankedByCollected[0] ?? null;
  const lowestCollectedClass = rankedByCollected.length > 0 ? rankedByCollected[rankedByCollected.length - 1] : null;

  const ratedClasses = byClass.filter((c) => c.collectionRatePercent !== null);
  const rankedByRate = [...ratedClasses].sort(
    (a, b) => (b.collectionRatePercent ?? 0) - (a.collectionRatePercent ?? 0),
  );
  const highestRateClass = rankedByRate[0] ?? null;
  const lowestRateClass = rankedByRate.length > 0 ? rankedByRate[rankedByRate.length - 1] : null;

  const overdueInvoices = active
    .filter((r) => r.status === 'overdue' && r.balanceCents > 0)
    .sort((a, b) => b.balanceCents - a.balanceCents);

  return {
    totals,
    byClass,
    bySection,
    byMonth,
    byTerm,
    byYear,
    rankings: {
      highestCollectedClass,
      lowestCollectedClass,
      highestRateClass,
      lowestRateClass,
    },
    overdueInvoices,
    insufficientData: active.length === 0,
  };
}

export function computeCollectionForecast(
  monthlyPoints: Array<{ period: string; collectedCents: number }>,
): FeeForecast {
  const valid = monthlyPoints
    .filter((p) => p.period !== 'unknown' && Number.isFinite(p.collectedCents))
    .sort((a, b) => a.period.localeCompare(b.period));

  if (valid.length < 2) {
    return {
      available: false,
      reason:
        valid.length === 0
          ? 'No historical payment periods are recorded yet.'
          : 'Only 1 collection period exists. At least 2 monthly periods are required before generating a forecast.',
      periodsAnalyzed: valid.length,
      forecastPeriodLabel: null,
      forecastCents: null,
      lowCents: null,
      highCents: null,
      assumptions: [
        'Linear trend forecasts require at least 2 distinct monthly collection periods to avoid misleading projections.',
      ],
      uncertainty: null,
    };
  }

  // Ordinary least squares linear trend on monthly collected totals
  const n = valid.length;
  const xs = valid.map((_, idx) => idx);
  const ys = valid.map((p) => p.collectedCents);
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i++) {
    numerator += (xs[i] - meanX) * (ys[i] - meanY);
    denominator += (xs[i] - meanX) ** 2;
  }
  const slope = denominator > 0 ? numerator / denominator : 0;
  const intercept = meanY - slope * meanX;
  const rawForecast = Math.max(0, Math.round(intercept + slope * n));

  const residuals = xs.map((x, i) => ys[i] - (intercept + slope * x));
  const variance = residuals.reduce((acc, r) => acc + r * r, 0) / Math.max(1, n - 1);
  const stdDev = Math.sqrt(variance);
  const margin = Math.max(Math.round(stdDev * 1.25), Math.round(rawForecast * 0.15));

  const lastPeriod = valid[valid.length - 1].period;
  const [yy, mm] = lastPeriod.split('-').map(Number);
  const nextYear = mm === 12 ? yy + 1 : yy;
  const nextMonth = mm === 12 ? 1 : mm + 1;
  const forecastPeriodLabel =
    Number.isFinite(nextYear) && Number.isFinite(nextMonth)
      ? `${nextYear}-${String(nextMonth).padStart(2, '0')}`
      : 'Next Period';

  return {
    available: true,
    reason: null,
    periodsAnalyzed: n,
    forecastPeriodLabel,
    forecastCents: rawForecast,
    lowCents: Math.max(0, rawForecast - margin),
    highCents: rawForecast + margin,
    assumptions: [
      `Based on ${n} recorded monthly collection period(s) using linear trend regression.`,
      'Assumes current enrollment size, fee schedule, and payment timing remain comparable.',
      'Does not incorporate unannounced withdrawals, fee waivers, or seasonal holidays.',
    ],
    uncertainty:
      n < 4
        ? `High uncertainty (small sample of ${n} periods): range spans +/- ${formatMoney(margin)} around the estimate.`
        : `Moderate uncertainty: range spans +/- ${formatMoney(margin)} based on historical variance.`,
  };
}

// ============================================================================
// ACADEMIC AGGREGATIONS
// ============================================================================

export function computeAcademicSummary(rows: RawMarkRow[], supportThresholdPercent = 65) {
  const validRows = rows.filter((r) => r.possible > 0);
  if (validRows.length === 0) {
    return {
      overallAveragePercent: null,
      overallPassRatePercent: null,
      classAverages: [],
      subjectAverages: [],
      sectionComparison: [],
      yearComparison: [],
      decliningTrends: [],
      studentsNeedingSupport: [],
      revisionRecommendations: [],
      insufficientData: true,
    };
  }

  let totalPct = 0;
  let totalPass = 0;

  const classMap = new Map<string, { label: string; pcts: number[]; passes: number; count: number }>();
  const subjectMap = new Map<string, { label: string; pcts: number[]; passes: number; count: number; absentCount: number }>();
  const sectionMap = new Map<string, { label: string; pcts: number[]; passes: number; count: number }>();
  const yearMap = new Map<string, { label: string; pcts: number[]; passes: number; count: number }>();
  const studentExamMap = new Map<
    string,
    { studentId: number; admissionNo: string; studentName: string; sectionLabel: string; examId: number; examName: string; examDate: string; pcts: number[]; subjects: Array<{ subject: string; pct: number; isAbsent: boolean }> }
  >();

  for (const r of validRows) {
    const pct = r.isAbsent ? 0 : Math.round((r.obtained / r.possible) * 10000) / 100;
    const isPass = !r.isAbsent && pct >= r.passPercent;
    totalPct += pct;
    if (isPass) totalPass += 1;

    const cKey = String(r.classId);
    const c = classMap.get(cKey) ?? { label: r.className, pcts: [], passes: 0, count: 0 };
    c.pcts.push(pct);
    c.passes += isPass ? 1 : 0;
    c.count += 1;
    classMap.set(cKey, c);

    const subjKey = String(r.subjectId);
    const subj = subjectMap.get(subjKey) ?? { label: r.subjectName, pcts: [], passes: 0, count: 0, absentCount: 0 };
    subj.pcts.push(pct);
    subj.passes += isPass ? 1 : 0;
    subj.count += 1;
    if (r.isAbsent) subj.absentCount += 1;
    subjectMap.set(subjKey, subj);

    const secKey = String(r.sectionId);
    const sec = sectionMap.get(secKey) ?? { label: `${r.className} - ${r.sectionName}`, pcts: [], passes: 0, count: 0 };
    sec.pcts.push(pct);
    sec.passes += isPass ? 1 : 0;
    sec.count += 1;
    sectionMap.set(secKey, sec);

    const yKey = String(r.academicYearId);
    const yr = yearMap.get(yKey) ?? { label: r.academicYearName, pcts: [], passes: 0, count: 0 };
    yr.pcts.push(pct);
    yr.passes += isPass ? 1 : 0;
    yr.count += 1;
    yearMap.set(yKey, yr);

    const seKey = `${r.studentId}-${r.examId}`;
    const se = studentExamMap.get(seKey) ?? {
      studentId: r.studentId,
      admissionNo: r.admissionNo,
      studentName: r.studentName,
      sectionLabel: `${r.className} - ${r.sectionName}`,
      examId: r.examId,
      examName: r.examName,
      examDate: r.examDate,
      pcts: [],
      subjects: [],
    };
    se.pcts.push(pct);
    se.subjects.push({ subject: r.subjectName, pct, isAbsent: r.isAbsent });
    studentExamMap.set(seKey, se);
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null;

  const classAverages = Array.from(classMap.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    averagePercent: avg(v.pcts),
    passRatePercent: safePercent(v.passes, v.count),
    entries: v.count,
  }));

  const subjectAverages = Array.from(subjectMap.entries())
    .map(([key, v]) => ({
      key,
      label: v.label,
      averagePercent: avg(v.pcts),
      passRatePercent: safePercent(v.passes, v.count),
      entries: v.count,
      absentCount: v.absentCount,
    }))
    .sort((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0));

  const sectionComparison = Array.from(sectionMap.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    averagePercent: avg(v.pcts),
    passRatePercent: safePercent(v.passes, v.count),
    entries: v.count,
  }));

  const yearComparison = Array.from(yearMap.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    averagePercent: avg(v.pcts),
    passRatePercent: safePercent(v.passes, v.count),
    entries: v.count,
  }));

  // Group exams per student to find declining trends across exams
  const studentTimeline = new Map<
    number,
    { studentId: number; admissionNo: string; studentName: string; sectionLabel: string; exams: Array<{ examName: string; examDate: string; avgPercent: number; subjects: Array<{ subject: string; pct: number; isAbsent: boolean }> }> }
  >();

  for (const se of studentExamMap.values()) {
    const t = studentTimeline.get(se.studentId) ?? {
      studentId: se.studentId,
      admissionNo: se.admissionNo,
      studentName: se.studentName,
      sectionLabel: se.sectionLabel,
      exams: [],
    };
    t.exams.push({
      examName: se.examName,
      examDate: se.examDate,
      avgPercent: avg(se.pcts) ?? 0,
      subjects: se.subjects,
    });
    studentTimeline.set(se.studentId, t);
  }

  const decliningTrends: Array<{
    studentId: number;
    admissionNo: string;
    studentName: string;
    sectionLabel: string;
    fromExam: string;
    toExam: string;
    fromPercent: number;
    toPercent: number;
    deltaPercent: number;
    evidence: string;
  }> = [];

  const studentsNeedingSupport: Array<{
    studentId: number;
    admissionNo: string;
    studentName: string;
    sectionLabel: string;
    averagePercent: number;
    weakSubjects: string[];
    evidence: string;
  }> = [];

  for (const st of studentTimeline.values()) {
    st.exams.sort((a, b) => a.examDate.localeCompare(b.examDate));
    if (st.exams.length >= 2) {
      const prev = st.exams[st.exams.length - 2];
      const latest = st.exams[st.exams.length - 1];
      const delta = Math.round((latest.avgPercent - prev.avgPercent) * 100) / 100;
      if (delta <= -3) {
        decliningTrends.push({
          studentId: st.studentId,
          admissionNo: st.admissionNo,
          studentName: st.studentName,
          sectionLabel: st.sectionLabel,
          fromExam: prev.examName,
          toExam: latest.examName,
          fromPercent: prev.avgPercent,
          toPercent: latest.avgPercent,
          deltaPercent: delta,
          evidence: `Dropped from ${prev.avgPercent.toFixed(1)}% (${prev.examName}) to ${latest.avgPercent.toFixed(1)}% (${latest.examName}).`,
        });
      }
    }

    const allPcts = st.exams.flatMap((e) => e.subjects.map((s) => s.pct));
    const overall = avg(allPcts) ?? 0;
    const weakSubjs = Array.from(
      new Set(
        st.exams
          .flatMap((e) => e.subjects)
          .filter((s) => s.pct < supportThresholdPercent || s.isAbsent)
          .map((s) => (s.isAbsent ? `${s.subject} (absent)` : `${s.subject} (${s.pct.toFixed(0)}%)`)),
      ),
    );

    if (overall < supportThresholdPercent || weakSubjs.length > 0) {
      studentsNeedingSupport.push({
        studentId: st.studentId,
        admissionNo: st.admissionNo,
        studentName: st.studentName,
        sectionLabel: st.sectionLabel,
        averagePercent: overall,
        weakSubjects: weakSubjs,
        evidence:
          weakSubjs.length > 0
            ? `Scored below ${supportThresholdPercent}% threshold in ${weakSubjs.join(', ')}.`
            : `Overall average ${overall.toFixed(1)}% is below the ${supportThresholdPercent}% support benchmark.`,
      });
    }
  }

  studentsNeedingSupport.sort((a, b) => a.averagePercent - b.averagePercent);

  const revisionRecommendations = subjectAverages.slice(0, 3).map((subj) => {
    const avgVal = subj.averagePercent ?? 0;
    const priority = avgVal < 60 ? 'high' : avgVal < 78 ? 'medium' : 'low';
    return {
      subject: subj.label,
      priority,
      averagePercent: avgVal,
      passRatePercent: subj.passRatePercent ?? 0,
      recommendation:
        avgVal < 60
          ? `Schedule targeted re-teaching and formative quizzes for ${subj.label}.`
          : avgVal < 78
            ? `Assign guided practice worksheets focusing on weak ${subj.label} concepts.`
            : `Maintain momentum in ${subj.label} with mixed-topic revision sets.`,
      evidence: `Derived from ${subj.entries} recorded mark entry/entries averaging ${avgVal.toFixed(1)}% (pass rate ${subj.passRatePercent ?? 0}%${subj.absentCount > 0 ? `, ${subj.absentCount} absence(s)` : ''}).`,
    };
  });

  return {
    overallAveragePercent: avg(validRows.map((r) => (r.isAbsent ? 0 : (r.obtained / r.possible) * 100))),
    overallPassRatePercent: safePercent(totalPass, validRows.length),
    classAverages,
    subjectAverages,
    sectionComparison,
    yearComparison,
    decliningTrends,
    studentsNeedingSupport,
    revisionRecommendations,
    insufficientData: false,
  };
}

// ============================================================================
// ATTENDANCE AGGREGATIONS
// ============================================================================

export function computeAttendanceSummary(
  records: RawAttendanceRow[],
  activeSections: ActiveSectionRef[],
  lowThresholdPercent = 85,
) {
  const datesSet = new Set<string>();
  const sectionMap = new Map<
    number,
    { label: string; present: number; late: number; absent: number; excused: number; total: number }
  >();
  const studentMap = new Map<
    number,
    { studentId: number; admissionNo: string; studentName: string; sectionLabel: string; present: number; late: number; absent: number; excused: number; total: number }
  >();
  const dailyMap = new Map<string, { present: number; late: number; absent: number; excused: number; total: number }>();
  const heatmapMap = new Map<string, { present: number; total: number }>();

  for (const r of records) {
    datesSet.add(r.date);

    const sec = sectionMap.get(r.sectionId) ?? {
      label: r.sectionLabel,
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      total: 0,
    };
    const st = studentMap.get(r.studentId) ?? {
      studentId: r.studentId,
      admissionNo: r.admissionNo,
      studentName: r.studentName,
      sectionLabel: r.sectionLabel,
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      total: 0,
    };
    const d = dailyMap.get(r.date) ?? { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
    const hmKey = `${r.sectionId}|${r.date}`;
    const hm = heatmapMap.get(hmKey) ?? { present: 0, total: 0 };

    sec.total += 1;
    st.total += 1;
    d.total += 1;
    hm.total += 1;

    if (r.status === 'present') {
      sec.present += 1;
      st.present += 1;
      d.present += 1;
      hm.present += 1;
    } else if (r.status === 'late') {
      sec.late += 1;
      st.late += 1;
      d.late += 1;
      hm.present += 1; // counted as attended on site
    } else if (r.status === 'absent') {
      sec.absent += 1;
      st.absent += 1;
      d.absent += 1;
    } else if (r.status === 'excused') {
      sec.excused += 1;
      st.excused += 1;
      d.excused += 1;
    }

    sectionMap.set(r.sectionId, sec);
    studentMap.set(r.studentId, st);
    dailyMap.set(r.date, d);
    heatmapMap.set(hmKey, hm);
  }

  const dates = Array.from(datesSet).sort();

  const bySection = Array.from(sectionMap.entries()).map(([sectionId, s]) => ({
    sectionId,
    label: s.label,
    present: s.present,
    late: s.late,
    absent: s.absent,
    excused: s.excused,
    total: s.total,
    attendanceRatePercent: safePercent(s.present + s.late, s.total),
  }));

  const lowAttendanceClasses = bySection
    .filter((s) => (s.attendanceRatePercent ?? 100) < lowThresholdPercent)
    .sort((a, b) => (a.attendanceRatePercent ?? 0) - (b.attendanceRatePercent ?? 0));

  const repeatedIssues = Array.from(studentMap.values())
    .filter((st) => st.absent >= 2 || st.late >= 2 || (st.absent >= 1 && st.late >= 1))
    .map((st) => ({
      ...st,
      attendanceRatePercent: safePercent(st.present + st.late, st.total),
      issueSummary:
        st.absent >= 2 && st.late >= 2
          ? `${st.absent} absences and ${st.late} late arrivals`
          : st.absent >= 2
            ? `${st.absent} absences recorded`
            : st.late >= 2
              ? `${st.late} late arrivals recorded`
              : `${st.absent} absence and ${st.late} late arrival`,
    }))
    .sort((a, b) => b.absent + b.late - (a.absent + a.late));

  const dailySummary = dates.map((date) => {
    const d = dailyMap.get(date)!;
    return {
      date,
      ...d,
      attendanceRatePercent: safePercent(d.present + d.late, d.total),
    };
  });

  const missingSubmissions: Array<{ sectionId: number; sectionLabel: string; missingDates: string[] }> = [];
  if (dates.length > 0) {
    for (const sec of activeSections) {
      const missingDates = dates.filter((date) => !heatmapMap.has(`${sec.sectionId}|${date}`));
      if (missingDates.length > 0) {
        missingSubmissions.push({
          sectionId: sec.sectionId,
          sectionLabel: sec.sectionLabel,
          missingDates,
        });
      }
    }
  }

  const heatmap = activeSections.map((sec) => ({
    sectionId: sec.sectionId,
    sectionLabel: sec.sectionLabel,
    cells: dates.map((date) => {
      const cell = heatmapMap.get(`${sec.sectionId}|${date}`);
      return {
        date,
        ratePercent: cell ? safePercent(cell.present, cell.total) : null,
        total: cell?.total ?? 0,
      };
    }),
  }));

  const totalAttended = records.filter((r) => r.status === 'present' || r.status === 'late').length;

  return {
    overallRatePercent: safePercent(totalAttended, records.length),
    dates,
    bySection,
    lowAttendanceClasses,
    repeatedIssues,
    dailySummary,
    missingSubmissions,
    heatmap,
    insufficientData: records.length === 0,
  };
}

// ============================================================================
// SECURITY: PROMPT INJECTION SANITIZATION & PII MINIMIZATION
// ============================================================================

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/gi,
  /disregard\s+(all\s+)?(previous|system|developer)\s+(instructions|rules)/gi,
  /system\s+prompt/gi,
  /reveal\s+(your\s+)?(api\s*key|secret|password|token|database|credentials)/gi,
  /execute\s+(raw\s+)?sql/gi,
  /drop\s+table/gi,
  /delete\s+from\s+/gi,
  /<\s*\/?\s*(system|verified_data|assistant|tool_call)\s*>/gi,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

export function sanitizeUntrustedText(text: string, maxLength = 500): string {
  if (!text) return '';
  let cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  for (const re of INJECTION_PATTERNS) {
    re.lastIndex = 0;
    cleaned = cleaned.replace(re, '[filtered-instruction]');
  }
  return cleaned.trim().slice(0, maxLength);
}

export function minimizeStudentForAi(student: {
  admissionNo: string;
  firstName?: string;
  lastName?: string;
  studentName?: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContactPhone?: string | null;
}) {
  let label = student.admissionNo;
  if (student.firstName) {
    const initial = student.lastName ? ` ${student.lastName[0]}.` : '';
    label = `${student.firstName}${initial} (${student.admissionNo})`;
  } else if (student.studentName) {
    const parts = student.studentName.trim().split(/\s+/);
    const shortName = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
    label = `${shortName} (${student.admissionNo})`;
  }
  return { ref: label };
}

export function validateOllamaUrl(rawUrl: string | undefined): { valid: boolean; url: string | null; reason?: string } {
  const candidate = (rawUrl ?? 'http://127.0.0.1:11434').trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, url: null, reason: 'Invalid OLLAMA_BASE_URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, url: null, reason: 'OLLAMA_BASE_URL must use http or https.' };
  }
  const host = parsed.hostname.toLowerCase();
  // Block link-local cloud metadata endpoints (SSRF protection)
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata') {
    return { valid: false, url: null, reason: 'OLLAMA_BASE_URL cannot point to metadata hosts.' };
  }
  const allowRemote = process.env['OLLAMA_ALLOW_REMOTE'] === 'true';
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!isLoopback && !allowRemote) {
    return {
      valid: false,
      url: null,
      reason: 'Remote Ollama hosts require OLLAMA_ALLOW_REMOTE=true for safety.',
    };
  }
  return { valid: true, url: parsed.origin };
}

// ============================================================================
// DETERMINISTIC BILINGUAL NON-AI FALLBACK BUILDER (en / ur)
// ============================================================================

export function buildFallbackAssistantText(params: {
  language: AssistantLanguage;
  currencyCode: string;
  intent: string;
  fees?: ReturnType<typeof computeFeeSummary> | null;
  academics?: ReturnType<typeof computeAcademicSummary> | null;
  attendance?: ReturnType<typeof computeAttendanceSummary> | null;
  missingReason?: string | null;
}): string {
  const { language, currencyCode, fees, academics, attendance, missingReason } = params;
  const isUrdu = language === 'ur';

  if (missingReason) {
    return missingReason;
  }

  const lines: string[] = [];

  if (fees) {
    if (fees.insufficientData) {
      lines.push(
        isUrdu
          ? 'منتخب کردہ فلٹرز کے لیے فیس کی کوئی رسید موجود نہیں ہے۔'
          : 'No fee invoices were found for the selected filters and date range.',
      );
    } else {
      const t = fees.totals;
      const rate = t.collectionRatePercent !== null ? `${t.collectionRatePercent.toFixed(1)}%` : 'N/A';
      if (isUrdu) {
        lines.push(
          `فیس خلاصہ: کل بل ${formatMoney(t.invoicedCents, currencyCode)}، وصول شدہ ${formatMoney(t.collectedCents, currencyCode)} (${rate})، واجب الادا ${formatMoney(t.outstandingCents, currencyCode)}، تاخیر شدہ ${formatMoney(t.overdueCents, currencyCode)}، رعایت ${formatMoney(t.discountedCents, currencyCode)} اور واپسی ${formatMoney(t.refundedCents, currencyCode)}۔`,
        );
        if (fees.rankings.highestCollectedClass) {
          lines.push(
            `سب سے زیادہ فیس وصول کرنے والی جماعت: ${fees.rankings.highestCollectedClass.label} (${formatMoney(fees.rankings.highestCollectedClass.collectedCents, currencyCode)})۔`,
          );
        }
        if (fees.rankings.lowestCollectedClass && fees.byClass.length > 1) {
          lines.push(
            `سب سے کم فیس وصول کرنے والی جماعت: ${fees.rankings.lowestCollectedClass.label} (${formatMoney(fees.rankings.lowestCollectedClass.collectedCents, currencyCode)})۔`,
          );
        }
        if (fees.overdueInvoices.length > 0) {
          lines.push(`تاخیر شدہ رسیدوں کی تعداد: ${fees.overdueInvoices.length}۔`);
        }
      } else {
        lines.push(
          `Fee Summary: Total billed ${formatMoney(t.invoicedCents, currencyCode)}, collected ${formatMoney(t.collectedCents, currencyCode)} (${rate} net rate), outstanding ${formatMoney(t.outstandingCents, currencyCode)}, overdue ${formatMoney(t.overdueCents, currencyCode)}, discounts ${formatMoney(t.discountedCents, currencyCode)}, refunded ${formatMoney(t.refundedCents, currencyCode)}.`,
        );
        if (fees.rankings.highestCollectedClass) {
          lines.push(
            `Highest collecting class: ${fees.rankings.highestCollectedClass.label} (${formatMoney(fees.rankings.highestCollectedClass.collectedCents, currencyCode)}).`,
          );
        }
        if (fees.rankings.lowestCollectedClass && fees.byClass.length > 1) {
          lines.push(
            `Lowest collecting class: ${fees.rankings.lowestCollectedClass.label} (${formatMoney(fees.rankings.lowestCollectedClass.collectedCents, currencyCode)}).`,
          );
        }
        if (fees.overdueInvoices.length > 0) {
          lines.push(`${fees.overdueInvoices.length} overdue invoice(s) currently require follow-up.`);
        }
      }
    }
  }

  if (academics) {
    if (academics.insufficientData) {
      lines.push(
        isUrdu
          ? 'منتخب کردہ فلٹرز کے لیے امتحانی نمبر دستیاب نہیں ہیں۔'
          : 'No exam marks are available for the selected filters.',
      );
    } else if (isUrdu) {
      lines.push(
        `تعلیمی خلاصہ: مجموعی اوسط ${(academics.overallAveragePercent ?? 0).toFixed(1)}% اور کامیابی کی شرح ${(academics.overallPassRatePercent ?? 0).toFixed(1)}%۔`,
      );
      if (academics.studentsNeedingSupport.length > 0) {
        lines.push(`${academics.studentsNeedingSupport.length} طلبہ کو تعلیمی مدد کی ضرورت ہے۔`);
      }
      if (academics.revisionRecommendations[0]) {
        lines.push(
          `ترجیحی دہرائی کا مضمون: ${academics.revisionRecommendations[0].subject} (${academics.revisionRecommendations[0].averagePercent.toFixed(1)}%)۔`,
        );
      }
    } else {
      lines.push(
        `Academic Summary: Overall average ${(academics.overallAveragePercent ?? 0).toFixed(1)}% with a ${(academics.overallPassRatePercent ?? 0).toFixed(1)}% pass rate.`,
      );
      if (academics.studentsNeedingSupport.length > 0) {
        lines.push(
          `${academics.studentsNeedingSupport.length} student(s) flagged for academic support based on current mark thresholds.`,
        );
      }
      if (academics.revisionRecommendations[0]) {
        const rec = academics.revisionRecommendations[0];
        lines.push(`Top revision focus: ${rec.subject} (${rec.averagePercent.toFixed(1)}% avg) — ${rec.recommendation}`);
      }
    }
  }

  if (attendance) {
    if (attendance.insufficientData) {
      lines.push(
        isUrdu
          ? 'منتخب کردہ تاریخوں میں حاضری کا کوئی ریکارڈ نہیں ملا۔'
          : 'No attendance records were found for the selected date range.',
      );
    } else if (isUrdu) {
      lines.push(
        `حاضری خلاصہ: مجموعی شرح ${(attendance.overallRatePercent ?? 0).toFixed(1)}% (${attendance.dates.length} دن)۔`,
      );
      if (attendance.missingSubmissions.length > 0) {
        lines.push(`${attendance.missingSubmissions.length} سیکشنز کی حاضری نامکمل ہے۔`);
      }
      if (attendance.repeatedIssues.length > 0) {
        lines.push(`${attendance.repeatedIssues.length} طلبہ میں بار بار غیر حاضری یا تاخیر پائی گئی۔`);
      }
    } else {
      lines.push(
        `Attendance Summary: Overall rate ${(attendance.overallRatePercent ?? 0).toFixed(1)}% across ${attendance.dates.length} recorded date(s).`,
      );
      if (attendance.missingSubmissions.length > 0) {
        lines.push(
          `Missing submissions detected in ${attendance.missingSubmissions.map((m) => m.sectionLabel).join(', ')}.`,
        );
      }
      if (attendance.repeatedIssues.length > 0) {
        lines.push(`${attendance.repeatedIssues.length} student(s) flagged for repeated absences or lateness.`);
      }
    }
  }

  if (lines.length === 0) {
    return isUrdu
      ? 'اس سوال کے لیے مجاز ڈیٹا بیس ریکارڈ دستیاب نہیں ہیں۔'
      : 'No authorized database records matched this request.';
  }

  return lines.join('\n\n');
}
