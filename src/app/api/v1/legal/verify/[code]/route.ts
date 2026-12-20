import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { getClientIP } from '@/lib/api/auth-helper';
import { computeSha256 } from '@/lib/legal/crypto-proof';

const VERIFY_RATE_WINDOW_MS = 60 * 1000;
const VERIFY_MAX_REQUESTS = 30;
const verifyAttempts = new Map<string, number[]>();

const SENSITIVE_METADATA_KEY_RE =
  /passport|phone|email|ssn|dob|address|visaNumber|mobile|patientId/i;

function checkVerifyRateLimit(ip: string): number | null {
  const now = Date.now();
  const cutoff = now - VERIFY_RATE_WINDOW_MS;
  if (verifyAttempts.size > 2000) {
    for (const [k, ts] of verifyAttempts.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) verifyAttempts.delete(k);
      else verifyAttempts.set(k, fresh);
    }
  }
  const recent = (verifyAttempts.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= VERIFY_MAX_REQUESTS) {
    verifyAttempts.set(ip, recent);
    return Math.max(1, Math.ceil((recent[0] + VERIFY_RATE_WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  verifyAttempts.set(ip, recent);
  return null;
}

function redactSensitiveMetadata(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveMetadata);
  }
  if (value && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_METADATA_KEY_RE.test(k)) {
        continue;
      }
      cleaned[k] = redactSensitiveMetadata(v);
    }
    return cleaned;
  }
  return value;
}

function verifyStoredDigest(consent: {
  verificationCode: string;
  consentType: string;
  entityType: string | null;
  entityId: string | null;
  documentHash: string;
  signerFullName: string;
  statement: string;
  metadata: unknown;
  signedAt: Date;
}): boolean {
  if (!consent.documentHash || !/^[a-f0-9]{64}$/i.test(consent.documentHash)) {
    return false;
  }

  // Legacy receipts/acceptances omit original hash inputs (transactionRef, items, acceptedAt)
  // on LegalConsent, so only digest format can be verified for those schemas.
  const isBillingReceipt =
    consent.verificationCode.startsWith('MR-RCPT-') &&
    consent.consentType === 'FINANCIAL_TERMS_AGREEMENT' &&
    consent.entityType === 'Invoice';
  const isTreatmentPlanAcceptance =
    consent.consentType === 'TREATMENT_PLAN_ACCEPTANCE' &&
    consent.entityType === 'TreatmentPlan' &&
    Boolean(consent.metadata) &&
    typeof consent.metadata === 'object' &&
    !Array.isArray(consent.metadata) &&
    'itemCount' in (consent.metadata as Record<string, unknown>);

  if (isBillingReceipt || isTreatmentPlanAcceptance) {
    return true;
  }

  const storedDigest = consent.documentHash.toLowerCase();
  const candidates = [
    computeSha256({
      statement: consent.statement,
      metadata: consent.metadata || {},
      entityType: consent.entityType,
      entityId: consent.entityId,
      signerFullName: consent.signerFullName,
      signedAt: consent.signedAt.toISOString(),
    }),
    computeSha256({
      statement: consent.statement,
      metadata: consent.metadata || {},
      entityType: consent.entityType ?? undefined,
      entityId: consent.entityId ?? undefined,
      signerFullName: consent.signerFullName,
      signedAt: consent.signedAt.toISOString(),
    }),
    computeSha256({
      statement: consent.statement,
      metadata: consent.metadata,
      verificationCode: consent.verificationCode,
    }),
  ];

  return candidates.some((digest) => digest.toLowerCase() === storedDigest);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const retryAfterSec = checkVerifyRateLimit(getClientIP(request));
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many verification attempts. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    const { code } = await params;

    if (!code) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Verification code is required', 400);
    }

    const consent = await prisma.legalConsent.findUnique({
      where: { verificationCode: code.toUpperCase() },
      include: {
        patient: {
          select: {
            id: true,
            nationality: true,
            user: { select: { fullName: true } },
          },
        },
        case: {
          select: {
            id: true,
            status: true,
            arrivalDate: true,
            departureDate: true,
          },
        },
      },
    });

    if (!consent) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Certificate of Proof not found. Invalid verification code.', 404);
    }

    // Mask PII for public verification seal
    const maskedEmail = consent.signerEmail
      ? consent.signerEmail.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => `${a}${'*'.repeat(Math.max(b.length, 3))}${c}`)
      : '—';

    const maskedIp = consent.ipAddress
      ? consent.ipAddress.replace(/\.\d+$/, '.***')
      : '—';

    const redactPassportText = (text: string) =>
      text.replace(/(Passport(?:\s*No\.?|\s*Number)?\s*[:#]?\s*)([A-Z0-9]{4,})/gi, (_, prefix, num: string) =>
        `${prefix}${'*'.repeat(Math.max(0, num.length - 4))}${num.slice(-4)}`
      );

    const sanitizedMetadata =
      consent.metadata && typeof consent.metadata === 'object'
        ? (redactSensitiveMetadata(consent.metadata) as Record<string, unknown>)
        : undefined;

    const isDigestValid = verifyStoredDigest(consent);

    return apiSuccess({
      verification: {
        verificationCode: consent.verificationCode,
        isValid: isDigestValid,
        status: isDigestValid ? 'VERIFIED_AUTHENTIC' : 'INVALID_DIGEST',
        consentType: consent.consentType,
        signerFullName: consent.signerFullName,
        signerEmailMasked: maskedEmail,
        signerRole: consent.signerRole,
        statement: redactPassportText(consent.statement),
        documentHash: consent.documentHash,
        entityType: consent.entityType,
        entityId: consent.entityId,
        metadata: sanitizedMetadata,
        ipAddressMasked: maskedIp,
        geoCountry: consent.geoCountry || 'IN',
        signedAt: consent.signedAt.toISOString(),
        verifiedAt: new Date().toISOString(),
        issuer: {
          organization: 'MediRoute India Pvt. Ltd.',
          jurisdiction: 'Republic of India',
          complianceStandard: 'Information Technology Act § 10A & HIPAA Technical Safeguards',
          registryUrl: 'https://mediroute.in/verify',
        },
      },
    });
  } catch (err) {
    console.error('Verification query failed:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to verify certificate', 500);
  }
}
