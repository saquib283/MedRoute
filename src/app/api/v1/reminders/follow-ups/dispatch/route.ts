/**
 * Afzal Healthcare — Follow-Up Reminder Sweep Dispatch API
 * POST /api/v1/reminders/follow-ups/dispatch
 * Callable by an authenticated ADMIN session OR automated VPS cron presenting
 * `x-cron-secret` matching `process.env.CRON_SECRET` via timingSafeEqual.
 */

import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError, apiSuccess } from '@/lib/api/response';
import prisma from '@/lib/prisma';
import { dispatchDueFollowUpReminders } from '@/lib/services/follow-up-reminders.service';

function isValidCronSecret(request: NextRequest): boolean {
  const configured = process.env.CRON_SECRET?.trim();
  const provided = request.headers.get('x-cron-secret')?.trim();
  if (!configured || !provided) return false;
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    let actorId: string | null = null;
    if (isValidCronSecret(request)) {
      const systemAdmin = await prisma.user.findFirst({
        where: { role: 'ADMIN', isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (!systemAdmin) {
        return apiError(
          ERROR_CODES.INTERNAL_ERROR,
          'No active admin user available to attribute cron sweep',
          500
        );
      }
      actorId = systemAdmin.id;
    } else {
      const { user: authUser, error } = requireAuth(request);
      if (error) return error;
      if (authUser!.role !== 'ADMIN') {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'Admin access or valid cron secret required',
          403
        );
      }
      actorId = authUser!.userId;
    }

    const parsedBody = await parseJsonBody(request).catch(() => null);
    const data =
      parsedBody && parsedBody.ok && parsedBody.data && typeof parsedBody.data === 'object'
        ? (parsedBody.data as { windowDays?: unknown; force?: unknown })
        : {};
    const rawWindow = Number(data.windowDays ?? 2);
    const windowDays = Number.isFinite(rawWindow) ? Math.min(30, Math.max(1, rawWindow)) : 2;
    const force = data.force === true;

    const result = await dispatchDueFollowUpReminders({
      actorId,
      windowDays,
      force,
      ipAddress: getClientIP(request),
    });

    return apiSuccess(result);
  } catch (err) {
    console.error('[Follow-Up Reminders Dispatch Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to dispatch follow-up reminders', 500);
  }
}
