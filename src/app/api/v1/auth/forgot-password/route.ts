/**
 * Afzal Healthcare — POST /api/v1/auth/forgot-password
 * Issues a DB-backed 6-digit password reset OTP with rate limiting.
 */

import { NextRequest } from 'next/server';
import { otpRequestSchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, badRequest, validationError, tooManyRequests } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { getClientIP } from '@/lib/api/auth-helper';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { requestPasswordResetOtp } from '@/lib/services/password-reset.service';

const FORGOT_IP_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_IP_MAX_REQUESTS = 10;
const forgotIpLimiter = createSlidingWindowStore();

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIP(request);
    if (clientIp !== 'unknown') {
      const retryAfterSec = forgotIpLimiter.check(
        clientIp,
        FORGOT_IP_MAX_REQUESTS,
        FORGOT_IP_WINDOW_MS
      );
      if (retryAfterSec !== null) {
        const res = tooManyRequests('Too many reset requests. Please try again in 15 minutes.');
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

    const result = otpRequestSchema.safeParse(body);
    if (!result.success) {
      return validationError(result.error.flatten().fieldErrors);
    }

    const { rateLimited, deliveryUnavailable } = await requestPasswordResetOtp(result.data.email);
    if (deliveryUnavailable) {
      return apiError(
        ERROR_CODES.SERVICE_UNAVAILABLE,
        'Password reset service is temporarily unavailable. Please contact support.',
        503
      );
    }
    if (rateLimited) {
      return tooManyRequests('Too many reset requests. Please try again in 15 minutes.');
    }

    return apiSuccess({
      message: 'If an account exists with that email, a verification code has been sent.',
    });
  } catch (error) {
    console.error('[Forgot Password Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to process password reset request', 500);
  }
}
