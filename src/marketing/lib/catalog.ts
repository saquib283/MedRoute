import prisma from '@/lib/prisma';

export interface CatalogHospital {
  id: string;
  name: string;
  city: string;
  accreditation: string | null;
  departments: string[];
  websiteUrl: string | null;
}

export interface CatalogSpecialisation {
  id: string;
  name: string;
  description: string | null;
}

export interface CatalogDoctor {
  id: string;
  fullName: string;
  qualification: string | null;
  languages: string[];
  hospitalId: string;
  hospitalName: string;
  hospitalCity: string;
  specialisationId: string;
  specialisationName: string;
}

export interface PublicCatalogData {
  hospitals: CatalogHospital[];
  specialisations: CatalogSpecialisation[];
  doctors: CatalogDoctor[];
  connected: boolean;
}

const EMPTY_CATALOG: PublicCatalogData = {
  hospitals: [],
  specialisations: [],
  doctors: [],
  connected: false,
};

/**
 * Reads non-sensitive active hospitals, specialisations, and featured doctors
 * directly from Prisma while temporarily mounted inside MedRoute.
 * Excludes staff accounts, internal contacts, bank details, fees, and commissions.
 */
export async function fetchPublicCatalog(): Promise<PublicCatalogData> {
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

    return {
      hospitals: hospitals.map((h) => ({
        id: h.id,
        name: h.name,
        city: h.city,
        accreditation: h.accreditation,
        departments: Array.isArray(h.departments)
          ? h.departments.filter((d): d is string => typeof d === 'string')
          : [],
        websiteUrl: h.websiteUrl,
      })),
      specialisations,
      doctors: doctors.map((d) => ({
        id: d.id,
        fullName: d.fullName,
        qualification: d.qualification,
        languages: Array.isArray(d.languages)
          ? d.languages.filter((l): l is string => typeof l === 'string')
          : [],
        hospitalId: d.hospitalId,
        hospitalName: d.hospital.name,
        hospitalCity: d.hospital.city,
        specialisationId: d.specialisationId,
        specialisationName: d.specialisation.name,
      })),
      connected: true,
    };
  } catch {
    return EMPTY_CATALOG;
  }
}
