/**
 * Afzal Healthcare — Authenticated Marketing Site Ingestion Helper
 * Verifies X-Marketing-Key using constant-time comparison before trusting X-Visitor-IP
 * so server-to-server BFF submissions keep per-visitor rate limiting isolated.
 */

import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getClientIP } from '@/lib/api/auth-helper';

let warnedMissingSecretInProd = false;

function warnIfMissingSecretInProduction(): void {
  if (
    !warnedMissingSecretInProd &&
    process.env.NODE_ENV === 'production' &&
    !process.env.MARKETING_INGEST_SECRET?.trim()
  ) {
    warnedMissingSecretInProd = true;
    console.error(
      '[CRITICAL][MarketingIngest] MARKETING_INGEST_SECRET is not configured in production. ' +
        'Authenticated X-Marketing-Key / X-Visitor-IP forwarding is disabled; direct portal inquiries remain active.'
    );
  }
}

export function resolveTrustedVisitorIP(
  request: NextRequest
): { ok: true; ipAddress: string } | { ok: false } {
  warnIfMissingSecretInProduction();

  const providedKey = request.headers.get('x-marketing-key')?.trim();
  if (!providedKey) {
    return { ok: true, ipAddress: getClientIP(request) };
  }

  const configuredSecret = process.env.MARKETING_INGEST_SECRET?.trim();
  if (!configuredSecret) {
    return { ok: false };
  }

  const a = Buffer.from(providedKey);
  const b = Buffer.from(configuredSecret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false };
  }

  const forwardedVisitorIp = request.headers
    .get('x-visitor-ip')
    ?.split(',')[0]
    ?.trim();

  return {
    ok: true,
    ipAddress: forwardedVisitorIp || getClientIP(request),
  };
}
