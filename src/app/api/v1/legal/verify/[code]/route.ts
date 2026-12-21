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
  /^(?:_canonicalPayload)$|passport|phone|email|ssn|dob|address|visaNumber|mobile|patientId/i;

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function maskIpAddress(ip: string | null | undefined): string {
  if (!ip) return '—';
  const trimmed = ip.trim();
  if (!trimmed) return '—';
  if (trimmed.includes(':')) {
    if (/\.\d+$/.test(trimmed)) {
      return trimmed.replace(/\.\d+$/, '.***');
    }
    const parts = trimmed.split(':');
    if (parts.length <= 2) {
      return `${parts[0] || ''}:****`;
    }
    const keep = Math.min(3, Math.max(1, parts.length - 2));
    const prefix = parts.slice(0, keep).join(':');
    return prefix ? `${prefix}:****` : '::****';
  }
  return trimmed.replace(/\.\d+$/, '.***');
}

function stripCanonicalPayload(meta: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k !== '_canonicalPayload') {
      copy[k] = v;
    }
  }
  return copy;
}

function canonicalPayloadMatchesConsent(
  canonical: Record<string, unknown>,
  consent: {
    verificationCode: string;
    consentType: string;
    caseId: string | null;
    patientId: string;
    entityType: string | null;
    entityId: string | null;
    signerFullName: string;
    signerEmail: string;
    statement: string;
    signedAt: Date;
  },
  cleanMeta: Record<string, unknown>
): boolean {
  const isoSignedAt = consent.signedAt.toISOString();
  const fieldChecks: Record<string, unknown> = {
    verificationCode: consent.verificationCode,
    consentType: consent.consentType,
    caseId: consent.caseId ?? null,
    patientId: consent.patientId,
    entityType: consent.entityType ?? null,
    entityId: consent.entityId ?? null,
    signerFullName: consent.signerFullName,
    signerName: consent.signerFullName,
    signerEmail: consent.signerEmail,
    statement: consent.statement,
    signedAt: isoSignedAt,
    acceptedAt: isoSignedAt,
    timestamp: isoSignedAt,
  };

  for (const [key, expected] of Object.entries(fieldChecks)) {
    if (Object.prototype.hasOwnProperty.call(canonical, key) && canonical[key] !== expected) {
      return false;
    }
  }

  if (Object.prototype.hasOwnProperty.call(canonical, 'metadata')) {
    if (computeSha256(canonical.metadata) !== computeSha256(cleanMeta)) {
      return false;
    }
  }

  for (const metaKey of ['hospitalId', 'hospitalName', 'embassyLocation', 'procedureName', 'durationDays']) {
    if (
      Object.prototype.hasOwnProperty.call(canonical, metaKey) &&
      Object.prototype.hasOwnProperty.call(cleanMeta, metaKey) &&
      canonical[metaKey] !== cleanMeta[metaKey]
    ) {
      return false;
    }
  }

  return true;
}

async function verifyStoredDigest(consent: {
  verificationCode: string;
  consentType: string;
  caseId: string | null;
  patientId: string;
  entityType: string | null;
  entityId: string | null;
  documentHash: string;
  signerFullName: string;
  signerEmail: string;
  statement: string;
  metadata: unknown;
  signedAt: Date;
}): Promise<boolean> {
  if (!consent.documentHash || !/^[a-f0-9]{64}$/i.test(consent.documentHash)) {
    return false;
  }

  const storedDigest = consent.documentHash.toLowerCase();
  const rawMeta = isPlainObject(consent.metadata) ? consent.metadata : {};
  const cleanMeta = stripCanonicalPayload(rawMeta);
  const signedAtIso = consent.signedAt.toISOString();

  // 1. Verify metadata._canonicalPayload when stored, binding it to the persisted columns
  if (isPlainObject(rawMeta._canonicalPayload)) {
    const canonical = rawMeta._canonicalPayload;
    if (
      canonicalPayloadMatchesConsent(canonical, consent, cleanMeta) &&
      computeSha256(canonical).toLowerCase() === storedDigest
    ) {
      return true;
    }
  }

  // 2. Deterministic verification for MR-RCPT-* billing receipts against Invoice & Payment rows
  const isBillingReceipt =
    consent.consentType === 'FINANCIAL_TERMS_AGREEMENT' && consent.entityType === 'Invoice';
  if (isBillingReceipt && consent.entityId && typeof prisma.invoice?.findUnique === 'function') {
    const refMatch = consent.statement.match(/Reference:\s*([A-Z0-9-]+)\.?/i);
    const extractedRef = refMatch?.[1];
    const invoice = await prisma.invoice.findUnique({
      where: { id: consent.entityId },
      select: {
        invoiceNumber: true,
        currency: true,
        payments: {
          where: extractedRef
            ? { OR: [{ paidAt: consent.signedAt }, { referenceNo: extractedRef }] }
            : { paidAt: consent.signedAt },
          select: { amount: true, referenceNo: true, paidAt: true },
        },
      },
    });
    if (invoice && invoice.payments.length > 0) {
      for (const payment of invoice.payments) {
        if (!payment.referenceNo) continue;
        const amountPaid = Number(payment.amount);
        const statementMatches =
          (!extractedRef || extractedRef === payment.referenceNo) &&
          consent.statement.includes(`${invoice.currency} ${amountPaid}`) &&
          consent.statement.includes(invoice.invoiceNumber);
        if (!statementMatches) continue;
        const receiptDigest = computeSha256({
          invoiceNumber: invoice.invoiceNumber,
          transactionRef: payment.referenceNo,
          amountPaid,
          currency: invoice.currency,
          timestamp: signedAtIso,
          signerEmail: consent.signerEmail,
        });
        if (receiptDigest.toLowerCase() === storedDigest) {
          return true;
        }
      }
    }
    return false;
  }

  // 3. Deterministic verification for relational TreatmentPlan acceptances against TreatmentPlan rows
  const isRelationalTreatmentPlan =
    consent.consentType === 'TREATMENT_PLAN_ACCEPTANCE' && consent.entityType === 'TreatmentPlan';
  if (
    isRelationalTreatmentPlan &&
    consent.entityId &&
    typeof prisma.treatmentPlan?.findUnique === 'function'
  ) {
    const plan = await prisma.treatmentPlan.findUnique({
      where: { id: consent.entityId },
      select: {
        id: true,
        title: true,
        totalEstimatedCost: true,
        items: {
          select: {
            description: true,
            itemType: true,
            totalCost: true,
            sortOrder: true,
          },
        },
        case: {
          select: {
            invoices: {
              where: { status: { not: 'DRAFT' } },
              select: { currency: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
    });
    if (!plan) return false;

    const totalCost = Number(plan.totalEstimatedCost);
    const metaConsistent =
      (cleanMeta.planId === undefined || cleanMeta.planId === plan.id) &&
      (cleanMeta.planTitle === undefined || cleanMeta.planTitle === plan.title) &&
      (cleanMeta.totalEstimatedCost === undefined ||
        Number(cleanMeta.totalEstimatedCost) === totalCost) &&
      (cleanMeta.itemCount === undefined || Number(cleanMeta.itemCount) === plan.items.length);
    if (!metaConsistent) return false;

    const currencyCandidates = Array.from(
      new Set(
        [
          typeof cleanMeta.currency === 'string' ? cleanMeta.currency : null,
          plan.case?.invoices?.[0]?.currency ?? null,
          'INR',
        ].filter((c): c is string => Boolean(c))
      )
    );
    const rawItems = plan.items.map((it) => ({
      desc: it.description,
      type: it.itemType,
      cost: Number(it.totalCost),
    }));
    const sortedItems = [...plan.items]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((it) => ({
        desc: it.description,
        type: it.itemType,
        cost: Number(it.totalCost),
      }));

    for (const currency of currencyCandidates) {
      for (const items of [rawItems, sortedItems]) {
        const planDigest = computeSha256({
          planId: plan.id,
          planTitle: plan.title,
          totalCost,
          currency,
          items,
          signerName: consent.signerFullName,
          acceptedAt: signedAtIso,
        });
        if (planDigest.toLowerCase() === storedDigest) {
          return true;
        }
      }
    }
    return false;
  }

  // 4. Deterministic verification for Hospital Visa Assistance (MR-VIL-*) letters
  if (consent.entityType === 'VisaAssistance') {
    let dbHospitalId: string | null = null;
    if (consent.entityId && typeof prisma.visaAssistance?.findUnique === 'function') {
      const visaRow = await prisma.visaAssistance.findUnique({
        where: { id: consent.entityId },
        select: { hospitalId: true },
      });
      dbHospitalId = visaRow?.hospitalId ?? null;
    }
    const metaHospitalId = typeof cleanMeta.hospitalId === 'string' ? cleanMeta.hospitalId : null;
    if (dbHospitalId && metaHospitalId && dbHospitalId !== metaHospitalId) {
      return false;
    }
    const hospitalId = dbHospitalId ?? metaHospitalId;
    if (!hospitalId || !consent.entityId || !consent.caseId) {
      return false;
    }
    const vilDigest = computeSha256({
      verificationCode: consent.verificationCode,
      visaRecordId: consent.entityId,
      caseId: consent.caseId,
      hospitalId,
      procedureName: cleanMeta.procedureName,
      embassyLocation: cleanMeta.embassyLocation,
      durationDays: cleanMeta.durationDays,
      signedAt: signedAtIso,
    });
    return vilDigest.toLowerCase() === storedDigest;
  }

  // 5. Deterministic verification for CaseTreatmentPlan acceptances (case-lifecycle.service.ts)
  if (consent.entityType === 'CaseTreatmentPlan') {
    const casePlanDigest = computeSha256({
      caseId: consent.caseId || consent.entityId,
      diagnosis: cleanMeta.diagnosis,
      procedureName: cleanMeta.procedureName,
      estimatedCostUsd: cleanMeta.estimatedCostUsd,
      currency: cleanMeta.currency,
      hospitalLosDays: cleanMeta.hospitalLosDays,
      recoveryStayDays: cleanMeta.recoveryStayDays,
      signerFullName: consent.signerFullName,
      signedAt: signedAtIso,
    });
    return casePlanDigest.toLowerCase() === storedDigest;
  }

  // 6. Standard legal/consents shape + legacy shapes
  const candidates = [
    computeSha256({
      consentType: consent.consentType,
      caseId: consent.caseId || null,
      patientId: consent.patientId,
      statement: consent.statement,
      metadata: cleanMeta,
      entityType: consent.entityType || null,
      entityId: consent.entityId || null,
      signerFullName: consent.signerFullName,
      signerEmail: consent.signerEmail,
      signedAt: signedAtIso,
    }),
    computeSha256({
      statement: consent.statement,
      metadata: cleanMeta,
      entityType: consent.entityType,
      entityId: consent.entityId,
      signerFullName: consent.signerFullName,
      signedAt: signedAtIso,
    }),
    computeSha256({
      statement: consent.statement,
      metadata: cleanMeta,
      entityType: consent.entityType ?? undefined,
      entityId: consent.entityId ?? undefined,
      signerFullName: consent.signerFullName,
      signedAt: signedAtIso,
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

    const maskedIp = maskIpAddress(consent.ipAddress);

    const redactPassportText = (text: string) =>
      text.replace(/(Passport(?:\s*No\.?|\s*Number)?\s*[:#]?\s*)([A-Z0-9]{4,})/gi, (_, prefix, num: string) =>
        `${prefix}${'*'.repeat(Math.max(0, num.length - 4))}${num.slice(-4)}`
      );

    const sanitizedMetadata =
      consent.metadata && typeof consent.metadata === 'object'
        ? (redactSensitiveMetadata(consent.metadata) as Record<string, unknown>)
        : undefined;

    const isDigestValid = await verifyStoredDigest(consent);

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
          organization: 'Afzal Healthcare (MediRoute India)',
          jurisdiction: 'Republic of India',
          complianceStandard: 'Information Technology Act § 10A & HIPAA Technical Safeguards',
          registryUrl: `${(process.env.NEXT_PUBLIC_APP_URL || 'https://afzalhealthcare.in').replace(/\/$/, '')}/verify`,
        },
      },
    });
  } catch (err) {
    console.error('Verification query failed:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to verify certificate', 500);
  }
}
