/**
 * Afzal Healthcare — Patient Profile API Endpoint
 * GET /api/v1/patient/profile — Fetch current patient and medical data
 * PUT /api/v1/patient/profile — Update patient and medical data
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { encryptMedicalProfile, decryptMedicalProfile } from '@/lib/api/phi-encryption';
import { safeDecryptString } from '@/lib/services/phi.service';
import { medicalProfileSchema, patientProfileSchema } from '@/lib/validation/schemas';
import { Prisma } from '@prisma/client';


export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    // Retrieve Patient profile mapped to the authenticated User id
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
      include: {
        medicalProfile: true,
        user: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    // Decrypt encrypted fields before returning to client
    const decryptedPatient = {
      ...patient,
      passportNo: safeDecryptString(patient.passportNo),
      medicalProfile: decryptMedicalProfile(patient.medicalProfile as Record<string, unknown>),
    };

    // HIPAA Audit Logging (§ 164.312(b))
    await createAuditLog({
      actorId: authUser!.userId,
      action: 'VIEW_PATIENT_PROFILE',
      entityType: 'Patient',
      entityId: patient.id,
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ patient: decryptedPatient });
  } catch (err) {
    console.error('[Patient Profile GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch patient profile', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;
    const {
      bloodGroup,
      primaryLanguage,
      passportExpiry,
      emergencyContact,
      allergies,
      medications,
      surgeries,
      chronicConditions,
      specialisationsRequired,
    } = body;

    let validatedPassportExpiry: Date | null | undefined = undefined;
    if (passportExpiry !== undefined) {
      const peParsed = patientProfileSchema.shape.passportExpiry.safeParse(passportExpiry);
      if (!peParsed.success) {
        return apiError(ERROR_CODES.VALIDATION_ERROR, 'Invalid passport expiry date', 400);
      }
      validatedPassportExpiry = peParsed.data ? new Date(peParsed.data) : null;
    }

    const normalizedBloodGroup =
      bloodGroup === null || bloodGroup === '' ? null : bloodGroup;
    if (normalizedBloodGroup !== undefined && normalizedBloodGroup !== null) {
      const bgParsed = patientProfileSchema.shape.bloodGroup.safeParse(normalizedBloodGroup);
      if (!bgParsed.success) {
        return apiError(ERROR_CODES.VALIDATION_ERROR, 'Invalid blood group', 400);
      }
    }

    let normalizedPrimaryLanguage: string | null | undefined = undefined;
    if (primaryLanguage !== undefined) {
      if (primaryLanguage === null) {
        normalizedPrimaryLanguage = null;
      } else if (typeof primaryLanguage === 'string') {
        const trimmedLang = primaryLanguage.trim();
        normalizedPrimaryLanguage = trimmedLang.length > 0 ? trimmedLang : null;
      } else {
        return apiError(ERROR_CODES.VALIDATION_ERROR, 'Invalid primary language', 400);
      }
    }

    let validatedEmergencyContact:
      | { name: string; countryCode?: string; phone: string; relation: string }
      | null
      | undefined = undefined;

    if (emergencyContact === null) {
      validatedEmergencyContact = null;
    } else if (emergencyContact !== undefined) {
      const rawEc =
        typeof emergencyContact === 'object' ? (emergencyContact as Record<string, unknown>) : null;
      const isAllBlank =
        rawEc !== null &&
        !String(rawEc.name ?? '').trim() &&
        !String(rawEc.phone ?? '').trim() &&
        !String(rawEc.relation ?? '').trim();

      if (isAllBlank) {
        validatedEmergencyContact = null;
      } else {
        const ecParsed = patientProfileSchema.shape.emergencyContact.safeParse(emergencyContact);
        if (!ecParsed.success || !ecParsed.data) {
          return apiError(
            ERROR_CODES.VALIDATION_ERROR,
            'Invalid emergency contact details',
            400,
            ecParsed.success ? undefined : ecParsed.error.flatten().fieldErrors
          );
        }
        validatedEmergencyContact = {
          name: ecParsed.data.name,
          ...(ecParsed.data.countryCode ? { countryCode: ecParsed.data.countryCode } : {}),
          phone: ecParsed.data.phone,
          relation: ecParsed.data.relation,
        };
      }
    }

    const medParsed = medicalProfileSchema.safeParse({
      allergies,
      medications,
      surgeries,
      chronicConditions,
      specialisationsRequired,
    });
    if (!medParsed.success) {
      return apiError(
        ERROR_CODES.VALIDATION_ERROR,
        'Invalid medical profile details',
        400,
        medParsed.error.flatten().fieldErrors
      );
    }

    // Find the patient ID corresponding to the user ID
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    const encryptedProfileData = encryptMedicalProfile({
      allergies: medParsed.data.allergies,
      medications: medParsed.data.medications,
      surgeries: medParsed.data.surgeries,
      chronicConditions: medParsed.data.chronicConditions,
      specialisationsRequired: medParsed.data.specialisationsRequired,
    });

    // Run transaction update for both Patient and PatientMedicalProfile tables
    const updatedPatient = await prisma.$transaction(async (tx) => {
      // 1. Update Patient details
      const pat = await tx.patient.update({
        where: { id: patient.id },
        data: {
          ...(normalizedBloodGroup !== undefined ? { bloodGroup: normalizedBloodGroup } : {}),
          ...(normalizedPrimaryLanguage !== undefined
            ? { primaryLanguage: normalizedPrimaryLanguage }
            : {}),
          ...(validatedPassportExpiry !== undefined
            ? { passportExpiry: validatedPassportExpiry }
            : {}),
          ...(validatedEmergencyContact !== undefined
            ? {
                emergencyContact:
                  validatedEmergencyContact === null
                    ? Prisma.DbNull
                    : (validatedEmergencyContact as Prisma.InputJsonValue),
              }
            : {}),
        },
      });

      // 2. Update or Create PatientMedicalProfile
      await tx.patientMedicalProfile.upsert({
        where: { patientId: patient.id },
        create: {
          patientId: patient.id,
          allergies: encryptedProfileData.allergies as Prisma.InputJsonValue || [],
          medications: encryptedProfileData.medications as Prisma.InputJsonValue || [],
          surgeries: encryptedProfileData.surgeries as Prisma.InputJsonValue || [],
          chronicConditions: encryptedProfileData.chronicConditions as Prisma.InputJsonValue || [],
          specialisationsRequired: (medParsed.data.specialisationsRequired as Prisma.InputJsonValue) || [],
        },
        update: {
          allergies: encryptedProfileData.allergies !== undefined ? (encryptedProfileData.allergies as Prisma.InputJsonValue) : undefined,
          medications: encryptedProfileData.medications !== undefined ? (encryptedProfileData.medications as Prisma.InputJsonValue) : undefined,
          surgeries: encryptedProfileData.surgeries !== undefined ? (encryptedProfileData.surgeries as Prisma.InputJsonValue) : undefined,
          chronicConditions: encryptedProfileData.chronicConditions !== undefined ? (encryptedProfileData.chronicConditions as Prisma.InputJsonValue) : undefined,
          specialisationsRequired: medParsed.data.specialisationsRequired !== undefined ? (medParsed.data.specialisationsRequired as Prisma.InputJsonValue) : undefined,
        },
      });

      return pat;
    });

    // Audit Logging
    await createAuditLog({
      actorId: authUser!.userId,
      action: 'UPDATE_PATIENT_PROFILE',
      entityType: 'Patient',
      entityId: patient.id,
      ipAddress: getClientIP(request),
    });

    // Fetch the final combined object to return (including user fields matching GET)
    const finalProfile = await prisma.patient.findUnique({
      where: { id: updatedPatient.id },
      include: {
        medicalProfile: true,
        user: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    const decryptedProfile = {
      ...finalProfile,
      passportNo: safeDecryptString(finalProfile?.passportNo || ''),
      medicalProfile: decryptMedicalProfile(finalProfile?.medicalProfile as Record<string, unknown>),
    };

    return apiSuccess({ patient: decryptedProfile });
  } catch (err) {
    console.error('[Patient Profile PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update patient profile', 500);
  }
}

