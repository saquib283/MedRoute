import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { verifyAuditChainIntegrity } from '@/lib/legal/audit-chain';
import { createAuditLog } from '@/lib/api/audit-logger';

const VERIFY_RATE_WINDOW_MS = 5 * 60 * 1000;
const VERIFY_MAX_REQUESTS = 5;
const auditVerifyRateLimiter = createSlidingWindowStore();
let isAuditVerifyInFlight = false;

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required for audit verification', 403);
    }

    const retryAfterSec = auditVerifyRateLimiter.check(
      authUser!.userId,
      VERIFY_MAX_REQUESTS,
      VERIFY_RATE_WINDOW_MS
    );
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many audit verification requests. Please try again shortly.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    if (isAuditVerifyInFlight) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'Audit chain verification is already in progress. Please wait for it to finish.',
        409
      );
    }

    isAuditVerifyInFlight = true;
    let verificationResult;
    try {
      verificationResult = await verifyAuditChainIntegrity();
    } finally {
      isAuditVerifyInFlight = false;
    }

    // Log the integrity check itself
    await createAuditLog({
      actorId: authUser!.userId,
      action: 'AUDIT_CHAIN_INTEGRITY_CHECK',
      entityType: 'SystemAuditChain',
      entityId: 'ALL',
      newValue: {
        isValid: verificationResult.isValid,
        totalChecked: verificationResult.totalChecked,
        tamperedCount: verificationResult.tamperedCount,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'POST',
      route: '/api/v1/admin/compliance/audit-verify',
      status: verificationResult.isValid ? 'SUCCESS' : 'ALERT_TAMPERING_DETECTED',
    });

    return apiSuccess({ verification: verificationResult });
  } catch (err) {
    console.error('Audit verification error:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to verify audit chain', 500);
  }
}
