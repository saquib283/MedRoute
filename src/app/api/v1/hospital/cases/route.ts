import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES } from '@/lib/constants';
import {
  buildHospitalReferralWhere,
  resolveScopedHospitalContext,
  sanitizeHospitalCaseForViewer,
} from '@/lib/hospital/hospital-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHospitalContext(request);
    if (error || !context) return error!;

    const { hospitalId } = context;

    const cases = await prisma.case.findMany({
      where: buildHospitalReferralWhere(hospitalId),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        isUrgent: true,
        createdAt: true,
        patient: {
          select: {
            nationality: true,
            bloodGroup: true,
            medicalCondition: true,
            urgencyLevel: true,
            user: { select: { fullName: true } },
            medicalProfile: true,
            documents: {
              where: {
                category: { in: [...HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES] },
              },
              select: {
                id: true,
                category: true,
                fileName: true,
                fileUrl: true,
                createdAt: true,
              },
            },
          },
        },
        hospitalQuotes: {
          where: { hospitalId },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            title: true,
            description: true,
            estimatedStayDays: true,
            icuDays: true,
            roomCategory: true,
            estimatedCost: true,
            currency: true,
            inclusions: true,
            exclusions: true,
            status: true,
            validUntil: true,
            createdAt: true,
            doctor: {
              select: {
                id: true,
                fullName: true,
                specialisation: { select: { name: true } },
              },
            },
          },
        },
        appointments: {
          where: { hospitalId, status: { not: 'CANCELLED' } },
          select: {
            id: true,
            doctorId: true,
            scheduledAt: true,
            status: true,
            appointmentType: true,
          },
        },
      },
    });

    const formattedCases = cases.map((c) =>
      sanitizeHospitalCaseForViewer(c as unknown as Record<string, unknown>)
    );

    return apiSuccess({ cases: formattedCases });
  } catch (err) {
    console.error('Failed to list hospital cases:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hospital cases', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data as Record<string, unknown>;
    const {
      caseId,
      doctorId,
      title,
      description,
      estimatedStayDays = 5,
      icuDays = 1,
      roomCategory = 'DELUXE_SINGLE',
      estimatedCost,
      currency = 'USD',
      inclusions = [],
      exclusions = [],
      validDays = 30,
      hospitalId: bodyHospitalId,
    } = body as {
      caseId?: string;
      doctorId?: string;
      title?: string;
      description?: string;
      estimatedStayDays?: number | string;
      icuDays?: number | string;
      roomCategory?: string;
      estimatedCost?: number | string;
      currency?: string;
      inclusions?: string[];
      exclusions?: string[];
      validDays?: number | string;
      hospitalId?: unknown;
    };

    const { context, error } = await resolveScopedHospitalContext(request, {
      explicitHospitalId: typeof bodyHospitalId === 'string' ? bodyHospitalId : undefined,
      requireActive: true,
    });
    if (error || !context) return error!;

    const { authUser, hospitalId } = context;

    if (!caseId || !title || !description || estimatedCost === undefined) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing required quotation fields', 400);
    }

    const costNum = parseFloat(String(estimatedCost));
    const stayDaysNum = parseInt(String(estimatedStayDays), 10);
    const icuDaysNum = parseInt(String(icuDays), 10);
    const validDaysNum = parseInt(String(validDays), 10);
    if (
      !Number.isFinite(costNum) ||
      costNum <= 0 ||
      !Number.isFinite(stayDaysNum) ||
      stayDaysNum < 1 ||
      !Number.isFinite(icuDaysNum) ||
      icuDaysNum < 0 ||
      !Number.isFinite(validDaysNum) ||
      validDaysNum < 1
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid numeric cost or duration fields', 400);
    }

    const existingCase = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        hospitalId: true,
        hospitalQuotes: {
          where: {
            OR: [{ hospitalId }, { status: 'ACCEPTED_BY_PATIENT' }],
          },
          select: { id: true, hospitalId: true, status: true },
        },
        appointments: {
          where: { hospitalId, status: { not: 'CANCELLED' } },
          select: { id: true },
        },
        treatmentPlans: {
          where: { items: { some: { hospitalId } } },
          select: { id: true },
        },
        visaAssistances: { where: { hospitalId }, select: { id: true } },
      },
    });
    if (!existingCase) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    }
    if (existingCase.status === 'CLOSED') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Cannot submit quote for a closed case', 400);
    }

    const isLinkedToHospital =
      existingCase.hospitalId === hospitalId ||
      existingCase.hospitalQuotes.some(
        (q) =>
          q.hospitalId === hospitalId &&
          (q.status === 'SUBMITTED' || q.status === 'ACCEPTED_BY_PATIENT')
      ) ||
      existingCase.appointments.length > 0 ||
      existingCase.treatmentPlans.length > 0 ||
      existingCase.visaAssistances.length > 0;
    if (authUser.role !== 'ADMIN' && !isLinkedToHospital) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned or referred to your hospital', 403);
    }

    if (existingCase.hospitalQuotes.some((q) => q.status === 'ACCEPTED_BY_PATIENT')) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'Cannot submit a new quote because this case already has an accepted hospital quote',
        409
      );
    }

    if (doctorId) {
      const doctor = await prisma.doctor.findFirst({
        where: { id: doctorId, hospitalId, isActive: true },
        select: { id: true },
      });
      if (!doctor) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Selected doctor is not active at your hospital', 400);
      }
    }

    const validUntil = new Date(Date.now() + Math.max(1, validDaysNum) * 24 * 60 * 60 * 1000);

    const quote = await prisma.hospitalQuote.create({
      data: {
        caseId,
        hospitalId,
        doctorId: doctorId || null,
        title,
        description,
        estimatedStayDays: stayDaysNum,
        icuDays: icuDaysNum,
        roomCategory,
        estimatedCost: costNum,
        currency,
        inclusions: inclusions || [],
        exclusions: exclusions || [],
        status: 'SUBMITTED',
        validUntil,
        submittedBy: authUser.email,
      },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        doctorId: true,
        title: true,
        description: true,
        estimatedStayDays: true,
        icuDays: true,
        roomCategory: true,
        estimatedCost: true,
        currency: true,
        inclusions: true,
        exclusions: true,
        status: true,
        validUntil: true,
        createdAt: true,
        hospital: { select: { name: true, city: true } },
        doctor: { select: { fullName: true } },
      },
    });

    await createAuditLog({
      actorId: authUser.userId,
      action: 'HOSPITAL_QUOTE_SUBMITTED',
      entityType: 'HospitalQuote',
      entityId: quote.id,
      newValue: {
        caseId,
        hospitalId,
        title,
        estimatedCost,
        currency,
      },
      ipAddress: getClientIP(request),
      route: '/api/v1/hospital/cases',
    });

    return apiSuccess({ quote }, undefined, 201);
  } catch (err) {
    console.error('Failed to submit hospital quote:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to submit hospital quote', 500);
  }
}
