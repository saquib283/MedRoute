import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { maskPlainDocumentNumber } from '@/lib/hotel/hotel-scope';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';
import {
  formatTravelLogisticsForViewer,
  maskVisaAssistancePassports,
  safeDecryptString,
} from '@/lib/services/phi.service';

function sanitizePatientTravelLogistics(raw: unknown) {
  const formatted = formatTravelLogisticsForViewer(raw, { maskPassport: true });
  if (!formatted) return formatted;
  return {
    ...formatted,
    ...(typeof formatted.visaNumber === 'string' && formatted.visaNumber
      ? { visaNumber: maskPlainDocumentNumber(formatted.visaNumber) }
      : {}),
  };
}

/** Patient reads their complete journey data in one call */
export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      select: { id: true, passportExpiry: true },
    });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    // Explicit patient-safe projections: exclude DRAFT plans/invoices, internal IDs, costs, margins, and markers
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
            scheduledDate: true,
            timeSlot: true,
            completedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: [{ stageOrder: 'asc' }, { stepOrder: 'asc' }],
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
        treatmentPlans: {
          where: { status: { not: 'DRAFT' } },
          select: {
            id: true,
            caseId: true,
            title: true,
            description: true,
            status: true,
            totalEstimatedCost: true,
            currency: true,
            estimatedDuration: true,
            estimatedHospitalStay: true,
            estimatedRecovery: true,
            patientNotes: true,
            sentAt: true,
            respondedAt: true,
            createdAt: true,
            updatedAt: true,
            items: {
              select: {
                id: true,
                treatmentPlanId: true,
                hospitalId: true,
                doctorId: true,
                itemType: true,
                description: true,
                quantity: true,
                unitCost: true,
                totalCost: true,
                notes: true,
                sortOrder: true,
                createdAt: true,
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
          select: {
            id: true,
            caseId: true,
            hospitalId: true,
            status: true,
            patientFullName: true,
            passportNumber: true,
            nationality: true,
            treatmentDescription: true,
            estimatedArrival: true,
            estimatedDeparture: true,
            invitationLetterUrl: true,
            frroRequired: true,
            frroRegistered: true,
            attendantCount: true,
            attendantDetails: true,
            notes: true,
            requestedAt: true,
            generatedAt: true,
            sentAt: true,
            createdAt: true,
            updatedAt: true,
            hospital: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        transferBookings: {
          select: {
            id: true,
            caseId: true,
            appointmentId: true,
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
            passengerCount: true,
            specialRequests: true,
            notes: true,
            pickedUpAt: true,
            completedAt: true,
            createdAt: true,
            updatedAt: true,
            assignedReceiver: {
              select: {
                fullName: true,
                phone: true,
              },
            },
            appointment: {
              select: {
                id: true,
                appointmentType: true,
                scheduledAt: true,
                hospital: { select: { name: true } },
              },
            },
          },
          orderBy: { scheduledAt: 'asc' },
        },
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
          select: {
            id: true,
            caseId: true,
            patientId: true,
            hospitalId: true,
            doctorId: true,
            appointmentType: true,
            mode: true,
            meetingUrl: true,
            meetingProvider: true,
            interpreterLanguage: true,
            scheduledAt: true,
            status: true,
            cancellationReason: true,
            clinicalNotes: true,
            createdAt: true,
            updatedAt: true,
            hospital: { select: { name: true, city: true } },
            doctor: { select: { fullName: true, specialisation: { select: { name: true } } } },
          },
          orderBy: { scheduledAt: 'asc' },
        },
        dischargeSummaries: {
          select: {
            id: true,
            caseId: true,
            doctorId: true,
            admissionDate: true,
            dischargeDate: true,
            diagnosis: true,
            procedurePerformed: true,
            findings: true,
            conditionAtDischarge: true,
            dischargeMedications: true,
            dietaryInstructions: true,
            activityRestrictions: true,
            woundCareInstructions: true,
            warningSignsToWatch: true,
            nextReviewDate: true,
            followUpInstructions: true,
            fitToTravel: true,
            fitToTravelDate: true,
            createdAt: true,
            updatedAt: true,
            doctor: { select: { fullName: true } },
          },
          orderBy: { dischargeDate: 'desc' },
          take: 1,
        },
        followUps: {
          select: {
            id: true,
            caseId: true,
            doctorId: true,
            followUpType: true,
            status: true,
            scheduledAt: true,
            completedAt: true,
            notes: true,
            vitalSigns: true,
            patientFeedback: true,
            meetingLink: true,
            createdAt: true,
            updatedAt: true,
            doctor: { select: { fullName: true } },
          },
          orderBy: { scheduledAt: 'asc' },
        },
        invoices: {
          where: { status: { not: 'DRAFT' } },
          select: {
            id: true,
            caseId: true,
            hospitalId: true,
            hotelId: true,
            quoteId: true,
            invoiceNumber: true,
            invoiceType: true,
            status: true,
            subtotal: true,
            taxRate: true,
            taxAmount: true,
            milestoneName: true,
            installmentNumber: true,
            totalInstallments: true,
            totalAmount: true,
            paidAmount: true,
            balanceDue: true,
            currency: true,
            notes: true,
            dueDate: true,
            issuedAt: true,
            createdAt: true,
            updatedAt: true,
            payments: {
              select: {
                id: true,
                invoiceId: true,
                amount: true,
                paymentMethod: true,
                referenceNo: true,
                isSimulated: true,
                paidAt: true,
                notes: true,
                createdAt: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        medicalBills: {
          where: { status: { not: 'CANCELLED' } },
          select: {
            id: true,
            caseId: true,
            hospitalId: true,
            billNumber: true,
            title: true,
            category: true,
            totalAmount: true,
            paidAmount: true,
            currency: true,
            status: true,
            dueDate: true,
            fileName: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
            hospital: { select: { name: true, city: true } },
            items: {
              select: {
                id: true,
                description: true,
                quantity: true,
                unitPrice: true,
                amount: true,
                category: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedCases = cases.map((c) => ({
      ...c,
      patientPassportExpiry: patient.passportExpiry
        ? patient.passportExpiry.toISOString()
        : null,
      notes: c.notes ? safeDecryptString(c.notes) : c.notes,
      travelLogistics: c.travelLogistics
        ? sanitizePatientTravelLogistics(c.travelLogistics)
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
