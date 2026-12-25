import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { computeSha256, generateVerificationCode } from '@/lib/legal/crypto-proof';
import { encrypt } from '@/lib/auth/crypto';
import { maskPassportNumber } from '@/lib/services/phi.service';
import { generateClinicalCertificatePdf } from '@/lib/services/clinical-certificate.service';
import { removeStoredFile, saveGeneratedBuffer } from '@/lib/services/document-storage.service';
import {
  ACTIVE_HOSPITAL_QUOTE_STATUSES,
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
    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      caseId,
      patientPassportNo,
      attendantName,
      attendantPassportNo,
      embassyLocation,
      doctorName,
      procedureName,
      estimatedArrival: bodyEstimatedArrival,
      estimatedDurationDays = 21,
      hospitalId: bodyHospitalId,
    } = parsedBody.data as {
      caseId?: string;
      patientPassportNo?: string;
      attendantName?: string;
      attendantPassportNo?: string;
      embassyLocation?: string;
      doctorName?: string;
      procedureName?: string;
      estimatedArrival?: string;
      estimatedDurationDays?: number | string;
      hospitalId?: unknown;
    };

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
        patientId: true,
        managerId: true,
        arrivalDate: true,
        status: true,
        hospitalId: true,
        patient: {
          select: {
            userId: true,
            nationality: true,
            user: { select: { fullName: true, email: true } },
          },
        },
        hospitalQuotes: {
          where: {
            OR: [
              { hospitalId, status: { in: [...ACTIVE_HOSPITAL_QUOTE_STATUSES] } },
              { status: 'ACCEPTED_BY_PATIENT' },
            ],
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

    const hasAcceptedQuoteForOtherHospital = caseRecord.hospitalQuotes.some(
      (q) => q.status === 'ACCEPTED_BY_PATIENT' && q.hospitalId !== hospitalId
    );
    const hasActiveOwnQuote = caseRecord.hospitalQuotes.some(
      (q) =>
        q.hospitalId === hospitalId &&
        (q.status === 'ACCEPTED_BY_PATIENT' ||
          (q.status === 'SUBMITTED' && !hasAcceptedQuoteForOtherHospital))
    );
    const isLinkedToHospital =
      caseRecord.hospitalId === hospitalId ||
      hasActiveOwnQuote ||
      caseRecord.appointments.length > 0 ||
      caseRecord.treatmentPlans.length > 0;
    if (authUser.role !== 'ADMIN' && !isLinkedToHospital) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned or referred to your hospital', 403);
    }

    const durationDays = parsedDuration;
    const now = new Date();
    let estimatedArrival = now;
    if (bodyEstimatedArrival !== undefined && bodyEstimatedArrival !== null && String(bodyEstimatedArrival).trim() !== '') {
      const parsedArrival = new Date(String(bodyEstimatedArrival));
      if (Number.isNaN(parsedArrival.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid estimatedArrival date', 400);
      }
      estimatedArrival = parsedArrival;
    } else if (caseRecord.arrivalDate) {
      estimatedArrival = new Date(caseRecord.arrivalDate);
    }
    const estimatedDeparture = new Date(
      estimatedArrival.getTime() + durationDays * 24 * 60 * 60 * 1000
    );
    const frroRequired = durationDays > 180;
    const verificationCode = generateVerificationCode('MR-VIL');
    const cleanPassport = String(patientPassportNo).trim();
    const cleanEmbassy = String(embassyLocation).trim();
    const cleanAttendantName = attendantName ? String(attendantName).trim() : '';
    const cleanAttendantPassport = attendantPassportNo ? String(attendantPassportNo).trim() : '';

    let invitationLetterUrl: string | null = null;
    let generatedStorageKey: string | null = null;

    if (caseId && caseRecord.patientId && prisma.document?.create && prisma.document?.update) {
      try {
        const bodyLines: string[] = [
          `Verification Code: ${verificationCode}`,
          `Hospital: ${context.hospital.name}${context.hospital.accreditation ? ` (${context.hospital.accreditation})` : ''}${context.hospital.city ? ` - ${context.hospital.city}` : ''}`,
          `Consular Mission / Embassy: ${cleanEmbassy}`,
          `Patient Passport No: ${cleanPassport}`,
          `Proposed Procedure: ${String(procedureName).trim()}`,
          `Estimated Treatment Window: ${durationDays} day(s) (Arrival: ${estimatedArrival.toISOString().slice(0, 10)}, Valid until ${estimatedDeparture.toISOString().slice(0, 10)})`,
        ];
        if (frroRequired) {
          bodyLines.push('FRRO Registration Notice: Mandatory within 14 days of arrival (stay exceeds 180 days).');
        }
        if (doctorName && String(doctorName).trim()) {
          bodyLines.push(`Attending Specialist: ${String(doctorName).trim()}`);
        }
        if (cleanAttendantName) {
          bodyLines.push(
            `MED-X Medical Attendant: ${cleanAttendantName}${cleanAttendantPassport ? ` | Passport: ${cleanAttendantPassport}` : ''}`
          );
        }

        const pdfBuffer = await generateClinicalCertificatePdf({
          title: 'Official Visa Invitation Letter (VIL)',
          category: 'VISA_INVITATION_LETTER',
          patientName: caseRecord.patient.user.fullName,
          nationality: caseRecord.patient.nationality,
          caseId,
          issuedByName: context.hospital.name,
          issuedByRole: 'Partner Hospital IPS Desk',
          issuedAt: now,
          bodyLines,
        });
        const savedPdf = await saveGeneratedBuffer(pdfBuffer, 'vil', '.pdf');
        generatedStorageKey = savedPdf.storageKey;

        const createdDoc = await prisma.document.create({
          data: {
            patientId: caseRecord.patientId,
            uploadedBy: authUser.userId,
            category: 'VISA_INVITATION_LETTER',
            fileUrl: '',
            storageKey: savedPdf.storageKey,
            fileName: `visa_invitation_letter_${verificationCode}.pdf`,
            fileSize: savedPdf.fileSize,
            mimeType: 'application/pdf',
            verificationStatus: 'ISSUED_BY_HOSPITAL',
            verifiedBy: authUser.userId,
            verificationNotes: `Issued by ${context.hospital.name} for ${cleanEmbassy} (${verificationCode})`,
            verifiedAt: now,
          },
        });
        invitationLetterUrl = `/api/v1/documents/${createdDoc.id}/download`;
        await prisma.document.update({
          where: { id: createdDoc.id },
          data: { fileUrl: invitationLetterUrl },
        });
      } catch (pdfErr) {
        if (generatedStorageKey) {
          await removeStoredFile(generatedStorageKey);
        }
        console.error('Failed to persist Hospital VIL PDF:', pdfErr);
        return apiError(
          ERROR_CODES.INTERNAL_ERROR,
          'Failed to generate Visa Invitation Letter PDF',
          500
        );
      }
    }

    const visaRecord = await prisma.visaAssistance.create({
      data: {
        caseId,
        hospitalId,
        status: 'GENERATED',
        patientFullName: caseRecord.patient.user.fullName,
        nationality: caseRecord.patient.nationality,
        passportNumber: encrypt(cleanPassport),
        treatmentDescription: procedureName,
        invitationLetterUrl,
        notes: cleanEmbassy,
        estimatedArrival,
        estimatedDeparture,
        frroRequired,
        attendantCount: cleanAttendantName ? 1 : 0,
        attendantDetails: cleanAttendantName
          ? [
              {
                name: cleanAttendantName,
                passport: cleanAttendantPassport ? encrypt(cleanAttendantPassport) : '',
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
        estimatedArrival: true,
        estimatedDeparture: true,
        frroRequired: true,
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

    if (typeof prisma.clinicalStep?.updateMany === 'function') {
      await prisma.clinicalStep.updateMany({
        where: {
          caseId,
          actionType: 'ISSUE_VIL',
          status: { not: 'COMPLETED' },
        },
        data: {
          status: 'COMPLETED',
          completedAt: now,
        },
      });
    }

    if (caseRecord.patientId && prisma.legalConsent?.create) {
      const maskedPatPassport = maskPassportNumber(cleanPassport);
      const statement =
        `Official Visa Invitation Letter (${verificationCode}) issued by ${context.hospital.name} ` +
        `for ${caseRecord.patient.user.fullName} (Nationality: ${caseRecord.patient.nationality}, Passport: ${maskedPatPassport}) ` +
        `regarding procedure "${String(procedureName).trim()}" for ${cleanEmbassy}. ` +
        `Estimated duration: ${durationDays} day(s). Issued on: ${now.toUTCString()}.`;
      const documentHash = computeSha256({
        verificationCode,
        visaRecordId: visaRecord.id,
        caseId,
        hospitalId,
        procedureName: String(procedureName).trim(),
        embassyLocation: cleanEmbassy,
        durationDays,
        signedAt: now.toISOString(),
      });
      await prisma.legalConsent.create({
        data: {
          verificationCode,
          consentType: 'VISA_LETTER_REQUEST',
          caseId,
          patientId: caseRecord.patientId,
          entityType: 'VisaAssistance',
          entityId: visaRecord.id,
          documentHash,
          signerFullName: context.hospital.name,
          signerEmail: authUser.email || context.hospital.contactEmail || '',
          signerRole: authUser.role,
          statement,
          metadata: {
            hospitalId,
            hospitalName: context.hospital.name,
            embassyLocation: cleanEmbassy,
            procedureName: String(procedureName).trim(),
            durationDays,
            frroRequired,
            validUntil: estimatedDeparture.toISOString().slice(0, 10),
            invitationLetterUrl,
          },
          ipAddress: getClientIP(request),
          signedAt: now,
        },
      });
    }

    if (typeof prisma.notification?.createMany === 'function') {
      const recipients = new Set<string>();
      if (caseRecord.patient.userId) recipients.add(caseRecord.patient.userId);
      if (caseRecord.managerId) recipients.add(caseRecord.managerId);

      if (recipients.size > 0) {
        await prisma.notification.createMany({
          data: Array.from(recipients).map((userId) => ({
            userId,
            channel: 'IN_APP' as const,
            title: 'Visa Invitation Letter Issued',
            body: `${context.hospital.name} has issued Visa Invitation Letter (${verificationCode}) for ${caseRecord.patient.user.fullName}.`,
            triggerEvent: 'VIL_ISSUED',
          })),
        });
      }
    }

    await createAuditLog({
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
      ipAddress: getClientIP(request),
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
