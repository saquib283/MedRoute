import { NextResponse, NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { computeSha256 } from '@/lib/legal/crypto-proof';
import { createAuditLog } from '@/lib/api/audit-logger';
import { decryptMedicalProfile } from '@/lib/api/phi-encryption';
import { maskPlainDocumentNumber } from '@/lib/hotel/hotel-scope';
import { sanitizeInvoiceForViewer, scrubInternalMarkers } from '@/lib/services/billing.service';
import {
  formatTravelLogisticsForViewer,
  maskPassportNumber,
  maskVisaAssistancePassports,
  safeDecryptString,
} from '@/lib/services/phi.service';

const DSAR_RATE_WINDOW_MS = 15 * 60 * 1000;
const DSAR_MAX_REQUESTS = 5;
const dsarRateLimiter = createSlidingWindowStore();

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

const HOTEL_BOOKING_SELECT = {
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
} as const;

const FORM_C_SELECT = {
  id: true,
  caseId: true,
  patientId: true,
  hotelId: true,
  bookingId: true,
  hotelName: true,
  guestFullName: true,
  nationality: true,
  passportNumber: true,
  visaNumber: true,
  visaType: true,
  arrivalDate: true,
  departureDate: true,
  deadline: true,
  status: true,
  formCApplicationNumber: true,
  acknowledgementDocUrl: true,
  submittedAt: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const;

const TRANSPLANT_SELECT = {
  id: true,
  caseId: true,
  patientId: true,
  organType: true,
  donorFullName: true,
  donorNationality: true,
  donorPassport: true,
  donorRelation: true,
  donorAge: true,
  form21EmbassyNocUrl: true,
  form11JointApplicationUrl: true,
  dnaTissueTypingReportUrl: true,
  notarizedAffidavitUrl: true,
  approvalStatus: true,
  committeeMeetingDate: true,
  committeeNocNumber: true,
  committeeDecisionNotes: true,
  verifiedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const MEDICAL_BILL_SELECT = {
  id: true,
  caseId: true,
  patientId: true,
  hospitalId: true,
  billNumber: true,
  title: true,
  category: true,
  totalAmount: true,
  paidAmount: true,
  currency: true,
  status: true,
  dueDate: true,
  fileUrl: true,
  fileName: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      id: true,
      billId: true,
      description: true,
      quantity: true,
      unitPrice: true,
      amount: true,
      category: true,
    },
  },
} as const;

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const retryAfterSec = dsarRateLimiter.check(
      authUser!.userId,
      DSAR_MAX_REQUESTS,
      DSAR_RATE_WINDOW_MS
    );
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many privacy export requests. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      select: {
        id: true,
        nationality: true,
        passportNo: true,
        passportExpiry: true,
        dob: true,
        bloodGroup: true,
        primaryLanguage: true,
        emergencyContact: true,
        user: { select: { id: true, fullName: true, email: true, phone: true, createdAt: true } },
        medicalProfile: {
          select: {
            id: true,
            patientId: true,
            allergies: true,
            medications: true,
            surgeries: true,
            chronicConditions: true,
            specialisationsRequired: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        cases: {
          select: {
            id: true,
            patientId: true,
            hospitalId: true,
            primaryDoctorId: true,
            status: true,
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
            transplantCompliance: { select: TRANSPLANT_SELECT },
            treatmentPlans: {
              where: { status: { not: 'DRAFT' } },
              select: {
                id: true,
                caseId: true,
                title: true,
                description: true,
                status: true,
                totalEstimatedCost: true,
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
                  },
                },
              },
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
                lineItems: {
                  select: {
                    id: true,
                    invoiceId: true,
                    description: true,
                    quantity: true,
                    unitPrice: true,
                    totalPrice: true,
                    category: true,
                    sortOrder: true,
                    createdAt: true,
                  },
                },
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
              },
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
              },
            },
            transferBookings: {
              select: {
                id: true,
                caseId: true,
                transferType: true,
                status: true,
                scheduledAt: true,
                pickupLocation: true,
                dropLocation: true,
                vehicleType: true,
                driverName: true,
                driverPhone: true,
                passengerCount: true,
                specialRequests: true,
                notes: true,
                completedAt: true,
                createdAt: true,
                updatedAt: true,
              },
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
              },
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
              },
            },
            medicalBills: { select: MEDICAL_BILL_SELECT },
            hotelBookings: { select: HOTEL_BOOKING_SELECT },
            formCRegistrations: { select: FORM_C_SELECT },
          },
        },
        medicalBills: {
          select: MEDICAL_BILL_SELECT,
          orderBy: { createdAt: 'desc' },
        },
        hotelBookings: {
          select: HOTEL_BOOKING_SELECT,
          orderBy: { checkInDate: 'desc' },
        },
        formCRegistrations: {
          select: FORM_C_SELECT,
          orderBy: { createdAt: 'desc' },
        },
        transplantCompliances: {
          select: TRANSPLANT_SELECT,
          orderBy: { createdAt: 'desc' },
        },
        documents: {
          select: {
            id: true,
            category: true,
            fileName: true,
            fileSize: true,
            mimeType: true,
            sha256Hash: true,
            createdAt: true,
          },
        },
        legalConsents: {
          select: {
            id: true,
            verificationCode: true,
            consentType: true,
            caseId: true,
            patientId: true,
            entityType: true,
            entityId: true,
            documentHash: true,
            signerFullName: true,
            signerEmail: true,
            signerRole: true,
            statement: true,
            metadata: true,
            ipAddress: true,
            userAgent: true,
            geoCountry: true,
            signedAt: true,
            createdAt: true,
          },
        },
        grievanceRecords: {
          select: {
            id: true,
            ticketNumber: true,
            patientId: true,
            caseId: true,
            category: true,
            severity: true,
            subject: true,
            description: true,
            status: true,
            acknowledgedAt: true,
            resolutionNotes: true,
            resolvedAt: true,
            slaAcknowledgeDeadline: true,
            slaResolutionDeadline: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient record not found', 404);
    }

    const [messages, notifications] = await Promise.all([
      prisma.message.findMany({
        where: {
          OR: [{ senderId: authUser!.userId }, { receiverId: authUser!.userId }],
        },
        select: {
          id: true,
          senderId: true,
          receiverId: true,
          subject: true,
          body: true,
          isRead: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.notification.findMany({
        where: { userId: authUser!.userId },
        select: {
          id: true,
          channel: true,
          title: true,
          body: true,
          triggerEvent: true,
          isRead: true,
          sentAt: true,
        },
        orderBy: { sentAt: 'desc' },
        take: 500,
      }),
    ]);

    const caseIds = patient.cases.map((c) => c.id);
    const treatmentPlanIds = patient.cases.flatMap((c) => c.treatmentPlans.map((tp) => tp.id));
    const invoiceIds = patient.cases.flatMap((c) => c.invoices.map((inv) => inv.id));
    const paymentIds = patient.cases.flatMap((c) =>
      c.invoices.flatMap((inv) => inv.payments.map((p) => p.id))
    );
    const medicalBillIds = patient.medicalBills.map((b) => b.id);
    const appointmentIds = patient.cases.flatMap((c) => c.appointments.map((a) => a.id));
    const dischargeIds = patient.cases.flatMap((c) => c.dischargeSummaries.map((d) => d.id));
    const visaIds = patient.cases.flatMap((c) => c.visaAssistances.map((v) => v.id));
    const hotelBookingIds = patient.hotelBookings.map((hb) => hb.id);
    const formCIds = patient.formCRegistrations.map((f) => f.id);
    const transplantIds = patient.transplantCompliances.map((tc) => tc.id);
    const consentIds = patient.legalConsents.map((lc) => lc.id);
    const grievanceIds = patient.grievanceRecords.map((g) => g.id);
    const docIds = patient.documents.map((d) => d.id);

    const disclosureOrClauses: Array<{ entityType: string; entityId: string | { in: string[] } }> = [
      { entityType: 'Patient', entityId: patient.id },
    ];
    const addDisclosureScope = (entityType: string, ids: string[]) => {
      if (ids.length > 0) {
        disclosureOrClauses.push({ entityType, entityId: { in: ids } });
      }
    };
    addDisclosureScope('Document', docIds);
    addDisclosureScope('Case', caseIds);
    addDisclosureScope('TreatmentPlan', treatmentPlanIds);
    addDisclosureScope('Invoice', invoiceIds);
    addDisclosureScope('Payment', paymentIds);
    addDisclosureScope('MedicalBill', medicalBillIds);
    addDisclosureScope('Appointment', appointmentIds);
    addDisclosureScope('DischargeSummary', dischargeIds);
    addDisclosureScope('VisaAssistance', visaIds);
    addDisclosureScope('HotelBooking', hotelBookingIds);
    addDisclosureScope('FormCRegistration', formCIds);
    addDisclosureScope('TransplantCompliance', transplantIds);
    addDisclosureScope('LegalConsent', consentIds);
    addDisclosureScope('GrievanceRecord', grievanceIds);

    // Fetch accounting of disclosures (HIPAA § 164.528 / DPDP audit logs for this patient)
    const auditDisclosures = await prisma.auditLog.findMany({
      where: {
        OR: disclosureOrClauses,
      },
      select: {
        id: true,
        actorId: true,
        action: true,
        entityType: true,
        createdAt: true,
        ipAddress: true,
        status: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });

    // Never expose staff actors' IP addresses (or internal actorIds) to patients.
    const accountingOfDisclosures = auditDisclosures.map((entry) => ({
      id: entry.id,
      action: entry.action,
      entityType: entry.entityType,
      createdAt: entry.createdAt,
      status: entry.status,
      ...(entry.actorId === authUser!.userId ? { ipAddress: entry.ipAddress } : {}),
    }));

    const maskTransplantCompliance = <T extends { donorPassport?: string | null }>(tc: T): T => ({
      ...tc,
      donorPassport: tc.donorPassport ? maskPassportNumber(tc.donorPassport) : tc.donorPassport,
    });

    const maskFormCRecord = <
      T extends { passportNumber?: string | null; visaNumber?: string | null },
    >(
      fc: T
    ): T => ({
      ...fc,
      passportNumber: fc.passportNumber ? maskPassportNumber(fc.passportNumber) : fc.passportNumber,
      visaNumber: fc.visaNumber ? maskPlainDocumentNumber(fc.visaNumber) : fc.visaNumber,
    });

    const sanitizeBillRecord = <T extends { notes?: string | null }>(bill: T): T => ({
      ...bill,
      notes: typeof bill.notes === 'string' ? scrubInternalMarkers(bill.notes) : bill.notes,
    });

    const exportPacket = {
      exportMetadata: {
        exportTitle: 'Official Data Subject Access Request (DSAR) Evidentiary Packet',
        exportType: 'DPDP Act 2023 / HIPAA § 164.524 / GDPR Article 15 Compliance Export',
        patientId: patient.id,
        patientFullName: patient.user.fullName,
        generatedAt: new Date().toISOString(),
        issuer: 'MediRoute India Pvt. Ltd. (Data Fiduciary)',
      },
      patientIdentity: {
        id: patient.id,
        fullName: patient.user.fullName,
        email: patient.user.email,
        phone: patient.user.phone,
        nationality: patient.nationality,
        passportNo: patient.passportNo ? maskPassportNumber(patient.passportNo) : null,
        passportExpiry: patient.passportExpiry,
        dob: patient.dob,
        bloodGroup: patient.bloodGroup,
        primaryLanguage: patient.primaryLanguage,
        emergencyContact: patient.emergencyContact,
        memberSince: patient.user.createdAt,
      },
      medicalProfile: patient.medicalProfile
        ? decryptMedicalProfile(patient.medicalProfile as Record<string, unknown>)
        : null,
      casesAndClinicalJourney: patient.cases.map((c) => ({
        ...c,
        notes: c.notes ? safeDecryptString(c.notes) : c.notes,
        travelLogistics: c.travelLogistics
          ? sanitizePatientTravelLogistics(c.travelLogistics)
          : c.travelLogistics,
        transplantCompliance: c.transplantCompliance
          ? maskTransplantCompliance(c.transplantCompliance)
          : c.transplantCompliance,
        invoices: c.invoices.map((inv) =>
          sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
        ),
        medicalBills: c.medicalBills.map((bill) => sanitizeBillRecord(bill)),
        visaAssistances: c.visaAssistances.map((v) =>
          maskVisaAssistancePassports(v as unknown as Record<string, unknown>)
        ),
        formCRegistrations: c.formCRegistrations.map((fc) => maskFormCRecord(fc)),
        dischargeSummaries: c.dischargeSummaries.map((ds) => ({
          ...ds,
          diagnosis: ds.diagnosis ? safeDecryptString(ds.diagnosis) : ds.diagnosis,
        })),
      })),
      medicalBills: patient.medicalBills.map((bill) => sanitizeBillRecord(bill)),
      hotelBookings: patient.hotelBookings,
      formCRegistrations: patient.formCRegistrations.map((fc) => maskFormCRecord(fc)),
      transplantCompliances: patient.transplantCompliances.map((tc) => maskTransplantCompliance(tc)),
      messages,
      notifications,
      documentVaultSignatures: patient.documents,
      signedLegalConsentsAndProofs: patient.legalConsents,
      statutoryGrievances: patient.grievanceRecords,
      accountingOfDisclosures,
    };

    // Calculate whole-packet cryptographic SHA-256 seal
    const exportPacketHash = computeSha256(exportPacket);

    const finalPacket = {
      ...exportPacket,
      cryptographicIntegritySeal: {
        algorithm: 'SHA-256',
        digest: exportPacketHash,
        verifiedAt: new Date().toISOString(),
      },
    };

    // Audit the export action (Accounting of Disclosures)
    await createAuditLog({
      actorId: authUser!.userId,
      action: 'PATIENT_DSAR_EXPORT_GENERATED',
      entityType: 'Patient',
      entityId: patient.id,
      newValue: {
        packetHash: exportPacketHash,
        consentsCount: patient.legalConsents.length,
        documentsCount: patient.documents.length,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'GET',
      route: '/api/v1/patient/privacy/export',
    });

    return new NextResponse(JSON.stringify(finalPacket, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="MediRoute-DSAR-Export-${patient.id}.json"`,
        'Cache-Control': 'private, no-cache, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('Failed to generate DSAR export packet:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to generate privacy export', 500);
  }
}
