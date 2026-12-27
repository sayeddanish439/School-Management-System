import { Router } from 'express';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  announcements,
  appointments,
  assets,
  bookCopies,
  books,
  conversations,
  drivers,
  events,
  fines,
  leaveRequests,
  loans,
  messages,
  payrollRecords,
  roles,
  staff,
  stockMovements,
  students,
  transportAssignments,
  transportRoutes,
  userRoles,
  users,
  vehicles,
} from '../../db/schema.ts';
import {
  isDbUniqueError,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { handleRouteError, parseBody, parsePositiveInt } from '../middleware/validate.ts';
import { recordAuditLog } from '../services/audit.ts';
import { recordExistsInSchool } from '../services/fk-checks.ts';

export const operationsRouter = Router();

// ===================== LIBRARY =====================
operationsRouter.get('/library/overview', requireAuth, requirePermission('library.read'), async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const [bookList, copyList, loanList, fineList] = await Promise.all([
      db.select().from(books).where(eq(books.schoolId, schoolId)).orderBy(books.title),
      db.select().from(bookCopies).where(eq(bookCopies.schoolId, schoolId)),
      db
        .select({
          id: loans.id,
          copyId: loans.copyId,
          barcode: bookCopies.barcode,
          bookTitle: books.title,
          studentId: loans.studentId,
          firstName: students.firstName,
          lastName: students.lastName,
          issuedDate: loans.issuedDate,
          dueDate: loans.dueDate,
          returnedDate: loans.returnedDate,
          status: loans.status,
        })
        .from(loans)
        .innerJoin(bookCopies, eq(loans.copyId, bookCopies.id))
        .innerJoin(books, eq(bookCopies.bookId, books.id))
        .leftJoin(students, eq(loans.studentId, students.id))
        .where(eq(loans.schoolId, schoolId))
        .orderBy(desc(loans.issuedDate)),
      db.select().from(fines).where(eq(fines.schoolId, schoolId)).orderBy(desc(fines.createdAt)),
    ]);

    res.json({
      books: bookList.map((b) => ({
        ...b,
        copies: copyList.filter((c) => c.bookId === b.id),
      })),
      loans: loanList.map((l) => ({
        ...l,
        borrowerName: l.firstName ? `${l.firstName} ${l.lastName ?? ''}`.trim() : 'Staff',
      })),
      fines: fineList,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch library data.');
  }
});

operationsRouter.post('/library/books', requireAuth, requirePermission('library.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    isbn: z.string().min(4).max(40),
    title: z.string().min(2).max(160),
    author: z.string().min(2).max(120),
    category: z.string().min(2).max(60),
    shelfLocation: z.string().max(40).optional(),
    initialCopies: z.number().int().min(1).max(20).default(1),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const book = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(books)
        .values({
          schoolId,
          isbn: data.isbn,
          title: data.title,
          author: data.author,
          category: data.category,
          shelfLocation: data.shelfLocation ?? null,
        })
        .returning();
      const stamp = String(Date.now()).slice(-4);
      await tx.insert(bookCopies).values(
        Array.from({ length: data.initialCopies }).map((_, i) => ({
          schoolId,
          bookId: created.id,
          barcode: `BC-${created.id}-${stamp}-${i + 1}`,
          condition: 'good',
          status: 'available',
        })),
      );
      return created;
    });
    res.status(201).json({ item: book });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'ISBN already exists in catalog.' });
      return;
    }
    handleRouteError(res, error, 'Failed to add book.');
  }
});

operationsRouter.post('/library/loans', requireAuth, requirePermission('library.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    copyId: z.number().int().positive(),
    studentId: z.number().int().positive(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    if (!(await recordExistsInSchool(students, data.studentId, schoolId))) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }
    const loan = await db.transaction(async (tx) => {
      const [copy] = await tx
        .select()
        .from(bookCopies)
        .where(and(eq(bookCopies.id, data.copyId), eq(bookCopies.schoolId, schoolId)))
        .limit(1);
      if (!copy || copy.status !== 'available') throw new Error('UNAVAILABLE');
      await tx.update(bookCopies).set({ status: 'loaned' }).where(eq(bookCopies.id, copy.id));
      const [created] = await tx
        .insert(loans)
        .values({
          schoolId,
          copyId: copy.id,
          studentId: data.studentId,
          issuedDate: new Date().toISOString().slice(0, 10),
          dueDate: data.dueDate,
          status: 'active',
        })
        .returning();
      return created;
    });
    res.status(201).json({ item: loan });
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAVAILABLE') {
      res.status(400).json({ error: 'This book copy is not currently available.' });
      return;
    }
    handleRouteError(res, error, 'Failed to issue book loan.');
  }
});

operationsRouter.post('/library/loans/:id/return', requireAuth, requirePermission('library.manage'), async (req: AuthRequest, res) => {
  const loanId = parsePositiveInt(req.params['id']);
  if (!loanId) {
    res.status(400).json({ error: 'Invalid loan ID.' });
    return;
  }
  try {
    const schoolId = req.auth!.schoolId;
    const today = new Date().toISOString().slice(0, 10);
    const result = await db.transaction(async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(and(eq(loans.id, loanId), eq(loans.schoolId, schoolId)))
        .limit(1);
      if (!loan || loan.status === 'returned') throw new Error('INVALID');
      await tx.update(loans).set({ status: 'returned', returnedDate: today }).where(eq(loans.id, loan.id));
      await tx.update(bookCopies).set({ status: 'available' }).where(eq(bookCopies.id, loan.copyId));

      const overdueDays = Math.max(
        0,
        Math.floor((new Date(today).getTime() - new Date(loan.dueDate).getTime()) / 86_400_000),
      );
      let fineCreated = null;
      if (overdueDays > 0) {
        const [f] = await tx
          .insert(fines)
          .values({
            schoolId,
            loanId: loan.id,
            amountCents: overdueDays * 50,
            reason: `Overdue return (${overdueDays} day(s) late)`,
            status: 'unpaid',
          })
          .returning();
        fineCreated = f;
      }
      return { fineCreated, overdueDays };
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    handleRouteError(res, error, 'Failed to process book return.');
  }
});

// ===================== TRANSPORT =====================
operationsRouter.get('/transport/overview', requireAuth, requirePermission('transport.read'), async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const [routeList, vehicleList, driverList, assignmentList] = await Promise.all([
      db.select().from(transportRoutes).where(eq(transportRoutes.schoolId, schoolId)).orderBy(transportRoutes.code),
      db.select().from(vehicles).where(eq(vehicles.schoolId, schoolId)),
      db.select().from(drivers).where(eq(drivers.schoolId, schoolId)),
      db
        .select({
          id: transportAssignments.id,
          studentId: transportAssignments.studentId,
          firstName: students.firstName,
          lastName: students.lastName,
          admissionNo: students.admissionNo,
          routeId: transportAssignments.routeId,
          routeName: transportRoutes.name,
          stopName: transportAssignments.stopName,
          monthlyFeeCents: transportRoutes.monthlyFeeCents,
          status: transportAssignments.status,
        })
        .from(transportAssignments)
        .innerJoin(students, eq(transportAssignments.studentId, students.id))
        .innerJoin(transportRoutes, eq(transportAssignments.routeId, transportRoutes.id))
        .where(eq(transportAssignments.schoolId, schoolId)),
    ]);

    res.json({
      routes: routeList,
      vehicles: vehicleList,
      drivers: driverList,
      assignments: assignmentList.map((a) => ({ ...a, studentName: `${a.firstName} ${a.lastName}` })),
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch transport data.');
  }
});

operationsRouter.post('/transport/routes', requireAuth, requirePermission('transport.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    code: z.string().min(2).max(20),
    name: z.string().min(2).max(120),
    stops: z.array(z.string().min(2)).min(1),
    monthlyFeeCents: z.number().int().min(0),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(transportRoutes)
      .values({
        schoolId: req.auth!.schoolId,
        code: data.code,
        name: data.name,
        stopsJson: data.stops,
        monthlyFeeCents: data.monthlyFeeCents,
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    if (isDbUniqueError(error)) {
      res.status(409).json({ error: 'Route code already exists.' });
      return;
    }
    handleRouteError(res, error, 'Failed to create route.');
  }
});

operationsRouter.post('/transport/assignments', requireAuth, requirePermission('transport.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    studentId: z.number().int().positive(),
    routeId: z.number().int().positive(),
    stopName: z.string().min(2).max(100),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const schoolId = req.auth!.schoolId;
    const [okStudent, okRoute] = await Promise.all([
      recordExistsInSchool(students, data.studentId, schoolId),
      recordExistsInSchool(transportRoutes, data.routeId, schoolId),
    ]);
    if (!okStudent || !okRoute) {
      res.status(404).json({ error: 'Student or transport route not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(transportAssignments)
      .values({ schoolId, ...data, status: 'active' })
      .onConflictDoUpdate({
        target: transportAssignments.studentId,
        set: { routeId: data.routeId, stopName: data.stopName, status: 'active' },
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to assign student to route.');
  }
});

// ===================== HR, LEAVE & PAYROLL =====================
operationsRouter.get('/hr/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;
    const canSeePayroll = auth.profile.permissions.includes('payroll.read');

    const leaveList = await db
      .select({
        id: leaveRequests.id,
        staffId: leaveRequests.staffId,
        staffName: staff.fullName,
        department: staff.department,
        leaveType: leaveRequests.leaveType,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
        daysCount: leaveRequests.daysCount,
        reason: leaveRequests.reason,
        status: leaveRequests.status,
        reviewNotes: leaveRequests.reviewNotes,
      })
      .from(leaveRequests)
      .innerJoin(staff, eq(leaveRequests.staffId, staff.id))
      .where(eq(leaveRequests.schoolId, schoolId))
      .orderBy(desc(leaveRequests.createdAt));

    const payrollList = canSeePayroll
      ? await db
          .select({
            id: payrollRecords.id,
            staffId: payrollRecords.staffId,
            staffName: staff.fullName,
            designation: staff.designation,
            periodMonth: payrollRecords.periodMonth,
            baseSalaryCents: payrollRecords.baseSalaryCents,
            allowancesCents: payrollRecords.allowancesCents,
            deductionsCents: payrollRecords.deductionsCents,
            netPayCents: payrollRecords.netPayCents,
            status: payrollRecords.status,
            paidDate: payrollRecords.paidDate,
          })
          .from(payrollRecords)
          .innerJoin(staff, eq(payrollRecords.staffId, staff.id))
          .where(eq(payrollRecords.schoolId, schoolId))
          .orderBy(desc(payrollRecords.periodMonth))
      : [];

    res.json({ leaves: leaveList, payroll: payrollList, canSeePayroll });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch HR overview.');
  }
});

operationsRouter.post('/hr/leaves', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    staffId: z.number().int().positive().optional(),
    leaveType: z.enum(['sick', 'casual', 'annual', 'unpaid']),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().min(3).max(400),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const canManage = auth.profile.permissions.includes('leave.manage');
    const targetStaffId = canManage && data.staffId ? data.staffId : auth.profile.staffId;
    if (!targetStaffId) {
      res.status(400).json({ error: 'Please select a staff member for this leave request.' });
      return;
    }
    const startMs = new Date(`${data.startDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${data.endDate}T00:00:00Z`).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      res.status(400).json({ error: 'End date must be on or after the start date.' });
      return;
    }
    const daysCount = Math.floor((endMs - startMs) / 86_400_000) + 1;
    if (daysCount > 60) {
      res.status(400).json({ error: 'A single leave request cannot exceed 60 days.' });
      return;
    }
    if (!(await recordExistsInSchool(staff, targetStaffId, auth.schoolId))) {
      res.status(404).json({ error: 'Staff member not found in this school.' });
      return;
    }
    const [created] = await db
      .insert(leaveRequests)
      .values({
        schoolId: auth.schoolId,
        staffId: targetStaffId,
        leaveType: data.leaveType,
        startDate: data.startDate,
        endDate: data.endDate,
        daysCount,
        reason: data.reason.trim(),
        status: 'pending',
      })
      .returning();
    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'leave.create',
      entityType: 'leave_request',
      entityId: created.id,
      summary: `Submitted ${data.leaveType} leave request (${daysCount} day(s), ${data.startDate} to ${data.endDate})`,
    });
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to submit leave request.');
  }
});

operationsRouter.patch('/hr/leaves/:id', requireAuth, requirePermission('leave.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid leave ID.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['approved', 'rejected']),
    reviewNotes: z.string().max(300).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const updated = await db.transaction(async (tx) => {
      const [lr] = await tx
        .select()
        .from(leaveRequests)
        .where(and(eq(leaveRequests.id, id), eq(leaveRequests.schoolId, auth.schoolId)))
        .limit(1);
      if (!lr) throw new Error('NOT_FOUND');
      const [resRow] = await tx
        .update(leaveRequests)
        .set({
          status: data.status,
          reviewNotes: data.reviewNotes ?? null,
          reviewedByUserId: auth.actorUserId,
        })
        .where(eq(leaveRequests.id, id))
        .returning();

      if (data.status === 'approved' && lr.status === 'pending' && lr.leaveType !== 'unpaid') {
        const [st] = await tx.select().from(staff).where(eq(staff.id, lr.staffId)).limit(1);
        if (st) {
          await tx
            .update(staff)
            .set({ leaveBalanceDays: Math.max(0, st.leaveBalanceDays - lr.daysCount) })
            .where(eq(staff.id, st.id));
        }
      }
      return resRow;
    });

    await recordAuditLog({
      schoolId: auth.schoolId,
      actorUserId: auth.actorUserId,
      action: 'leave.decision',
      entityType: 'leave_request',
      entityId: id,
      summary: `${data.status} leave request #${id}`,
    });
    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to process leave request.');
  }
});

operationsRouter.patch('/hr/payroll/:id/mark-paid', requireAuth, requirePermission('payroll.manage'), async (req: AuthRequest, res) => {
  const id = parsePositiveInt(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid payroll ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(payrollRecords)
      .set({ status: 'paid', paidDate: new Date().toISOString().slice(0, 10) })
      .where(and(eq(payrollRecords.id, id), eq(payrollRecords.schoolId, req.auth!.schoolId)))
      .returning();
    await recordAuditLog({
      schoolId: req.auth!.schoolId,
      actorUserId: req.auth!.actorUserId,
      action: 'payroll.paid',
      entityType: 'payroll',
      entityId: id,
      summary: `Marked payroll #${id} as paid`,
    });
    res.json({ item: updated });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update payroll record.');
  }
});

// ===================== INVENTORY =====================
operationsRouter.get('/inventory/overview', requireAuth, requirePermission('inventory.read'), async (req: AuthRequest, res) => {
  try {
    const schoolId = req.auth!.schoolId;
    const [assetList, movements] = await Promise.all([
      db.select().from(assets).where(eq(assets.schoolId, schoolId)).orderBy(assets.assetCode),
      db
        .select({
          id: stockMovements.id,
          assetId: stockMovements.assetId,
          assetName: assets.name,
          movementType: stockMovements.movementType,
          quantityDelta: stockMovements.quantityDelta,
          notes: stockMovements.notes,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(assets, eq(stockMovements.assetId, assets.id))
        .where(eq(stockMovements.schoolId, schoolId))
        .orderBy(desc(stockMovements.createdAt))
        .limit(50),
    ]);
    res.json({ assets: assetList, movements });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch inventory.');
  }
});

operationsRouter.post('/inventory/movements', requireAuth, requirePermission('inventory.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    assetId: z.number().int().positive(),
    movementType: z.enum(['in', 'out', 'allocation', 'maintenance']),
    quantityDelta: z.number().int().refine((n) => n !== 0, 'Delta cannot be zero'),
    notes: z.string().max(250).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const result = await db.transaction(async (tx) => {
      const [asset] = await tx
        .select()
        .from(assets)
        .where(and(eq(assets.id, data.assetId), eq(assets.schoolId, auth.schoolId)))
        .limit(1);
      if (!asset) throw new Error('NOT_FOUND');
      const nextQty = Math.max(0, asset.quantity + data.quantityDelta);
      await tx.update(assets).set({ quantity: nextQty, updatedAt: new Date() }).where(eq(assets.id, asset.id));
      const [mv] = await tx
        .insert(stockMovements)
        .values({
          schoolId: auth.schoolId,
          assetId: asset.id,
          movementType: data.movementType,
          quantityDelta: data.quantityDelta,
          notes: data.notes ?? null,
          recordedByUserId: auth.actorUserId,
        })
        .returning();
      return { movement: mv, quantity: nextQty };
    });
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Failed to log stock movement.');
  }
});

// ===================== COMMUNICATION & EVENTS =====================
operationsRouter.get('/communication/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const auth = req.auth!;
    const schoolId = auth.schoolId;

    const noticeList = await db
      .select()
      .from(announcements)
      .where(eq(announcements.schoolId, schoolId))
      .orderBy(desc(announcements.publishedAt));

    const convList = await db
      .select()
      .from(conversations)
      .where(
        auth.profile.activeRole === 'principal' || auth.profile.activeRole === 'super_admin'
          ? eq(conversations.schoolId, schoolId)
          : and(
              eq(conversations.schoolId, schoolId),
              or(
                eq(conversations.participantOneUserId, auth.actorUserId),
                eq(conversations.participantTwoUserId, auth.actorUserId),
              ),
            ),
      )
      .orderBy(desc(conversations.updatedAt));

    const convIds = convList.map((c) => c.id);
    const msgList =
      convIds.length === 0
        ? []
        : await db
            .select({
              id: messages.id,
              conversationId: messages.conversationId,
              senderUserId: messages.senderUserId,
              senderName: users.fullName,
              body: messages.body,
              sentAt: messages.sentAt,
            })
            .from(messages)
            .innerJoin(users, eq(messages.senderUserId, users.id))
            .where(inArray(messages.conversationId, convIds))
            .orderBy(messages.sentAt);

    const eventList = await db.select().from(events).where(eq(events.schoolId, schoolId)).orderBy(events.eventDate);

    const apptList = await db
      .select({
        id: appointments.id,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        reason: appointments.reason,
        status: appointments.status,
        staffName: staff.fullName,
        studentFirstName: students.firstName,
        studentLastName: students.lastName,
      })
      .from(appointments)
      .innerJoin(staff, eq(appointments.staffId, staff.id))
      .innerJoin(students, eq(appointments.studentId, students.id))
      .where(eq(appointments.schoolId, schoolId))
      .orderBy(appointments.appointmentDate);

    const contactRows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        roleKey: roles.key,
      })
      .from(users)
      .innerJoin(userRoles, and(eq(userRoles.userId, users.id), eq(userRoles.schoolId, schoolId)))
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(users.schoolId, schoolId), eq(users.isActive, true), ne(users.id, auth.actorUserId)));

    const isFamily = auth.profile.activeRole === 'student' || auth.profile.activeRole === 'parent';
    const seenIds = new Set<number>();
    const contacts = contactRows
      .filter((c) => {
        if (seenIds.has(c.id)) return false;
        if (isFamily && !['teacher', 'principal', 'super_admin', 'admission_officer'].includes(c.roleKey)) {
          return false;
        }
        seenIds.add(c.id);
        return true;
      })
      .map((c) => ({ id: c.id, fullName: c.fullName, roleKey: c.roleKey }));

    res.json({
      announcements: noticeList,
      conversations: convList.map((c) => ({
        ...c,
        messages: msgList.filter((m) => m.conversationId === c.id),
      })),
      events: eventList,
      appointments: apptList.map((a) => ({
        ...a,
        studentName: `${a.studentFirstName} ${a.studentLastName}`,
      })),
      contacts,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch communications.');
  }
});

operationsRouter.post('/communication/announcements', requireAuth, requirePermission('communication.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(3).max(160),
    body: z.string().min(5).max(2000),
    targetRole: z.enum(['all', 'teacher', 'student', 'parent', 'staff']).default('all'),
    priority: z.enum(['normal', 'important', 'urgent']).default('normal'),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(announcements)
      .values({
        schoolId: req.auth!.schoolId,
        ...data,
        publishedByUserId: req.auth!.actorUserId,
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to publish announcement.');
  }
});

operationsRouter.post('/communication/conversations', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    recipientUserId: z.number().int().positive(),
    subject: z.string().min(2).max(160),
    body: z.string().min(1).max(2000),
    studentId: z.number().int().positive().optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    if (data.recipientUserId === auth.actorUserId) {
      res.status(400).json({ error: 'Cannot start a conversation with yourself.' });
      return;
    }
    const [recipient] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, data.recipientUserId), eq(users.schoolId, auth.schoolId), eq(users.isActive, true)))
      .limit(1);
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found in this school.' });
      return;
    }
    if (data.studentId && !(await recordExistsInSchool(students, data.studentId, auth.schoolId))) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }
    const created = await db.transaction(async (tx) => {
      const [conv] = await tx
        .insert(conversations)
        .values({
          schoolId: auth.schoolId,
          subject: data.subject.trim(),
          participantOneUserId: auth.actorUserId,
          participantTwoUserId: data.recipientUserId,
          studentId: data.studentId ?? null,
        })
        .returning();
      await tx.insert(messages).values({
        conversationId: conv.id,
        senderUserId: auth.actorUserId,
        body: data.body.trim(),
      });
      return conv;
    });
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to start conversation.');
  }
});

operationsRouter.post('/communication/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parsePositiveInt(req.params['id']);
  if (!conversationId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const schema = z.object({ body: z.string().min(1).max(2000) });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const auth = req.auth!;
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.schoolId, auth.schoolId)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found in this school.' });
      return;
    }
    const isAdmin = auth.profile.activeRole === 'principal' || auth.profile.activeRole === 'super_admin';
    const isParticipant =
      conv.participantOneUserId === auth.actorUserId || conv.participantTwoUserId === auth.actorUserId;
    if (!isAdmin && !isParticipant) {
      res.status(403).json({ error: 'Forbidden: You are not a participant in this conversation.' });
      return;
    }
    const [created] = await db
      .insert(messages)
      .values({ conversationId, senderUserId: auth.actorUserId, body: data.body })
      .returning();
    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to send message.');
  }
});

operationsRouter.post('/events', requireAuth, requirePermission('events.manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(2).max(150),
    eventType: z.enum(['school_event', 'ptm', 'exam', 'holiday']).default('school_event'),
    eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().max(10).optional(),
    endTime: z.string().max(10).optional(),
    location: z.string().max(120).optional(),
    description: z.string().max(600).optional(),
  });
  const data = parseBody(schema, req.body, res);
  if (!data) return;
  try {
    const [created] = await db
      .insert(events)
      .values({ schoolId: req.auth!.schoolId, ...data })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create event.');
  }
});
