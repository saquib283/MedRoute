import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { getClientIP } from '@/lib/api/auth-helper';
import { updateOwnHotelProfile } from '@/lib/services/accommodations.service';
import { resolveScopedHotelContext } from '@/lib/hotel/hotel-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const hotel = await prisma.hotel.findUnique({
      where: { id: context.hotelId },
      include: {
        nearHospital: { select: { id: true, name: true, city: true } },
        _count: { select: { bookings: true } },
      },
    });

    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }

    return apiSuccess({
      hotel: {
        ...hotel,
        nightlyRateUsd: Number(hotel.nightlyRateUsd),
        commissionPercent: Number(hotel.commissionPercent),
      },
    });
  } catch (err) {
    console.error('[Hotel Property GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch partner hotel profile', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const result = await updateOwnHotelProfile({
      hotelId: body.hotelId ?? context.hotelId,
      name: body.name,
      address: body.address,
      nightlyRateUsd: body.nightlyRateUsd,
      amenities: body.amenities,
      images: body.images,
      description: body.description,
      contactPhone: body.contactPhone,
      contactEmail: body.contactEmail,
      isActive: body.isActive,
      actor: {
        userId: context.authUser.userId,
        role: context.authUser.role,
        hotelId: context.hotelId,
        ipAddress: getClientIP(request),
      },
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    const updatedHotel = result.data.hotel as Record<string, unknown>;
    return apiSuccess({
      hotel: {
        ...updatedHotel,
        nightlyRateUsd: Number(updatedHotel.nightlyRateUsd),
        commissionPercent: Number(updatedHotel.commissionPercent),
      },
    });
  } catch (err) {
    console.error('[Hotel Property PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update partner hotel profile', 500);
  }
}
