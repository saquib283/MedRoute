import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { TransplantApprovalStatus } from '@prisma/client';
import { encrypt } from '@/lib/auth/crypto';
import { maskPassportNumber } from '@/lib/services/phi.service';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';

const VALID_THOTA_STATUSES = new Set<string>(Object.values(TransplantApprovalStatus));
const ADMIN_FINAL_THOTA_STATUSES = new Set<string>(['APPROVED_NOC_ISSUED', 'REJECTED']);
const VERIFICATION_STAMP_STATUSES = new Set<string>([
  'EMBASSY_VERIFIED',
  'APPROVED_NOC_ISSUED',
  'REJECTED',
]);
const ALLOWED_THOTA_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  DOCS_PENDING: new Set([
    'DOCS_PENDING',
    'EMBASSY_VERIFIED',
    'COMMITTEE_SCHEDULED',
    'APPROVED_NOC_ISSUED',
    'REJECTED',
  ]),
  EMBASSY_VERIFIED: new Set([
    'EMBASSY_VERIFIED',
    'COMMITTEE_SCHEDULED',
    'APPROVED_NOC_ISSUED',
    'REJECTED',
  ]),
  COMMITTEE_SCHEDULED: new Set([
    'COMMITTEE_SCHEDULED',
    'APPROVED_NOC_ISSUED',
    'REJECTED',
  ]),
  APPROVED_NOC_ISSUED: new Set(['APPROVED_NOC_ISSUED']),
  REJECTED: new Set(['REJECTED']),
};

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

    const body = await request.json();
    const {
      caseId,
      organType,
      donorFullName,
      donorNationality,
      donorPassport,
      donorRelation,
      donorAge,
      form21EmbassyNocUrl,
      form11JointApplicationUrl,
      dnaTissueTypingReportUrl,
      notarizedAffidavitUrl,
    } = body;

    if (!caseId || !organType || !donorFullName || !donorNationality || !donorPassport || !donorRelation) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing mandatory THOTA statutory donor fields', 400);
    }

    let parsedDonorAge: number | null = null;
    if (donorAge !== undefined && donorAge !== null && String(donorAge).trim() !== '') {
      const ageNum = Number(donorAge);
      if (!Number.isInteger(ageNum) || ageNum < 18 || ageNum > 120) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'donorAge must be a valid adult integer age (18 or older)',
          400
        );
      }
      parsedDonorAge = ageNum;
    }

    const urlFields = [
      form21EmbassyNocUrl,
      form11JointApplicationUrl,
      dnaTissueTypingReportUrl,
      notarizedAffidavitUrl,
    ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
    if (urlFields.some((u) => !isSafeHttpUrl(u))) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'THOTA document URLs must use http:// or https://', 400);
    }

    const patientCase = await prisma.case.findUnique({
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
      return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    }

    if (
      authUser!.role === 'MANAGER' &&
      patientCase.managerId !== authUser!.userId &&
      patientCase.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only record THOTA compliance for assigned cases', 403);
    }

    if (authUser!.role === 'MANAGER' && patientCase.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot file THOTA records on a closed case', 400);
    }

    const existingRecord = await prisma.transplantCompliance.findUnique({
      where: { caseId },
      select: { id: true, approvalStatus: true },
    });
    if (
      existingRecord &&
      authUser!.role === 'MANAGER' &&
      ADMIN_FINAL_THOTA_STATUSES.has(existingRecord.approvalStatus)
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Finalized THOTA compliance decisions cannot be overwritten by coordinators',
        403
      );
    }

    const encryptedDonorPassport = encrypt(String(donorPassport).trim());

    // Determine initial status based on Form 21 Embassy NOC availability
    let approvalStatus: TransplantApprovalStatus = 'DOCS_PENDING';
    if (form21EmbassyNocUrl) {
      approvalStatus = 'EMBASSY_VERIFIED';
    }

    const record = await prisma.transplantCompliance.upsert({
      where: { caseId },
      update: {
        organType,
        donorFullName,
        donorNationality,
        donorPassport: encryptedDonorPassport,
        donorRelation,
        donorAge: parsedDonorAge,
        form21EmbassyNocUrl: form21EmbassyNocUrl || undefined,
        form11JointApplicationUrl: form11JointApplicationUrl || undefined,
        dnaTissueTypingReportUrl: dnaTissueTypingReportUrl || undefined,
        notarizedAffidavitUrl: notarizedAffidavitUrl || undefined,
        approvalStatus,
      },
      create: {
        caseId,
        patientId: patientCase.patientId,
        organType,
        donorFullName,
        donorNationality,
        donorPassport: encryptedDonorPassport,
        donorRelation,
        donorAge: parsedDonorAge,
        form21EmbassyNocUrl: form21EmbassyNocUrl || null,
        form11JointApplicationUrl: form11JointApplicationUrl || null,
        dnaTissueTypingReportUrl: dnaTissueTypingReportUrl || null,
        notarizedAffidavitUrl: notarizedAffidavitUrl || null,
        approvalStatus,
      },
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
        hasEmbassyForm21: !!form21EmbassyNocUrl,
        approvalStatus,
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

    const body = await request.json();
    const {
      id,
      approvalStatus,
      committeeMeetingDate,
      committeeNocNumber,
      committeeDecisionNotes,
    } = body;

    if (!id || !approvalStatus) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Record id and approvalStatus are required', 400);
    }

    if (!VALID_THOTA_STATUSES.has(String(approvalStatus))) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid THOTA approval status', 400);
    }

    if (
      authUser!.role === 'MANAGER' &&
      (ADMIN_FINAL_THOTA_STATUSES.has(String(approvalStatus)) || Boolean(committeeNocNumber))
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only Administrators can issue final THOTA committee approval, NOC numbers, or rejections',
        403
      );
    }

    const parsedMeetingDate = committeeMeetingDate ? new Date(committeeMeetingDate) : undefined;
    if (parsedMeetingDate && Number.isNaN(parsedMeetingDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid committeeMeetingDate', 400);
    }

    const existing = await prisma.transplantCompliance.findUnique({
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
      return apiError(ERROR_CODES.NOT_FOUND, 'THOTA record not found', 404);
    }
    if (
      authUser!.role === 'MANAGER' &&
      existing.case.managerId !== authUser!.userId &&
      existing.case.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only update THOTA records for assigned cases', 403);
    }

    if (
      authUser!.role === 'MANAGER' &&
      ADMIN_FINAL_THOTA_STATUSES.has(existing.approvalStatus)
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Finalized THOTA compliance decisions can only be modified by Administrators',
        403
      );
    }

    if (existing.case.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot modify THOTA compliance records on a closed case',
        400
      );
    }

    const nextStatus = String(approvalStatus);
    const allowedNext = ALLOWED_THOTA_TRANSITIONS[existing.approvalStatus];
    if (allowedNext && !allowedNext.has(nextStatus)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Cannot transition THOTA compliance from ${existing.approvalStatus} to ${nextStatus}`,
        400
      );
    }

    const shouldStampVerification =
      VERIFICATION_STAMP_STATUSES.has(nextStatus) &&
      (existing.approvalStatus !== nextStatus || !existing.verifiedAt);

    const updated = await prisma.transplantCompliance.update({
      where: { id },
      data: {
        approvalStatus: nextStatus as TransplantApprovalStatus,
        committeeMeetingDate: parsedMeetingDate,
        ...(authUser!.role === 'ADMIN'
          ? {
              committeeNocNumber: committeeNocNumber || undefined,
              committeeDecisionNotes: committeeDecisionNotes || undefined,
            }
          : {
              committeeDecisionNotes: committeeDecisionNotes || undefined,
            }),
        ...(shouldStampVerification
          ? {
              verifiedAt: new Date(),
              verifiedBy: authUser!.email,
            }
          : {}),
      },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'THOTA_APPROVAL_STATUS_UPDATE',
      entityType: 'TransplantCompliance',
      entityId: updated.id,
      newValue: {
        approvalStatus: nextStatus,
        committeeNocNumber,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/thota',
    });

    return apiSuccess({
      transplantRecord: { ...updated, donorPassport: maskPassportNumber(updated.donorPassport) },
    });
  } catch (err) {
    console.error('Failed to update THOTA approval:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update THOTA compliance status', 500);
  }
}
