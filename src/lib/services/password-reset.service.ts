/**
 * Afzal Healthcare — Password Reset Service
 * DB-backed OTP password recovery with uniform rate limiting and atomic token consumption.
 */

import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/auth/password';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { ERROR_CODES } from '@/lib/api/errors';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { normalizeLocale, type AppLocale } from '@/i18n/config';

const OTP_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 3;
const MAX_VERIFY_ATTEMPTS = 5;
const WEBHOOK_TIMEOUT_MS = 8000;
const MIN_REQUEST_RESPONSE_MS = 250;

const rateLimitStore = createSlidingWindowStore({
  pruneThreshold: 1000,
  maxEntries: 5000,
});

/**
 * Clear the in-memory rate-limit store (for unit tests only).
 */
export function resetRateLimitStoreForTests(): void {
  rateLimitStore.reset();
}

async function waitForMinimumDuration(startedAtMs: number): Promise<void> {
  if (process.env.NODE_ENV === 'test') return;
  const elapsed = Date.now() - startedAtMs;
  const remaining = MIN_REQUEST_RESPONSE_MS - elapsed;
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

function buildPasswordResetCopy(otp: string, locale: AppLocale) {
  if (locale === 'uz') {
    return {
      subject: 'Afzal Healthcare — Parolni tiklash tasdiqlash kodi',
      message: `Parolni tiklash uchun bir martalik tasdiqlash kodingiz: ${otp}. Kod 5 daqiqa davomida amal qiladi.`,
    };
  }
  if (locale === 'ru') {
    return {
      subject: 'Afzal Healthcare — Код подтверждения для сброса пароля',
      message: `Ваш одноразовый код для сброса пароля: ${otp}. Код действителен 5 минут.`,
    };
  }
  return {
    subject: 'Afzal Healthcare — Password Reset Verification Code',
    message: `Your one-time verification code to reset your password is: ${otp}. It expires in 5 minutes.`,
  };
}

/**
 * Dispatch a password reset OTP via configured webhook, or log safely per environment.
 */
async function sendPasswordResetEmail(
  email: string,
  otp: string,
  locale: AppLocale = 'en'
): Promise<void> {
  const { subject, message } = buildPasswordResetCopy(otp, locale);
  const webhookUrl = process.env.PASSWORD_RESET_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    const body = JSON.stringify({
      to: email,
      otp,
      locale,
      subject,
      message,
      purpose: 'PASSWORD_RESET',
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const bearerToken = process.env.PASSWORD_RESET_WEBHOOK_TOKEN?.trim();
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    const hmacSecret = process.env.PASSWORD_RESET_WEBHOOK_SECRET?.trim();
    if (hmacSecret) {
      const signature = crypto
        .createHmac('sha256', hmacSecret)
        .update(body)
        .digest('hex');
      headers['X-Webhook-Signature'] = `sha256=${signature}`;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Password reset webhook failed with HTTP ${res.status}`);
    }
    return;
  }

  if (process.env.NODE_ENV === 'development') {
    console.info(`[DEV OTP][${locale.toUpperCase()}] Password reset code for ${email}: ${otp}`);
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    console.error(
      '[CRITICAL][PasswordReset] PASSWORD_RESET_WEBHOOK_URL is not configured in production; OTP email was NOT dispatched!'
    );
    throw new Error('PASSWORD_RESET_DELIVERY_UNCONFIGURED');
  }
}

/**
 * Compute a user-salted SHA-256 hex digest for a password reset OTP.
 */
export function hashResetOtp(userId: string, otp: string): string {
  return crypto.createHash('sha256').update(`${userId}:${otp}`).digest('hex');
}

/**
 * Verify a candidate OTP against a stored hash in constant time.
 */
export function verifyResetOtpHash(userId: string, otp: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashResetOtp(userId, otp), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Issue a 6-digit password reset OTP with uniform sliding-window rate limiting across all emails.
 */
export async function requestPasswordResetOtp(
  email: string
): Promise<{ rateLimited: boolean; deliveryUnavailable?: boolean }> {
  const startedAtMs = Date.now();
  const normalizedEmail = email.toLowerCase().trim();

  // Fail closed in production BEFORE user lookup so missing webhook never leaks account existence
  if (process.env.NODE_ENV === 'production' && !process.env.PASSWORD_RESET_WEBHOOK_URL?.trim()) {
    console.error(
      '[CRITICAL][PasswordReset] PASSWORD_RESET_WEBHOOK_URL is not configured in production; rejecting password reset request.'
    );
    return { rateLimited: false, deliveryUnavailable: true };
  }

  const windowStart = startedAtMs - RATE_WINDOW_MS;
  const retryAfter = rateLimitStore.check(
    normalizedEmail,
    MAX_REQUESTS_PER_WINDOW,
    RATE_WINDOW_MS,
    startedAtMs
  );

  if (retryAfter !== null) {
    return { rateLimited: true };
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || !user.isActive) {
    // Perform dummy hash work and enforce uniform minimum duration to reduce timing enumeration
    hashResetOtp('dummy-user-id', String(crypto.randomInt(100000, 1000000)));
    await waitForMinimumDuration(startedAtMs);
    return { rateLimited: false };
  }

  const recentCount = await prisma.passwordResetToken.count({
    where: {
      userId: user.id,
      createdAt: { gt: new Date(windowStart) },
    },
  });

  if (recentCount >= MAX_REQUESTS_PER_WINDOW) {
    // Return uniform non-rate-limited response so DB counts cannot leak account existence
    hashResetOtp(user.id, String(crypto.randomInt(100000, 1000000)));
    await waitForMinimumDuration(startedAtMs);
    return { rateLimited: false };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashResetOtp(user.id, otp);

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        otpHash,
        expiresAt: new Date(startedAtMs + OTP_TTL_MS),
      },
    }),
  ]);

  const locale = normalizeLocale(
    (user as { preferredLocale?: string | null }).preferredLocale
  );
  await sendPasswordResetEmail(user.email, otp, locale);
  await waitForMinimumDuration(startedAtMs);

  return { rateLimited: false };
}

/**
 * Verify a password reset OTP atomically, update the password hash, revoke refresh tokens, and log the audit event.
 */
export async function completePasswordReset(input: {
  email: string;
  otp: string;
  newPassword: string;
  ipAddress?: string;
}): Promise<{ ok: true } | { ok: false; code: string; message: string; status: number }> {
  const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase().trim() } });
  if (!user || !user.isActive) {
    return { ok: false, code: ERROR_CODES.OTP_INVALID, message: 'Invalid or expired verification code', status: 401 };
  }

  const tokenRecord = await prisma.passwordResetToken.findFirst({
    where: {
      userId: user.id,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!tokenRecord) {
    return { ok: false, code: ERROR_CODES.OTP_EXPIRED, message: 'Verification code expired or not found', status: 401 };
  }

  if (tokenRecord.attempts >= MAX_VERIFY_ATTEMPTS) {
    await prisma.passwordResetToken.updateMany({
      where: { id: tokenRecord.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return { ok: false, code: ERROR_CODES.OTP_EXPIRED, message: 'Too many invalid attempts. Request a new code.', status: 429 };
  }

  // Atomically reserve an attempt slot BEFORE checking OTP hash to prevent parallel brute-force races
  const attemptClaim = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        usedAt: null,
        attempts: { lt: MAX_VERIFY_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count === 0) {
      await tx.passwordResetToken.updateMany({
        where: { id: tokenRecord.id, usedAt: null, attempts: { gte: MAX_VERIFY_ATTEMPTS } },
        data: { usedAt: new Date() },
      });
    }
    return claimed.count;
  });

  if (attemptClaim === 0) {
    return { ok: false, code: ERROR_CODES.OTP_EXPIRED, message: 'Too many invalid attempts. Request a new code.', status: 429 };
  }

  if (!verifyResetOtpHash(user.id, input.otp, tokenRecord.otpHash)) {
    return { ok: false, code: ERROR_CODES.OTP_INVALID, message: 'Invalid verification code', status: 401 };
  }

  const passwordHash = await hashPassword(input.newPassword);

  const wasConsumed = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const consumed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        usedAt: null,
        attempts: { lte: MAX_VERIFY_ATTEMPTS },
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      return false;
    }

    await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });
    return true;
  });

  if (!wasConsumed) {
    return { ok: false, code: ERROR_CODES.OTP_EXPIRED, message: 'Verification code expired or not found', status: 401 };
  }

  await createAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.RESET_PASSWORD,
    entityType: 'User',
    entityId: user.id,
    ipAddress: input.ipAddress,
  });

  return { ok: true };
}
