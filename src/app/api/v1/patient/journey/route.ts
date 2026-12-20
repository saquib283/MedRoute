import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';
import {
  formatTravelLogisticsForViewer,
  maskVisaAssistancePassports,
  safeDecryptString,
} from '@/lib/services/phi.service';

/** Patient reads their complete journey data in one call */
export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    // Get all cases for patient with journey data (excluding DRAFT plans/invoices and internal margins/raw encrypted ePHI)
    const cases = await prisma.case.findMany({
      where: { patientId: patient.id },
      include: {
        manager: { select: { fullName: true, email: true, phone: true } },
        hospital: { select: { id: true, name: true, city: true } },
        primaryDoctor: {
          select: {
            id: true,
            fullName: true,
            specialisation: { select: { name: true } },
          },
        },
        clinicalSteps: {
          orderBy: [{ stageOrder: 'asc' }, { stepOrder: 'asc' }],
        },
        fitToFlyClearance: true,
        treatmentPlans: {
          where: { status: { not: 'DRAFT' } },
          include: {
            items: {
              include: {
                hospital: { select: { name: true, city: true } },
                doctor: { select: { fullName: true } },
              },
              orderBy: { sortOrder: 'asc' },
            },
          },
          orderBy: { updatedAt: 'desc' },
          take: 1,
        },
        visaAssistances: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { hospital: { select: { name: true } } },
        },
        transferBookings: { orderBy: { scheduledAt: 'asc' } },
        hotelBookings: {
          select: {
            id: true,
            bookingNo: true,
            caseId: true,
            hotelId: true,
            checkInDate: true,
            checkOutDate: true,
            roomType: true,
            numGuests: true,
            numNights: true,
            totalAmountUsd: true,
            status: true,
            specialRequests: true,
            createdAt: true,
            updatedAt: true,
            hotel: { select: { name: true, city: true, address: true } },
          },
          orderBy: { checkInDate: 'asc' },
        },
        appointments: {
          include: {
            hospital: { select: { name: true, city: true } },
            doctor: { select: { fullName: true, specialisation: { select: { name: true } } } },
          },
          orderBy: { scheduledAt: 'asc' },
        },
        dischargeSummaries: {
          include: { doctor: { select: { fullName: true } } },
          orderBy: { dischargeDate: 'desc' },
          take: 1,
        },
        followUps: {
          include: { doctor: { select: { fullName: true } } },
          orderBy: { scheduledAt: 'asc' },
        },
        invoices: {
          where: { status: { not: 'DRAFT' } },
          include: { payments: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedCases = cases.map((c) => ({
      ...c,
      travelLogistics: c.travelLogistics
        ? formatTravelLogisticsForViewer(c.travelLogistics, { maskPassport: true })
        : c.travelLogistics,
      visaAssistances: c.visaAssistances.map((v) =>
        maskVisaAssistancePassports(v as unknown as Record<string, unknown>)
      ),
      dischargeSummaries: c.dischargeSummaries.map((ds) => ({
        ...ds,
        diagnosis: ds.diagnosis ? safeDecryptString(ds.diagnosis) : ds.diagnosis,
      })),
      invoices: c.invoices.map((inv) =>
        sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
      ),
    }));

    return apiSuccess({ cases: sanitizedCases });
  } catch (err) {
    console.error('Failed to load patient journey:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}
