import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  enrollments,
  expenses,
  feeCategories,
  feeStructures,
  invoiceItems,
  invoices,
  paymentAllocations,
  payments,
  refunds,
  students,
  classes,
  terms,
} from '../../db/schema.ts';
import {
  getAllowedStudentIds,
  isDbUniqueError,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { recordAuditLog } from '../services/audit.ts';
import { recordExistsInSchool } from '../services/fk-checks.ts';

export const financeRouter = Router();

financeRouter.get('/finance/overview', requireAuth, requirePermission('finance.read'), async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const isParent = auth.profile.activeRole === 'parent';

    const allowedStudentIds = await getAllowedStudentIds(auth);
    if (allowedStudentIds !== null && allowedStudentIds.length === 0) {
      res.json({
        invoices: [],
        payments: [],
        expenses: [],
        feeStructures: [],
        feeCategories: [],
        summary: { billedCents: 0, collectedCents: 0, outstandingCents: 0, expensesCents: 0, netSurplusCents: 0 },
      });
      return;
    }

    const invoiceList = await db
      .select({
        id: invoices.id,
        invoiceNo: invoices.invoiceNo,
        studentId: invoices.studentId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        title: invoices.title,
        periodKey: invoices.periodKey,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        subtotalCents: invoices.subtotalCents,
        discountCents: invoices.discountCents,
        lateFeeCents: invoices.lateFeeCents,
        totalCents: invoices.totalCents,
        paidCents: invoices.paidCents,
        balanceCents: invoices.balanceCents,
        status: invoices.status,
      })
      .from(invoices)
      .innerJoin(students, eq(invoices.studentId, students.id))
      .where(
        allowedStudentIds !== null
          ? and(eq(invoices.schoolId, schoolId), inArray(invoices.studentId, allowedStudentIds))
          : eq(invoices.schoolId, schoolId),
      )
      .orderBy(desc(invoices.issueDate), desc(invoices.id));

    const invoiceIds = invoiceList.map((i) => i.id);
    const itemRows =
      invoiceIds.length === 0
        ? []
        : await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invoiceIds));

    const paymentList = await db
      .select({
        id: payments.id,
        receiptNo: payments.receiptNo,
        studentId: payments.studentId,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNo: students.admissionNo,
        amountCents: payments.amountCents,
        method: payments.method,
        referenceNo: payments.referenceNo,
        paidDate: payments.paidDate,
        notes: payments.notes,
      })
      .from(payments)
      .innerJoin(students, eq(payments.studentId, students.id))
      .where(
        allowedStudentIds !== null
          ? and(eq(payments.schoolId, schoolId), inArray(payments.studentId, allowedStudentIds))
          : eq(payments.schoolId, schoolId),
      )
      .orderBy(desc(payments.paidDate), desc(payments.id));

    const paymentIds = paymentList.map((p) => p.id);
    const allocRows =
      paymentIds.length === 0
        ? []
        : await db.select().from(paymentAllocations).where(inArray(paymentAllocations.paymentId, paymentIds));

    const expenseList = isParent
      ? []
      : await db.select().from(expenses).where(eq(expenses.schoolId, schoolId)).orderBy(desc(expenses.expenseDate));

    const categoryList = isParent
      ? []
      : await db.select().from(feeCategories).where(eq(feeCategories.schoolId, schoolId));

    const structureList = isParent
      ? []
      : await db
          .select({
            id: feeStructures.id,
            className: classes.name,
            categoryName: feeCategories.name,
            amountCents: feeStructures.amountCents,
            frequency: feeStructures.frequency,
            lateFeeCents: feeStructures.lateFeeCents,
          })
          .from(feeStructures)
          .innerJoin(classes, eq(feeStructures.classId, classes.id))
          .innerJoin(feeCategories, eq(feeStructures.feeCategoryId, feeCategories.id))
          .where(eq(feeStructures.schoolId, schoolId));

    const billedCents = invoiceList.reduce((acc, i) => acc + i.totalCents, 0);
    const collectedCents = invoiceList.reduce((acc, i) => acc + i.paidCents, 0);
    const outstandingCents = invoiceList.reduce((acc, i) => acc + i.balanceCents, 0);
    const expensesCents = expenseList.reduce((acc, e) => acc + e.amountCents, 0);

    res.json({
      invoices: invoiceList.map((i) => ({
        ...i,
        studentName: `${i.firstName} ${i.lastName}`,
        items: itemRows.filter((it) => it.invoiceId === i.id),
      })),
      payments: paymentList.map((p) => ({
        ...p,
        studentName: `${p.firstName} ${p.lastName}`,
        allocations: allocRows.filter((a) => a.paymentId === p.id),
      })),
      expenses: expenseList,
      feeCategories: categoryList,
      feeStructures: structureList,
      summary: {
        billedCents,
        collectedCents,
        outstandingCents,
        expensesCents,
        netSurplusCents: collectedCents - expensesCents,
      },
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch finance data.');
  }
});

// Create duplicate-safe invoice
financeRouter.post('/finance/invoices', requireAuth, requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    studentId: z.number().int().positive(),
    academicYearId: z.number().int().positive(),
    termId: z.number().int().positive().optional(),
    title: z.string().min(3).max(150),
    periodKey: z.string().min(2).max(50),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    discountCents: z.number().int().min(0).default(0),
    lateFeeCents: z.number().int().min(0).default(0),
    items: z
      .array(
        z.object({
          description: z.string().min(2).max(150),
          quantity: z.number().int().min(1).max(100).default(1),
          unitAmountCents: z.number().int().min(1),
          feeCategoryId: z.number().int().positive().optional(),
        }),
      )
      .min(1),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const subtotalCents = data.items.reduce((sum, item) => sum + item.quantity * item.unitAmountCents, 0);
    const totalCents = Math.max(0, subtotalCents - data.discountCents + data.lateFeeCents);
    const invoiceNo = `INV-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const issueDate = new Date().toISOString().slice(0, 10);

    const created = await db.transaction(async (tx) => {
      const [st] = await tx
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.id, data.studentId), eq(students.schoolId, schoolId)))
        .limit(1);
      if (!st) throw new Error('STUDENT_NOT_FOUND');

      if (!(await recordExistsInSchool(academicYears, data.academicYearId, schoolId))) {
        throw new Error('FK_NOT_FOUND');
      }
      if (data.termId && !(await recordExistsInSchool(terms, data.termId, schoolId))) {
        throw new Error('FK_NOT_FOUND');
      }
      for (const it of data.items) {
        if (it.feeCategoryId && !(await recordExistsInSchool(feeCategories, it.feeCategoryId, schoolId))) {
          throw new Error('FK_NOT_FOUND');
        }
      }

      const [inv] = await tx
        .insert(invoices)
        .values({
          schoolId,
          studentId: data.studentId,
          academicYearId: data.academicYearId,
          termId: data.termId ?? null,
          invoiceNo,
          title: data.title,
          periodKey: data.periodKey.trim().toUpperCase(),
          issueDate,
          dueDate: data.dueDate,
          subtotalCents,
          discountCents: data.discountCents,
          lateFeeCents: data.lateFeeCents,
          totalCents,
          paidCents: 0,
          balanceCents: totalCents,
          status: totalCents === 0 ? 'paid' : 'unpaid',
          createdByUserId: auth.actorUserId,
        })
        .returning();

      await tx.insert(invoiceItems).values(
        data.items.map((it) => ({
          invoiceId: inv.id,
          feeCategoryId: it.feeCategoryId ?? null,
          description: it.description,
          quantity: it.quantity,
          unitAmountCents: it.unitAmountCents,
          lineTotalCents: it.quantity * it.unitAmountCents,
        })),
      );
      return inv;
    });

    await recordAuditLog({
      schoolId,
      actorUserId: auth.actorUserId,
      action: 'invoice.create',
      entityType: 'invoice',
      entityId: created.id,
      summary: `Issued invoice ${created.invoiceNo} for ${created.totalCents} cents`,
    });

    res.status(201).json({ item: created });
  } catch (error) {
    if (error instanceof Error && error.message === 'STUDENT_NOT_FOUND') {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }
    if (error instanceof Error && error.message === 'FK_NOT_FOUND') {
      res.status(404).json({ error: 'Academic year, term, or fee category not found in this school.' });
      return;
    }
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Duplicate invoice prevented: An invoice with this period key already exists for this student.' });
      return;
    }
    handleRouteError(res, error, 'Failed to issue invoice.');
  }
});

// Bulk class invoice generation (skips students who already have an invoice for periodKey)
financeRouter.post('/finance/invoices/bulk', requireAuth, requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    classId: z.number().int().positive(),
    academicYearId: z.number().int().positive(),
    title: z.string().min(3).max(150),
    periodKey: z.string().min(2).max(50),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountCents: z.number().int().positive(),
    discountCents: z.number().int().min(0).default(0),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const [okClass, okYr] = await Promise.all([
      recordExistsInSchool(classes, data.classId, schoolId),
      recordExistsInSchool(academicYears, data.academicYearId, schoolId),
    ]);
    if (!okClass || !okYr) {
      res.status(404).json({ error: 'Class or academic year not found in this school.' });
      return;
    }
    const normalizedPeriod = data.periodKey.trim().toUpperCase();
    const issueDate = new Date().toISOString().slice(0, 10);
    const totalCents = Math.max(0, data.amountCents - data.discountCents);

    const enrolledRows = await db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(
        and(
          eq(enrollments.schoolId, schoolId),
          eq(enrollments.classId, data.classId),
          eq(enrollments.academicYearId, data.academicYearId),
          eq(students.status, 'active'),
        ),
      );

    if (enrolledRows.length === 0) {
      res.status(404).json({ error: 'No active students enrolled in that class for the selected year.' });
      return;
    }

    const existing = await db
      .select({ studentId: invoices.studentId })
      .from(invoices)
      .where(and(eq(invoices.schoolId, schoolId), eq(invoices.periodKey, normalizedPeriod)));
    const existingSet = new Set(existing.map((e) => e.studentId));

    let issuedCount = 0;
    let skippedCount = 0;
    await db.transaction(async (tx) => {
      for (let i = 0; i < enrolledRows.length; i++) {
        const sid = enrolledRows[i].studentId;
        if (existingSet.has(sid)) {
          skippedCount += 1;
          continue;
        }
        const invoiceNo = `INV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}${String(i + 1).padStart(2, '0')}-${sid}`;
        const [inv] = await tx
          .insert(invoices)
          .values({
            schoolId,
            studentId: sid,
            academicYearId: data.academicYearId,
            invoiceNo,
            title: data.title,
            periodKey: normalizedPeriod,
            issueDate,
            dueDate: data.dueDate,
            subtotalCents: data.amountCents,
            discountCents: data.discountCents,
            lateFeeCents: 0,
            totalCents,
            paidCents: 0,
            balanceCents: totalCents,
            status: totalCents === 0 ? 'paid' : 'unpaid',
            createdByUserId: auth.actorUserId,
          })
          .returning();

        await tx.insert(invoiceItems).values({
          invoiceId: inv.id,
          description: data.title,
          quantity: 1,
          unitAmountCents: data.amountCents,
          lineTotalCents: data.amountCents,
        });
        issuedCount += 1;
      }
    });

    await recordAuditLog({
      schoolId,
      actorUserId: auth.actorUserId,
      action: 'invoice.bulk_create',
      entityType: 'class',
      entityId: data.classId,
      summary: `Bulk billed ${issuedCount} student(s) for ${normalizedPeriod} (${skippedCount} duplicate(s) skipped)`,
    });

    res.status(201).json({ issuedCount, skippedCount });
  } catch (error) {
    handleRouteError(res, error, 'Failed to bulk generate invoices.');
  }
});

// Transactional partial/full payment with idempotency protection
financeRouter.post('/finance/payments', requireAuth, requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    invoiceId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
    method: z.enum(['cash', 'bank_transfer', 'check', 'manual_pos']),
    referenceNo: z.string().max(80).optional(),
    idempotencyKey: z.string().min(6).max(100),
    paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().max(300).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const paidDate = data.paidDate ?? new Date().toISOString().slice(0, 10);
    const receiptNo = `RCP-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;

    const result = await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, data.invoiceId), eq(invoices.schoolId, schoolId)))
        .limit(1);

      if (!inv) throw new Error('INVOICE_NOT_FOUND');
      if (inv.balanceCents <= 0) throw new Error('ALREADY_PAID');
      if (data.amountCents > inv.balanceCents) throw new Error('OVERPAYMENT');

      const [pay] = await tx
        .insert(payments)
        .values({
          schoolId,
          studentId: inv.studentId,
          receiptNo,
          idempotencyKey: data.idempotencyKey,
          amountCents: data.amountCents,
          method: data.method,
          referenceNo: data.referenceNo ?? null,
          paidDate,
          notes: data.notes ?? null,
          recordedByUserId: auth.actorUserId,
        })
        .returning();

      await tx.insert(paymentAllocations).values({
        paymentId: pay.id,
        invoiceId: inv.id,
        allocatedCents: data.amountCents,
      });

      const newPaid = inv.paidCents + data.amountCents;
      const newBalance = Math.max(0, inv.totalCents - newPaid);
      const newStatus = newBalance === 0 ? 'paid' : 'partial';

      const [updatedInv] = await tx
        .update(invoices)
        .set({ paidCents: newPaid, balanceCents: newBalance, status: newStatus, updatedAt: new Date() })
        .where(eq(invoices.id, inv.id))
        .returning();

      return { payment: pay, invoice: updatedInv };
    });

    await recordAuditLog({
      schoolId,
      actorUserId: auth.actorUserId,
      action: 'payment.record',
      entityType: 'payment',
      entityId: result.payment.id,
      summary: `Recorded payment ${result.payment.receiptNo} (${result.payment.amountCents} cents) on ${result.invoice.invoiceNo}; remaining balance ${result.invoice.balanceCents} cents`,
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'INVOICE_NOT_FOUND') {
        res.status(404).json({ error: 'Invoice not found.' });
        return;
      }
      if (error.message === 'ALREADY_PAID') {
        res.status(400).json({ error: 'This invoice is already paid in full.' });
        return;
      }
      if (error.message === 'OVERPAYMENT') {
        res.status(400).json({ error: 'Payment amount exceeds the remaining balance.' });
        return;
      }
    }
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Duplicate payment prevented: This payment request was already processed.' });
      return;
    }
    handleRouteError(res, error, 'Failed to record payment.');
  }
});

// Transactional refund
financeRouter.post('/finance/refunds', requireAuth, requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    paymentId: z.number().int().positive(),
    invoiceId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
    reason: z.string().min(3).max(250),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;

  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const refundedDate = new Date().toISOString().slice(0, 10);

    const created = await db.transaction(async (tx) => {
      const [pay] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, data.paymentId), eq(payments.schoolId, schoolId)))
        .limit(1);
      if (!pay) throw new Error('NOT_FOUND');

      const [existingRef] = await tx
        .select({ total: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int` })
        .from(refunds)
        .where(eq(refunds.paymentId, pay.id));

      if ((existingRef?.total ?? 0) + data.amountCents > pay.amountCents) {
        throw new Error('EXCEEDS_PAYMENT');
      }

      const [inv] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, data.invoiceId), eq(invoices.schoolId, schoolId)))
        .limit(1);
      if (!inv) throw new Error('NOT_FOUND');

      const [alloc] = await tx
        .select({ id: paymentAllocations.id })
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.paymentId, pay.id), eq(paymentAllocations.invoiceId, inv.id)))
        .limit(1);
      if (!alloc) throw new Error('NOT_FOUND');

      const [ref] = await tx
        .insert(refunds)
        .values({
          schoolId,
          paymentId: pay.id,
          invoiceId: inv.id,
          amountCents: data.amountCents,
          reason: data.reason,
          refundedDate,
          processedByUserId: auth.actorUserId,
        })
        .returning();

      const newPaid = Math.max(0, inv.paidCents - data.amountCents);
      const newBalance = inv.totalCents - newPaid;
      await tx
        .update(invoices)
        .set({
          paidCents: newPaid,
          balanceCents: newBalance,
          status: newPaid === 0 ? 'unpaid' : 'partial',
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, inv.id));

      return ref;
    });

    await recordAuditLog({
      schoolId,
      actorUserId: auth.actorUserId,
      action: 'payment.refund',
      entityType: 'refund',
      entityId: created.id,
      summary: `Issued refund of ${created.amountCents} cents on payment #${data.paymentId}`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    if (error instanceof Error && error.message === 'EXCEEDS_PAYMENT') {
      res.status(400).json({ error: 'Refund exceeds the original payment amount.' });
      return;
    }
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Payment or invoice not found.' });
      return;
    }
    handleRouteError(res, error, 'Failed to process refund.');
  }
});

financeRouter.post('/finance/expenses', requireAuth, requirePermission('expenses.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    category: z.string().min(2).max(80),
    vendor: z.string().min(2).max(120),
    description: z.string().min(2).max(250),
    amountCents: z.number().int().positive(),
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    paymentMethod: z.enum(['cash', 'bank_transfer', 'check', 'manual_pos']),
    referenceNo: z.string().max(80).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(expenses)
      .values({
        schoolId: req.auth!.schoolId,
        ...data,
        recordedByUserId: req.auth!.actorUserId,
      })
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'expense.create',
      entityType: 'expense',
      entityId: created.id,
      summary: `Logged expense: ${created.vendor} (${created.amountCents} cents)`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to record expense.');
  }
});
