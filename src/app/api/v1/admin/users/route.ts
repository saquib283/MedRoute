/**
 * Afzal Healthcare — /api/v1/admin/users
 * Full CRUD for user management with audit logging and Admin guards.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { hashPassword } from '@/lib/auth/password';
import { onboardPatient } from '@/lib/services/onboarding.service';
import { formatPatientForViewer } from '@/lib/services/phi.service';
import { paginationSchema, registerSchema } from '@/lib/validation/schemas';
import { z } from 'zod';

const createUserSchema = z.object({
  email: z.string().email(),
  password: registerSchema.shape.password,
  fullName: z.string().min(1),
  role: z.enum(['PATIENT', 'MANAGER', 'ADMIN', 'DOCTOR', 'HOSPITAL', 'HOTEL']),
  hospitalId: z.string().nullable().optional(),
  hotelId: z.string().nullable().optional(),
  phone: z.string().optional(),
  nationality: z.string().optional(),
  passportNo: z.string().optional(),
  dob: z.string().optional(),
  primaryLanguage: z.string().optional(),
  medicalCondition: z.string().optional(),
  urgencyLevel: z.enum(['ROUTINE', 'SEMI_URGENT', 'URGENT']).optional(),
  assignedManagerId: z.string().nullable().optional(),
});

const updateUserSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  role: z.enum(['PATIENT', 'MANAGER', 'ADMIN', 'DOCTOR', 'HOSPITAL', 'HOTEL']).optional(),
  hospitalId: z.string().nullable().optional(),
  hotelId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const role = searchParams.get('role') || '';
    const isActiveParam = searchParams.get('isActive');
    const paginationParsed = paginationSchema.safeParse({
      page: searchParams.get('page') || undefined,
      limit: searchParams.get('limit') || undefined,
    });
    if (!paginationParsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid pagination parameters', 400);
    }
    const { page, limit } = paginationParsed.data;

    const where: Record<string, unknown> = {};
    if (search) {
      where.OR = [
        { fullName: { contains: search } },
        { email: { contains: search } },
      ];
    }
    if (role) {
      where.role = role;
    }
    if (isActiveParam !== null && isActiveParam !== '') {
      where.isActive = isActiveParam === 'true';
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          hospitalId: true,
          hotelId: true,
          hospital: { select: { id: true, name: true } },
          hotel: { select: { id: true, name: true } },
          phone: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    return apiSuccess({ users, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error('[Admin Users GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch users', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    const result = createUserSchema.safeParse(body);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    if (result.data.role === 'PATIENT') {
      const nationality = result.data.nationality?.trim() || '';
      const passportNo = result.data.passportNo?.trim() || '';
      const dob = result.data.dob?.trim() || '';

      if (nationality.length < 2 || passportNo.length < 5 || !dob || isNaN(Date.parse(dob))) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Nationality, passport number (min 5 chars), and valid date of birth are required for patient accounts',
          400
        );
      }

      const onboardRes = await onboardPatient(
        {
          email: result.data.email,
          password: result.data.password,
          fullName: result.data.fullName,
          phone: result.data.phone,
          nationality,
          passportNo,
          dob,
          primaryLanguage: result.data.primaryLanguage,
          medicalCondition: result.data.medicalCondition,
          urgencyLevel: result.data.urgencyLevel,
          assignedManagerId: result.data.assignedManagerId,
        },
        {
          actorId: authUser!.userId,
          ipAddress: getClientIP(request),
        }
      );

      if (!onboardRes.ok) {
        return apiError(onboardRes.code, onboardRes.message, onboardRes.status);
      }

      return apiSuccess(
        {
          user: onboardRes.user,
          patient: formatPatientForViewer(onboardRes.patient, { maskPassport: true }),
          initialCase: onboardRes.initialCase,
        },
        undefined,
        201
      );
    }

    if (result.data.role === 'HOSPITAL') {
      if (!result.data.hospitalId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'hospitalId is required for HOSPITAL portal accounts', 400);
      }
      const hospital = await prisma.hospital.findUnique({
        where: { id: result.data.hospitalId },
        select: { id: true, isActive: true },
      });
      if (!hospital) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Hospital not found', 404);
      }
      if (!hospital.isActive) {
        return apiError(ERROR_CODES.HOSPITAL_INACTIVE, 'Selected hospital is inactive', 400);
      }
    }

    if (result.data.role === 'HOTEL') {
      if (!result.data.hotelId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'hotelId is required for HOTEL portal accounts', 400);
      }
      const hotel = await prisma.hotel.findUnique({
        where: { id: result.data.hotelId },
        select: { id: true, isActive: true },
      });
      if (!hotel) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
      }
      if (!hotel.isActive) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Selected partner hotel is inactive', 400);
      }
    }

    const normalizedEmail = result.data.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return apiError(ERROR_CODES.USER_ALREADY_EXISTS, 'Email already exists', 409);
    }

    const passwordHash = await hashPassword(result.data.password);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        fullName: result.data.fullName.trim(),
        role: result.data.role,
        hospitalId: result.data.role === 'HOSPITAL' ? result.data.hospitalId || null : null,
        hotelId: result.data.role === 'HOTEL' ? result.data.hotelId || null : null,
        phone: result.data.phone?.trim() || null,
      },
      select: { id: true, email: true, fullName: true, role: true, hospitalId: true, hotelId: true, isActive: true },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'User',
      entityId: user.id,
      newValue: { email: user.email, role: user.role, fullName: user.fullName },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ user }, undefined, 201);
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'P2002') {
      return apiError(ERROR_CODES.USER_ALREADY_EXISTS, 'Email already exists', 409);
    }
    console.error('[Admin Users POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create user', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    const result = updateUserSchema.safeParse(body);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    const { id, ...updateData } = result.data;

    if (
      id === authUser!.userId &&
      (updateData.isActive === false || (updateData.role && updateData.role !== 'ADMIN'))
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Cannot deactivate or demote your own admin account',
        400
      );
    }

    // Fetch existing user
    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'User not found', 404);
    }

    const nextRole = updateData.role ?? existingUser.role;
    const nextUpdateData: typeof updateData = { ...updateData };
    if (updateData.email !== undefined) {
      nextUpdateData.email = updateData.email.trim().toLowerCase();
    }

    if (nextRole === 'HOSPITAL') {
      const targetHospitalId =
        updateData.hospitalId !== undefined ? updateData.hospitalId : existingUser.hospitalId;
      if (!targetHospitalId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'hospitalId is required for HOSPITAL portal accounts', 400);
      }
      const hospital = await prisma.hospital.findUnique({
        where: { id: targetHospitalId },
        select: { id: true, isActive: true },
      });
      if (!hospital) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Hospital not found', 404);
      }
      const isAssigningHospital =
        targetHospitalId !== existingUser.hospitalId || existingUser.role !== 'HOSPITAL';
      if (isAssigningHospital && !hospital.isActive) {
        return apiError(ERROR_CODES.HOSPITAL_INACTIVE, 'Selected hospital is inactive', 400);
      }
      nextUpdateData.hospitalId = targetHospitalId;
    } else if (updateData.role !== undefined || updateData.hospitalId !== undefined) {
      nextUpdateData.hospitalId = null;
    }

    if (nextRole === 'HOTEL') {
      const targetHotelId =
        updateData.hotelId !== undefined ? updateData.hotelId : existingUser.hotelId;
      if (!targetHotelId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'hotelId is required for HOTEL portal accounts', 400);
      }
      const hotel = await prisma.hotel.findUnique({
        where: { id: targetHotelId },
        select: { id: true, isActive: true },
      });
      if (!hotel) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
      }
      const isAssigningHotel =
        targetHotelId !== existingUser.hotelId || existingUser.role !== 'HOTEL';
      if (isAssigningHotel && !hotel.isActive) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Selected partner hotel is inactive', 400);
      }
      nextUpdateData.hotelId = targetHotelId;
    } else if (updateData.role !== undefined || updateData.hotelId !== undefined) {
      nextUpdateData.hotelId = null;
    }

    const nextHospitalId =
      nextUpdateData.hospitalId !== undefined ? nextUpdateData.hospitalId : existingUser.hospitalId;
    const nextHotelId =
      nextUpdateData.hotelId !== undefined ? nextUpdateData.hotelId : existingUser.hotelId;
    const shouldRevokeTokens =
      nextUpdateData.isActive === false ||
      nextRole !== existingUser.role ||
      nextHospitalId !== existingUser.hospitalId ||
      nextHotelId !== existingUser.hotelId;
    const shouldDeactivateDoctor =
      nextUpdateData.isActive === false && existingUser.role === 'DOCTOR';

    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: nextUpdateData,
        select: { id: true, email: true, fullName: true, role: true, hospitalId: true, hotelId: true, isActive: true },
      });

      if (shouldDeactivateDoctor) {
        await tx.doctor.updateMany({
          where: { userId: id },
          data: { isActive: false },
        });
      }

      if (shouldRevokeTokens) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return updated;
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'User',
      entityId: id,
      oldValue: {
        email: existingUser.email,
        role: existingUser.role,
        hospitalId: existingUser.hospitalId,
        hotelId: existingUser.hotelId,
        fullName: existingUser.fullName,
        isActive: existingUser.isActive,
      },
      newValue: nextUpdateData,
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ user });
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'P2002') {
      return apiError(ERROR_CODES.USER_ALREADY_EXISTS, 'Email already exists', 409);
    }
    console.error('[Admin Users PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update user', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('id');
    if (!userId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'User ID required', 400);
    }

    if (userId === authUser!.userId) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Cannot deactivate or demote your own admin account',
        400
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, role: true, fullName: true },
    });
    if (!existingUser) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'User not found', 404);
    }

    // Soft delete (and cascade deactivation to linked Doctor profile)
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { isActive: false },
      });

      if (existingUser.role === 'DOCTOR') {
        await tx.doctor.updateMany({
          where: { userId },
          data: { isActive: false },
        });
      }

      // Revoke tokens
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.DEACTIVATE,
      entityType: 'User',
      entityId: userId,
      oldValue: existingUser,
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ message: 'User deactivated' });
  } catch (err) {
    console.error('[Admin Users DELETE Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to delete user', 500);
  }
}
