/**
 * Afzal Healthcare — GET /api/v1/public/catalog
 * Read-only public marketing catalog exposing strictly non-commercial hospital,
 * specialisation, and featured doctor metadata.
 * Excludes staff accounts, internal contacts, bank details, fees, and commission rates.
 */

import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError } from '@/lib/api/response';

export async function GET() {
  try {
    const [hospitals, specialisations, doctors] = await Promise.all([
      prisma.hospital.findMany({
        where: { isActive: true },
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          city: true,
          accreditation: true,
          departments: true,
          websiteUrl: true,
        },
        take: 100,
      }),
      prisma.specialisation.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
        },
        take: 100,
      }),
      prisma.doctor.findMany({
        where: { isActive: true, hospital: { isActive: true } },
        orderBy: { fullName: 'asc' },
        select: {
          id: true,
          fullName: true,
          qualification: true,
          languages: true,
          hospitalId: true,
          specialisationId: true,
          hospital: {
            select: { name: true, city: true },
          },
          specialisation: {
            select: { name: true },
          },
        },
        take: 100,
      }),
    ]);

    const response = NextResponse.json({
      success: true,
      data: {
        specialties: MVT_SPECIALTY_OPTIONS,
        specialisations,
        hospitals: hospitals.map((h) => ({
          id: h.id,
          name: h.name,
          city: h.city,
          accreditation: h.accreditation,
          departments: Array.isArray(h.departments) ? h.departments : [],
          websiteUrl: h.websiteUrl,
        })),
        doctors: doctors.map((d) => ({
          id: d.id,
          fullName: d.fullName,
          qualification: d.qualification,
          languages: Array.isArray(d.languages) ? d.languages : [],
          hospitalId: d.hospitalId,
          hospitalName: d.hospital.name,
          hospitalCity: d.hospital.city,
          specialisationId: d.specialisationId,
          specialisationName: d.specialisation.name,
        })),
      },
    });

    response.headers.set(
      'Cache-Control',
      'public, s-maxage=3600, stale-while-revalidate=86400'
    );
    return response;
  } catch (err) {
    console.error('[Public Catalog GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load public catalog', 500);
  }
}
