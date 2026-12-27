import { db } from '../../db/index.ts';
import { auditLogs, notifications } from '../../db/schema.ts';

export async function recordAuditLog(params: {
  schoolId: number | null;
  actorUserId: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  summary: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      schoolId: params.schoolId,
      actorUserId: params.actorUserId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      summary: params.summary,
      metadataJson: params.metadata ?? null,
    });
  } catch (error) {
    // Do not leak PII or crash callers if non-critical audit insert logs internally
    console.error('Audit log insert failed:', error);
  }
}

export async function createNotification(params: {
  schoolId: number;
  userId: number;
  title: string;
  body: string;
  linkPath?: string;
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      schoolId: params.schoolId,
      userId: params.userId,
      title: params.title,
      body: params.body,
      linkPath: params.linkPath ?? null,
      isRead: false,
    });
  } catch (error) {
    console.error('Notification insert failed:', error);
  }
}
