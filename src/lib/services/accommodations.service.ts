/**
 * Afzal Healthcare — Partner Accommodations & Hotel Booking Lifecycle Service
 * Handles commission redaction, partner hotel updates/soft-deactivation, and
 * role-scoped hotel booking lifecycle mutations with recalculation & audit logs.
 */

import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { encrypt } from '@/lib/auth/crypto';
import { normalizeLocale, type AppLocale } from '@/i18n/config';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { calculateHotelStayNights } from '@/lib/validation/booking-helpers';
import { getSystemSettings } from '@/lib/services/system-settings.service';
import { cleanupOrphanedAccommodationMedia } from '@/lib/services/accommodation-media.service';
import { sanitizeHotelBookingForPartner } from '@/lib/hotel/hotel-scope';
import { MAX_HOTEL_IMAGES } from '@/lib/validation/hotel-form';
import type { ServiceResult } from '@/lib/services/clinical-pathway.service';

export const HOTEL_BOOKING_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
] as const;

type HotelBookingStatus = (typeof HOTEL_BOOKING_STATUSES)[number];

const TERMINAL_BOOKING_STATUSES = new Set<string>(['CANCELLED', 'COMPLETED']);

const ALLOWED_BOOKING_TRANSITIONS: Record<string, readonly HotelBookingStatus[]> = {
  PENDING: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CANCELLED'],
  CONFIRMED: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'],
  CHECKED_IN: ['CHECKED_IN', 'COMPLETED', 'CANCELLED'],
};

export interface CreatePartnerHotelParams {
  name?: unknown;
  city?: unknown;
  address?: unknown;
  nearHospitalId?: unknown;
  distanceKm?: unknown;
  starRating?: unknown;
  nightlyRateUsd?: unknown;
  commissionPercent?: unknown;
  amenities?: unknown;
  images?: unknown;
  description?: unknown;
  contactPhone?: unknown;
  contactEmail?: unknown;
  isActive?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface UpdatePartnerHotelParams {
  id: unknown;
  name?: unknown;
  city?: unknown;
  address?: unknown;
  nearHospitalId?: unknown;
  distanceKm?: unknown;
  starRating?: unknown;
  nightlyRateUsd?: unknown;
  commissionPercent?: unknown;
  amenities?: unknown;
  images?: unknown;
  description?: unknown;
  contactPhone?: unknown;
  contactEmail?: unknown;
  isActive?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface DeactivatePartnerHotelParams {
  id: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface UpdateOwnHotelProfileParams {
  hotelId?: unknown;
  name?: unknown;
  address?: unknown;
  nightlyRateUsd?: unknown;
  amenities?: unknown;
  images?: unknown;
  description?: unknown;
  contactPhone?: unknown;
  contactEmail?: unknown;
  isActive?: unknown;
  actor: { userId: string; role: string; hotelId?: string | null; ipAddress?: string };
}

export interface UpdateHotelBookingParams {
  bookingId: unknown;
  status?: unknown;
  checkInDate?: unknown;
  checkOutDate?: unknown;
  roomType?: unknown;
  numGuests?: unknown;
  specialRequests?: unknown;
  notes?: unknown;
  actor: { userId: string; role: string; hotelId?: string | null; ipAddress?: string };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

const optionalNullableString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      return val.length > 0 ? val : null;
    });

const optionalNumberInRange = (
  label: string,
  options: { min?: number; max?: number; gt?: number; integer?: boolean }
) =>
  z
    .union([z.number(), z.string()])
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return undefined;
      const num = typeof val === 'number' ? val : val.trim() === '' ? NaN : Number(val);
      if (!Number.isFinite(num)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a valid number` });
        return z.NEVER;
      }
      if (options.integer && !Number.isInteger(num)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be an integer` });
        return z.NEVER;
      }
      if (options.gt !== undefined && num <= options.gt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be greater than ${options.gt}`,
        });
        return z.NEVER;
      }
      if (options.min !== undefined && num < options.min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be at least ${options.min}`,
        });
        return z.NEVER;
      }
      if (options.max !== undefined && num > options.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be at most ${options.max}`,
        });
        return z.NEVER;
      }
      return num;
    });

const optionalNullableEmail = z
  .string()
  .trim()
  .max(180)
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val.length === 0) return null;
    const check = z.string().email().safeParse(val);
    if (!check.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'contactEmail must be a valid email address',
      });
      return z.NEVER;
    }
    return val;
  });

const safeImageUrl = z
  .string()
  .trim()
  .min(1, 'Image URL cannot be empty')
  .refine(
    (val) => /^https?:\/\//i.test(val) || /^\/(?!\/)/.test(val),
    'Image URLs must use https://, http://, or a single-slash / path'
  );

const requiredPositiveNumber = (label: string) =>
  z.union([z.number(), z.string()]).transform((val, ctx) => {
    const num = typeof val === 'number' ? val : val.trim() === '' ? NaN : Number(val);
    if (!Number.isFinite(num) || num <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label} must be greater than 0`,
      });
      return z.NEVER;
    }
    return num;
  });

const createPartnerHotelSchema = z.object({
  name: z.string().trim().min(1, 'Hotel name is required').max(200),
  city: z.string().trim().min(1, 'City is required').max(120),
  address: z.string().trim().min(1, 'Address is required').max(500),
  nearHospitalId: optionalNullableString(120),
  distanceKm: optionalNumberInRange('distanceKm', { min: 0, max: 500 }),
  starRating: optionalNumberInRange('starRating', { min: 1, max: 5 }),
  nightlyRateUsd: requiredPositiveNumber('nightlyRateUsd'),
  commissionPercent: optionalNumberInRange('commissionPercent', { min: 0, max: 100 }),
  amenities: z.array(z.string().trim().min(1)).optional(),
  images: z.array(safeImageUrl).max(MAX_HOTEL_IMAGES, `At most ${MAX_HOTEL_IMAGES} photos allowed`).optional(),
  description: optionalNullableString(5000),
  contactPhone: optionalNullableString(60),
  contactEmail: optionalNullableEmail,
  isActive: z.boolean().optional(),
});

const updatePartnerHotelSchema = z.object({
  id: z.string().trim().min(1, 'Hotel id is required'),
  name: z.string().trim().min(1, 'Hotel name cannot be empty').max(200).optional(),
  city: z.string().trim().min(1, 'City cannot be empty').max(120).optional(),
  address: z.string().trim().min(1, 'Address cannot be empty').max(500).optional(),
  nearHospitalId: optionalNullableString(120),
  distanceKm: optionalNumberInRange('distanceKm', { min: 0, max: 500 }),
  starRating: optionalNumberInRange('starRating', { min: 1, max: 5 }),
  nightlyRateUsd: optionalNumberInRange('nightlyRateUsd', { gt: 0 }),
  commissionPercent: optionalNumberInRange('commissionPercent', { min: 0, max: 100 }),
  amenities: z.array(z.string().trim().min(1)).optional(),
  images: z.array(safeImageUrl).max(MAX_HOTEL_IMAGES, `At most ${MAX_HOTEL_IMAGES} photos allowed`).optional(),
  description: optionalNullableString(5000),
  contactPhone: optionalNullableString(60),
  contactEmail: optionalNullableEmail,
  isActive: z.boolean().optional(),
});

const updateOwnHotelProfileSchema = z.object({
  hotelId: z.string().trim().min(1, 'Hotel id is required'),
  name: z.string().trim().min(1, 'Hotel name cannot be empty').max(200).optional(),
  address: z.string().trim().min(1, 'Address cannot be empty').max(500).optional(),
  nightlyRateUsd: optionalNumberInRange('nightlyRateUsd', { gt: 0 }),
  amenities: z.array(z.string().trim().min(1)).optional(),
  images: z.array(safeImageUrl).max(MAX_HOTEL_IMAGES, `At most ${MAX_HOTEL_IMAGES} photos allowed`).optional(),
  description: optionalNullableString(5000),
  contactPhone: optionalNullableString(60),
  contactEmail: optionalNullableEmail,
  isActive: z.boolean().optional(),
});

const updateHotelBookingSchema = z.object({
  bookingId: z.string().trim().min(1, 'bookingId is required'),
  status: z.enum(HOTEL_BOOKING_STATUSES).optional(),
  checkInDate: z.string().trim().min(1).optional(),
  checkOutDate: z.string().trim().min(1).optional(),
  roomType: z.string().trim().min(1, 'roomType cannot be empty').max(160).optional(),
  numGuests: optionalNumberInRange('numGuests', { min: 1, max: 10, integer: true }),
  specialRequests: optionalNullableString(2000),
  notes: optionalNullableString(2000),
});

/**
 * Strip sensitive partner commission rates for everyone except ADMIN.
 */
export function sanitizeHotelsForViewer<T extends Record<string, unknown>>(
  hotels: T[],
  role?: string | null
): Array<T | Omit<T, 'commissionPercent'>> {
  if (role === 'ADMIN') {
    return hotels;
  }
  return hotels.map(({ commissionPercent: _commissionPercent, ...rest }) => {
    void _commissionPercent;
    return rest;
  });
}

/**
 * Strip booking commissionAmountUsd and nested hotel.commissionPercent for non-ADMIN viewers.
 */
export function sanitizeBookingForViewer<T extends Record<string, unknown>>(
  booking: T,
  role?: string | null
): T | Omit<T, 'commissionAmountUsd'> {
  if (role === 'ADMIN') {
    return booking;
  }
  const { commissionAmountUsd: _commissionAmountUsd, hotel, ...rest } = booking as T & {
    commissionAmountUsd?: unknown;
    hotel?: Record<string, unknown> | null;
  };
  void _commissionAmountUsd;

  if (hotel && typeof hotel === 'object') {
    return {
      ...rest,
      hotel: sanitizeHotelsForViewer([hotel], role)[0],
    } as Omit<T, 'commissionAmountUsd'>;
  }

  return rest as Omit<T, 'commissionAmountUsd'>;
}

/**
 * Create a new partner hotel listing (ADMIN only),
 * validating fields in parity with updatePartnerHotel and defaulting
 * commissionPercent to SystemConfig.defaultCommissionRate when omitted.
 */
export async function createPartnerHotel(
  params: CreatePartnerHotelParams
): Promise<ServiceResult<{ hotel: unknown }>> {
  const { actor } = params;

  if (actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only Admins can add partner hotels',
      status: 403,
    };
  }

  const normalizeOptional = (val: unknown) =>
    val === '' || val === null ? undefined : val;

  const parsed = createPartnerHotelSchema.safeParse({
    name: params.name,
    city: params.city,
    address: params.address,
    nearHospitalId: params.nearHospitalId,
    distanceKm: normalizeOptional(params.distanceKm),
    starRating: normalizeOptional(params.starRating),
    nightlyRateUsd: params.nightlyRateUsd,
    commissionPercent: normalizeOptional(params.commissionPercent),
    amenities: Array.isArray(params.amenities) ? params.amenities : undefined,
    images: Array.isArray(params.images) ? params.images : undefined,
    description: params.description,
    contactPhone: params.contactPhone,
    contactEmail: params.contactEmail,
    isActive: params.isActive,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid partner hotel payload',
      status: 400,
    };
  }

  const data = parsed.data;

  if (data.nearHospitalId !== undefined && data.nearHospitalId !== null) {
    const hospital = await prisma.hospital.findUnique({
      where: { id: data.nearHospitalId },
      select: { id: true },
    });
    if (!hospital) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Referenced hospital not found',
        status: 400,
      };
    }
  }

  const commissionPercent =
    data.commissionPercent !== undefined
      ? data.commissionPercent
      : (await getSystemSettings()).defaultCommissionRate;

  const hotel = await prisma.hotel.create({
    data: {
      name: data.name,
      city: data.city,
      address: data.address,
      nearHospitalId: data.nearHospitalId ?? null,
      distanceKm: data.distanceKm ?? 2.0,
      starRating: data.starRating ?? 4.5,
      nightlyRateUsd: data.nightlyRateUsd,
      commissionPercent,
      amenities: data.amenities ?? ['Wheelchair Accessible', 'Halal Food'],
      images: data.images ?? [
        'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
      ],
      description: data.description ?? null,
      contactPhone: data.contactPhone ?? null,
      contactEmail: data.contactEmail ?? null,
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
    include: {
      nearHospital: { select: { id: true, name: true, city: true } },
    },
  });

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.CREATE,
    entityType: 'Hotel',
    entityId: hotel.id,
    newValue: {
      name: hotel.name,
      city: hotel.city,
      nightlyRateUsd: hotel.nightlyRateUsd,
      commissionPercent: hotel.commissionPercent,
      isActive: hotel.isActive,
    },
    ipAddress: actor.ipAddress,
  });

  return { ok: true, data: { hotel } };
}

/**
 * Update partner hotel details or active status (ADMIN only).
 */
export async function updatePartnerHotel(
  params: UpdatePartnerHotelParams
): Promise<ServiceResult<{ hotel: unknown }>> {
  const { actor } = params;

  if (actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only Admins can update partner hotels',
      status: 403,
    };
  }

  const parsed = updatePartnerHotelSchema.safeParse({
    id: params.id,
    name: params.name,
    city: params.city,
    address: params.address,
    nearHospitalId: params.nearHospitalId,
    distanceKm: params.distanceKm,
    starRating: params.starRating,
    nightlyRateUsd: params.nightlyRateUsd,
    commissionPercent: params.commissionPercent,
    amenities: params.amenities,
    images: params.images,
    description: params.description,
    contactPhone: params.contactPhone,
    contactEmail: params.contactEmail,
    isActive: params.isActive,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid partner hotel update payload',
      status: 400,
    };
  }

  const data = parsed.data;

  const existing = await prisma.hotel.findUnique({
    where: { id: data.id },
  });

  if (!existing) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Partner hotel not found',
      status: 404,
    };
  }

  if (data.nearHospitalId !== undefined && data.nearHospitalId !== null) {
    const hospital = await prisma.hospital.findUnique({
      where: { id: data.nearHospitalId },
      select: { id: true },
    });
    if (!hospital) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Referenced hospital not found',
        status: 400,
      };
    }
  }

  const updateData: Prisma.HotelUncheckedUpdateInput = {};
  if (data.name !== undefined) updateData.name = data.name;
  if (data.city !== undefined) updateData.city = data.city;
  if (data.address !== undefined) updateData.address = data.address;
  if (data.nearHospitalId !== undefined) updateData.nearHospitalId = data.nearHospitalId;
  if (data.distanceKm !== undefined) updateData.distanceKm = data.distanceKm;
  if (data.starRating !== undefined) updateData.starRating = data.starRating;
  if (data.nightlyRateUsd !== undefined) updateData.nightlyRateUsd = data.nightlyRateUsd;
  if (data.commissionPercent !== undefined) updateData.commissionPercent = data.commissionPercent;
  if (data.amenities !== undefined) updateData.amenities = data.amenities;
  if (data.images !== undefined) updateData.images = data.images;
  if (data.description !== undefined) updateData.description = data.description;
  if (data.contactPhone !== undefined) updateData.contactPhone = data.contactPhone;
  if (data.contactEmail !== undefined) updateData.contactEmail = data.contactEmail;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;

  if (Object.keys(updateData).length === 0) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'At least one updatable field is required',
      status: 400,
    };
  }

  const updated = await prisma.hotel.update({
    where: { id: existing.id },
    data: updateData,
    include: {
      nearHospital: { select: { id: true, name: true, city: true } },
    },
  });

  if (data.images !== undefined) {
    const prevImages = Array.isArray(existing.images)
      ? existing.images.filter((item): item is string => typeof item === 'string')
      : [];
    const nextSet = new Set(data.images);
    const removedUrls = prevImages.filter((url) => !nextSet.has(url));
    if (removedUrls.length > 0) {
      void cleanupOrphanedAccommodationMedia(removedUrls);
    }
  }

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Hotel',
    entityId: existing.id,
    oldValue: {
      name: existing.name,
      city: existing.city,
      nightlyRateUsd: existing.nightlyRateUsd,
      commissionPercent: existing.commissionPercent,
      isActive: existing.isActive,
    },
    newValue: updateData,
    ipAddress: actor.ipAddress,
  });

  return { ok: true, data: { hotel: updated } };
}

/**
 * Update own hotel profile & nightly rates (HOTEL staff scoped to actor.hotelId, or ADMIN).
 * Contracted commissionPercent and starRating remain immutable for hotel partner logins.
 */
export async function updateOwnHotelProfile(
  params: UpdateOwnHotelProfileParams
): Promise<ServiceResult<{ hotel: unknown }>> {
  const { actor } = params;

  if (actor.role !== 'HOTEL' && actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only authorized Hotel Partner staff or Admins can update hotel property profiles',
      status: 403,
    };
  }

  const targetHotelId =
    actor.role === 'HOTEL' ? actor.hotelId : (params.hotelId ?? actor.hotelId);

  if (actor.role === 'HOTEL' && !actor.hotelId) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'No partner hotel is linked to your account',
      status: 403,
    };
  }

  if (
    actor.role === 'HOTEL' &&
    typeof params.hotelId === 'string' &&
    params.hotelId.trim().length > 0 &&
    params.hotelId.trim() !== actor.hotelId
  ) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'You can only update your own assigned hotel property',
      status: 403,
    };
  }

  if (
    actor.role === 'HOTEL' &&
    (params.name !== undefined ||
      params.address !== undefined ||
      params.nightlyRateUsd !== undefined ||
      params.isActive !== undefined)
  ) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message:
        'Partner hotels may only update concierge contacts, overview description, amenities, and gallery images; contact Afzal Administration to modify property name, address, contracted rate, or directory status',
      status: 403,
    };
  }

  const parsed = updateOwnHotelProfileSchema.safeParse({
    hotelId: targetHotelId,
    name: params.name,
    address: params.address,
    nightlyRateUsd: params.nightlyRateUsd,
    amenities: params.amenities,
    images: params.images,
    description: params.description,
    contactPhone: params.contactPhone,
    contactEmail: params.contactEmail,
    isActive: params.isActive,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid hotel profile update payload',
      status: 400,
    };
  }

  const data = parsed.data;
  const existing = await prisma.hotel.findUnique({ where: { id: data.hotelId } });
  if (!existing) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Partner hotel not found',
      status: 404,
    };
  }

  const updateData: Prisma.HotelUncheckedUpdateInput = {};
  if (data.name !== undefined) updateData.name = data.name;
  if (data.address !== undefined) updateData.address = data.address;
  if (data.nightlyRateUsd !== undefined) updateData.nightlyRateUsd = data.nightlyRateUsd;
  if (data.amenities !== undefined) updateData.amenities = data.amenities;
  if (data.images !== undefined) updateData.images = data.images;
  if (data.description !== undefined) updateData.description = data.description;
  if (data.contactPhone !== undefined) updateData.contactPhone = data.contactPhone;
  if (data.contactEmail !== undefined) updateData.contactEmail = data.contactEmail;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;

  if (Object.keys(updateData).length === 0) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'At least one property field update is required',
      status: 400,
    };
  }

  const updated = await prisma.hotel.update({
    where: { id: existing.id },
    data: updateData,
    include: {
      nearHospital: { select: { id: true, name: true, city: true } },
    },
  });

  if (data.images !== undefined) {
    const prevImages = Array.isArray(existing.images)
      ? existing.images.filter((item): item is string => typeof item === 'string')
      : [];
    const nextSet = new Set(data.images);
    const removedUrls = prevImages.filter((url) => !nextSet.has(url));
    if (removedUrls.length > 0) {
      void cleanupOrphanedAccommodationMedia(removedUrls);
    }
  }

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Hotel',
    entityId: existing.id,
    oldValue: {
      name: existing.name,
      address: existing.address,
      nightlyRateUsd: existing.nightlyRateUsd,
      isActive: existing.isActive,
    },
    newValue: updateData,
    ipAddress: actor.ipAddress,
  });

  return { ok: true, data: { hotel: updated } };
}

/**
 * Soft-deactivate a partner hotel (isActive: false). Never hard-deletes Hotel rows
 * so historical HotelBooking foreign keys remain intact.
 */
export async function deactivatePartnerHotel(
  params: DeactivatePartnerHotelParams
): Promise<ServiceResult<{ hotel: unknown }>> {
  const { actor } = params;

  if (actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only Admins can deactivate partner hotels',
      status: 403,
    };
  }

  const idSchema = z.string().trim().min(1, 'Hotel id is required');
  const parsedId = idSchema.safeParse(params.id);
  if (!parsedId.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsedId.error.issues[0]?.message || 'Hotel id is required',
      status: 400,
    };
  }

  const existing = await prisma.hotel.findUnique({
    where: { id: parsedId.data },
  });

  if (!existing) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Partner hotel not found',
      status: 404,
    };
  }

  const updated = await prisma.hotel.update({
    where: { id: existing.id },
    data: { isActive: false },
    include: {
      nearHospital: { select: { id: true, name: true, city: true } },
    },
  });

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.DEACTIVATE,
    entityType: 'Hotel',
    entityId: existing.id,
    oldValue: { isActive: existing.isActive },
    newValue: { isActive: false },
    ipAddress: actor.ipAddress,
  });

  return { ok: true, data: { hotel: updated } };
}

/**
 * Update a hotel booking lifecycle state, stay dates (recomputing nights, total & commission),
 * room type, guest count, or special requests under strict role & ownership checks.
 */
export async function updateHotelBooking(
  params: UpdateHotelBookingParams
): Promise<
  ServiceResult<{
    booking: unknown;
    formCSeeded?: boolean;
    needsManualFormC?: boolean;
  }>
> {
  const { actor } = params;

  if (
    actor.role !== 'PATIENT' &&
    actor.role !== 'MANAGER' &&
    actor.role !== 'HOTEL' &&
    actor.role !== 'ADMIN'
  ) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'You are not authorized to update hotel bookings',
      status: 403,
    };
  }

  const parsed = updateHotelBookingSchema.safeParse({
    bookingId: params.bookingId,
    status: params.status,
    checkInDate: params.checkInDate,
    checkOutDate: params.checkOutDate,
    roomType: params.roomType,
    numGuests: params.numGuests,
    specialRequests: params.specialRequests,
    notes: params.notes,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid hotel booking update payload',
      status: 400,
    };
  }

  const data = parsed.data;

  const booking = await prisma.hotelBooking.findUnique({
    where: { id: data.bookingId },
    include: {
      hotel: true,
      case: {
        select: {
          id: true,
          managerId: true,
          travelLogistics: true,
        },
      },
      patient: {
        select: {
          id: true,
          userId: true,
          assignedManagerId: true,
          nationality: true,
          passportNo: true,
          user: { select: { fullName: true } },
        },
      },
    },
  });

  if (!booking) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Hotel booking not found',
      status: 404,
    };
  }

  if (actor.role === 'PATIENT') {
    const patient = await prisma.patient.findUnique({
      where: { userId: actor.userId },
    });
    if (!patient) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Patient profile not found',
        status: 404,
      };
    }

    if (booking.patientId !== patient.id) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You are not authorized to modify this hotel booking',
        status: 403,
      };
    }

    const attemptedFieldEdit =
      data.checkInDate !== undefined ||
      data.checkOutDate !== undefined ||
      data.roomType !== undefined ||
      data.numGuests !== undefined ||
      data.specialRequests !== undefined ||
      data.notes !== undefined;

    if (attemptedFieldEdit || data.status !== 'CANCELLED') {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Patients may only cancel their reservation',
        status: 403,
      };
    }

    if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: `Cannot cancel a booking with status ${booking.status}`,
        status: 400,
      };
    }
  } else if (actor.role === 'MANAGER') {
    const isAssignedManager =
      booking.patient.assignedManagerId === actor.userId ||
      booking.case?.managerId === actor.userId;

    if (!isAssignedManager) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Patient is not assigned to you',
        status: 403,
      };
    }
  } else if (actor.role === 'HOTEL') {
    if (!actor.hotelId || booking.hotelId !== actor.hotelId) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You are not authorized to manage bookings for another hotel',
        status: 403,
      };
    }

    if (booking.hotel.isActive === false) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'This partner hotel property is currently inactive',
        status: 403,
      };
    }

    const attemptedFieldEdit =
      data.checkInDate !== undefined ||
      data.checkOutDate !== undefined ||
      data.roomType !== undefined ||
      data.numGuests !== undefined ||
      data.specialRequests !== undefined ||
      data.notes !== undefined;

    if (attemptedFieldEdit) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message:
          'Partner hotels may only confirm arrivals, check in, or check out guests; contact the care coordinator to modify stay dates or room terms',
        status: 403,
      };
    }

    if (data.status === 'CANCELLED') {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message:
          'Partner hotels cannot cancel bookings; contact the assigned care coordinator for cancellations',
        status: 403,
      };
    }
  }

  if (TERMINAL_BOOKING_STATUSES.has(booking.status)) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: `Cannot modify a ${booking.status} hotel booking`,
      status: 400,
    };
  }

  if (data.status !== undefined) {
    const allowedNext = ALLOWED_BOOKING_TRANSITIONS[booking.status] ?? [];
    if (!allowedNext.includes(data.status)) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: `Cannot transition booking from ${booking.status} to ${data.status}`,
        status: 400,
      };
    }
  }

  const updateData: Prisma.HotelBookingUncheckedUpdateInput = {};

  if (data.status !== undefined) {
    updateData.status = data.status;
  }
  if (data.roomType !== undefined) {
    updateData.roomType = data.roomType;
  }
  if (data.numGuests !== undefined) {
    updateData.numGuests = data.numGuests;
  }
  const effectiveSpecialRequests =
    data.specialRequests !== undefined ? data.specialRequests : data.notes;
  if (effectiveSpecialRequests !== undefined) {
    updateData.specialRequests = effectiveSpecialRequests;
  }

  if (data.checkInDate !== undefined || data.checkOutDate !== undefined) {
    const checkInInput =
      data.checkInDate ?? new Date(booking.checkInDate).toISOString();
    const checkOutInput =
      data.checkOutDate ?? new Date(booking.checkOutDate).toISOString();

    let start: Date;
    let end: Date;
    let numNights: number;
    try {
      const stay = calculateHotelStayNights(checkInInput, checkOutInput);
      start = stay.start;
      end = stay.end;
      numNights = stay.numNights;
    } catch (dateErr) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message:
          dateErr instanceof Error
            ? dateErr.message
            : 'Invalid check-in or check-out date',
        status: 400,
      };
    }

    const effectiveNightlyRate =
      booking.nightlyRateUsd !== null && booking.nightlyRateUsd !== undefined
        ? Number(booking.nightlyRateUsd)
        : Number(booking.hotel.nightlyRateUsd);
    const effectiveCommissionPercent =
      booking.commissionPercent !== null && booking.commissionPercent !== undefined
        ? Number(booking.commissionPercent)
        : Number(booking.hotel.commissionPercent);

    const totalAmountUsd = round2(numNights * effectiveNightlyRate);
    const commissionAmountUsd = round2(
      totalAmountUsd * (effectiveCommissionPercent / 100)
    );

    updateData.checkInDate = start;
    updateData.checkOutDate = end;
    updateData.numNights = numNights;
    updateData.totalAmountUsd = totalAmountUsd;
    updateData.commissionAmountUsd = commissionAmountUsd;
  }

  if (Object.keys(updateData).length === 0) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'At least one booking field update is required',
      status: 400,
    };
  }

  const isCheckInTransition = data.status === 'CHECKED_IN' && booking.status !== 'CHECKED_IN';
  let formCSeeded = false;
  let formCAlreadyExists = false;

  const isEncryptedValue = (val: string) => {
    const parts = val.split(':');
    return (
      parts.length === 3 &&
      parts[0].length === 24 &&
      parts[1].length === 32 &&
      /^[0-9a-fA-F]+$/.test(parts[0]) &&
      /^[0-9a-fA-F]+$/.test(parts[1]) &&
      /^[0-9a-fA-F]+$/.test(parts[2])
    );
  };

  const executeBookingMutation = async (tx: typeof prisma) => {
    const updatedRow = await tx.hotelBooking.update({
      where: { id: booking.id },
      data: updateData,
      include: {
        hotel: true,
        patient: {
          select: {
            id: true,
            nationality: true,
            user: { select: { fullName: true, email: true, phone: true } },
          },
        },
      },
    });

    if (isCheckInTransition) {
      const existingFormC =
        typeof tx.formCRegistration?.findFirst === 'function'
          ? await tx.formCRegistration.findFirst({
              where: { bookingId: booking.id },
              select: { id: true },
            })
          : null;

      if (existingFormC) {
        formCAlreadyExists = true;
      } else {
        const rawPassport =
          typeof booking.patient?.passportNo === 'string'
            ? booking.patient.passportNo.trim()
            : '';
        const targetCaseId = booking.caseId || booking.case?.id || null;
        if (
          rawPassport &&
          targetCaseId &&
          typeof tx.formCRegistration?.create === 'function'
        ) {
          const arrivalDate = new Date();
          const deadline = new Date(arrivalDate.getTime() + 24 * 60 * 60 * 1000);
          const rawLogistics = booking.case?.travelLogistics as
            | { visaNumber?: string | null }
            | null
            | undefined;
          const visaNumber =
            typeof rawLogistics?.visaNumber === 'string' && rawLogistics.visaNumber.trim()
              ? rawLogistics.visaNumber.trim()
              : 'PENDING';
          const hotelLabel = [booking.hotel.name, booking.hotel.city].filter(Boolean).join(', ');

          await tx.formCRegistration.create({
            data: {
              caseId: targetCaseId,
              patientId: booking.patientId,
              hotelId: booking.hotelId,
              bookingId: booking.id,
              hotelName: hotelLabel || booking.hotel.name,
              guestFullName:
                updatedRow.patient?.user?.fullName ||
                booking.patient?.user?.fullName ||
                'Guest',
              nationality:
                updatedRow.patient?.nationality ||
                booking.patient?.nationality ||
                'International',
              passportNumber: isEncryptedValue(rawPassport)
                ? rawPassport
                : encrypt(rawPassport),
              visaNumber,
              visaType: 'MEDICAL',
              arrivalDate,
              departureDate: updatedRow.checkOutDate ?? booking.checkOutDate ?? null,
              deadline,
              status: 'PENDING_SUBMISSION',
            },
          });
          formCSeeded = true;
        }
      }
    }

    return updatedRow;
  };

  const updated =
    isCheckInTransition && typeof prisma.$transaction === 'function'
      ? await prisma.$transaction((tx) => executeBookingMutation(tx as unknown as typeof prisma))
      : await executeBookingMutation(prisma);

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.UPDATE_BOOKING,
    entityType: 'HotelBooking',
    entityId: booking.id,
    oldValue: {
      status: booking.status,
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      numNights: booking.numNights,
      totalAmountUsd: booking.totalAmountUsd,
    },
    newValue: updateData,
    ipAddress: actor.ipAddress,
  });

  const needsManualFormC =
    isCheckInTransition && !formCSeeded && !formCAlreadyExists;

  if (
    data.status &&
    data.status !== booking.status &&
    typeof prisma.notification?.createMany === 'function'
  ) {
    const recipientIds = new Set<string>();
    if (booking.patient.userId && booking.patient.userId !== actor.userId) {
      recipientIds.add(booking.patient.userId);
    }
    const managerUserId = booking.case?.managerId || booking.patient.assignedManagerId;
    if (managerUserId && managerUserId !== actor.userId) {
      recipientIds.add(managerUserId);
    }

    if (recipientIds.size > 0) {
      const localeMap = new Map<string, AppLocale>();
      if (typeof prisma.user?.findMany === 'function') {
        try {
          const users = await prisma.user.findMany({
            where: { id: { in: Array.from(recipientIds) } },
            select: { id: true, preferredLocale: true },
          });
          if (Array.isArray(users)) {
            for (const u of users) {
              localeMap.set(u.id, normalizeLocale(u.preferredLocale));
            }
          }
        } catch {
          // Fall back to default English if user locale lookup is unavailable
        }
      }

      const formatBookingNotification = (locale: AppLocale) => {
        if (locale === 'uz') {
          const statusCopyUz: Record<string, string> = {
            CONFIRMED: 'hamkor mehmonxona konsyerji tomonidan tasdiqlandi',
            CHECKED_IN: needsManualFormC
              ? "mehmonxonada ro'yxatdan o'tildi — resepsiyon 24 soat ichida FRRO Form 'C' arizasini topshirishi shart"
              : "mehmonxonada ro'yxatdan o'tildi (FRRO Form C 24 soatlik SLA faol)",
            COMPLETED: 'yakunlandi va chiqish rasmiylashtirildi',
            CANCELLED: 'bekor qilindi',
          };
          const actionSummary = statusCopyUz[data.status!] ?? `${data.status} holatiga oʻzgartirildi`;
          return {
            title: `${booking.bookingNo} mehmonxona bronlash yangilandi`,
            body: `${booking.hotel.name} — ${booking.bookingNo} bronlash ${actionSummary}.`,
          };
        }
        if (locale === 'ru') {
          const statusCopyRu: Record<string, string> = {
            CONFIRMED: 'подтверждена консьержем отеля-партнёра',
            CHECKED_IN: needsManualFormC
              ? "выполнено заселение — ресепшен должен подать FRRO Form 'C' в течение 24 часов"
              : 'выполнено заселение (активен 24-часовой SLA по FRRO Form C)',
            COMPLETED: 'завершена, выезд оформлен',
            CANCELLED: 'отменена',
          };
          const actionSummary = statusCopyRu[data.status!] ?? `обновлена (${data.status})`;
          return {
            title: `Обновление бронирования отеля ${booking.bookingNo}`,
            body: `Бронь ${booking.bookingNo} в ${booking.hotel.name} ${actionSummary}.`,
          };
        }
        const statusCopyEn: Record<string, string> = {
          CONFIRMED: 'confirmed by partner hotel concierge',
          CHECKED_IN: needsManualFormC
            ? "checked in at partner hotel — reception must file FRRO Form 'C' within 24 hours"
            : 'checked in at partner hotel (FRRO Form C 24h SLA active)',
          COMPLETED: 'completed & checked out',
          CANCELLED: 'cancelled',
        };
        const actionSummary = statusCopyEn[data.status!] ?? `updated to ${data.status}`;
        return {
          title: `Hotel Reservation ${booking.bookingNo} Updated`,
          body: `${booking.hotel.name} reservation ${booking.bookingNo} was ${actionSummary}.`,
        };
      };

      try {
        await prisma.notification.createMany({
          data: Array.from(recipientIds).map((userId) => {
            const { title, body } = formatBookingNotification(localeMap.get(userId) ?? 'en');
            return {
              userId,
              channel: 'IN_APP',
              title,
              body,
              triggerEvent: 'HOTEL_BOOKING_UPDATED',
            };
          }),
        });
      } catch (notifyErr) {
        console.warn('[Hotel Booking Notification Error]', notifyErr);
      }
    }
  }

  const sanitizedBooking =
    actor.role === 'HOTEL'
      ? sanitizeHotelBookingForPartner(updated as unknown as Record<string, unknown>)
      : sanitizeBookingForViewer(updated as unknown as Record<string, unknown>, actor.role);

  return {
    ok: true,
    data: {
      booking: sanitizedBooking,
      ...(isCheckInTransition ? { formCSeeded, needsManualFormC } : {}),
    },
  };
}
