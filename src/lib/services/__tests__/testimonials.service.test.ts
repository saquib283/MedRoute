jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    patient: { findUnique: jest.fn() },
    case: { findUnique: jest.fn(), findMany: jest.fn() },
    testimonial: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
  },
}));

jest.mock('@/lib/api/audit-logger', () => ({
  AUDIT_ACTIONS: {
    SUBMIT_TESTIMONIAL: 'SUBMIT_TESTIMONIAL',
    REVIEW_TESTIMONIAL: 'REVIEW_TESTIMONIAL',
  },
  createAuditLog: jest.fn().mockResolvedValue(undefined),
}));

import prisma from '@/lib/prisma';
import {
  listPublicApprovedTestimonials,
  reviewTestimonial,
  submitPatientTestimonial,
} from '../testimonials.service';

const mockPrisma = prisma as unknown as {
  patient: { findUnique: jest.Mock };
  case: { findUnique: jest.Mock };
  testimonial: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
    count: jest.Mock;
  };
};

describe('testimonials.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks testimonial submission for a case belonging to another patient', async () => {
    mockPrisma.patient.findUnique.mockResolvedValue({
      id: 'pat-1',
      nationality: 'Uzbekistan',
      user: { preferredLocale: 'uz' },
    });
    mockPrisma.case.findUnique.mockResolvedValue({
      id: 'case-other',
      patientId: 'pat-2',
      hospitalId: 'hosp-1',
      status: 'CLOSED',
      primaryDoctor: null,
      testimonial: null,
    });

    const res = await submitPatientTestimonial({
      userId: 'user-1',
      body: {
        caseId: 'case-other',
        rating: 5,
        headline: 'Great care',
        story: 'Very supportive team from arrival through discharge.',
        displayName: 'Dilshod R.',
        consentToPublish: true,
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(403);
    expect(mockPrisma.testimonial.upsert).not.toHaveBeenCalled();
  });

  it('blocks submission before case reaches post-treatment or discharge', async () => {
    mockPrisma.patient.findUnique.mockResolvedValue({
      id: 'pat-1',
      nationality: 'Uzbekistan',
      user: { preferredLocale: 'en' },
    });
    mockPrisma.case.findUnique.mockResolvedValue({
      id: 'case-early',
      patientId: 'pat-1',
      hospitalId: 'hosp-1',
      status: 'UNDER_REVIEW',
      primaryDoctor: null,
      testimonial: null,
    });

    const res = await submitPatientTestimonial({
      userId: 'user-1',
      body: {
        caseId: 'case-early',
        rating: 5,
        headline: 'Great start',
        story: 'Looking forward to arriving in New Delhi soon.',
        displayName: 'Dilshod R.',
        consentToPublish: false,
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(400);
  });

  it('prevents editing an already approved testimonial', async () => {
    mockPrisma.patient.findUnique.mockResolvedValue({
      id: 'pat-1',
      nationality: 'Uzbekistan',
      user: { preferredLocale: 'en' },
    });
    mockPrisma.case.findUnique.mockResolvedValue({
      id: 'case-1',
      patientId: 'pat-1',
      hospitalId: 'hosp-1',
      status: 'CLOSED',
      primaryDoctor: null,
      testimonial: { id: 't-1', status: 'APPROVED' },
    });

    const res = await submitPatientTestimonial({
      userId: 'user-1',
      body: {
        caseId: 'case-1',
        rating: 4,
        headline: 'Updated title',
        story: 'Trying to overwrite an already published story.',
        displayName: 'Dilshod R.',
        consentToPublish: true,
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(409);
  });

  it('rejects MANAGER attempting to approve a testimonial for publication', async () => {
    const res = await reviewTestimonial({
      userId: 'mgr-1',
      role: 'MANAGER',
      body: { id: 't-1', status: 'APPROVED' },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(403);
    expect(mockPrisma.testimonial.update).not.toHaveBeenCalled();
  });

  it('queries strictly APPROVED and consented stories for the public endpoint', async () => {
    mockPrisma.testimonial.findMany.mockResolvedValue([
      {
        id: 't-pub',
        rating: 5,
        headline: 'Smooth heart surgery',
        story: 'Everything was well organized from Tashkent to Delhi.',
        displayName: 'Dilshod R.',
        country: 'Uzbekistan',
        locale: 'uz',
        specialisationName: 'Cardiology',
        createdAt: new Date('2027-01-01T10:00:00.000Z'),
        hospital: { name: 'Fortis Escorts', city: 'New Delhi' },
      },
    ]);

    const items = await listPublicApprovedTestimonials(10);
    expect(mockPrisma.testimonial.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'APPROVED', consentToPublish: true },
      })
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual(
      expect.objectContaining({
        displayName: 'Dilshod R.',
        hospitalName: 'Fortis Escorts',
      })
    );
  });
});
