import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { encrypt } from '@/lib/auth/crypto';
import {
  resolveScopedHospitalContext,
  sanitizeVisaAssistanceForHospital,
} from '@/lib/hospital/hospital-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHospitalContext(request);
    if (error || !context) return error!;

    const rawLetters = await prisma.visaAssistance.findMany({
      where: { hospitalId: context.hospitalId },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        status: true,
        patientFullName: true,
        nationality: true,
        passportNumber: true,
        treatmentDescription: true,
        invitationLetterUrl: true,
        notes: true,
        estimatedDeparture: true,
        attendantDetails: true,
        generatedAt: true,
        createdAt: true,
        case: {
          select: {
            id: true,
            patient: {
              select: {
                nationality: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        hospital: {
          select: {
            name: true,
            city: true,
            accreditation: true,
            contactEmail: true,
            contactPhone: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const visaLetters = rawLetters.map((v) =>
      sanitizeVisaAssistanceForHospital(v as unknown as Record<string, unknown> & { id: string })
    );

    return apiSuccess({ visaLetters });
  } catch (err) {
    console.error('Failed to list hospital visa letters:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch visa invitation letters', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      caseId,
      patientPassportNo,
      attendantName,
      attendantPassportNo,
      embassyLocation,
      doctorName,
      procedureName,
      estimatedDurationDays = 21,
      hospitalId: bodyHospitalId,
    } = body;

    const { context, error } = await resolveScopedHospitalContext(request, {
      explicitHospitalId: typeof bodyHospitalId === 'string' ? bodyHospitalId : undefined,
      requireActive: true,
    });
    if (error || !context) return error!;

    const { authUser, hospitalId } = context;

    if (!caseId || !patientPassportNo || !embassyLocation || !procedureName) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing mandatory Visa Invitation Letter details', 400);
    }

    const parsedDuration = parseInt(String(estimatedDurationDays), 10);
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 365) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Estimated treatment duration must be between 1 and 365 days',
        400
      );
    }

    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        hospitalId: true,
        patient: {
          select: {
            nationality: true,
            user: { select: { fullName: true } },
          },
        },
        hospitalQuotes: {
          where: { hospitalId, status: { not: 'REJECTED' } },
          select: { id: true },
        },
        appointments: {
          where: { hospitalId, status: { not: 'CANCELLED' } },
          select: { id: true },
        },
        treatmentPlans: {
          where: { items: { some: { hospitalId } } },
          select: { id: true },
        },
      },
    });
    if (!caseRecord || !caseRecord.patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Case or patient record not found', 404);
    }
    if (caseRecord.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Cannot issue a Visa Invitation Letter for a closed case',
        400
      );
    }

    const isLinkedToHospital =
      caseRecord.hospitalId === hospitalId ||
      caseRecord.hospitalQuotes.length > 0 ||
      caseRecord.appointments.length > 0 ||
      caseRecord.treatmentPlans.length > 0;
    if (authUser.role !== 'ADMIN' && !isLinkedToHospital) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned or referred to your hospital', 403);
    }

    const durationDays = parsedDuration;
    const now = new Date();
    const estimatedDeparture = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const verificationCode = generateVerificationCode('MR-VIL');

    const visaRecord = await prisma.visaAssistance.create({
      data: {
        caseId,
        hospitalId,
        status: 'GENERATED',
        patientFullName: caseRecord.patient.user.fullName,
        nationality: caseRecord.patient.nationality,
        passportNumber: encrypt(String(patientPassportNo).trim()),
        treatmentDescription: procedureName,
        invitationLetterUrl: `/visa-letters/VIL-${verificationCode}.pdf`,
        notes: String(embassyLocation).trim(),
        estimatedArrival: now,
        estimatedDeparture,
        attendantCount: attendantName ? 1 : 0,
        attendantDetails: attendantName
          ? [
              {
                name: String(attendantName).trim(),
                passport: attendantPassportNo ? encrypt(String(attendantPassportNo).trim()) : '',
              },
            ]
          : undefined,
        generatedAt: now,
      },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        status: true,
        patientFullName: true,
        nationality: true,
        passportNumber: true,
        treatmentDescription: true,
        invitationLetterUrl: true,
        notes: true,
        estimatedDeparture: true,
        attendantDetails: true,
        generatedAt: true,
        createdAt: true,
        case: {
          select: {
            id: true,
            patient: {
              select: {
                nationality: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        hospital: { select: { name: true, city: true } },
      },
    });

    void createAuditLog({
      actorId: authUser.userId,
      action: 'HOSPITAL_VIL_ISSUED',
      entityType: 'VisaAssistance',
      entityId: visaRecord.id,
      newValue: {
        verificationCode,
        hospitalId,
        caseId,
        procedureName,
        doctorName,
        durationDays,
      },
      route: '/api/v1/hospital/visa',
    });

    return apiSuccess(
      {
        visaRecord: sanitizeVisaAssistanceForHospital(
          visaRecord as unknown as Record<string, unknown> & { id: string }
        ),
        verificationCode,
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('Failed to issue Hospital VIL:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to issue Visa Invitation Letter', 500);
  }
}
