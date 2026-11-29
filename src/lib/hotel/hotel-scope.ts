import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, type AuthUser } from '@/lib/api/auth-helper';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError } from '@/lib/api/response';

export interface ScopedHotelContext {
  authUser: AuthUser;
  hotelId: string;
}

/**
 * Shared Prisma include for Hotel Partner booking & concierge views.
 * Deliberately excludes patient ePHI (medical profiles, diagnoses, clinical docs).
 */
export const HOTEL_GUEST_BOOKING_INCLUDE = {
  patient: {
    select: {
      id: true,
      nationality: true,
      primaryLanguage: true,
      user: {
        select: {
          fullName: true,
          email: true,
          phone: true,
        },
      },
    },
  },
  case: {
    select: {
      id: true,
      status: true,
      arrivalDate: true,
      departureDate: true,
      hospital: {
        select: {
          id: true,
          name: true,
          city: true,
        },
      },
      manager: {
        select: {
          fullName: true,
          email: true,
          phone: true,
        },
      },
    },
  },
  formCRegistrations: {
    select: {
      id: true,
      guestFullName: true,
      status: true,
      deadline: true,
      formCApplicationNumber: true,
      submittedAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
  },
};

/**
 * Authenticate caller and resolve their authorized Partner Hotel ID.
 * - HOTEL users are strictly pinned to `authUser.hotelId` and cannot inspect other hotels.
 * - ADMIN users may pass `?hotelId=...` (or override) for oversight, defaulting to the first hotel.
 */
export async function resolveScopedHotelContext(
  request: NextRequest,
  explicitHotelId?: string | null
): Promise<{ context?: ScopedHotelContext; error?: NextResponse }> {
  const { user: authUser, error } = requireAuth(request);
  if (error) return { error };

  if (authUser.role !== 'HOTEL' && authUser.role !== 'ADMIN') {
    return {
      error: apiError(ERROR_CODES.FORBIDDEN, 'Partner hotel portal access required', 403),
    };
  }

  if (authUser.role === 'HOTEL') {
    if (!authUser.hotelId) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'No partner hotel is linked to this account', 403),
      };
    }
    if (explicitHotelId && explicitHotelId.trim() && explicitHotelId.trim() !== authUser.hotelId) {
      return {
        error: apiError(ERROR_CODES.FORBIDDEN, 'Cross-hotel access is prohibited', 403),
      };
    }
    return {
      context: {
        authUser,
        hotelId: authUser.hotelId,
      },
    };
  }

  // ADMIN oversight mode: allow ?hotelId= query param, or fallback to first configured hotel
  const queryHotelId =
    explicitHotelId?.trim() || new URL(request.url).searchParams.get('hotelId')?.trim();
  if (queryHotelId) {
    return {
      context: {
        authUser,
        hotelId: queryHotelId,
      },
    };
  }

  if (authUser.hotelId) {
    return {
      context: {
        authUser,
        hotelId: authUser.hotelId,
      },
    };
  }

  const firstHotel = await prisma.hotel.findFirst({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    select: { id: true },
  });

  if (!firstHotel) {
    return {
      error: apiError(ERROR_CODES.NOT_FOUND, 'No partner hotels configured', 404),
    };
  }

  return {
    context: {
      authUser,
      hotelId: firstHotel.id,
    },
  };
}

export function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeHoursRemaining(deadline: Date, now: Date = new Date()): number {
  return Math.round(((deadline.getTime() - now.getTime()) / (1000 * 60 * 60)) * 10) / 10;
}
