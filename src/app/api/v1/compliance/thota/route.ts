import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { TransplantApprovalStatus } from '@prisma/client';
import { encrypt } from '@/lib/auth/crypto';
import { maskPassportNumber } from '@/lib/services/phi.service';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';

const ADMIN_FINAL_THOTA_STATUSES = new Set<string>(['APPROVED_NOC_ISSUED', 'REJECTED']);
const VERIFICATION_STAMP_STATUSES = new Set<string>([
  'EMBASSY_VERIFIED',
  'APPROVED_NOC_ISSUED',
  'REJECTED',
]);
const ALLOWED_THOTA_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  DOCS_PENDING: new Set(['DOCS_PENDING', 'EMBASSY_VERIFIED', 'REJECTED']),
  EMBASSY_VERIFIED: new Set(['EMBASSY_VERIFIED', 'COMMITTEE_SCHEDULED', 'REJECTED']),
  COMMITTEE_SCHEDULED: new Set(['COMMITTEE_SCHEDULED', 'APPROVED_NOC_ISSUED', 'REJECTED']),
  APPROVED_NOC_ISSUED: new Set(['APPROVED_NOC_ISSUED']),
  REJECTED: new Set(['REJECTED']),
};

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(2048, 'THOTA document URL is too long')
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null))
  .refine((val) => !val || isSafeHttpUrl(val), {
    message: 'THOTA document URLs must use http:// or https://',
  });

const optionalAdultAgeSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'donorAge must be a valid adult integer age (18 or older)',
        });
        return z.NEVER;
      }
      const parsed = Number.parseInt(trimmed, 10);
      if (parsed < 18 || parsed > 120) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'donorAge must be a valid adult integer age (18 or older)',
        });
        return z.NEVER;
      }
      return parsed;
    }
    if (!Number.isInteger(val) || val < 18 || val > 120) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'donorAge must be a valid adult integer age (18 or older)',
      });
      return z.NEVER;
    }
    return val;
  });

const createThotaSchema = z.object({
  caseId: z.string().trim().min(1, 'Missing mandatory THOTA statutory donor fields').max(128),
  organType: z.string().trim().min(1, 'Missing mandatory THOTA statutory donor fields').max(80),
  donorFullName: z.string().trim().min(1, 'Missing mandatory THOTA statutory donor fields').max(160),
  donorNationality: z.string().trim().min(1, 'Missing mandatory THOTA statutory donor fields').max(100),
  donorPassport: z.string().trim().min(3, 'donorPassport must be a valid string').max(64),
  donorRelation: z.string().trim().min(1, 'Missing mandatory THOTA statutory donor fields').max(80),
  donorAge: optionalAdultAgeSchema,
  form21EmbassyNocUrl: optionalSafeUrlSchema,
  form11JointApplicationUrl: optionalSafeUrlSchema,
  dnaTissueTypingReportUrl: optionalSafeUrlSchema,
  notarizedAffidavitUrl: optionalSafeUrlSchema,
});

const optionalDateStringSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid committeeMeetingDate',
      });
      return z.NEVER;
    }
    return parsed;
  });

const updateThotaSchema = z.object({
  id: z.string().trim().min(1, 'Record id and approvalStatus are required').max(128),
  approvalStatus: z.nativeEnum(TransplantApprovalStatus, {
    message: 'Invalid THOTA approval status',
  }),
  committeeMeetingDate: optionalDateStringSchema,
  committeeNocNumber: z.string().trim().max(120).nullable().optional(),
  committeeDecisionNotes: z.string().trim().max(4000).nullable().optional(),
});

class ThotaDomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'ThotaDomainError';
  }
}

function isPrismaUniqueConflict(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'P2002';
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER', 'PATIENT'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized access to THOTA compliance records', 403);
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;

    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      where.patientId = patient.id;
    } else if (authUser!.role === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: authUser!.userId },
          { patient: { assignedManagerId: authUser!.userId } },
        ],
      };
    }

    const rawRecords = await prisma.transplantCompliance.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        case: { select: { id: true, status: true, patient: { select: { nationality: true, user: { select: { fullName: true } } } } } },
      },
    });

    const records = rawRecords.map((r) => ({
      ...r,
      donorPassport: maskPassportNumber(r.donorPassport),
    }));

    return apiSuccess({ transplantRecords: records });
  } catch (err) {
    console.error('Failed to list THOTA transplant records:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch THOTA compliance records', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Coordinator access required to file THOTA records', 403);
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = createThotaSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid THOTA compliance payload',
        400
      );
    }

    const {
      caseId,
      organType,
      donorFullName,
      donorNationality,
      donorPassport,
      donorRelation,
      donorAge: parsedDonorAge,
      form21EmbassyNocUrl: normalizedForm21,
      form11JointApplicationUrl: normalizedForm11,
      dnaTissueTypingReportUrl: normalizedDna,
      notarizedAffidavitUrl: normalizedAffidavit,
    } = parsed.data;

    const encryptedDonorPassport = encrypt(donorPassport);
    const initialApprovalStatus: TransplantApprovalStatus =
      authUser!.role === 'ADMIN' && normalizedForm21 ? 'EMBASSY_VERIFIED' : 'DOCS_PENDING';

    const record = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM cases WHERE id = ${caseId} FOR UPDATE`;
      }

      const patientCase = await tx.case.findUnique({
        where: { id: caseId },
        select: {
          id: true,
          status: true,
          patientId: true,
          managerId: true,
          patient: { select: { assignedManagerId: true } },
        },
      });

      if (!patientCase) {
        throw new ThotaDomainError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
      }

      if (
        authUser!.role === 'MANAGER' &&
        patientCase.managerId !== authUser!.userId &&
        patientCase.patient?.assignedManagerId !== authUser!.userId
      ) {
        throw new ThotaDomainError(
          ERROR_CODES.FORBIDDEN,
          'You can only record THOTA compliance for assigned cases',
          403
        );
      }

      if (patientCase.status === 'CLOSED') {
        throw new ThotaDomainError(
          ERROR_CODES.CASE_ALREADY_CLOSED,
          'Cannot file THOTA records on a closed case',
          400
        );
      }

      const existingRecord = await tx.transplantCompliance.findUnique({
        where: { caseId },
        select: { id: true, approvalStatus: true },
      });

      if (existingRecord && ADMIN_FINAL_THOTA_STATUSES.has(existingRecord.approvalStatus)) {
        if (authUser!.role === 'MANAGER') {
          throw new ThotaDomainError(
            ERROR_CODES.FORBIDDEN,
            'Finalized THOTA compliance decisions cannot be overwritten by coordinators',
            403
          );
        }
        throw new ThotaDomainError(
          ERROR_CODES.CONFLICT,
          'Finalized THOTA compliance decisions cannot be overwritten',
          409
        );
      }

      if (existingRecord) {
        return tx.transplantCompliance.update({
          where: { id: existingRecord.id },
          data: {
            organType,
            donorFullName,
            donorNationality,
            donorPassport: encryptedDonorPassport,
            donorRelation,
            ...(parsedDonorAge !== null ? { donorAge: parsedDonorAge } : {}),
            ...(normalizedForm21 ? { form21EmbassyNocUrl: normalizedForm21 } : {}),
            ...(normalizedForm11 ? { form11JointApplicationUrl: normalizedForm11 } : {}),
            ...(normalizedDna ? { dnaTissueTypingReportUrl: normalizedDna } : {}),
            ...(normalizedAffidavit ? { notarizedAffidavitUrl: normalizedAffidavit } : {}),
          },
        });
      }

      return tx.transplantCompliance.create({
        data: {
          caseId,
          patientId: patientCase.patientId,
          organType,
          donorFullName,
          donorNationality,
          donorPassport: encryptedDonorPassport,
          donorRelation,
          donorAge: parsedDonorAge,
          form21EmbassyNocUrl: normalizedForm21,
          form11JointApplicationUrl: normalizedForm11,
          dnaTissueTypingReportUrl: normalizedDna,
          notarizedAffidavitUrl: normalizedAffidavit,
          approvalStatus: initialApprovalStatus,
          ...(initialApprovalStatus === 'EMBASSY_VERIFIED'
            ? { verifiedAt: new Date(), verifiedBy: authUser!.email }
            : {}),
        },
      });
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'THOTA_COMPLIANCE_RECORDED',
      entityType: 'TransplantCompliance',
      entityId: record.id,
      newValue: {
        organType,
        donorFullName,
        donorRelation,
        hasEmbassyForm21: !!normalizedForm21,
        approvalStatus: record.approvalStatus,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/thota',
    });

    return apiSuccess(
      { transplantRecord: { ...record, donorPassport: maskPassportNumber(record.donorPassport) } },
      undefined,
      201
    );
  } catch (err) {
    if (err instanceof ThotaDomainError) {
      return apiError(err.code, err.message, err.status);
    }
    if (isPrismaUniqueConflict(err)) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'A THOTA compliance record already exists for this case; please retry',
        409
      );
    }
    console.error('Failed to record THOTA compliance:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to save THOTA compliance record', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Coordinator access required', 403);
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = updateThotaSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid THOTA status update payload',
        400
      );
    }

    const {
      id,
      approvalStatus,
      committeeMeetingDate: parsedMeetingDate,
      committeeNocNumber,
      committeeDecisionNotes,
    } = parsed.data;
    const nextStatus = String(approvalStatus);
    const normalizedNocNumber = committeeNocNumber || '';
    const normalizedDecisionNotes = committeeDecisionNotes || '';

    if (
      authUser!.role === 'MANAGER' &&
      (ADMIN_FINAL_THOTA_STATUSES.has(nextStatus) ||
        Boolean(normalizedNocNumber) ||
        Boolean(normalizedDecisionNotes))
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only Administrators can issue final THOTA committee approval, NOC numbers, decision notes, or rejections',
        403
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM transplant_compliances WHERE id = ${id} FOR UPDATE`;
      }

      const existing = await tx.transplantCompliance.findUnique({
        where: { id },
        include: {
          case: {
            select: {
              status: true,
              managerId: true,
              patient: { select: { assignedManagerId: true } },
            },
          },
        },
      });
      if (!existing) {
        throw new ThotaDomainError(ERROR_CODES.NOT_FOUND, 'THOTA record not found', 404);
      }
      if (
        authUser!.role === 'MANAGER' &&
        existing.case.managerId !== authUser!.userId &&
        existing.case.patient?.assignedManagerId !== authUser!.userId
      ) {
        throw new ThotaDomainError(
          ERROR_CODES.FORBIDDEN,
          'You can only update THOTA records for assigned cases',
          403
        );
      }

      if (ADMIN_FINAL_THOTA_STATUSES.has(existing.approvalStatus)) {
        if (authUser!.role === 'MANAGER') {
          throw new ThotaDomainError(
            ERROR_CODES.FORBIDDEN,
            'Finalized THOTA compliance decisions can only be modified by Administrators',
            403
          );
        }
        if (nextStatus !== existing.approvalStatus) {
          throw new ThotaDomainError(
            ERROR_CODES.BAD_REQUEST,
            `Cannot transition THOTA compliance from ${existing.approvalStatus} to ${nextStatus}`,
            400
          );
        }
        throw new ThotaDomainError(
          ERROR_CODES.CONFLICT,
          'Finalized THOTA compliance decisions cannot be overwritten',
          409
        );
      }

      if (existing.case.status === 'CLOSED') {
        throw new ThotaDomainError(
          ERROR_CODES.CASE_ALREADY_CLOSED,
          'Cannot modify THOTA compliance records on a closed case',
          400
        );
      }

      const allowedNext = ALLOWED_THOTA_TRANSITIONS[existing.approvalStatus];
      if (!allowedNext || !allowedNext.has(nextStatus)) {
        throw new ThotaDomainError(
          ERROR_CODES.BAD_REQUEST,
          `Cannot transition THOTA compliance from ${existing.approvalStatus} to ${nextStatus}`,
          400
        );
      }

      if (nextStatus === 'APPROVED_NOC_ISSUED') {
        const effectiveNocNumber = normalizedNocNumber || existing.committeeNocNumber?.trim() || '';
        if (!effectiveNocNumber) {
          throw new ThotaDomainError(
            ERROR_CODES.BAD_REQUEST,
            'committeeNocNumber is required before advancing THOTA status to APPROVED_NOC_ISSUED',
            400
          );
        }

        const missingDocs: string[] = [];
        if (!existing.form21EmbassyNocUrl?.trim()) missingDocs.push('form21EmbassyNocUrl');
        if (!existing.form11JointApplicationUrl?.trim()) missingDocs.push('form11JointApplicationUrl');
        if (!existing.dnaTissueTypingReportUrl?.trim()) missingDocs.push('dnaTissueTypingReportUrl');
        if (!existing.notarizedAffidavitUrl?.trim()) missingDocs.push('notarizedAffidavitUrl');

        if (missingDocs.length > 0) {
          throw new ThotaDomainError(
            ERROR_CODES.BAD_REQUEST,
            `Cannot issue APPROVED_NOC_ISSUED without required THOTA documents: ${missingDocs.join(', ')}`,
            400
          );
        }
      }

      const shouldStampVerification =
        VERIFICATION_STAMP_STATUSES.has(nextStatus) &&
        (existing.approvalStatus !== nextStatus || !existing.verifiedAt);

      const updateData = {
        approvalStatus: nextStatus as TransplantApprovalStatus,
        ...(parsedMeetingDate !== undefined ? { committeeMeetingDate: parsedMeetingDate } : {}),
        ...(authUser!.role === 'ADMIN'
          ? {
              ...(normalizedNocNumber ? { committeeNocNumber: normalizedNocNumber } : {}),
              ...(normalizedDecisionNotes ? { committeeDecisionNotes: normalizedDecisionNotes } : {}),
            }
          : {}),
        ...(shouldStampVerification
          ? {
              verifiedAt: new Date(),
              verifiedBy: authUser!.email,
            }
          : {}),
      };

      const claim = await tx.transplantCompliance.updateMany({
        where: { id, approvalStatus: existing.approvalStatus },
        data: updateData,
      });
      if (claim.count !== 1) {
        throw new ThotaDomainError(
          ERROR_CODES.CONFLICT,
          'THOTA compliance record was modified concurrently; please retry',
          409
        );
      }

      const reloaded = await tx.transplantCompliance.findUnique({ where: { id } });
      if (!reloaded) {
        throw new ThotaDomainError(ERROR_CODES.NOT_FOUND, 'THOTA record not found', 404);
      }
      return reloaded;
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'THOTA_APPROVAL_STATUS_UPDATE',
      entityType: 'TransplantCompliance',
      entityId: updated.id,
      newValue: {
        approvalStatus: nextStatus,
        committeeNocNumber: normalizedNocNumber || updated.committeeNocNumber || undefined,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/thota',
    });

    return apiSuccess({
      transplantRecord: { ...updated, donorPassport: maskPassportNumber(updated.donorPassport) },
    });
  } catch (err) {
    if (err instanceof ThotaDomainError) {
      return apiError(err.code, err.message, err.status);
    }
    console.error('Failed to update THOTA approval:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update THOTA compliance status', 500);
  }
}
