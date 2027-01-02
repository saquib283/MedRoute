/**
 * Afzal Healthcare — Follow-Up Due-Date Reminders Service
 * Aggregates overdue and upcoming follow-up tasks from both `FollowUp` records
 * and `Case.postReturnFollowUps` JSON milestones, builds localized WhatsApp
 * reminder deep-links, and dispatches idempotent IN_APP notifications.
 */

import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { FOLLOW_UP_MILESTONE_LABELS } from '@/lib/constants';
import type { ServiceResult } from '@/lib/services/clinical-pathway.service';

export type ReminderBucket = 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING';
export type ReminderSource = 'FOLLOW_UP_RECORD' | 'MILESTONE';

export interface DueFollowUpReminderItem {
  id: string;
  source: ReminderSource;
  caseId: string;
  patientId: string;
  patientUserId: string;
  patientName: string;
  patientPhone: string | null;
  preferredLocale: string;
  managerId: string | null;
  managerName: string | null;
  title: string;
  dueAt: string;
  bucket: ReminderBucket;
  daysDelta: number;
  status: string;
  reminderSentAt: string | null;
  reminderCount: number;
  whatsappUrl: string | null;
}

interface RawMilestone {
  milestone?: string;
  dueAt?: string;
  status?: string;
  remindedAt?: string;
  reminderCount?: number;
  [key: string]: unknown;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

async function runInTransaction<T>(fn: (tx: typeof prisma) => Promise<T>): Promise<T> {
  if (typeof prisma.$transaction === 'function') {
    let callbackInvoked = false;
    const result = await prisma.$transaction(async (tx) => {
      callbackInvoked = true;
      return fn(tx as unknown as typeof prisma);
    });
    if (callbackInvoked) {
      return result;
    }
  }
  return fn(prisma);
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function classifyDueDate(dueDate: Date, now: Date): { bucket: ReminderBucket; daysDelta: number } {
  const daysDelta = Math.round((startOfUtcDay(dueDate) - startOfUtcDay(now)) / MS_PER_DAY);
  if (daysDelta < 0) return { bucket: 'OVERDUE', daysDelta };
  if (daysDelta === 0) return { bucket: 'DUE_TODAY', daysDelta: 0 };
  return { bucket: 'UPCOMING', daysDelta };
}

export function buildReminderWhatsAppUrl(params: {
  phone?: string | null;
  patientName: string;
  title: string;
  dueAtIso: string;
  locale?: string | null;
}): string | null {
  const digits = (params.phone ?? '').replace(/\D/g, '');
  if (digits.length < 7) return null;

  const dueDateLabel = params.dueAtIso.slice(0, 10);
  const name = params.patientName.trim() || 'Patient';
  const loc = (params.locale || 'en').toLowerCase();

  let message: string;
  if (loc === 'uz') {
    message = `Assalomu alaykum, ${name}! Afzal Healthcare sizga "${params.title}" nazorat ko'rigi (${dueDateLabel}) yaqinlashayotganini eslatadi. Qulay vaqtni shu yerda yozishingiz mumkin.`;
  } else if (loc === 'ru') {
    message = `Здравствуйте, ${name}! Afzal Healthcare напоминает о плановом наблюдении: "${params.title}" (${dueDateLabel}). Напишите здесь, если нужно перенести время или задать вопрос.`;
  } else {
    message = `Hello ${name}, this is a gentle reminder from Afzal Healthcare regarding your follow-up: "${params.title}" scheduled for ${dueDateLabel}. Reply here anytime if you have questions or need to reschedule.`;
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export async function collectDueFollowUpReminders(params: {
  userId: string;
  role: string;
  windowDays?: number;
  now?: Date;
}): Promise<
  ServiceResult<{
    reminders: DueFollowUpReminderItem[];
    summary: { overdue: number; dueToday: number; upcoming: number; total: number };
    windowDays: number;
    outboundChannels: {
      inApp: 'ACTIVE';
      email: 'QUEUED_NO_PROVIDER';
      whatsapp: 'MANUAL_DEEP_LINK';
    };
  }>
> {
  if (params.role !== 'ADMIN' && params.role !== 'MANAGER') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Staff access required',
      status: 403,
    };
  }

  const now = params.now ?? new Date();
  const windowDays = Math.min(30, Math.max(1, Math.trunc(params.windowDays ?? 7)));
  const horizon = new Date(now.getTime() + windowDays * MS_PER_DAY);

  const caseScopeWhere =
    params.role === 'MANAGER'
      ? {
          OR: [
            { managerId: params.userId },
            { patient: { assignedManagerId: params.userId } },
          ],
        }
      : {};

  const [scheduledFollowUps, casesWithMilestones] = await Promise.all([
    prisma.followUp.findMany({
      where: {
        status: 'SCHEDULED',
        scheduledAt: { lte: horizon },
        case: caseScopeWhere,
      },
      orderBy: { scheduledAt: 'asc' },
      take: 500,
      select: {
        id: true,
        caseId: true,
        followUpType: true,
        status: true,
        scheduledAt: true,
        reminderSentAt: true,
        reminderCount: true,
        case: {
          select: {
            managerId: true,
            manager: { select: { fullName: true } },
            patient: {
              select: {
                id: true,
                userId: true,
                assignedManagerId: true,
                user: { select: { fullName: true, phone: true, preferredLocale: true } },
              },
            },
          },
        },
      },
    }),
    prisma.case.findMany({
      where: {
        ...caseScopeWhere,
        status: {
          in: ['POST_TREATMENT', 'OUTPATIENT_RECUPERATION', 'FIT_TO_FLY_CLEARED', 'REMOTE_REHAB'],
        },
      },
      orderBy: { lastUpdatedAt: 'asc' },
      take: 500,
      select: {
        id: true,
        managerId: true,
        manager: { select: { fullName: true } },
        postReturnFollowUps: true,
        patient: {
          select: {
            id: true,
            userId: true,
            assignedManagerId: true,
            user: { select: { fullName: true, phone: true, preferredLocale: true } },
          },
        },
      },
    }),
  ]);

  const reminders: DueFollowUpReminderItem[] = [];

  for (const row of scheduledFollowUps) {
    const dueAtIso = row.scheduledAt.toISOString();
    const { bucket, daysDelta } = classifyDueDate(row.scheduledAt, now);
    const title = `${row.followUpType.replace(/_/g, ' ')} Follow-Up`;
    const patientName = row.case.patient.user.fullName;
    const patientPhone = row.case.patient.user.phone;
    const preferredLocale = row.case.patient.user.preferredLocale || 'en';

    reminders.push({
      id: row.id,
      source: 'FOLLOW_UP_RECORD',
      caseId: row.caseId,
      patientId: row.case.patient.id,
      patientUserId: row.case.patient.userId,
      patientName,
      patientPhone,
      preferredLocale,
      managerId: row.case.managerId ?? row.case.patient.assignedManagerId ?? null,
      managerName: row.case.manager?.fullName ?? null,
      title,
      dueAt: dueAtIso,
      bucket,
      daysDelta,
      status: row.status,
      reminderSentAt: row.reminderSentAt ? row.reminderSentAt.toISOString() : null,
      reminderCount: row.reminderCount,
      whatsappUrl: buildReminderWhatsAppUrl({
        phone: patientPhone,
        patientName,
        title,
        dueAtIso,
        locale: preferredLocale,
      }),
    });
  }

  for (const c of casesWithMilestones) {
    if (!Array.isArray(c.postReturnFollowUps)) continue;
    for (const rawEntry of c.postReturnFollowUps) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const entry = rawEntry as RawMilestone;
      if (
        entry.status === 'REVIEWED' ||
        entry.status === 'SUBMITTED' ||
        typeof entry.dueAt !== 'string' ||
        typeof entry.milestone !== 'string'
      ) {
        continue;
      }
      const dueDate = new Date(entry.dueAt);
      if (Number.isNaN(dueDate.getTime()) || dueDate.getTime() > horizon.getTime()) {
        continue;
      }
      const labelMap = FOLLOW_UP_MILESTONE_LABELS as Record<string, string>;
      const title = labelMap[entry.milestone] || entry.milestone.replace(/_/g, ' ');
      const { bucket, daysDelta } = classifyDueDate(dueDate, now);
      const dueAtIso = dueDate.toISOString();
      const patientName = c.patient.user.fullName;
      const patientPhone = c.patient.user.phone;
      const preferredLocale = c.patient.user.preferredLocale || 'en';

      reminders.push({
        id: `${c.id}:${entry.milestone}`,
        source: 'MILESTONE',
        caseId: c.id,
        patientId: c.patient.id,
        patientUserId: c.patient.userId,
        patientName,
        patientPhone,
        preferredLocale,
        managerId: c.managerId ?? c.patient.assignedManagerId ?? null,
        managerName: c.manager?.fullName ?? null,
        title,
        dueAt: dueAtIso,
        bucket,
        daysDelta,
        status: entry.status || 'PENDING',
        reminderSentAt: typeof entry.remindedAt === 'string' ? entry.remindedAt : null,
        reminderCount: typeof entry.reminderCount === 'number' ? entry.reminderCount : 0,
        whatsappUrl: buildReminderWhatsAppUrl({
          phone: patientPhone,
          patientName,
          title,
          dueAtIso,
          locale: preferredLocale,
        }),
      });
    }
  }

  reminders.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  const summary = {
    overdue: reminders.filter((r) => r.bucket === 'OVERDUE').length,
    dueToday: reminders.filter((r) => r.bucket === 'DUE_TODAY').length,
    upcoming: reminders.filter((r) => r.bucket === 'UPCOMING').length,
    total: reminders.length,
  };

  return {
    ok: true,
    data: {
      reminders,
      summary,
      windowDays,
      outboundChannels: {
        inApp: 'ACTIVE',
        email: 'QUEUED_NO_PROVIDER',
        whatsapp: 'MANUAL_DEEP_LINK',
      },
    },
  };
}

export async function dispatchDueFollowUpReminders(params: {
  actorId: string;
  windowDays?: number;
  force?: boolean;
  ipAddress?: string | null;
  now?: Date;
}): Promise<{
  dispatchedCount: number;
  skippedRecentlySent: number;
  emailStatus: 'QUEUED_NO_PROVIDER';
  whatsappStatus: 'MANUAL_DEEP_LINK';
}> {
  const now = params.now ?? new Date();
  const collected = await collectDueFollowUpReminders({
    userId: params.actorId,
    role: 'ADMIN',
    windowDays: params.windowDays ?? 2,
    now,
  });

  if (!collected.ok) {
    return {
      dispatchedCount: 0,
      skippedRecentlySent: 0,
      emailStatus: 'QUEUED_NO_PROVIDER',
      whatsappStatus: 'MANUAL_DEEP_LINK',
    };
  }

  const cooldownMs = 24 * 60 * 60 * 1000;
  const cooldownCutoff = new Date(now.getTime() - cooldownMs);
  let dispatchedCount = 0;
  let skippedRecentlySent = 0;
  const milestoneItemsByCase = new Map<string, DueFollowUpReminderItem[]>();

  const buildNotificationsForItem = (item: DueFollowUpReminderItem) => {
    const notifications: {
      userId: string;
      channel: 'IN_APP';
      title: string;
      body: string;
      triggerEvent: string;
    }[] = [
      {
        userId: item.patientUserId,
        channel: 'IN_APP',
        title: item.bucket === 'OVERDUE' ? 'Follow-Up Check-In Overdue' : 'Upcoming Follow-Up Reminder',
        body: `Reminder: ${item.title} (due ${item.dueAt.slice(0, 10)}). Open your care portal to share updates.`,
        triggerEvent: 'FOLLOW_UP_REMINDER',
      },
    ];

    if (item.managerId && item.managerId !== item.patientUserId) {
      notifications.push({
        userId: item.managerId,
        channel: 'IN_APP',
        title: item.bucket === 'OVERDUE' ? `Overdue Follow-Up: ${item.patientName}` : `Follow-Up Due: ${item.patientName}`,
        body: `${item.title} is ${item.bucket === 'OVERDUE' ? 'overdue' : 'due'} (${item.dueAt.slice(0, 10)}).`,
        triggerEvent: 'FOLLOW_UP_REMINDER',
      });
    }

    return notifications;
  };

  for (const item of collected.data.reminders) {
    if (!params.force && item.reminderSentAt) {
      const elapsed = now.getTime() - new Date(item.reminderSentAt).getTime();
      if (Number.isFinite(elapsed) && elapsed < cooldownMs) {
        skippedRecentlySent += 1;
        continue;
      }
    }

    if (item.source === 'FOLLOW_UP_RECORD') {
      const notifications = buildNotificationsForItem(item);
      const sent = await runInTransaction(async (tx) => {
        if (!params.force && typeof tx.followUp?.updateMany === 'function') {
          const claimed = await tx.followUp.updateMany({
            where: {
              id: item.id,
              status: 'SCHEDULED',
              OR: [
                { reminderSentAt: null },
                { reminderSentAt: { lte: cooldownCutoff } },
              ],
            },
            data: {
              reminderSentAt: now,
              reminderCount: { increment: 1 },
            },
          });
          if (claimed.count === 0) {
            return false;
          }
        } else {
          await tx.followUp.update({
            where: { id: item.id },
            data: {
              reminderSentAt: now,
              reminderCount: { increment: 1 },
            },
          });
        }
        await tx.notification.createMany({ data: notifications });
        return true;
      });

      if (sent) {
        dispatchedCount += 1;
      } else {
        skippedRecentlySent += 1;
      }
    } else {
      const list = milestoneItemsByCase.get(item.caseId) ?? [];
      list.push(item);
      milestoneItemsByCase.set(item.caseId, list);
    }
  }

  for (const [caseId, caseItems] of milestoneItemsByCase.entries()) {
    const itemByMilestone = new Map<string, DueFollowUpReminderItem>();
    for (const item of caseItems) {
      const key = item.id.split(':')[1];
      if (key) itemByMilestone.set(key, item);
    }
    if (itemByMilestone.size === 0) continue;

    const outcome = await runInTransaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM cases WHERE id = ${caseId} FOR UPDATE`;
      }
      const c = await tx.case.findUnique({
        where: { id: caseId },
        select: { postReturnFollowUps: true },
      });
      if (!Array.isArray(c?.postReturnFollowUps)) {
        return { sent: 0, skipped: 0 };
      }

      const notifications: {
        userId: string;
        channel: 'IN_APP';
        title: string;
        body: string;
        triggerEvent: string;
      }[] = [];
      let sent = 0;
      let skipped = 0;

      const nextList = c.postReturnFollowUps.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const obj = entry as RawMilestone;
        if (typeof obj.milestone !== 'string') return entry;
        const matchedItem = itemByMilestone.get(obj.milestone);
        if (!matchedItem) return entry;

        if (obj.status === 'REVIEWED' || obj.status === 'SUBMITTED') {
          return entry;
        }
        if (!params.force && typeof obj.remindedAt === 'string') {
          const elapsed = now.getTime() - new Date(obj.remindedAt).getTime();
          if (Number.isFinite(elapsed) && elapsed < cooldownMs) {
            skipped += 1;
            return entry;
          }
        }

        sent += 1;
        notifications.push(...buildNotificationsForItem(matchedItem));
        return {
          ...obj,
          remindedAt: now.toISOString(),
          reminderCount: (typeof obj.reminderCount === 'number' ? obj.reminderCount : 0) + 1,
        };
      });

      if (sent > 0) {
        await tx.case.update({
          where: { id: caseId },
          data: { postReturnFollowUps: nextList as unknown as object },
        });
        await tx.notification.createMany({ data: notifications });
      }

      return { sent, skipped };
    });

    dispatchedCount += outcome.sent;
    skippedRecentlySent += outcome.skipped;
  }

  await createAuditLog({
    actorId: params.actorId,
    action: AUDIT_ACTIONS.DISPATCH_REMINDERS,
    entityType: 'FollowUpReminderSweep',
    entityId: now.toISOString().slice(0, 10),
    newValue: {
      windowDays: params.windowDays ?? 2,
      dispatchedCount,
      skippedRecentlySent,
      emailStatus: 'QUEUED_NO_PROVIDER',
    },
    ipAddress: params.ipAddress ?? undefined,
    route: '/api/v1/reminders/follow-ups/dispatch',
  });

  return {
    dispatchedCount,
    skippedRecentlySent,
    emailStatus: 'QUEUED_NO_PROVIDER',
    whatsappStatus: 'MANUAL_DEEP_LINK',
  };
}
