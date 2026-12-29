import { NextRequest } from 'next/server';
import { LegalConsentType } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';

const VALID_CONSENT_TYPES = new Set<string>(Object.values(LegalConsentType));

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim();
    const consentType = (searchParams.get('consentType') || '').trim();
    const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = Number.parseInt(searchParams.get('limit') || '50', 10);
    const page = Math.max(1, Number.isFinite(rawPage) ? rawPage : 1);
    const limit = Math.min(100, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 50));

    const where: Record<string, unknown> = {};

    if (consentType) {
      if (!VALID_CONSENT_TYPES.has(consentType)) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid consentType filter', 400);
      }
      where.consentType = consentType as LegalConsentType;
    }

    if (search) {
      where.OR = [
        { verificationCode: { contains: search } },
        { signerFullName: { contains: search } },
        { signerEmail: { contains: search } },
        { documentHash: { contains: search } },
      ];
    }

    const [consents, totalCount, statsByType] = await Promise.all([
      prisma.legalConsent.findMany({
        where,
        orderBy: { signedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          patient: {
            select: {
              id: true,
              nationality: true,
              user: { select: { fullName: true, email: true } },
            },
          },
          case: {
            select: {
              id: true,
              status: true,
            },
          },
        },
      }),
      prisma.legalConsent.count({ where }),
      prisma.legalConsent.groupBy({
        by: ['consentType'],
        _count: { id: true },
      }),
    ]);

    return apiSuccess({
      consents,
      totalCount,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      },
      statsByType: statsByType.map((s) => ({
        type: s.consentType,
        count: s._count.id,
      })),
    });
  } catch (err) {
    console.error('Failed to query compliance consents:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch compliance consents', 500);
  }
}
