import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { generateVerificationCode, computeSha256 } from '@/lib/legal/crypto-proof';
import { createAuditLog } from '@/lib/api/audit-logger';
import { LegalConsentType } from '@prisma/client';
import { z } from 'zod';

const VALID_CONSENT_TYPES = new Set<string>(Object.values(LegalConsentType));
const MAX_STATEMENT_LENGTH = 4000;
const MAX_METADATA_SERIALIZED_LENGTH = 16384;

const createLegalConsentSchema = z.object({
  consentType: z.string().min(1).max(80),
  caseId: z.string().min(1).max(120).optional().nullable(),
  patientId: z.string().min(1).max(120).optional().nullable(),
  entityType: z.string().min(1).max(120).optional().nullable(),
  entityId: z.string().min(1).max(120).optional().nullable(),
  statement: z.string().trim().min(1).max(MAX_STATEMENT_LENGTH),
  signerFullName: z.string().trim().min(1).max(200),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER', 'PATIENT'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized access to legal consents', 403);
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');

    const where: Record<string, unknown> = {};

    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      where.patientId = patient.id;
      if (caseId) where.caseId = caseId;
    } else if (authUser!.role === 'MANAGER') {
      if (caseId) where.caseId = caseId;
      where.OR = [
        { patient: { assignedManagerId: authUser!.userId } },
        { case: { managerId: authUser!.userId } },
      ];
    } else if (caseId) {
      where.caseId = caseId;
    }

    const consents = await prisma.legalConsent.findMany({
      where,
      orderBy: { signedAt: 'desc' },
      include: {
        case: { select: { id: true, status: true } },
        patient: { select: { id: true, nationality: true, user: { select: { fullName: true, email: true } } } },
      },
    });

    return apiSuccess({ consents });
  } catch (err) {
    console.error('Failed to list legal consents:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch legal consents', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['PATIENT', 'MANAGER', 'ADMIN'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Insufficient permissions to record legal consent', 403);
    }

    const parsedJson = await parseJsonBody(request);
    if (!parsedJson.ok) return parsedJson.response;
    const rawBody = parsedJson.data;
    const parsedBody = createLegalConsentSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsedBody.error.issues[0]?.message || 'Invalid legal consent payload',
        400
      );
    }

    const {
      consentType,
      caseId,
      entityType,
      entityId,
      statement,
      signerFullName,
      metadata,
    } = parsedBody.data;

    if (!VALID_CONSENT_TYPES.has(consentType)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid consentType value', 400);
    }

    const cleanMetadata: Record<string, unknown> = {};
    if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
      for (const [k, v] of Object.entries(metadata)) {
        if (k !== '_canonicalPayload') {
          cleanMetadata[k] = v;
        }
      }
      const serializedMetadata = JSON.stringify(cleanMetadata);
      if (serializedMetadata.length > MAX_METADATA_SERIALIZED_LENGTH) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `metadata exceeds maximum serialized size of ${MAX_METADATA_SERIALIZED_LENGTH} characters`,
          400
        );
      }
    }
    const hasMetadata = Object.keys(cleanMetadata).length > 0;

    // Get patient record and enforce ownership
    let patientId = parsedBody.data.patientId || null;
    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      patientId = patient.id;
    }

    if (!patientId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'patientId is required', 400);
    }

    const targetPatient = await prisma.patient.findUnique({
      where: { id: patientId },
      select: { id: true, assignedManagerId: true },
    });
    if (!targetPatient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    let targetCase: { id: string; patientId: string; managerId: string | null } | null = null;
    if (caseId) {
      targetCase = await prisma.case.findUnique({
        where: { id: caseId },
        select: { id: true, patientId: true, managerId: true },
      });
      if (!targetCase || targetCase.patientId !== patientId) {
        return apiError(ERROR_CODES.FORBIDDEN, 'caseId does not belong to the target patient', 403);
      }
    }

    if (authUser!.role === 'MANAGER') {
      const ownsPatient = targetPatient.assignedManagerId === authUser!.userId;
      const caseOwnedByOther = Boolean(
        targetCase && targetCase.managerId && targetCase.managerId !== authUser!.userId
      );
      if (!ownsPatient || caseOwnedByOther) {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'You can only record consents for your assigned patients and cases',
          403
        );
      }
    }

    // Extract request network metadata for legal attribution
    const ipAddress =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'Unknown';
    const geoCountry = request.headers.get('cf-ipcountry') || request.headers.get('x-vercel-ip-country') || null;

    const signedAt = new Date();

    // Compute cryptographic SHA-256 hash using exact stored columns and sanitized metadata (no PII duplicated in metadata)
    const documentHash = computeSha256({
      consentType,
      caseId: caseId || null,
      patientId,
      statement,
      metadata: cleanMetadata,
      entityType: entityType || null,
      entityId: entityId || null,
      signerFullName,
      signerEmail: authUser!.email,
      signedAt: signedAt.toISOString(),
    });

    const verificationCode = generateVerificationCode('MR-PROOF');

    const consent = await prisma.legalConsent.create({
      data: {
        verificationCode,
        consentType: consentType as LegalConsentType,
        caseId: caseId || null,
        patientId,
        entityType: entityType || null,
        entityId: entityId || null,
        documentHash,
        signerFullName,
        signerEmail: authUser!.email,
        signerRole: authUser!.role,
        statement,
        metadata: hasMetadata ? (cleanMetadata as object) : undefined,
        ipAddress,
        userAgent,
        geoCountry,
        signedAt,
      },
    });

    // Record in cryptographically chained audit log
    await createAuditLog({
      actorId: authUser!.userId,
      action: 'LEGAL_CONSENT_SIGNED',
      entityType: 'LegalConsent',
      entityId: consent.id,
      newValue: {
        verificationCode,
        consentType,
        documentHash,
        signerFullName,
      },
      ipAddress,
      userAgent,
      route: '/api/v1/legal/consents',
      status: 'SUCCESS',
    });

    return apiSuccess({
      consent,
      verificationUrl: `/verify/${verificationCode}`,
    }, undefined, 201);
  } catch (err) {
    console.error('Failed to record legal consent:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to record legal consent', 500);
  }
}
