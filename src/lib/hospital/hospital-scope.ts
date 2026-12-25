import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth, type AuthUser } from '@/lib/api/auth-helper';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError } from '@/lib/api/response';
import { formatPatientForViewer, maskPassportNumber } from '@/lib/services/phi.service';

export interface ScopedHospitalInfo {
  id: string;
  name: string;
  city: string;
  accreditation: string | null;
  commissionRate: unknown;
  contactPerson: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  isActive: boolean;
}

export interface ScopedHospitalContext {
  authUser: AuthUser;
  hospitalId: string;
  hospital: ScopedHospitalInfo;
}

const HOSPITAL_SCOPE_SELECT = {
  id: true,
  name: true,
  city: true,
  accreditation: true,
  commissionRate: true,
  contactPerson: true,
  contactEmail: true,
  contactPhone: true,
  isActive: true,
} as const;

/**
 * Authenticate caller and resolve their authorized Partner Hospital IPS Desk context.
 * - HOSPITAL users are pinned to `authUser.hospitalId`.
 * - ADMIN users may pass `?hospitalId=` / `explicitHospitalId` or fall back to the first hospital.
 */
export async function resolveScopedHospitalContext(
  request: NextRequest,
  options: { explicitHospitalId?: string | null; requireActive?: boolean } = {}
): Promise<{ context?: ScopedHospitalContext; error?: NextResponse }> {
  const { user: authUser, error } = requireAuth(request);
  if (error) return { error };

  if (authUser.role !== 'HOSPITAL' && authUser.role !== 'ADMIN') {
    return {
      error: apiError(ERROR_CODES.FORBIDDEN, 'Hospital IPS Desk or Admin access required', 403),
    };
  }

  let hospitalId: string | null = null;
  if (authUser.role === 'HOSPITAL') {
    if (!authUser.hospitalId) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'No hospital assigned to this account', 403),
      };
    }
    if (
      options.explicitHospitalId &&
      options.explicitHospitalId.trim() &&
      options.explicitHospitalId.trim() !== authUser.hospitalId
    ) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'Cross-hospital access is prohibited', 403),
      };
    }
    hospitalId = authUser.hospitalId;
  } else {
    const queryHospitalId =
      options.explicitHospitalId?.trim() ||
      new URL(request.url).searchParams.get('hospitalId')?.trim() ||
      authUser.hospitalId;
    if (queryHospitalId) {
      hospitalId = queryHospitalId;
    } else {
      const firstHospital = await prisma.hospital.findFirst({
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      });
      hospitalId = firstHospital?.id || null;
    }
  }

  if (!hospitalId) {
    return {
      error: apiError(ERROR_CODES.BAD_REQUEST, 'No hospital assigned to this account', 400),
    };
  }

  const hospital = await prisma.hospital.findUnique({
    where: { id: hospitalId },
    select: HOSPITAL_SCOPE_SELECT,
  });

  if (!hospital) {
    return {
      error: apiError(ERROR_CODES.NOT_FOUND, 'Hospital record not found', 404),
    };
  }

  if (options.requireActive && authUser.role === 'HOSPITAL' && !hospital.isActive) {
    return {
      error: apiError(
        ERROR_CODES.FORBIDDEN,
        'Partner hospital account is inactive; contact Afzal Administration',
        403
      ),
    };
  }

  return {
    context: {
      authUser,
      hospitalId: hospital.id,
      hospital,
    },
  };
}

export const ACTIVE_HOSPITAL_QUOTE_STATUSES = [
  'SUBMITTED',
  'ACCEPTED_BY_PATIENT',
] as const;

/**
 * Shared Prisma filter selecting cases legitimately linked to a partner hospital.
 * Excludes REJECTED/EXPIRED quotes and hides CLOSED cases from non-treating partners
 * (e.g., hospitals that only submitted an unaccepted quote).
 */
export function buildHospitalReferralWhere(hospitalId: string): Prisma.CaseWhereInput {
  return {
    OR: [
      { hospitalId },
      {
        hospitalQuotes: {
          some: { hospitalId, status: 'ACCEPTED_BY_PATIENT' },
        },
      },
      {
        status: { not: 'CLOSED' },
        hospitalQuotes: {
          some: { hospitalId, status: 'SUBMITTED' },
        },
        NOT: {
          hospitalQuotes: {
            some: {
              status: 'ACCEPTED_BY_PATIENT',
              hospitalId: { not: hospitalId },
            },
          },
        },
      },
      { appointments: { some: { hospitalId, status: { not: 'CANCELLED' } } } },
      { treatmentPlans: { some: { items: { some: { hospitalId } } } } },
      { visaAssistances: { some: { hospitalId } } },
    ],
  };
}

/**
 * Strip internal case coordinator notes, commercial totals, travelLogistics/FRRO/passport arrays,
 * and direct patient contact PII from a Case payload returned to HOSPITAL viewers.
 */
export function sanitizeHospitalCaseForViewer<T extends Record<string, unknown>>(
  caseRow: T
): Record<string, unknown> {
  const {
    patientId: _patientId,
    managerId: _managerId,
    primaryDoctorId: _primaryDoctorId,
    referralPartnerId: _referralPartnerId,
    notes: _notes,
    escalationNote: _escalationNote,
    arrivalDate: _arrivalDate,
    departureDate: _departureDate,
    totalEstimatedCost: _totalEstimatedCost,
    totalBilledAmount: _totalBilledAmount,
    totalPaidAmount: _totalPaidAmount,
    treatmentPlan: _treatmentPlan,
    travelLogistics: _travelLogistics,
    postReturnFollowUps: _postReturnFollowUps,
    patient,
    hospitalQuotes,
    appointments,
    ...rest
  } = caseRow as T & {
    patientId?: unknown;
    managerId?: unknown;
    primaryDoctorId?: unknown;
    referralPartnerId?: unknown;
    notes?: unknown;
    escalationNote?: unknown;
    arrivalDate?: unknown;
    departureDate?: unknown;
    totalEstimatedCost?: unknown;
    totalBilledAmount?: unknown;
    totalPaidAmount?: unknown;
    treatmentPlan?: unknown;
    travelLogistics?: unknown;
    postReturnFollowUps?: unknown;
    patient?: Record<string, unknown> | null;
    hospitalQuotes?: Array<Record<string, unknown>>;
    appointments?: Array<Record<string, unknown>>;
  };
  void _patientId;
  void _managerId;
  void _primaryDoctorId;
  void _referralPartnerId;
  void _notes;
  void _escalationNote;
  void _arrivalDate;
  void _departureDate;
  void _totalEstimatedCost;
  void _totalBilledAmount;
  void _totalPaidAmount;
  void _treatmentPlan;
  void _travelLogistics;
  void _postReturnFollowUps;

  let formattedPatient: Record<string, unknown> | null | undefined;
  if (patient && typeof patient === 'object') {
    const decrypted = formatPatientForViewer(patient, { maskPassport: true });
    const {
      id: _pid,
      passportNo: _passportNo,
      passportExpiry: _passportExpiry,
      user,
      ...patientRest
    } = decrypted as Record<string, unknown> & {
      id?: unknown;
      passportNo?: unknown;
      passportExpiry?: unknown;
      user?: Record<string, unknown> | null;
    };
    void _pid;
    void _passportNo;
    void _passportExpiry;

    formattedPatient = {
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
    formattedPatient = null;
  }

  const sanitizedQuotes = Array.isArray(hospitalQuotes)
    ? hospitalQuotes.map(({ submittedBy: _submittedBy, ...qRest }) => {
        void _submittedBy;
        return qRest;
      })
    : undefined;

  const sanitizedAppointments = Array.isArray(appointments)
    ? appointments.map((apt) => ({
        id: apt.id,
        caseId: apt.caseId,
        hospitalId: apt.hospitalId,
        doctorId: apt.doctorId,
        scheduledAt: apt.scheduledAt,
        status: apt.status,
        appointmentType: apt.appointmentType,
      }))
    : undefined;

  return {
    ...rest,
    ...(formattedPatient !== undefined ? { patient: formattedPatient } : {}),
    ...(sanitizedQuotes !== undefined ? { hospitalQuotes: sanitizedQuotes } : {}),
    ...(sanitizedAppointments !== undefined ? { appointments: sanitizedAppointments } : {}),
  };
}

/**
 * Project a VisaAssistance row for HOSPITAL viewers, stripping raw `attendantDetails`
 * encrypted passport arrays and raw `Case` scalars.
 */
export function sanitizeVisaAssistanceForHospital(
  record: Record<string, unknown> & {
    id: string;
    caseId?: string;
    hospitalId?: string | null;
    status?: string;
    patientFullName?: string;
    nationality?: string;
    passportNumber?: string | null;
    treatmentDescription?: string | null;
    invitationLetterUrl?: string | null;
    notes?: string | null;
    estimatedDeparture?: Date | string | null;
    attendantDetails?: unknown;
    generatedAt?: Date | string | null;
    createdAt?: Date | string;
    case?: Record<string, unknown> | null;
    hospital?: unknown;
  }
): Record<string, unknown> {
  const attendants = Array.isArray(record.attendantDetails)
    ? (record.attendantDetails as Array<{ name?: string; passport?: string }>)
    : [];
  const firstAtt = attendants[0];

  const expiryIso =
    record.estimatedDeparture instanceof Date
      ? record.estimatedDeparture.toISOString()
      : typeof record.estimatedDeparture === 'string'
        ? record.estimatedDeparture
        : null;

  let safeCase: Record<string, unknown> | undefined;
  if (record.case && typeof record.case === 'object') {
    const rawPatient = (record.case as { patient?: Record<string, unknown> | null }).patient;
    safeCase = {
      id: (record.case as { id?: unknown }).id,
      ...(rawPatient && typeof rawPatient === 'object'
        ? {
            patient: {
              ...(rawPatient.nationality !== undefined
                ? { nationality: rawPatient.nationality }
                : {}),
              ...(rawPatient.user && typeof rawPatient.user === 'object'
                ? {
                    user: {
                      fullName: (rawPatient.user as { fullName?: unknown }).fullName,
                    },
                  }
                : {}),
            },
          }
        : {}),
    };
  }

  return {
    id: record.id,
    caseId: record.caseId,
    hospitalId: record.hospitalId ?? null,
    status: record.status,
    patientFullName: record.patientFullName,
    nationality: record.nationality,
    passportNumber: maskPassportNumber(record.passportNumber),
    treatmentDescription: record.treatmentDescription ?? null,
    embassyLocation: record.notes || 'Embassy of India',
    attendantName: firstAtt?.name || null,
    attendantPassportNo: firstAtt?.passport ? maskPassportNumber(firstAtt.passport) : null,
    letterStatus: record.status,
    expiryDate: expiryIso,
    letterDocumentUrl: record.invitationLetterUrl ?? null,
    generatedAt: record.generatedAt ?? null,
    createdAt: record.createdAt,
    ...(safeCase ? { case: safeCase } : {}),
    ...(record.hospital !== undefined ? { hospital: record.hospital } : {}),
  };
}
