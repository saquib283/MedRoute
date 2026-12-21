/**
 * Afzal Healthcare — POST /api/v1/auth/register
 * Patient self-registration via transactional onboarding service.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { signAccessToken, signRefreshToken } from '@/lib/auth/jwt';
import { registerSchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, badRequest, validationError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { getClientIP, setAuthCookies } from '@/lib/api/auth-helper';
import { checkMaintenanceActive } from '@/lib/api/settings-helper';
import { onboardPatient } from '@/lib/services/onboarding.service';
import { LOCALE_COOKIE, normalizeLocale } from '@/i18n/config';

const REGISTER_RATE_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_MAX_PER_IP = 10;
const REGISTER_MAX_PER_EMAIL = 5;
const registerAttempts = new Map<string, number[]>();

function checkRegisterRateLimit(key: string, maxAttempts: number): number | null {
  const now = Date.now();
  const cutoff = now - REGISTER_RATE_WINDOW_MS;
  if (registerAttempts.size > 2000) {
    for (const [k, ts] of registerAttempts.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) registerAttempts.delete(k);
      else registerAttempts.set(k, fresh);
    }
  }
  const recent = (registerAttempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= maxAttempts) {
    registerAttempts.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + REGISTER_RATE_WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  registerAttempts.set(key, recent);
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const isMaintenance = await checkMaintenanceActive('PATIENT');
    if (isMaintenance) {
      return apiError(
        ERROR_CODES.MAINTENANCE_MODE,
        'System is currently undergoing scheduled maintenance. Please try again later.',
        503
      );
    }

    const clientIp = getClientIP(request);
    const ipRetryAfter = checkRegisterRateLimit(`ip:${clientIp}`, REGISTER_MAX_PER_IP);
    if (ipRetryAfter !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many registration attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(ipRetryAfter));
      return res;
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest('Invalid JSON body');
    }

    const result = registerSchema.safeParse(body);
    if (!result.success) {
      return validationError(result.error.flatten().fieldErrors);
    }

    const normalizedEmail = result.data.email.trim().toLowerCase();
    const emailRetryAfter = checkRegisterRateLimit(
      `email:${normalizedEmail}`,
      REGISTER_MAX_PER_EMAIL
    );
    if (emailRetryAfter !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many registration attempts for this email. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(emailRetryAfter));
      return res;
    }

    const onboardRes = await onboardPatient(
      { ...result.data, email: normalizedEmail },
      { ipAddress: clientIp }
    );

    if (!onboardRes.ok) {
      return apiError(onboardRes.code, onboardRes.message, onboardRes.status);
    }

    const { user } = onboardRes;

    const rawLocale =
      request.cookies.get(LOCALE_COOKIE)?.value ||
      request.headers.get('x-medroute-locale');
    const resolvedLocale = rawLocale ? normalizeLocale(rawLocale) : 'en';
    if (resolvedLocale !== 'en') {
      await prisma.user.update({
        where: { id: user.id },
        data: { preferredLocale: resolvedLocale },
      });
    }

    const refreshTokenRecord = await prisma.refreshToken.create({
      data: {
        userId: user.id,
        token: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken({
        userId: user.id,
        role: user.role,
        email: user.email,
        fullName: user.fullName,
      }),
      signRefreshToken({
        userId: user.id,
        tokenId: refreshTokenRecord.id,
      }),
    ]);

    await setAuthCookies(accessToken, refreshToken);

    return apiSuccess(
      {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          preferredLocale: resolvedLocale,
        },
        accessToken,
        refreshToken,
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('[Register Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Registration failed', 500);
  }
}
