import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { FormCStatus } from '@prisma/client';
import { decrypt, encrypt } from '@/lib/auth/crypto';
import {
  maskPlainDocumentNumber,
  syncFormCToCaseLifecycle,
} from '@/lib/hotel/hotel-scope';
import { maskPassportNumber } from '@/lib/services/phi.service';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';

function maskEmail(email: string | null | undefined): string | null {
  if (!email || typeof email !== 'string') return null;
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0 || atIdx === trimmed.length - 1) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

const VALID_FORM_C_STATUSES = new Set<string>(Object.values(FormCStatus));
const ALLOWED_FORM_C_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  PENDING_SUBMISSION: new Set(['PENDING_SUBMISSION', 'OVERDUE', 'SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
  OVERDUE: new Set(['OVERDUE', 'SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
  SUBMITTED_TO_BOI: new Set(['SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
};

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER', 'PATIENT'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized access to Form C compliance records', 403);
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');
    const status = searchParams.get('status');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (status) {
      if (!VALID_FORM_C_STATUSES.has(status)) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Form C status filter', 400);
      }
      where.status = status as FormCStatus;
    }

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

    const records = await prisma.formCRegistration.findMany({
      where,
      orderBy: { deadline: 'asc' },
      include: {
        case: { select: { id: true, status: true } },
        patient: { select: { id: true, nationality: true, user: { select: { fullName: true, email: true } } } },
        hotel: { select: { id: true, name: true, city: true } },
        booking: {
          select: {
            id: true,
            bookingNo: true,
            checkInDate: true,
            checkOutDate: true,
            hotel: { select: { id: true, name: true, city: true } },
          },
        },
      },
    });

    const now = new Date().getTime();

    // Augment with statutory countdown metrics (24h BoI requirement)
    const augmented = records.map((r) => {
      const deadlineTime = new Date(r.deadline).getTime();
      const remainingMs = deadlineTime - now;
      const remainingHours = Math.round(remainingMs / (1000 * 60 * 60) * 10) / 10;
      const isOverdue =
        r.status === 'OVERDUE' ||
        (remainingMs < 0 && r.status === 'PENDING_SUBMISSION');

      return {
        ...r,
        passportNumber: maskPassportNumber(r.passportNumber),
        visaNumber: maskPlainDocumentNumber(r.visaNumber),
        ...(r.patient && r.patient.user
          ? {
              patient: {
                ...r.patient,
                user: {
                  ...r.patient.user,
                  email: maskEmail(r.patient.user.email),
                },
              },
            }
          : {}),
        remainingHours,
        isOverdue,
        urgency: isOverdue
          ? 'OVERDUE'
          : remainingHours <= 6 && r.status === 'PENDING_SUBMISSION'
          ? 'CRITICAL_URGENT'
          : remainingHours <= 12 && r.status === 'PENDING_SUBMISSION'
          ? 'WARNING'
          : 'NORMAL',
      };
    });

    return apiSuccess({ formCRecords: augmented });
  } catch (err) {
    console.error('Failed to list Form C records:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch Form C compliance records', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Coordinator or Admin access required (partner hotels use /api/v1/hotel/form-c)', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      caseId,
      bookingId,
      hotelId: bodyHotelId,
      hotelName,
      guestFullName,
      nationality,
      passportNumber,
      visaNumber,
      visaType = 'MEDICAL',
      arrivalDate,
      departureDate,
      formCApplicationNumber,
      acknowledgementDocUrl,
      notes,
    } = parsedBody.data as {
      caseId?: string;
      bookingId?: string | null;
      hotelId?: unknown;
      hotelName?: string;
      guestFullName?: string;
      nationality?: string;
      passportNumber?: string;
      visaNumber?: string;
      visaType?: string;
      arrivalDate?: string;
      departureDate?: string | null;
      formCApplicationNumber?: unknown;
      acknowledgementDocUrl?: unknown;
      notes?: string | null;
    };

    let effectiveHotelId: string | null =
      typeof bodyHotelId === 'string' && bodyHotelId.trim() ? bodyHotelId.trim() : null;
    const trimmedDocUrl =
      typeof acknowledgementDocUrl === 'string' ? acknowledgementDocUrl.trim() : '';
    const trimmedAppNo =
      typeof formCApplicationNumber === 'string' ? formCApplicationNumber.trim() : '';

    if (trimmedDocUrl && !isSafeHttpUrl(trimmedDocUrl)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'acknowledgementDocUrl must use http:// or https://', 400);
    }

    if (
      typeof caseId !== 'string' || !caseId.trim() ||
      typeof hotelName !== 'string' || !hotelName.trim() ||
      typeof guestFullName !== 'string' || !guestFullName.trim() ||
      typeof nationality !== 'string' || !nationality.trim() ||
      typeof passportNumber !== 'string' || !passportNumber.trim() ||
      typeof visaNumber !== 'string' || !visaNumber.trim() ||
      typeof arrivalDate !== 'string' || !arrivalDate.trim()
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing required Form C guest fields', 400);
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

    if (patientCase.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot register Form C for a closed case',
        400
      );
    }

    if (
      authUser!.role === 'MANAGER' &&
      patientCase.managerId !== authUser!.userId &&
      patientCase.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only register Form C for your assigned cases', 403);
    }

    if (bookingId) {
      const booking = await prisma.hotelBooking.findUnique({
        where: { id: bookingId },
        select: { id: true, hotelId: true, caseId: true, patientId: true, status: true },
      });
      if (!booking) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Referenced hotel booking not found', 404);
      }
      if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `Cannot register Form C for a ${booking.status.toLowerCase()} hotel booking`,
          400
        );
      }
      if (booking.patientId !== patientCase.patientId) {
        return apiError(ERROR_CODES.FORBIDDEN, 'Hotel booking does not belong to this patient', 403);
      }
      if (booking.caseId && booking.caseId !== caseId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Hotel booking is linked to a different case', 400);
      }
      if (effectiveHotelId && booking.hotelId !== effectiveHotelId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'hotelId does not match the referenced hotel booking', 400);
      }
      effectiveHotelId = booking.hotelId;
    } else if (effectiveHotelId) {
      const hotel = await prisma.hotel.findUnique({
        where: { id: effectiveHotelId },
        select: { id: true },
      });
      if (!hotel) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Referenced hotel not found', 404);
      }
    }

    const arrival = new Date(arrivalDate);
    if (Number.isNaN(arrival.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid arrivalDate', 400);
    }

    let departure: Date | null = null;
    if (departureDate) {
      const parsedDep = new Date(departureDate);
      if (Number.isNaN(parsedDep.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid departureDate', 400);
      }
      if (parsedDep.getTime() < arrival.getTime()) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'departureDate cannot be earlier than arrivalDate', 400);
      }
      departure = parsedDep;
    }

    const trimmedPassport = String(passportNumber).trim();
    if (bookingId && typeof prisma.formCRegistration?.findMany === 'function') {
      const normalizedPassport = trimmedPassport.toUpperCase();
      const existingOpen = (await prisma.formCRegistration.findMany({
        where: {
          bookingId,
          status: { in: ['PENDING_SUBMISSION', 'OVERDUE'] },
        },
        select: { id: true, passportNumber: true },
      })) ?? [];
      const hasDuplicate = existingOpen.some((row) => {
        try {
          return decrypt(row.passportNumber).trim().toUpperCase() === normalizedPassport;
        } catch {
          return row.passportNumber.trim().toUpperCase() === normalizedPassport;
        }
      });
      if (hasDuplicate) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'An open Form C filing already exists for this booking and passport',
          409
        );
      }
    }

    // Statutory BoI rule: Must be filed within 24 hours of arrival
    const deadline = new Date(arrival.getTime() + 24 * 60 * 60 * 1000);
    const initialStatus: FormCStatus = trimmedAppNo ? 'SUBMITTED_TO_BOI' : 'PENDING_SUBMISSION';

    const cleanNotes = typeof notes === 'string' ? notes.trim() || null : null;
    const record = await prisma.formCRegistration.create({
      data: {
        caseId: caseId.trim(),
        patientId: patientCase.patientId,
        hotelId: effectiveHotelId,
        bookingId: typeof bookingId === 'string' && bookingId.trim() ? bookingId.trim() : null,
        hotelName: hotelName.trim(),
        guestFullName: guestFullName.trim(),
        nationality: nationality.trim(),
        passportNumber: encrypt(trimmedPassport),
        visaNumber: visaNumber.trim(),
        visaType: typeof visaType === 'string' && visaType.trim() ? visaType.trim() : 'MEDICAL',
        arrivalDate: arrival,
        departureDate: departure,
        deadline,
        status: initialStatus,
        formCApplicationNumber: trimmedAppNo || null,
        acknowledgementDocUrl: trimmedDocUrl || null,
        submittedAt: trimmedAppNo ? new Date() : null,
        submittedBy: trimmedAppNo ? authUser!.email : null,
        notes: cleanNotes,
      },
    });

    if (record.status === 'SUBMITTED_TO_BOI' || record.status === 'ACKNOWLEDGED') {
      await syncFormCToCaseLifecycle({
        caseId: record.caseId,
        status: record.status,
        formCApplicationNumber: record.formCApplicationNumber,
        submittedAt: record.submittedAt,
      });
    }

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'FORM_C_CREATED',
      entityType: 'FormCRegistration',
      entityId: record.id,
      newValue: {
        guestFullName,
        hotelName,
        deadline: deadline.toISOString(),
        status: initialStatus,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/form-c',
    });

    return apiSuccess(
      {
        formCRecord: {
          ...record,
          passportNumber: maskPassportNumber(record.passportNumber),
          visaNumber: maskPlainDocumentNumber(record.visaNumber),
        },
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('Failed to create Form C record:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create Form C record', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Coordinator or Admin access required (partner hotels use /api/v1/hotel/form-c)', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      id,
      status,
      formCApplicationNumber,
      acknowledgementDocUrl,
      notes,
      passportNumber,
      visaNumber,
    } = parsedBody.data as Record<string, unknown>;

    if (typeof id !== 'string' || !id.trim()) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Form C record id is required', 400);
    }

    const existing = await prisma.formCRegistration.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            managerId: true,
            patient: { select: { assignedManagerId: true } },
          },
        },
        booking: { select: { hotelId: true } },
      },
    });
    if (!existing) return apiError(ERROR_CODES.NOT_FOUND, 'Form C record not found', 404);

    if (
      authUser!.role === 'MANAGER' &&
      existing.case.managerId !== authUser!.userId &&
      existing.case.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only update Form C records for your assigned cases', 403);
    }

    const trimmedStatus = typeof status === 'string' ? status.trim() : '';
    const trimmedAppNo =
      typeof formCApplicationNumber === 'string' ? formCApplicationNumber.trim() : '';
    const trimmedDocUrl =
      typeof acknowledgementDocUrl === 'string' ? acknowledgementDocUrl.trim() : '';
    const trimmedPassport =
      typeof passportNumber === 'string' ? passportNumber.trim() : undefined;
    const trimmedVisa =
      typeof visaNumber === 'string' ? visaNumber.trim() : undefined;

    if (passportNumber !== undefined && (!trimmedPassport || trimmedPassport.length < 3)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'passportNumber must be a valid non-empty string', 400);
    }
    if (visaNumber !== undefined && (!trimmedVisa || trimmedVisa.length < 3)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'visaNumber must be a valid non-empty string', 400);
    }
    if (notes !== undefined && notes !== null && typeof notes !== 'string') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'notes must be a string or null', 400);
    }

    if (trimmedStatus && !VALID_FORM_C_STATUSES.has(trimmedStatus)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Form C status value', 400);
    }
    if (trimmedDocUrl && !isSafeHttpUrl(trimmedDocUrl)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'acknowledgementDocUrl must use http:// or https://', 400);
    }

    if (existing.status === 'ACKNOWLEDGED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Acknowledged Form C filings are archived and cannot be modified',
        400
      );
    }

    const effectiveNextStatus = (
      trimmedStatus || (trimmedAppNo ? 'SUBMITTED_TO_BOI' : existing.status)
    ) as FormCStatus;

    const allowedNext = ALLOWED_FORM_C_TRANSITIONS[existing.status];
    if (allowedNext && !allowedNext.has(effectiveNextStatus)) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        `Cannot revert Form C filing from ${existing.status} to ${effectiveNextStatus}`,
        403
      );
    }

    if (
      (effectiveNextStatus === 'SUBMITTED_TO_BOI' || effectiveNextStatus === 'ACKNOWLEDGED') &&
      !trimmedAppNo &&
      !existing.formCApplicationNumber
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'BoI Form C application number is required before marking as submitted',
        400
      );
    }

    if (
      effectiveNextStatus === 'ACKNOWLEDGED' &&
      authUser!.role !== 'ADMIN' &&
      !trimmedDocUrl &&
      !existing.acknowledgementDocUrl
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'An acknowledgementDocUrl is required for non-admin users to mark a Form C filing as ACKNOWLEDGED',
        400
      );
    }

    const updateData: Record<string, unknown> = {};
    if (trimmedStatus || effectiveNextStatus !== existing.status) {
      updateData.status = effectiveNextStatus;
    }
    if (trimmedAppNo) updateData.formCApplicationNumber = trimmedAppNo;
    if (trimmedDocUrl) updateData.acknowledgementDocUrl = trimmedDocUrl;
    if (trimmedPassport) updateData.passportNumber = encrypt(trimmedPassport);
    if (trimmedVisa) updateData.visaNumber = trimmedVisa;
    if (notes !== undefined) {
      updateData.notes = typeof notes === 'string' ? notes.trim() || null : null;
    }

    if (
      effectiveNextStatus === 'SUBMITTED_TO_BOI' ||
      effectiveNextStatus === 'ACKNOWLEDGED'
    ) {
      updateData.submittedAt = existing.submittedAt || new Date();
      updateData.submittedBy = authUser!.email;
    }

    const updated = await prisma.formCRegistration.update({
      where: { id },
      data: updateData,
    });

    await syncFormCToCaseLifecycle({
      caseId: updated.caseId ?? existing.caseId,
      status: updated.status,
      formCApplicationNumber: updated.formCApplicationNumber,
      submittedAt: updated.submittedAt,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'FORM_C_UPDATED',
      entityType: 'FormCRegistration',
      entityId: updated.id,
      oldValue: { status: existing.status },
      newValue: {
        status: updated.status,
        formCAppNo: updated.formCApplicationNumber,
        ...(trimmedPassport ? { passportUpdated: true } : {}),
        ...(trimmedVisa ? { visaUpdated: true } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/form-c',
    });

    return apiSuccess({
      formCRecord: {
        ...updated,
        passportNumber: maskPassportNumber(updated.passportNumber),
        visaNumber: maskPlainDocumentNumber(updated.visaNumber),
      },
    });
  } catch (err) {
    console.error('Failed to update Form C record:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update Form C record', 500);
  }
}
