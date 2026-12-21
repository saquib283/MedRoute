import { NextResponse, NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { computeSha256 } from '@/lib/legal/crypto-proof';
import { createAuditLog } from '@/lib/api/audit-logger';
import { decryptMedicalProfile } from '@/lib/api/phi-encryption';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';
import {
  formatTravelLogisticsForViewer,
  maskPassportNumber,
  maskVisaAssistancePassports,
  safeDecryptString,
} from '@/lib/services/phi.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, createdAt: true } },
        medicalProfile: true,
        cases: {
          include: {
            clinicalSteps: { orderBy: [{ stageOrder: 'asc' }, { stepOrder: 'asc' }] },
            fitToFlyClearance: true,
            transplantCompliance: true,
            treatmentPlans: { include: { items: true } },
            invoices: { include: { lineItems: true, payments: true } },
            appointments: true,
            visaAssistances: true,
            transferBookings: true,
            dischargeSummaries: true,
            followUps: true,
            medicalBills: { include: { items: true } },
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
              },
            },
            formCRegistrations: true,
          },
        },
        medicalBills: {
          include: { items: true },
          orderBy: { createdAt: 'desc' },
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
          },
          orderBy: { checkInDate: 'desc' },
        },
        formCRegistrations: {
          orderBy: { createdAt: 'desc' },
        },
        transplantCompliances: {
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
        legalConsents: true,
        grievanceRecords: true,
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

    const maskedFormCs = patient.formCRegistrations.map((fc) => ({
      ...fc,
      passportNumber: fc.passportNumber ? maskPassportNumber(fc.passportNumber) : fc.passportNumber,
    }));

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
          ? formatTravelLogisticsForViewer(c.travelLogistics, { maskPassport: true })
          : c.travelLogistics,
        transplantCompliance: c.transplantCompliance
          ? maskTransplantCompliance(c.transplantCompliance)
          : c.transplantCompliance,
        invoices: c.invoices.map((inv) =>
          sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
        ),
        visaAssistances: c.visaAssistances.map((v) =>
          maskVisaAssistancePassports(v as unknown as Record<string, unknown>)
        ),
        formCRegistrations: c.formCRegistrations.map((fc) => ({
          ...fc,
          passportNumber: fc.passportNumber ? maskPassportNumber(fc.passportNumber) : fc.passportNumber,
        })),
        dischargeSummaries: c.dischargeSummaries.map((ds) => ({
          ...ds,
          diagnosis: ds.diagnosis ? safeDecryptString(ds.diagnosis) : ds.diagnosis,
        })),
      })),
      medicalBills: patient.medicalBills,
      hotelBookings: patient.hotelBookings,
      formCRegistrations: maskedFormCs,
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
    void createAuditLog({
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
      route: '/api/v1/patient/privacy/export',
    });

    return new NextResponse(JSON.stringify(finalPacket, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="MediRoute-DSAR-Export-${patient.id}.json"`,
        'Cache-Control': 'private, no-cache, no-store',
      },
    });
  } catch (err) {
    console.error('Failed to generate DSAR export packet:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to generate privacy export', 500);
  }
}
