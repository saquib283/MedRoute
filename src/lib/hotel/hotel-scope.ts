import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, type AuthUser } from '@/lib/api/auth-helper';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError } from '@/lib/api/response';

import { maskPassportNumber } from '@/lib/services/phi.service';

export interface ScopedHotelContext {
  authUser: AuthUser;
  hotelId: string;
}

/**
 * Shared Prisma include for Hotel Partner booking & concierge views.
 * Deliberately excludes patient ePHI (diagnoses, treating hospital, case status, docs)
 * and direct patient contact info (email, phone).
 */
export const HOTEL_GUEST_BOOKING_INCLUDE = {
  patient: {
    select: {
      nationality: true,
      primaryLanguage: true,
      user: {
        select: {
          fullName: true,
        },
      },
    },
  },
  case: {
    select: {
      manager: {
        select: {
          fullName: true,
          email: true,
          phone: true,
        },
      },
    },
  },
  formCRegistrations: {
    select: {
      id: true,
      guestFullName: true,
      status: true,
      deadline: true,
      formCApplicationNumber: true,
      submittedAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
  },
};

/**
 * Authenticate caller and resolve their authorized Partner Hotel ID.
 * - HOTEL users are strictly pinned to `authUser.hotelId` and cannot inspect other hotels.
 * - ADMIN users may pass `?hotelId=...` (or override) for oversight, defaulting to the first hotel.
 */
export async function resolveScopedHotelContext(
  request: NextRequest,
  explicitHotelId?: string | null
): Promise<{ context?: ScopedHotelContext; error?: NextResponse }> {
  const { user: authUser, error } = requireAuth(request);
  if (error) return { error };

  if (authUser.role !== 'HOTEL' && authUser.role !== 'ADMIN') {
    return {
      error: apiError(ERROR_CODES.FORBIDDEN, 'Partner hotel portal access required', 403),
    };
  }

  if (authUser.role === 'HOTEL') {
    if (!authUser.hotelId) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'No partner hotel is linked to this account', 403),
      };
    }
    if (explicitHotelId && explicitHotelId.trim() && explicitHotelId.trim() !== authUser.hotelId) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'Cross-hotel access is prohibited', 403),
      };
    }
    return {
      context: {
        authUser,
        hotelId: authUser.hotelId,
      },
    };
  }

  // ADMIN oversight mode: allow ?hotelId= query param, or fallback to first configured hotel
  const queryHotelId =
    explicitHotelId?.trim() || new URL(request.url).searchParams.get('hotelId')?.trim();
  if (queryHotelId) {
    return {
      context: {
        authUser,
        hotelId: queryHotelId,
      },
    };
  }

  if (authUser.hotelId) {
    return {
      context: {
        authUser,
        hotelId: authUser.hotelId,
      },
    };
  }

  const firstHotel = await prisma.hotel.findFirst({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    select: { id: true },
  });

  if (!firstHotel) {
    return {
      error: apiError(ERROR_CODES.NOT_FOUND, 'No partner hotels configured', 404),
    };
  }

  return {
    context: {
      authUser,
      hotelId: firstHotel.id,
    },
  };
}

export function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeHoursRemaining(deadline: Date, now: Date = new Date()): number {
  return Math.round(((deadline.getTime() - now.getTime()) / (1000 * 60 * 60)) * 10) / 10;
}

/**
 * Mask a plaintext document identifier (such as visa number), revealing at most the last 4 characters.
 */
export function maskPlainDocumentNumber(val: string | null | undefined): string {
  const trimmed = typeof val === 'string' ? val.trim() : '';
  if (!trimmed) return '—';
  if (trimmed.length <= 4) return '****';
  return `${'*'.repeat(trimmed.length - 4)}${trimmed.slice(-4)}`;
}

/**
 * Strip clinical case metadata (caseId, case status, treating hospital), patientId,
 * and direct patient contact PII from booking payloads returned to partner hotel desks.
 */
export function sanitizeHotelBookingForPartner<T extends Record<string, unknown>>(
  booking: T
): Record<string, unknown> {
  const {
    patientId: _patientId,
    caseId: _caseId,
    patient,
    case: caseRecord,
    ...rest
  } = booking as T & {
    patientId?: unknown;
    caseId?: unknown;
    patient?: Record<string, unknown> | null;
    case?: Record<string, unknown> | null;
  };
  void _patientId;
  void _caseId;

  let sanitizedPatient: Record<string, unknown> | null | undefined;
  if (patient && typeof patient === 'object') {
    const { id: _pid, user, ...patientRest } = patient as Record<string, unknown> & {
      id?: unknown;
      user?: Record<string, unknown> | null;
    };
    void _pid;
    sanitizedPatient = {
      ...patientRest,
      ...(user && typeof user === 'object'
        ? {
            user: {
              ...(user.fullName !== undefined ? { fullName: user.fullName } : {}),
            },
          }
        : {}),
    };
  } else if (patient === null) {
    sanitizedPatient = null;
  }

  let sanitizedCase: Record<string, unknown> | null | undefined;
  if (caseRecord && typeof caseRecord === 'object') {
    const manager = (caseRecord as { manager?: unknown }).manager;
    if (manager !== undefined) {
      sanitizedCase = { manager };
    }
  } else if (caseRecord === null) {
    sanitizedCase = null;
  }

  return {
    ...rest,
    ...(_caseId !== undefined ? { hasLinkedCase: Boolean(_caseId) } : {}),
    ...(sanitizedPatient !== undefined ? { patient: sanitizedPatient } : {}),
    ...(sanitizedCase !== undefined ? { case: sanitizedCase } : {}),
  };
}

/**
 * Project a FormCRegistration row for HOTEL viewers without exposing caseId/patientId
 * or unmasked passport/visa numbers.
 */
export function sanitizeFormCRecordForPartner(
  record: {
    id: string;
    bookingId?: string | null;
    hotelId?: string | null;
    hotelName?: string;
    guestFullName?: string;
    nationality?: string;
    passportNumber?: string | null;
    visaNumber?: string | null;
    visaType?: string;
    arrivalDate?: Date;
    departureDate?: Date | null;
    deadline: Date;
    status: string;
    formCApplicationNumber?: string | null;
    acknowledgementDocUrl?: string | null;
    submittedAt?: Date | null;
    notes?: string | null;
    booking?: unknown;
  },
  now: Date = new Date()
): Record<string, unknown> {
  return {
    id: record.id,
    bookingId: record.bookingId ?? null,
    hotelId: record.hotelId ?? null,
    hotelName: record.hotelName,
    guestFullName: record.guestFullName,
    nationality: record.nationality,
    passportNumber: maskPassportNumber(record.passportNumber),
    visaNumber: maskPlainDocumentNumber(record.visaNumber),
    visaType: record.visaType,
    arrivalDate: record.arrivalDate,
    departureDate: record.departureDate ?? null,
    deadline: record.deadline,
    status: record.status,
    formCApplicationNumber: record.formCApplicationNumber ?? null,
    acknowledgementDocUrl: record.acknowledgementDocUrl ?? null,
    submittedAt: record.submittedAt ?? null,
    notes: record.notes ?? null,
    hoursRemaining: computeHoursRemaining(record.deadline, now),
    ...(record.booking !== undefined ? { booking: record.booking } : {}),
  };
}

/**
 * Propagate Form C submission/acknowledgement back to Case.travelLogistics
 * and mark any pending RECORD_FORM_C clinical step as COMPLETED.
 */
export async function syncFormCToCaseLifecycle(params: {
  caseId: string | null | undefined;
  status: string;
  formCApplicationNumber?: string | null;
  submittedAt?: Date | null;
}): Promise<void> {
  if (
    !params.caseId ||
    (params.status !== 'SUBMITTED_TO_BOI' && params.status !== 'ACKNOWLEDGED')
  ) {
    return;
  }

  const now = new Date();
  const submittedIso = (params.submittedAt ?? now).toISOString();

  if (
    typeof prisma.case?.findUnique === 'function' &&
    typeof prisma.case?.update === 'function'
  ) {
    const targetCase = await prisma.case.findUnique({
      where: { id: params.caseId },
      select: { id: true, travelLogistics: true },
    });
    if (targetCase) {
      const existingLogistics =
        targetCase.travelLogistics &&
        typeof targetCase.travelLogistics === 'object' &&
        !Array.isArray(targetCase.travelLogistics)
          ? (targetCase.travelLogistics as Record<string, unknown>)
          : {};
      const mergedLogistics: Record<string, unknown> = {
        ...existingLogistics,
        formCSubmittedAt: submittedIso,
        ...(params.formCApplicationNumber
          ? { frroNumber: params.formCApplicationNumber }
          : {}),
        updatedAt: now.toISOString(),
      };
      await prisma.case.update({
        where: { id: params.caseId },
        data: {
          travelLogistics: mergedLogistics as unknown as import('@prisma/client').Prisma.InputJsonValue,
        },
      });
    }
  }

  if (typeof prisma.clinicalStep?.updateMany === 'function') {
    await prisma.clinicalStep.updateMany({
      where: {
        caseId: params.caseId,
        actionType: 'RECORD_FORM_C',
        status: { not: 'COMPLETED' },
      },
      data: {
        status: 'COMPLETED',
        completedAt: now,
      },
    });
  }
}
