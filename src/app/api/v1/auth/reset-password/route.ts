/**
 * Afzal Healthcare — POST /api/v1/auth/reset-password
 * Verifies OTP, updates password hash, revokes refresh tokens, and records an audit log entry.
 */

import { NextRequest } from 'next/server';
import { resetPasswordSchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, badRequest, tooManyRequests } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { getClientIP } from '@/lib/api/auth-helper';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { completePasswordReset } from '@/lib/services/password-reset.service';

const RESET_IP_WINDOW_MS = 15 * 60 * 1000;
const RESET_IP_MAX_REQUESTS = 15;
const resetIpLimiter = createSlidingWindowStore();

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIP(request);
    if (clientIp !== 'unknown') {
      const retryAfterSec = resetIpLimiter.check(
        clientIp,
        RESET_IP_MAX_REQUESTS,
        RESET_IP_WINDOW_MS
      );
      if (retryAfterSec !== null) {
        const res = tooManyRequests('Too many password reset attempts. Please try again later.');
        res.headers.set('Retry-After', String(retryAfterSec));
        return res;
      }
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest('Invalid JSON body');
    }

    const result = resetPasswordSchema.safeParse(body);
    if (!result.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        result.error.issues[0]?.message ?? 'Invalid reset request',
        400
      );
    }

    const outcome = await completePasswordReset({
      ...result.data,
      ipAddress: clientIp,
    });

    if (!outcome.ok) {
      return apiError(outcome.code, outcome.message, outcome.status);
    }

    return apiSuccess({ message: 'Password has been reset successfully.' });
  } catch (error) {
    console.error('[Reset Password Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to reset password', 500);
  }
}
