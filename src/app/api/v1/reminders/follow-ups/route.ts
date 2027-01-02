/**
 * Afzal Healthcare — Follow-Up Due-Date Reminders API
 * GET /api/v1/reminders/follow-ups?windowDays=7
 * Scoped strictly to MANAGER's assigned cohort or all cases for ADMIN.
 */

import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/api/auth-helper';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError, apiSuccess } from '@/lib/api/response';
import { collectDueFollowUpReminders } from '@/lib/services/follow-up-reminders.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Staff access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const rawWindow = Number(searchParams.get('windowDays') || '7');
    const windowDays = Number.isFinite(rawWindow) ? rawWindow : 7;

    const result = await collectDueFollowUpReminders({
      userId: authUser!.userId,
      role: authUser!.role,
      windowDays,
    });
    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }
    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Follow-Up Reminders GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load follow-up reminders', 500);
  }
}
