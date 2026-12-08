/**
 * Afzal Healthcare — GET /api/v1/auth/me
 * Returns the authenticated user's profile information.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { decryptMedicalProfile } from '@/lib/api/phi-encryption';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    // Check System Maintenance Mode
    const { checkMaintenanceActive, getSystemSettings } = await import(
      '@/lib/services/system-settings.service'
    );
    const isMaintenance = await checkMaintenanceActive(authUser!.role);
    if (isMaintenance) {
      return apiError(
        ERROR_CODES.MAINTENANCE_MODE,
        'System is currently undergoing scheduled maintenance. Please try again later.',
        503
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: authUser!.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        phone: true,
        hospitalId: true,
        hotelId: true,
        preferredLocale: true,
        isActive: true,
        totpEnabled: true,
        createdAt: true,
        hotel: {
          select: {
            id: true,
            name: true,
            city: true,
            isActive: true,
          },
        },
        patient: {
          select: {
            id: true,
            nationality: true,
            dob: true,
            bloodGroup: true,
            medicalCondition: true,
            urgencyLevel: true,
            primaryLanguage: true,
            assignedManagerId: true,
            medicalProfile: true,
          },
        },
        doctorProfile: {
          select: {
            id: true,
            hospitalId: true,
            specialisationId: true,
          }
        }
      },
    });

    if (!user) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'User not found', 404);
    }

    if (!user.isActive) {
      return apiError(ERROR_CODES.ACCOUNT_DISABLED, 'Account is disabled. Contact support.', 403);
    }

    // Load global settings for alert banner text and session timeout
    const settings = await getSystemSettings();
    const alertBannerText = settings.alertBannerText || '';
    const sessionTimeoutMinutes = settings.sessionTimeoutMinutes || 15;

    const formattedUser = user.patient?.medicalProfile
      ? {
          ...user,
          patient: {
            ...user.patient,
            medicalProfile: decryptMedicalProfile(
              user.patient.medicalProfile as Record<string, unknown>
            ),
          },
        }
      : user;

    return apiSuccess({ user: formattedUser, alertBannerText, sessionTimeoutMinutes });
  } catch (error) {
    console.error('[Get Me Error]', error);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch profile', 500);
  }
}
