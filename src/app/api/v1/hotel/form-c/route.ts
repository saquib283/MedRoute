import { NextRequest } from 'next/server';
import type { FormCStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { getClientIP } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { decrypt, encrypt } from '@/lib/auth/crypto';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';
import {
  resolveScopedHotelContext,
  sanitizeFormCRecordForPartner,
  syncFormCToCaseLifecycle,
} from '@/lib/hotel/hotel-scope';

const ALLOWED_FORM_C_STATUSES: ReadonlySet<FormCStatus> = new Set([
  'PENDING_SUBMISSION',
  'SUBMITTED_TO_BOI',
  'ACKNOWLEDGED',
  'OVERDUE',
]);

const ALLOWED_FORM_C_TRANSITIONS: Record<string, ReadonlySet<FormCStatus>> = {
  PENDING_SUBMISSION: new Set(['PENDING_SUBMISSION', 'SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
  OVERDUE: new Set(['OVERDUE', 'SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
  SUBMITTED_TO_BOI: new Set(['SUBMITTED_TO_BOI', 'ACKNOWLEDGED']),
};

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { hotelId } = context;
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status')?.trim();

    if (statusParam && statusParam !== 'ALL' && !ALLOWED_FORM_C_STATUSES.has(statusParam as FormCStatus)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Form C status filter', 400);
    }

    const formCWhere: {
      OR: Array<{ hotelId: string } | { booking: { hotelId: string } }>;
      status?: FormCStatus;
    } = {
      OR: [{ hotelId }, { booking: { hotelId } }],
      ...(statusParam && statusParam !== 'ALL' ? { status: statusParam as FormCStatus } : {}),
    };

    const [hotel, rawRecords, eligibleBookings] = await Promise.all([
      prisma.hotel.findUnique({
        where: { id: hotelId },
        select: { id: true, name: true, city: true },
      }),
      prisma.formCRegistration.findMany({
        where: formCWhere,
        include: {
          booking: {
            select: {
              id: true,
              bookingNo: true,
              roomType: true,
              status: true,
            },
          },
        },
        orderBy: [{ status: 'asc' }, { deadline: 'asc' }],
      }),
      prisma.hotelBooking.findMany({
        where: {
          hotelId,
          status: { in: ['CONFIRMED', 'CHECKED_IN'] },
          caseId: { not: null },
        },
        select: {
          id: true,
          bookingNo: true,
          status: true,
          checkInDate: true,
          checkOutDate: true,
          roomType: true,
          numGuests: true,
          patient: {
            select: {
              nationality: true,
              user: { select: { fullName: true } },
            },
          },
          _count: {
            select: { formCRegistrations: true },
          },
        },
        orderBy: { checkInDate: 'desc' },
      }),
    ]);

    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }

    const now = new Date();
    const records = rawRecords.map((r) => sanitizeFormCRecordForPartner(r, now));

    return apiSuccess({
      hotel,
      records,
      eligibleBookings,
    });
  } catch (err) {
    console.error('[Hotel Form C GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hotel Form C filings', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { hotelId, authUser } = context;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    const guestFullName = typeof body.guestFullName === 'string' ? body.guestFullName.trim() : '';
    const nationality = typeof body.nationality === 'string' ? body.nationality.trim() : '';
    const passportNumber = typeof body.passportNumber === 'string' ? body.passportNumber.trim() : '';
    const visaNumber = typeof body.visaNumber === 'string' ? body.visaNumber.trim() : '';
    const visaType = typeof body.visaType === 'string' && body.visaType.trim() ? body.visaType.trim() : 'MEDICAL';
    const arrivalDateRaw = typeof body.arrivalDate === 'string' ? body.arrivalDate : '';
    const departureDateRaw = typeof body.departureDate === 'string' ? body.departureDate : '';
    const formCApplicationNumber =
      typeof body.formCApplicationNumber === 'string' ? body.formCApplicationNumber.trim() : '';
    const acknowledgementDocUrl =
      typeof body.acknowledgementDocUrl === 'string' ? body.acknowledgementDocUrl.trim() : '';
    const bodyHotelId = typeof body.hotelId === 'string' ? body.hotelId.trim() : '';
    const bodyCaseId = typeof body.caseId === 'string' ? body.caseId.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    if (bodyHotelId && bodyHotelId !== hotelId) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'You can only register Form C filings for your own hotel',
        403
      );
    }

    if (acknowledgementDocUrl && !isSafeHttpUrl(acknowledgementDocUrl)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'acknowledgementDocUrl must use http:// or https://',
        400
      );
    }

    if (!bookingId || !guestFullName || !nationality || !passportNumber || !visaNumber || !arrivalDateRaw) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'bookingId, guestFullName, nationality, passportNumber, visaNumber, and arrivalDate are required',
        400
      );
    }

    const booking = await prisma.hotelBooking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        hotelId: true,
        caseId: true,
        patientId: true,
        status: true,
        case: { select: { status: true } },
        hotel: { select: { name: true, city: true } },
      },
    });

    if (!booking) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Reservation not found', 404);
    }

    if (booking.hotelId !== hotelId) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'You can only register Form C filings for your own hotel reservations',
        403
      );
    }

    if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Cannot register Form C for a ${booking.status.toLowerCase()} reservation`,
        400
      );
    }

    if (!booking.caseId) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'This reservation is not linked to a medical travel case yet',
        400
      );
    }

    if (booking.case?.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot register Form C for a closed case',
        400
      );
    }

    if (bodyCaseId && bodyCaseId !== booking.caseId) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'caseId does not match the selected reservation',
        400
      );
    }

    const arrival = new Date(arrivalDateRaw);
    if (Number.isNaN(arrival.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid arrivalDate', 400);
    }

    let departure: Date | null = null;
    if (departureDateRaw) {
      const parsedDep = new Date(departureDateRaw);
      if (Number.isNaN(parsedDep.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid departureDate', 400);
      }
      if (parsedDep.getTime() < arrival.getTime()) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'departureDate cannot be earlier than arrivalDate',
          400
        );
      }
      departure = parsedDep;
    }

    // Prevent duplicate open Form C filings for the same booking and passport number
    if (typeof prisma.formCRegistration?.findMany === 'function') {
      const normalizedPassport = passportNumber.toUpperCase();
      const existingOpen = (await prisma.formCRegistration.findMany({
        where: {
          bookingId: booking.id,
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

    const deadline = new Date(arrival.getTime() + 24 * 60 * 60 * 1000);
    const initialStatus: FormCStatus = formCApplicationNumber
      ? 'SUBMITTED_TO_BOI'
      : 'PENDING_SUBMISSION';

    const record = await prisma.formCRegistration.create({
      data: {
        caseId: booking.caseId,
        patientId: booking.patientId,
        hotelId,
        bookingId: booking.id,
        hotelName: `${booking.hotel.name}, ${booking.hotel.city}`,
        guestFullName,
        nationality,
        passportNumber: encrypt(passportNumber),
        visaNumber,
        visaType,
        arrivalDate: arrival,
        departureDate: departure,
        deadline,
        status: initialStatus,
        formCApplicationNumber: formCApplicationNumber || null,
        acknowledgementDocUrl: acknowledgementDocUrl || null,
        submittedAt: formCApplicationNumber ? new Date() : null,
        submittedBy: formCApplicationNumber ? authUser.email : null,
        notes: notes || null,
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
      actorId: authUser.userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'FormCRegistration',
      entityId: record.id,
      newValue: {
        hotelId,
        bookingId: booking.id,
        guestFullName,
        nationality,
        status: initialStatus,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/hotel/form-c',
    });

    return apiSuccess(
      {
        formCRecord: sanitizeFormCRecordForPartner(record),
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('[Hotel Form C POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to register Form C filing', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { hotelId, authUser } = context;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const status = typeof body.status === 'string' ? body.status.trim() : '';
    const formCApplicationNumber =
      typeof body.formCApplicationNumber === 'string' ? body.formCApplicationNumber.trim() : '';
    const acknowledgementDocUrl =
      typeof body.acknowledgementDocUrl === 'string' ? body.acknowledgementDocUrl.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : undefined;
    const rawPassportNumber = body.passportNumber;
    const rawVisaNumber = body.visaNumber;
    const trimmedPassportNumber =
      typeof rawPassportNumber === 'string' ? rawPassportNumber.trim() : undefined;
    const trimmedVisaNumber =
      typeof rawVisaNumber === 'string' ? rawVisaNumber.trim() : undefined;

    if (
      rawPassportNumber !== undefined &&
      (!trimmedPassportNumber ||
        trimmedPassportNumber.length < 3 ||
        /^\*+/.test(trimmedPassportNumber))
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'passportNumber must be a valid non-empty unmasked value',
        400
      );
    }

    if (
      rawVisaNumber !== undefined &&
      (!trimmedVisaNumber ||
        trimmedVisaNumber.length < 3 ||
        /^\*+/.test(trimmedVisaNumber))
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'visaNumber must be a valid non-empty unmasked value',
        400
      );
    }

    if (acknowledgementDocUrl && !isSafeHttpUrl(acknowledgementDocUrl)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'acknowledgementDocUrl must use http:// or https://',
        400
      );
    }

    if (!id) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Form C record id is required', 400);
    }

    const existing = await prisma.formCRegistration.findUnique({
      where: { id },
      include: {
        booking: { select: { hotelId: true } },
      },
    });

    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Form C filing not found', 404);
    }

    if (existing.hotelId !== hotelId && existing.booking?.hotelId !== hotelId) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'You can only update Form C filings belonging to your hotel',
        403
      );
    }

    const isOpenStatus =
      existing.status === 'PENDING_SUBMISSION' || existing.status === 'OVERDUE';

    if ((rawPassportNumber !== undefined || rawVisaNumber !== undefined) && !isOpenStatus) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Passport and visa numbers can only be updated on open Form C filings',
        400
      );
    }

    const nextStatus = (
      status || (formCApplicationNumber ? 'SUBMITTED_TO_BOI' : existing.status)
    ) as FormCStatus;
    if (!ALLOWED_FORM_C_STATUSES.has(nextStatus)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Form C status value', 400);
    }

    if (existing.status === 'ACKNOWLEDGED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Acknowledged Form C filings are archived and cannot be modified',
        400
      );
    }

    const allowedNext = ALLOWED_FORM_C_TRANSITIONS[existing.status];
    if (allowedNext && !allowedNext.has(nextStatus)) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        `Cannot revert Form C filing from ${existing.status} to ${nextStatus}`,
        403
      );
    }

    if (
      (nextStatus === 'SUBMITTED_TO_BOI' || nextStatus === 'ACKNOWLEDGED') &&
      !formCApplicationNumber &&
      !existing.formCApplicationNumber
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'BoI Form C application number is required before marking as submitted',
        400
      );
    }

    if (
      nextStatus === 'ACKNOWLEDGED' &&
      authUser.role !== 'ADMIN' &&
      !acknowledgementDocUrl &&
      !existing.acknowledgementDocUrl
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'An acknowledgementDocUrl is required for non-admin users to mark a Form C filing as ACKNOWLEDGED',
        400
      );
    }

    const updated = await prisma.formCRegistration.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(formCApplicationNumber ? { formCApplicationNumber } : {}),
        ...(acknowledgementDocUrl ? { acknowledgementDocUrl } : {}),
        ...(trimmedPassportNumber ? { passportNumber: encrypt(trimmedPassportNumber) } : {}),
        ...(trimmedVisaNumber ? { visaNumber: trimmedVisaNumber } : {}),
        ...(notes !== undefined ? { notes: notes || null } : {}),
        ...(nextStatus === 'SUBMITTED_TO_BOI' || nextStatus === 'ACKNOWLEDGED'
          ? {
              submittedAt: existing.submittedAt ?? new Date(),
              submittedBy: authUser.email,
            }
          : {}),
      },
    });

    await syncFormCToCaseLifecycle({
      caseId: updated.caseId ?? existing.caseId,
      status: updated.status,
      formCApplicationNumber: updated.formCApplicationNumber,
      submittedAt: updated.submittedAt,
    });

    await createAuditLog({
      actorId: authUser.userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'FormCRegistration',
      entityId: id,
      oldValue: {
        status: existing.status,
        formCApplicationNumber: existing.formCApplicationNumber,
      },
      newValue: {
        status: updated.status,
        formCApplicationNumber: updated.formCApplicationNumber,
        ...(trimmedPassportNumber ? { passportUpdated: true } : {}),
        ...(trimmedVisaNumber ? { visaUpdated: true } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/hotel/form-c',
    });

    return apiSuccess({
      formCRecord: sanitizeFormCRecordForPartner(updated),
    });
  } catch (err) {
    console.error('[Hotel Form C PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update Form C filing', 500);
  }
}
