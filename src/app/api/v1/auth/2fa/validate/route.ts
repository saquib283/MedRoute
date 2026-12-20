/**
 * Afzal Healthcare — POST /api/v1/auth/2fa/validate
 * Validates TOTP code during login flow and issues tokens.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyTOTP, decrypt, DecryptionTamperError } from '@/lib/auth';
import { signAccessToken, signRefreshToken } from '@/lib/auth/jwt';
import { totpVerifySchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, validationError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { setAuthCookies, getClientIP } from '@/lib/api/auth-helper';

const TWO_FA_RATE_WINDOW_MS = 15 * 60 * 1000;
const TWO_FA_MAX_ATTEMPTS = 20;
const twoFaAttempts = new Map<string, number[]>();

function checkTwoFaRateLimit(key: string): number | null {
  const now = Date.now();
  const cutoff = now - TWO_FA_RATE_WINDOW_MS;
  if (twoFaAttempts.size > 2000) {
    for (const [k, ts] of twoFaAttempts.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) twoFaAttempts.delete(k);
      else twoFaAttempts.set(k, fresh);
    }
  }
  const recent = (twoFaAttempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= TWO_FA_MAX_ATTEMPTS) {
    twoFaAttempts.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + TWO_FA_RATE_WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  twoFaAttempts.set(key, recent);
  return null;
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

    if (!tempSessionId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Temp session ID is required', 400);
    }

    const rateKey = `${getClientIP(request)}:${tempSessionId}`;
    const retryAfterSec = checkTwoFaRateLimit(rateKey);
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many verification attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    const result = totpVerifySchema.safeParse({ code });
    if (!result.success) {
      return validationError(result.error.flatten().fieldErrors);
    }

    // Find the temporary 2FA session (supports both regular 2FA and first-time 2FA setup)
    const tempSession = await prisma.refreshToken.findFirst({
      where: {
        token: { in: [`2fa_${tempSessionId}`, `2fa_setup_${tempSessionId}`] },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!tempSession) {
      return apiError(ERROR_CODES.TOKEN_EXPIRED, '2FA session expired. Please login again.', 401);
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
      decryptedSecret = decrypt(tempSession.user.totpSecret);
    } catch (err) {
      if (err instanceof DecryptionTamperError) {
        console.error('[2FA Validate Error] Tampered TOTP secret detected for user', tempSession.userId);
        return apiError(ERROR_CODES.INTERNAL_ERROR, '2FA configuration integrity check failed', 500);
      }
      throw err;
    }

    const isValid = verifyTOTP(result.data.code, decryptedSecret);
    if (!isValid) {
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

    return apiSuccess({
      user: {
        id: tempSession.user.id,
        email: tempSession.user.email,
        fullName: tempSession.user.fullName,
        role: tempSession.user.role,
        hospitalId: tempSession.user.hospitalId ?? null,
        hotelId: tempSession.user.hotelId ?? null,
      },
      accessToken,
      refreshToken,
    });
  } catch (error) {
    console.error('[2FA Validate Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, '2FA validation failed', 500);
  }
}
