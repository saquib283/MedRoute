import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { resolveScopedHospitalContext } from '@/lib/hospital/hospital-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHospitalContext(request, {
      requireActive: true,
    });
    if (error || !context) return error!;

    const doctors = await prisma.doctor.findMany({
      where: { hospitalId: context.hospitalId },
      select: {
        id: true,
        fullName: true,
        qualification: true,
        languages: true,
        consultationFee: true,
        availableDays: true,
        isActive: true,
        specialisation: {
          select: {
            id: true,
            name: true,
            description: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    return apiSuccess({ doctors });
  } catch (err) {
    console.error('Failed to list hospital doctors:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch doctor roster', 500);
  }
}
