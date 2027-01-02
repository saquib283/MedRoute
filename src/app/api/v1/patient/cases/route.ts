/**
 * Afzal Healthcare — Patient Cases API Endpoint
 * GET /api/v1/patient/cases — Query case status and coordinator contact
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  formatTravelLogisticsForViewer,
  safeDecryptString,
} from '@/lib/services/phi.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    // Find the patient record
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    // Retrieve active and historical cases for the patient using explicit safe projection
    const cases = await prisma.case.findMany({
      where: { patientId: patient.id },
      select: {
        id: true,
        patientId: true,
        hospitalId: true,
        primaryDoctorId: true,
        status: true,
        carePathType: true,
        notes: true,
        isUrgent: true,
        arrivalDate: true,
        departureDate: true,
        totalEstimatedCost: true,
        estimatedCostCurrency: true,
        totalBilledAmount: true,
        totalPaidAmount: true,
        treatmentPlan: true,
        travelLogistics: true,
        postReturnFollowUps: true,
        createdAt: true,
        lastUpdatedAt: true,
        manager: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
        hospital: {
          select: {
            id: true,
            name: true,
            city: true,
            address: true,
            accreditation: true,
          },
        },
        primaryDoctor: {
          select: {
            id: true,
            fullName: true,
            qualification: true,
            languages: true,
            specialisation: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        clinicalSteps: {
          select: {
            id: true,
            caseId: true,
            stageName: true,
            stageOrder: true,
            stepOrder: true,
            title: true,
            category: true,
            status: true,
            decisionBranch: true,
            doctorNotes: true,
            actionType: true,
            requiredRole: true,
            actionUrl: true,
            completedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: [
            { stageOrder: 'asc' },
            { stepOrder: 'asc' },
            { createdAt: 'asc' },
          ],
        },
        fitToFlyClearance: {
          select: {
            id: true,
            caseId: true,
            isCleared: true,
            clearanceDate: true,
            restrictions: true,
            reEvalDate: true,
            checklist: true,
            ssrCode: true,
            requiresMedif: true,
            flightNumber: true,
            departureDate: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        transferBookings: {
          where: {
            transferType: 'AIRPORT_PICKUP',
            status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          },
          select: {
            id: true,
            transferType: true,
            destinationType: true,
            routingReason: true,
            isUrgent: true,
            status: true,
            scheduledAt: true,
            pickupLocation: true,
            dropLocation: true,
            flightNumber: true,
            terminalInfo: true,
            vehicleType: true,
            driverName: true,
            driverPhone: true,
            pickedUpAt: true,
            assignedReceiver: {
              select: {
                fullName: true,
                phone: true,
              },
            },
          },
          orderBy: { scheduledAt: 'asc' },
          take: 2,
        },
        invoices: {
          where: {
            status: { notIn: ['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'] },
          },
          select: { id: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formattedCases = cases.map(({ invoices, ...c }) => ({
      ...c,
      unpaidInvoicesCount: Array.isArray(invoices) ? invoices.length : 0,
      notes: c.notes ? safeDecryptString(c.notes) : c.notes,
      ...(c.travelLogistics !== undefined
        ? {
            travelLogistics: formatTravelLogisticsForViewer(c.travelLogistics, {
              maskPassport: true,
            }),
          }
        : {}),
    }));

    return apiSuccess({ cases: formattedCases });
  } catch (err) {
    console.error('[Patient Cases GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch patient cases', 500);
  }
}
