import { Router } from 'express';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  aiActionDrafts,
  collectionTargets,
  guardians,
  invoices,
  studentGuardians,
  students,
} from '../../db/schema.ts';
import { formatMoney } from '../../shared/types.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { getAiProviderStatus, runSchoolAssistant } from '../services/ai-provider.ts';
import {
  canAccessIntelligenceDomain,
  ROLE_ALLOWED_DOMAINS,
  sanitizeUntrustedText,
  type AnalyticsFilters,
} from '../services/analytics-calc.ts';
import {
  getAcademicAnalytics,
  getAttendanceAnalytics,
  getFeeAnalytics,
  getFilterOptions,
  getOperationalAnalytics,
  IntelligenceForbiddenError,
} from '../services/analytics.ts';
import { createNotification, recordAuditLog } from '../services/audit.ts';

export const intelligenceRouter = Router();

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

function parseFilters(query: AuthRequest['query']): AnalyticsFilters {
  const academicYearId = query['academicYearId'] ? Number(query['academicYearId']) : null;
  const classId = query['classId'] ? Number(query['classId']) : null;
  const sectionId = query['sectionId'] ? Number(query['sectionId']) : null;
  const startRaw = typeof query['startDate'] === 'string' ? query['startDate'].trim() : '';
  const endRaw = typeof query['endDate'] === 'string' ? query['endDate'].trim() : '';
  const startDate = dateSchema.safeParse(startRaw || undefined).success && startRaw ? startRaw : null;
  const endDate = dateSchema.safeParse(endRaw || undefined).success && endRaw ? endRaw : null;

  return {
    academicYearId: academicYearId && Number.isInteger(academicYearId) && academicYearId > 0 ? academicYearId : null,
    classId: classId && Number.isInteger(classId) && classId > 0 ? classId : null,
    sectionId: sectionId && Number.isInteger(sectionId) && sectionId > 0 ? sectionId : null,
    startDate,
    endDate,
  };
}

function handleDomainError(res: Parameters<typeof handleRouteError>[0], err: unknown, fallback: string) {
  if (err instanceof IntelligenceForbiddenError) {
    res.status(403).json({ error: err.message });
    return;
  }
  handleRouteError(res, err, fallback);
}

intelligenceRouter.get('/intelligence/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const allowedDomains = ROLE_ALLOWED_DOMAINS[auth.profile.activeRole] ?? [];
    const options = await getFilterOptions(auth);
    res.json({
      provider: getAiProviderStatus(),
      allowedDomains,
      filters: options,
      currencyCode: auth.profile.currencyCode,
      role: auth.profile.activeRole,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load intelligence configuration.');
  }
});

intelligenceRouter.get('/intelligence/fees', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getFeeAnalytics(req.auth!, parseFilters(req.query));
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'analytics.fees_read',
      entityType: 'intelligence',
      summary: `Viewed fee analytics (${data.meta.dataCoverage.recordCount} invoice(s)).`,
    });
    res.json(data);
  } catch (err) {
    handleDomainError(res, err, 'Failed to compute fee analytics.');
  }
});

intelligenceRouter.get('/intelligence/academics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getAcademicAnalytics(req.auth!, parseFilters(req.query));
    res.json(data);
  } catch (err) {
    handleDomainError(res, err, 'Failed to compute academic analytics.');
  }
});

intelligenceRouter.get('/intelligence/attendance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getAttendanceAnalytics(req.auth!, parseFilters(req.query));
    res.json(data);
  } catch (err) {
    handleDomainError(res, err, 'Failed to compute attendance analytics.');
  }
});

intelligenceRouter.get('/intelligence/operations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getOperationalAnalytics(req.auth!, parseFilters(req.query));
    res.json(data);
  } catch (err) {
    handleDomainError(res, err, 'Failed to compute operational analytics.');
  }
});

const targetSchema = z.object({
  academicYearId: z.number().int().positive(),
  periodKey: z.string().trim().min(3).max(40),
  label: z.string().trim().min(2).max(80),
  targetCents: z.number().int().positive(),
});

intelligenceRouter.post('/intelligence/targets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    if (!['super_admin', 'principal', 'accountant'].includes(auth.profile.activeRole)) {
      res.status(403).json({ error: 'Only Principal or Accountant can manage collection targets.' });
      return;
    }
    const body = parseBody(targetSchema, req.body, res);
    if (!body) return;

    const [saved] = await db
      .insert(collectionTargets)
      .values({
        schoolId: auth.schoolId,
        academicYearId: body.academicYearId,
        periodKey: body.periodKey,
        label: body.label,
        targetCents: body.targetCents,
      })
      .onConflictDoUpdate({
        target: [collectionTargets.schoolId, collectionTargets.periodKey],
        set: {
          label: body.label,
          targetCents: body.targetCents,
          academicYearId: body.academicYearId,
        },
      })
      .returning();

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'analytics.target_saved',
      entityType: 'collection_target',
      entityId: saved.id,
      summary: `Set collection target ${saved.periodKey} to ${formatMoney(saved.targetCents, auth.profile.currencyCode)}.`,
    });

    res.status(201).json(saved);
  } catch (err) {
    handleRouteError(res, err, 'Failed to save collection target.');
  }
});

const assistantSchema = z.object({
  question: z.string().trim().min(2).max(800),
  language: z.enum(['en', 'ur']).default('en'),
  filters: z
    .object({
      academicYearId: z.number().int().positive().nullable().optional(),
      classId: z.number().int().positive().nullable().optional(),
      sectionId: z.number().int().positive().nullable().optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    })
    .optional(),
});

intelligenceRouter.post('/intelligence/assistant', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = parseBody(assistantSchema, req.body, res);
    if (!body) return;
    const response = await runSchoolAssistant(req.auth!, body.question, body.language, body.filters ?? {});
    res.json(response);
  } catch (err) {
    handleRouteError(res, err, 'Failed to process intelligence assistant request.');
  }
});

// ============================================================================
// HUMAN-IN-THE-LOOP FEE REMINDER DRAFTS
// ============================================================================

intelligenceRouter.get('/intelligence/drafts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'drafts')) {
      res.status(403).json({ error: 'Your role is not authorized to view reminder drafts.' });
      return;
    }

    const rows = await db
      .select({
        id: aiActionDrafts.id,
        draftType: aiActionDrafts.draftType,
        studentId: aiActionDrafts.studentId,
        invoiceId: aiActionDrafts.invoiceId,
        channel: aiActionDrafts.channel,
        language: aiActionDrafts.language,
        subject: aiActionDrafts.subject,
        body: aiActionDrafts.body,
        status: aiActionDrafts.status,
        reviewedAt: aiActionDrafts.reviewedAt,
        createdAt: aiActionDrafts.createdAt,
        studentFirstName: students.firstName,
        studentLastName: students.lastName,
        admissionNo: students.admissionNo,
        invoiceNo: invoices.invoiceNo,
        balanceCents: invoices.balanceCents,
      })
      .from(aiActionDrafts)
      .leftJoin(students, eq(aiActionDrafts.studentId, students.id))
      .leftJoin(invoices, eq(aiActionDrafts.invoiceId, invoices.id))
      .where(eq(aiActionDrafts.schoolId, auth.schoolId))
      .orderBy(desc(aiActionDrafts.createdAt));

    res.json({
      items: rows.map((r) => ({
        id: r.id,
        draftType: r.draftType,
        studentId: r.studentId,
        studentName: r.studentFirstName ? `${r.studentFirstName} ${r.studentLastName ?? ''}`.trim() : null,
        admissionNo: r.admissionNo,
        invoiceId: r.invoiceId,
        invoiceNo: r.invoiceNo,
        balanceCents: r.balanceCents,
        channel: r.channel,
        language: r.language,
        subject: r.subject,
        body: r.body,
        status: r.status,
        reviewedAt: r.reviewedAt,
        createdAt: r.createdAt,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load reminder drafts.');
  }
});

const draftFeeReminderSchema = z.object({
  invoiceId: z.number().int().positive(),
  language: z.enum(['en', 'ur']).default('en'),
  channel: z.enum(['in_app', 'email_draft']).default('in_app'),
});

intelligenceRouter.post('/intelligence/drafts/fee-reminder', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'drafts')) {
      res.status(403).json({ error: 'Only Principal or Accountant can generate fee reminder drafts.' });
      return;
    }

    const body = parseBody(draftFeeReminderSchema, req.body, res);
    if (!body) return;

    const [inv] = await db
      .select({
        id: invoices.id,
        invoiceNo: invoices.invoiceNo,
        studentId: invoices.studentId,
        dueDate: invoices.dueDate,
        balanceCents: invoices.balanceCents,
        status: invoices.status,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNo: students.admissionNo,
      })
      .from(invoices)
      .innerJoin(students, eq(invoices.studentId, students.id))
      .where(and(eq(invoices.schoolId, auth.schoolId), eq(invoices.id, body.invoiceId)))
      .limit(1);

    if (!inv) {
      res.status(404).json({ error: 'Invoice not found in this school.' });
      return;
    }
    if (inv.balanceCents <= 0 || inv.status === 'paid' || inv.status === 'cancelled') {
      res.status(400).json({ error: 'Cannot create a fee reminder for a settled or cancelled invoice.' });
      return;
    }

    const currency = auth.profile.currencyCode;
    const studentName = sanitizeUntrustedText(`${inv.firstName} ${inv.lastName}`, 120);
    const formattedBalance = formatMoney(inv.balanceCents, currency);

    const subject =
      body.language === 'ur'
        ? `فیس ادائیگی کی یاددہانی: رسید ${inv.invoiceNo}`
        : `Fee Payment Reminder: Invoice ${inv.invoiceNo}`;

    const messageBody =
      body.language === 'ur'
        ? `محترم والدین،\n\nیہ ${studentName} (${inv.admissionNo}) کی رسید ${inv.invoiceNo} کے لیے دوستانہ یاددہانی ہے۔ واجب الادا رقم ${formattedBalance} ہے اور آخری تاریخ ${inv.dueDate} تھی۔ اگر ادائیگی پہلے ہی کی جا چکی ہے تو براہِ کرم اس پیغام کو نظر انداز کریں اور رسید اسکول آفس میں جمع کروائیں۔\n\nشکریہ،\n${auth.profile.schoolName} اکاؤنٹس آفس`
        : `Dear Parent/Guardian,\n\nThis is a polite reminder regarding invoice ${inv.invoiceNo} for ${studentName} (${inv.admissionNo}). An outstanding balance of ${formattedBalance} remains (due date: ${inv.dueDate}). If payment has already been made, please disregard this message or share the receipt reference with the accounts office.\n\nWarm regards,\n${auth.profile.schoolName} Accounts Office`;

    const [created] = await db
      .insert(aiActionDrafts)
      .values({
        schoolId: auth.schoolId,
        draftType: 'fee_reminder',
        studentId: inv.studentId,
        invoiceId: inv.id,
        channel: body.channel,
        language: body.language,
        subject,
        body: messageBody,
        status: 'pending',
        createdByUserId: auth.actorUserId,
      })
      .returning();

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'ai.draft_created',
      entityType: 'ai_action_draft',
      entityId: created.id,
      summary: `Drafted ${body.language} fee reminder for invoice ${inv.invoiceNo} (awaiting human approval).`,
    });

    res.status(201).json(created);
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate fee reminder draft.');
  }
});

const bulkDraftSchema = z.object({
  language: z.enum(['en', 'ur']).default('en'),
  channel: z.enum(['in_app', 'email_draft']).default('in_app'),
});

intelligenceRouter.post('/intelligence/drafts/fee-reminder/bulk', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'drafts')) {
      res.status(403).json({ error: 'Only Principal or Accountant can generate bulk fee reminders.' });
      return;
    }

    const body = parseBody(bulkDraftSchema, req.body, res);
    if (!body) return;

    const today = new Date().toISOString().slice(0, 10);
    const overdueRows = await db
      .select({
        id: invoices.id,
        invoiceNo: invoices.invoiceNo,
        studentId: invoices.studentId,
        dueDate: invoices.dueDate,
        balanceCents: invoices.balanceCents,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNo: students.admissionNo,
      })
      .from(invoices)
      .innerJoin(students, eq(invoices.studentId, students.id))
      .where(
        and(
          eq(invoices.schoolId, auth.schoolId),
          gt(invoices.balanceCents, 0),
          lt(invoices.dueDate, today),
        ),
      );

    if (overdueRows.length === 0) {
      res.json({ createdCount: 0, skippedCount: 0 });
      return;
    }

    const existingPending = await db
      .select({ invoiceId: aiActionDrafts.invoiceId })
      .from(aiActionDrafts)
      .where(and(eq(aiActionDrafts.schoolId, auth.schoolId), eq(aiActionDrafts.status, 'pending')));
    const pendingSet = new Set(existingPending.map((d) => d.invoiceId).filter((id): id is number => id != null));

    const currency = auth.profile.currencyCode;
    let createdCount = 0;
    let skippedCount = 0;

    for (const inv of overdueRows) {
      if (pendingSet.has(inv.id)) {
        skippedCount += 1;
        continue;
      }
      const studentName = sanitizeUntrustedText(`${inv.firstName} ${inv.lastName}`, 120);
      const formattedBalance = formatMoney(inv.balanceCents, currency);
      const subject =
        body.language === 'ur'
          ? `فیس ادائیگی کی یاددہانی: رسید ${inv.invoiceNo}`
          : `Fee Payment Reminder: Invoice ${inv.invoiceNo}`;
      const messageBody =
        body.language === 'ur'
          ? `محترم والدین،\n\nیہ ${studentName} (${inv.admissionNo}) کی رسید ${inv.invoiceNo} کے لیے دوستانہ یاددہانی ہے۔ واجب الادا رقم ${formattedBalance} ہے اور آخری تاریخ ${inv.dueDate} تھی۔ اگر ادائیگی پہلے ہی کی جا چکی ہے تو براہِ کرم اس پیغام کو نظر انداز کریں اور رسید اسکول آفس میں جمع کروائیں۔\n\nشکریہ،\n${auth.profile.schoolName} اکاؤنٹس آفس`
          : `Dear Parent/Guardian,\n\nThis is a polite reminder regarding invoice ${inv.invoiceNo} for ${studentName} (${inv.admissionNo}). An outstanding balance of ${formattedBalance} remains (due date: ${inv.dueDate}). If payment has already been made, please disregard this message or share the receipt reference with the accounts office.\n\nWarm regards,\n${auth.profile.schoolName} Accounts Office`;

      await db.insert(aiActionDrafts).values({
        schoolId: auth.schoolId,
        draftType: 'fee_reminder',
        studentId: inv.studentId,
        invoiceId: inv.id,
        channel: body.channel,
        language: body.language,
        subject,
        body: messageBody,
        status: 'pending',
        createdByUserId: auth.actorUserId,
      });
      createdCount += 1;
    }

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'ai.draft_bulk_created',
      entityType: 'ai_action_draft',
      summary: `Generated ${createdCount} overdue fee reminder draft(s) (${skippedCount} skipped with pending drafts).`,
    });

    res.status(201).json({ createdCount, skippedCount });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate bulk fee reminders.');
  }
});

const reviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  subject: z.string().trim().min(3).max(200).optional(),
  body: z.string().trim().min(5).max(2500).optional(),
});

intelligenceRouter.patch('/intelligence/drafts/:id/review', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    if (!canAccessIntelligenceDomain(auth.profile.activeRole, 'drafts')) {
      res.status(403).json({ error: 'Only Principal or Accountant can review fee reminder drafts.' });
      return;
    }

    const draftId = parsePositiveInt(req.params['id']);
    if (!draftId) {
      res.status(400).json({ error: 'Invalid draft ID.' });
      return;
    }

    const body = parseBody(reviewSchema, req.body, res);
    if (!body) return;

    const [existing] = await db
      .select()
      .from(aiActionDrafts)
      .where(and(eq(aiActionDrafts.schoolId, auth.schoolId), eq(aiActionDrafts.id, draftId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Draft not found in this school.' });
      return;
    }
    if (existing.status !== 'pending') {
      res.status(400).json({ error: `Draft has already been ${existing.status}.` });
      return;
    }

    const finalSubject = body.subject ?? existing.subject;
    const finalBody = body.body ?? existing.body;

    const [updated] = await db
      .update(aiActionDrafts)
      .set({
        subject: finalSubject,
        body: finalBody,
        status: body.decision,
        reviewedByUserId: auth.actorUserId,
        reviewedAt: new Date(),
      })
      .where(and(eq(aiActionDrafts.schoolId, auth.schoolId), eq(aiActionDrafts.id, draftId)))
      .returning();

    let notifiedGuardian = false;
    if (body.decision === 'approved' && existing.studentId) {
      const links = await db
        .select({ userId: guardians.userId })
        .from(studentGuardians)
        .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
        .where(eq(studentGuardians.studentId, existing.studentId));
      for (const link of links) {
        if (link.userId) {
          await createNotification({
            schoolId: auth.schoolId,
            userId: link.userId,
            title: finalSubject,
            body: finalBody,
            linkPath: '/finance',
          });
          notifiedGuardian = true;
        }
      }
    }

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: `ai.draft_${body.decision}`,
      entityType: 'ai_action_draft',
      entityId: draftId,
      summary: `${body.decision === 'approved' ? 'Approved' : 'Rejected'} fee reminder draft #${draftId}${notifiedGuardian ? ' (in-app notice sent to guardian)' : ''}.`,
    });

    res.json({ ...updated, notifiedGuardian });
  } catch (err) {
    handleRouteError(res, err, 'Failed to review draft.');
  }
});
