/**
 * Afzal Healthcare — POST /api/v1/auth/2fa/validate
 * Validates TOTP code during login flow and issues tokens.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyTOTP, decryptStrict, DecryptionTamperError } from '@/lib/auth';
import { signAccessToken, signRefreshToken } from '@/lib/auth/jwt';
import { totpVerifySchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, validationError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { setAuthCookies } from '@/lib/api/auth-helper';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, isSupportedLocale, normalizeLocale } from '@/i18n/config';

const TWO_FA_RATE_WINDOW_MS = 15 * 60 * 1000;
const TWO_FA_USER_MAX_ATTEMPTS = 20;
const TWO_FA_SESSION_MAX_ATTEMPTS = 5;
const twoFaUserAttempts = new Map<string, number[]>();
const twoFaSessionAttempts = new Map<string, number[]>();

function checkSlidingWindow(
  store: Map<string, number[]>,
  key: string,
  maxAttempts: number
): { retryAfterSec: number | null; count: number } {
  const now = Date.now();
  const cutoff = now - TWO_FA_RATE_WINDOW_MS;
  if (store.size > 2000) {
    for (const [k, ts] of store.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) store.delete(k);
      else store.set(k, fresh);
    }
  }
  const recent = (store.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= maxAttempts) {
    store.set(key, recent);
    return {
      retryAfterSec: Math.max(1, Math.ceil((recent[0] + TWO_FA_RATE_WINDOW_MS - now) / 1000)),
      count: recent.length,
    };
  }
  recent.push(now);
  store.set(key, recent);
  return { retryAfterSec: null, count: recent.length };
}

export async function POST(request: NextRequest) {
  try {
    let body: { tempSessionId?: string; code?: string };
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const { tempSessionId, code } = body;

    if (!tempSessionId || typeof tempSessionId !== 'string' || !tempSessionId.trim()) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Temp session ID is required', 400);
    }
    const trimmedSessionId = tempSessionId.trim();

    // Enforce per-tempSessionId cap before lookup and revoke the temp session on excess
    const sessionLimit = checkSlidingWindow(
      twoFaSessionAttempts,
      trimmedSessionId,
      TWO_FA_SESSION_MAX_ATTEMPTS
    );
    if (sessionLimit.retryAfterSec !== null) {
      await prisma.refreshToken.updateMany({
        where: {
          token: { in: [`2fa_${trimmedSessionId}`, `2fa_setup_${trimmedSessionId}`] },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many verification attempts. Please login again.',
        429
      );
      res.headers.set('Retry-After', String(sessionLimit.retryAfterSec));
      return res;
    }

    const result = totpVerifySchema.safeParse({ code });
    if (!result.success) {
      return validationError(result.error.flatten().fieldErrors);
    }

    // Find the temporary 2FA session (supports both regular 2FA and first-time 2FA setup)
    const tempSession = await prisma.refreshToken.findFirst({
      where: {
        token: { in: [`2fa_${trimmedSessionId}`, `2fa_setup_${trimmedSessionId}`] },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!tempSession) {
      return apiError(ERROR_CODES.TOKEN_EXPIRED, '2FA session expired. Please login again.', 401);
    }

    // Enforce account-level rate limit keyed by userId across all temp sessions
    const userLimit = checkSlidingWindow(
      twoFaUserAttempts,
      tempSession.userId,
      TWO_FA_USER_MAX_ATTEMPTS
    );
    if (userLimit.retryAfterSec !== null) {
      await prisma.refreshToken.updateMany({
        where: { id: tempSession.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many verification attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(userLimit.retryAfterSec));
      return res;
    }

    if (!tempSession.user.isActive) {
      return apiError(ERROR_CODES.ACCOUNT_DISABLED, 'Account is disabled. Contact support.', 403);
    }

    const { checkMaintenanceActive } = await import('@/lib/services/system-settings.service');
    if (await checkMaintenanceActive(tempSession.user.role)) {
      return apiError(
        ERROR_CODES.MAINTENANCE_MODE,
        'System is currently undergoing scheduled maintenance. Please try again later.',
        503
      );
    }

    // Verify TOTP code
    if (!tempSession.user.totpSecret) {
      return apiError(ERROR_CODES.TOTP_INVALID, '2FA is not configured', 400);
    }

    let decryptedSecret: string;
    try {
      decryptedSecret = decryptStrict(tempSession.user.totpSecret);
    } catch (err) {
      if (err instanceof DecryptionTamperError) {
        console.error('[2FA Validate Error] Tampered TOTP secret detected for user', tempSession.userId);
        return apiError(ERROR_CODES.INTERNAL_ERROR, '2FA configuration integrity check failed', 500);
      }
      throw err;
    }

    const isValid = verifyTOTP(result.data.code, decryptedSecret);
    if (!isValid) {
      if (sessionLimit.count >= TWO_FA_SESSION_MAX_ATTEMPTS) {
        await prisma.refreshToken.updateMany({
          where: { id: tempSession.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return apiError(ERROR_CODES.TOTP_INVALID, 'Invalid authentication code', 401);
    }

    // Atomically revoke the temp session, enable 2FA, and issue a 7-day refresh token
    const refreshTokenRecord = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: tempSession.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (revoked.count !== 1) {
        return null;
      }

      await tx.user.update({
        where: { id: tempSession.userId },
        data: { totpEnabled: true },
      });

      return tx.refreshToken.create({
        data: {
          userId: tempSession.userId,
          token: crypto.randomUUID(),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    });

    if (!refreshTokenRecord) {
      return apiError(
        ERROR_CODES.TOKEN_EXPIRED,
        '2FA session already used or expired. Please login again.',
        401
      );
    }

    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken({
        userId: tempSession.user.id,
        role: tempSession.user.role,
        email: tempSession.user.email,
        hospitalId: tempSession.user.hospitalId ?? null,
        hotelId: tempSession.user.hotelId ?? null,
        fullName: tempSession.user.fullName,
      }),
      signRefreshToken({
        userId: tempSession.userId,
        tokenId: refreshTokenRecord.id,
      }),
    ]);

    await setAuthCookies(accessToken, refreshToken);

    const cookieStore = await cookies();
    const resolvedLocale = normalizeLocale(tempSession.user.preferredLocale);
    if (
      isSupportedLocale(tempSession.user.preferredLocale) &&
      cookieStore.get(LOCALE_COOKIE)?.value !== resolvedLocale
    ) {
      cookieStore.set(LOCALE_COOKIE, resolvedLocale, {
        httpOnly: false,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
      });
    }

    return apiSuccess({
      user: {
        id: tempSession.user.id,
        email: tempSession.user.email,
        fullName: tempSession.user.fullName,
        role: tempSession.user.role,
        hospitalId: tempSession.user.hospitalId ?? null,
        hotelId: tempSession.user.hotelId ?? null,
        preferredLocale: resolvedLocale,
      },
      accessToken,
      refreshToken,
    });
  } catch (error) {
    console.error('[2FA Validate Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, '2FA validation failed', 500);
  }
}
