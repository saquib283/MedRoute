/**
 * Afzal Healthcare — POST /api/v1/auth/login
 * Email + password login with 2FA enforcement for Manager/Admin (FR-AUTH-01).
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyPassword, hashPassword } from '@/lib/auth/password';
import { signAccessToken, signRefreshToken } from '@/lib/auth/jwt';
import { loginSchema } from '@/lib/validation/schemas';
import { apiSuccess, apiError, validationError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { setAuthCookies, getClientIP } from '@/lib/api/auth-helper';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, isSupportedLocale, normalizeLocale } from '@/i18n/config';

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 20;
const loginAttempts = new Map<string, number[]>();
let dummyPasswordHashPromise: Promise<string> | null = null;

function getDummyPasswordHash(): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashPassword('MedRoute-Dummy-Timing-Guard-!2026');
  }
  return dummyPasswordHashPromise;
}

function checkLoginRateLimit(key: string): number | null {
  const now = Date.now();
  const cutoff = now - LOGIN_RATE_WINDOW_MS;
  if (loginAttempts.size > 2000) {
    for (const [k, ts] of loginAttempts.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) loginAttempts.delete(k);
      else loginAttempts.set(k, fresh);
    }
  }
  const recent = (loginAttempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= LOGIN_MAX_ATTEMPTS) {
    loginAttempts.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + LOGIN_RATE_WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  loginAttempts.set(key, recent);
  return null;
}

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    // Validate input
    const result = loginSchema.safeParse(body);
    if (!result.success) {
      return validationError(result.error.flatten().fieldErrors);
    }

    const { email, password } = result.data;
    const normalizedEmail = email.trim().toLowerCase();

    const rateKey = `${getClientIP(request)}:${normalizedEmail}`;
    const retryAfterSec = checkLoginRateLimit(rateKey);
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many login attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    // Find user
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      await verifyPassword(password, await getDummyPasswordHash());
      return apiError(
        ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid email or password',
        401
      );
    }

    // Verify password BEFORE checking isActive so disabled status is never leaked without valid credentials
    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      return apiError(
        ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid email or password',
        401
      );
    }

    // Check if account is active
    if (!user.isActive) {
      return apiError(
        ERROR_CODES.ACCOUNT_DISABLED,
        'Account is disabled. Contact support.',
        403
      );
    }

    // Check System Maintenance Mode
    const { checkMaintenanceActive } = await import('@/lib/services/system-settings.service');
    const isMaintenance = await checkMaintenanceActive(user.role);
    if (isMaintenance) {
      return apiError(
        ERROR_CODES.MAINTENANCE_MODE,
        'System is currently undergoing scheduled maintenance. Please try again later.',
        503
      );
    }

    // Check if 2FA is required (Manager/Admin roles) per HIPAA § 164.312(d)
    // Mandatory unless explicitly disabled outside production via DISABLE_DEV_2FA=true
    const dev2FABypass =
      process.env.DISABLE_DEV_2FA === 'true' &&
      process.env.NODE_ENV !== 'production';
    const requires2FA =
      !dev2FABypass &&
      (user.role === 'ADMIN' ||
       user.role === 'MANAGER');


    if (requires2FA && user.totpEnabled) {
      // Don't issue tokens yet — require TOTP verification
      // Return a temporary session ID for the 2FA flow
      const tempSession = crypto.randomUUID();

      // Store temp session in a short-lived record (we'll use the token field)
      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          token: `2fa_${tempSession}`,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 minutes
        },
      });

      return apiSuccess({
        requires2FA: true,
        tempSessionId: tempSession,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        },
      });
    }

    // If 2FA is required but not set up yet, force setup
    if (requires2FA && !user.totpEnabled) {
      const tempSession = crypto.randomUUID();

      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          token: `2fa_setup_${tempSession}`,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
        },
      });

      return apiSuccess({
        requires2FASetup: true,
        tempSessionId: tempSession,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        },
      });
    }

    // No 2FA required (Patient role) — issue tokens directly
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
        hospitalId: user.hospitalId ?? null,
        hotelId: user.hotelId ?? null,
        fullName: user.fullName,
      }),
      signRefreshToken({
        userId: user.id,
        tokenId: refreshTokenRecord.id,
      }),
    ]);

    await setAuthCookies(accessToken, refreshToken);

    const cookieStore = await cookies();
    const resolvedLocale = normalizeLocale(user.preferredLocale);
    if (
      isSupportedLocale(user.preferredLocale) &&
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
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        hospitalId: user.hospitalId ?? null,
        hotelId: user.hotelId ?? null,
        preferredLocale: resolvedLocale,
      },
      accessToken,
      refreshToken,
    });
  } catch (error) {
    console.error('[Login Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Login failed', 500);
  }
}
