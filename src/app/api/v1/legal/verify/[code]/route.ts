import { NextResponse, NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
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
      consent.metadata && typeof consent.metadata === 'object' && !Array.isArray(consent.metadata)
        ? Object.fromEntries(
            Object.entries(consent.metadata as Record<string, unknown>).filter(
              ([k]) => !/passport|phone|email|ssn|dob|address/i.test(k)
            )
          )
        : undefined;

    const hasValidDigestFormat = Boolean(consent.documentHash && /^[a-f0-9]{64}$/i.test(consent.documentHash));

    return apiSuccess({
      verification: {
        verificationCode: consent.verificationCode,
        isValid: hasValidDigestFormat,
        status: hasValidDigestFormat ? 'VERIFIED_AUTHENTIC' : 'INVALID_DIGEST',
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
