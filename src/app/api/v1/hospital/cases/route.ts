import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { formatPatientForViewer } from '@/lib/services/phi.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'HOSPITAL' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Hospital IPS Desk or Admin access required', 403);
    }

    let hospitalId = authUser!.hospitalId;
    if (authUser!.role === 'ADMIN' && !hospitalId) {
      const { searchParams } = new URL(request.url);
      hospitalId = searchParams.get('hospitalId');
      if (!hospitalId) {
        const firstHosp = await prisma.hospital.findFirst();
        hospitalId = firstHosp?.id || null;
      }
    }

    if (!hospitalId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'No hospital assigned to this account', 400);
    }

    const cases = await prisma.case.findMany({
      where: {
        OR: [
          { hospitalId },
          { hospitalQuotes: { some: { hospitalId } } },
          { appointments: { some: { hospitalId } } },
          { treatmentPlans: { some: { items: { some: { hospitalId } } } } },
          { visaAssistances: { some: { hospitalId } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        patient: {
          select: {
            id: true,
            nationality: true,
            bloodGroup: true,
            medicalCondition: true,
            urgencyLevel: true,
            user: { select: { fullName: true } },
            medicalProfile: true,
            documents: {
              select: {
                id: true,
                category: true,
                fileName: true,
                fileUrl: true,
                createdAt: true,
                sha256Hash: true,
              },
            },
          },
        },
        hospitalQuotes: {
          where: { hospitalId },
          include: { doctor: { select: { id: true, fullName: true, specialisation: { select: { name: true } } } } },
        },
        appointments: { where: { hospitalId } },
      },
    });

    const formattedCases = cases.map((c) => ({
      ...c,
      patient: c.patient ? formatPatientForViewer(c.patient, { maskPassport: true }) : c.patient,
    }));

    return apiSuccess({ cases: formattedCases });
  } catch (err) {
    console.error('Failed to list hospital cases:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hospital cases', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'HOSPITAL' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Hospital IPS Desk or Admin access required', 403);
    }

    const body = await request.json();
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
    } = body;

    if (!caseId || !title || !description || estimatedCost === undefined) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing required quotation fields', 400);
    }

    const costNum = parseFloat(estimatedCost);
    const stayDaysNum = parseInt(estimatedStayDays, 10);
    const icuDaysNum = parseInt(icuDays, 10);
    const validDaysNum = parseInt(validDays, 10);
    if (!Number.isFinite(costNum) || costNum <= 0 || !Number.isFinite(stayDaysNum) || stayDaysNum < 1 || !Number.isFinite(icuDaysNum) || icuDaysNum < 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid numeric cost or duration fields', 400);
    }

    let hospitalId = authUser!.hospitalId;
    if (authUser!.role === 'ADMIN' && body.hospitalId) {
      hospitalId = body.hospitalId;
    }

    if (!hospitalId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'No hospital assigned to this account', 400);
    }

    const existingCase = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        hospitalQuotes: { where: { hospitalId }, select: { id: true } },
        appointments: { where: { hospitalId }, select: { id: true } },
        treatmentPlans: { where: { items: { some: { hospitalId } } }, select: { id: true } },
        visaAssistances: { where: { hospitalId }, select: { id: true } },
      },
    });
    if (!existingCase) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    }
    const isLinkedToHospital =
      existingCase.hospitalId === hospitalId ||
      existingCase.hospitalQuotes.length > 0 ||
      existingCase.appointments.length > 0 ||
      existingCase.treatmentPlans.length > 0 ||
      existingCase.visaAssistances.length > 0;
    if (authUser!.role !== 'ADMIN' && !isLinkedToHospital) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned or referred to your hospital', 403);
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
        submittedBy: authUser!.email,
      },
      include: {
        hospital: { select: { name: true, city: true } },
        doctor: { select: { fullName: true } },
      },
    });

    void createAuditLog({
      actorId: authUser!.userId,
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
      route: '/api/v1/hospital/cases',
    });

    return apiSuccess({ quote }, undefined, 201);
  } catch (err) {
    console.error('Failed to submit hospital quote:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to submit hospital quote', 500);
  }
}
