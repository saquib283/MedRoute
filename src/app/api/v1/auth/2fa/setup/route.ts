/**
 * Afzal Healthcare — POST /api/v1/auth/2fa/setup
 * Generates a TOTP secret and QR URI for Manager/Admin 2FA setup.
 */

import { NextRequest } from 'next/server';
import QRCode from 'qrcode';
import prisma from '@/lib/prisma';
import { generateTOTPSecret, encrypt } from '@/lib/auth';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { getClientIP } from '@/lib/api/auth-helper';

const SETUP_RATE_WINDOW_MS = 15 * 60 * 1000;
const SETUP_MAX_ATTEMPTS = 10;
const setupAttempts = new Map<string, number[]>();

function checkSetupRateLimit(key: string): number | null {
  const now = Date.now();
  const cutoff = now - SETUP_RATE_WINDOW_MS;
  if (setupAttempts.size > 2000) {
    for (const [k, ts] of setupAttempts.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) setupAttempts.delete(k);
      else setupAttempts.set(k, fresh);
    }
  }
  const recent = (setupAttempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= SETUP_MAX_ATTEMPTS) {
    setupAttempts.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + SETUP_RATE_WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  setupAttempts.set(key, recent);
  return null;
}

export async function POST(request: NextRequest) {
  try {
    let body: { tempSessionId?: string };
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    const { tempSessionId } = body;

    if (!tempSessionId || typeof tempSessionId !== 'string' || !tempSessionId.trim()) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Temp session ID is required', 400);
    }
    const trimmedSessionId = tempSessionId.trim();

    const sessionRetryAfter = checkSetupRateLimit(`session:${trimmedSessionId}`);
    if (sessionRetryAfter !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many setup attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(sessionRetryAfter));
      return res;
    }

    const clientIp = getClientIP(request);
    if (clientIp !== 'unknown') {
      const ipRetryAfter = checkSetupRateLimit(`ip:${clientIp}`);
      if (ipRetryAfter !== null) {
        const res = apiError(
          ERROR_CODES.RATE_LIMIT_EXCEEDED,
          'Too many setup attempts. Please try again later.',
          429
        );
        res.headers.set('Retry-After', String(ipRetryAfter));
        return res;
      }
    }

    // Find the temporary 2FA setup session
    const tempSession = await prisma.refreshToken.findFirst({
      where: {
        token: `2fa_setup_${trimmedSessionId}`,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!tempSession) {
      return apiError(ERROR_CODES.TOKEN_EXPIRED, 'Setup session expired. Please login again.', 401);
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

    // Check if 2FA is already enabled
    if (tempSession.user.totpEnabled) {
      return apiError(ERROR_CODES.TOTP_ALREADY_ENABLED, '2FA is already enabled', 409);
    }

    // Generate TOTP secret
    const { secret, uri } = generateTOTPSecret(tempSession.user.email);

    // Atomically store the secret only while 2FA remains disabled (prevents overwriting active TOTP)
    const updated = await prisma.user.updateMany({
      where: { id: tempSession.userId, totpEnabled: false },
      data: { totpSecret: encrypt(secret) },
    });
    if (updated.count === 0) {
      return apiError(ERROR_CODES.TOTP_ALREADY_ENABLED, '2FA is already enabled', 409);
    }

    // Generate QR code locally on the server so the TOTP secret never leaves to a third party
    const qrCodeDataUrl = await QRCode.toDataURL(uri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    return apiSuccess({
      totpUri: uri,  // Provisioning URI fallback
      secret,        // Manual entry fallback
      qrCodeDataUrl, // PNG data URL for instant scanning
    });
  } catch (error) {
    console.error('[2FA Setup Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, '2FA setup failed', 500);
  }
}
