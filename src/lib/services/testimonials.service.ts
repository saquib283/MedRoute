/**
 * Afzal Healthcare — Discharge Testimonials Service
 * Handles patient discharge testimonial submission, staff review/approval governance,
 * and privacy-safe public story projection (only APPROVED + consentToPublish = true).
 */

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import type { ServiceResult } from '@/lib/services/clinical-pathway.service';

export const ELIGIBLE_TESTIMONIAL_CASE_STATUSES = [
  'POST_TREATMENT',
  'OUTPATIENT_RECUPERATION',
  'FIT_TO_FLY_CLEARED',
  'REMOTE_REHAB',
  'CLOSED',
] as const;

const submitTestimonialSchema = z.object({
  caseId: z.string().trim().min(1, 'Case ID is required'),
  rating: z.coerce.number().int().min(1, 'Rating must be between 1 and 5').max(5),
  headline: z.string().trim().min(3, 'Headline is required (min 3 characters)').max(160),
  story: z.string().trim().min(10, 'Please share at least a short sentence (10+ characters)').max(3000),
  displayName: z.string().trim().min(2, 'Display name is required').max(120),
  country: z.string().trim().min(2, 'Country is required').max(80).optional(),
  locale: z.enum(['en', 'uz', 'ru']).optional(),
  consentToPublish: z.boolean().default(false),
});

const reviewTestimonialSchema = z.object({
  id: z.string().trim().min(1, 'Testimonial ID is required'),
  status: z.enum(['APPROVED', 'REJECTED', 'PENDING']),
  reviewNotes: z.string().trim().max(1000).nullable().optional(),
  consentToPublish: z.boolean().optional(),
});

export async function listPatientTestimonialsAndEligibleCases(userId: string): Promise<
  ServiceResult<{
    testimonials: unknown[];
    eligibleCases: {
      id: string;
      status: string;
      hospitalName: string | null;
      specialisationName: string | null;
      nationality: string;
      defaultDisplayName: string;
      hasTestimonial: boolean;
      testimonialStatus: string | null;
    }[];
  }>
> {
  const patient = await prisma.patient.findUnique({
    where: { userId },
    select: {
      id: true,
      nationality: true,
      user: { select: { fullName: true } },
    },
  });

  if (!patient) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Patient profile not found',
      status: 404,
    };
  }

  const [testimonials, cases] = await Promise.all([
    prisma.testimonial.findMany({
      where: { patientId: patient.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        hospital: { select: { id: true, name: true, city: true } },
        case: { select: { id: true, status: true } },
      },
    }),
    prisma.case.findMany({
      where: {
        patientId: patient.id,
        status: { in: [...ELIGIBLE_TESTIMONIAL_CASE_STATUSES] },
      },
      orderBy: { lastUpdatedAt: 'desc' },
      select: {
        id: true,
        status: true,
        hospital: { select: { name: true } },
        primaryDoctor: {
          select: {
            specialisation: { select: { name: true } },
          },
        },
        testimonial: { select: { id: true, status: true } },
      },
    }),
  ]);

  const parts = patient.user.fullName.trim().split(/\s+/).filter(Boolean);
  const defaultDisplayName =
    parts.length > 1
      ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
      : parts[0] || 'Patient';

  return {
    ok: true,
    data: {
      testimonials,
      eligibleCases: cases.map((c) => ({
        id: c.id,
        status: c.status,
        hospitalName: c.hospital?.name ?? null,
        specialisationName: c.primaryDoctor?.specialisation?.name ?? null,
        nationality: patient.nationality,
        defaultDisplayName,
        hasTestimonial: Boolean(c.testimonial),
        testimonialStatus: c.testimonial?.status ?? null,
      })),
    },
  };
}

export async function submitPatientTestimonial(params: {
  userId: string;
  body: unknown;
  ipAddress?: string;
}): Promise<ServiceResult<{ testimonial: unknown }>> {
  const rawBody =
    params.body && typeof params.body === 'object'
      ? (params.body as Record<string, unknown>)
      : null;
  const isWithdrawOnly =
    rawBody !== null &&
    typeof rawBody.caseId === 'string' &&
    rawBody.caseId.trim().length > 0 &&
    rawBody.consentToPublish === false &&
    Object.keys(rawBody).every((k) => k === 'caseId' || k === 'consentToPublish');

  if (isWithdrawOnly) {
    const withdrawCaseId = (rawBody.caseId as string).trim();
    const patient = await prisma.patient.findUnique({
      where: { userId: params.userId },
      select: { id: true },
    });
    if (!patient) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Patient profile not found',
        status: 404,
      };
    }

    const targetCase = await prisma.case.findUnique({
      where: { id: withdrawCaseId },
      select: {
        id: true,
        patientId: true,
        testimonial: {
          select: {
            id: true,
            status: true,
            consentToPublish: true,
          },
        },
      },
    });
    if (!targetCase) {
      return {
        ok: false,
        code: ERROR_CODES.CASE_NOT_FOUND,
        message: 'Case not found',
        status: 404,
      };
    }
    if (targetCase.patientId !== patient.id) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You can only update consent for your own care case',
        status: 403,
      };
    }
    if (!targetCase.testimonial) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Testimonial not found',
        status: 404,
      };
    }

    const updated = await prisma.testimonial.update({
      where: { id: targetCase.testimonial.id },
      data: { consentToPublish: false },
      include: {
        hospital: { select: { id: true, name: true, city: true } },
      },
    });

    await createAuditLog({
      actorId: params.userId,
      action: AUDIT_ACTIONS.SUBMIT_TESTIMONIAL,
      entityType: 'Testimonial',
      entityId: updated.id,
      oldValue: {
        consentToPublish: targetCase.testimonial.consentToPublish,
        status: targetCase.testimonial.status,
      },
      newValue: {
        caseId: targetCase.id,
        consentToPublish: false,
        status: updated.status,
      },
      ipAddress: params.ipAddress,
      route: '/api/v1/patient/testimonials',
    });

    return { ok: true, data: { testimonial: updated } };
  }

  const parsed = submitTestimonialSchema.safeParse(params.body);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: parsed.error.issues[0]?.message || 'Invalid testimonial payload',
      status: 400,
    };
  }

  const patient = await prisma.patient.findUnique({
    where: { userId: params.userId },
    select: {
      id: true,
      nationality: true,
      user: { select: { preferredLocale: true } },
    },
  });
  if (!patient) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Patient profile not found',
      status: 404,
    };
  }

  const targetCase = await prisma.case.findUnique({
    where: { id: parsed.data.caseId },
    select: {
      id: true,
      patientId: true,
      hospitalId: true,
      status: true,
      primaryDoctor: {
        select: {
          specialisation: { select: { name: true } },
        },
      },
      testimonial: {
        select: {
          id: true,
          status: true,
          consentToPublish: true,
          rating: true,
          headline: true,
          story: true,
          displayName: true,
          country: true,
          locale: true,
        },
      },
    },
  });

  if (!targetCase) {
    return {
      ok: false,
      code: ERROR_CODES.CASE_NOT_FOUND,
      message: 'Case not found',
      status: 404,
    };
  }

  if (targetCase.patientId !== patient.id) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'You can only submit feedback for your own care case',
      status: 403,
    };
  }

  if (
    !(ELIGIBLE_TESTIMONIAL_CASE_STATUSES as readonly string[]).includes(targetCase.status)
  ) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Testimonials open once your case reaches post-treatment or discharge recovery',
      status: 400,
    };
  }

  if (targetCase.testimonial?.status === 'APPROVED') {
    const existing = targetCase.testimonial;
    const isConsentWithdrawalOnly =
      parsed.data.consentToPublish === false &&
      existing.consentToPublish === true &&
      parsed.data.rating === existing.rating &&
      parsed.data.headline === existing.headline &&
      parsed.data.story === existing.story &&
      parsed.data.displayName === existing.displayName &&
      (parsed.data.country === undefined || parsed.data.country === existing.country) &&
      (parsed.data.locale === undefined || parsed.data.locale === existing.locale);

    if (isConsentWithdrawalOnly) {
      const updated = await prisma.testimonial.update({
        where: { id: existing.id },
        data: { consentToPublish: false },
        include: {
          hospital: { select: { id: true, name: true, city: true } },
        },
      });

      await createAuditLog({
        actorId: params.userId,
        action: AUDIT_ACTIONS.SUBMIT_TESTIMONIAL,
        entityType: 'Testimonial',
        entityId: updated.id,
        oldValue: {
          consentToPublish: existing.consentToPublish,
          status: existing.status,
        },
        newValue: {
          caseId: targetCase.id,
          consentToPublish: false,
          status: updated.status,
        },
        ipAddress: params.ipAddress,
        route: '/api/v1/patient/testimonials',
      });

      return { ok: true, data: { testimonial: updated } };
    }

    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Approved testimonials cannot be edited directly. Please contact your coordinator.',
      status: 409,
    };
  }

  const resolvedLocale =
    parsed.data.locale ||
    (patient.user.preferredLocale === 'uz' || patient.user.preferredLocale === 'ru'
      ? patient.user.preferredLocale
      : 'en');

  const resolvedCountry = parsed.data.country || patient.nationality || 'International';
  const payload = {
    hospitalId: targetCase.hospitalId,
    specialisationName: targetCase.primaryDoctor?.specialisation?.name ?? null,
    rating: parsed.data.rating,
    headline: parsed.data.headline,
    story: parsed.data.story,
    displayName: parsed.data.displayName,
    country: resolvedCountry,
    locale: resolvedLocale,
    consentToPublish: parsed.data.consentToPublish,
    status: 'PENDING' as const,
  };

  const testimonial = await prisma.testimonial.upsert({
    where: { caseId: targetCase.id },
    create: {
      caseId: targetCase.id,
      patientId: patient.id,
      ...payload,
    },
    update: payload,
    include: {
      hospital: { select: { id: true, name: true, city: true } },
    },
  });

  await createAuditLog({
    actorId: params.userId,
    action: AUDIT_ACTIONS.SUBMIT_TESTIMONIAL,
    entityType: 'Testimonial',
    entityId: testimonial.id,
    newValue: {
      caseId: targetCase.id,
      rating: testimonial.rating,
      consentToPublish: testimonial.consentToPublish,
      status: testimonial.status,
    },
    ipAddress: params.ipAddress,
    route: '/api/v1/patient/testimonials',
  });

  return { ok: true, data: { testimonial } };
}

export async function listTestimonialsForStaff(params: {
  userId: string;
  role: string;
  status?: string | null;
}): Promise<
  ServiceResult<{
    testimonials: unknown[];
    counts: { pending: number; approved: number; rejected: number; consented: number };
  }>
> {
  if (params.role !== 'ADMIN' && params.role !== 'MANAGER') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Staff access required',
      status: 403,
    };
  }

  const scopeWhere =
    params.role === 'MANAGER'
      ? {
          case: {
            OR: [
              { managerId: params.userId },
              { patient: { assignedManagerId: params.userId } },
            ],
          },
        }
      : {};

  const statusFilter =
    params.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(params.status)
      ? { status: params.status as 'PENDING' | 'APPROVED' | 'REJECTED' }
      : {};

  const [testimonials, pending, approved, rejected, consented] = await Promise.all([
    prisma.testimonial.findMany({
      where: { ...scopeWhere, ...statusFilter },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        hospital: { select: { id: true, name: true, city: true } },
        case: { select: { id: true, status: true } },
        patient: {
          select: {
            id: true,
            nationality: true,
            user: { select: { fullName: true } },
          },
        },
      },
      take: 150,
    }),
    prisma.testimonial.count({ where: { ...scopeWhere, status: 'PENDING' } }),
    prisma.testimonial.count({ where: { ...scopeWhere, status: 'APPROVED' } }),
    prisma.testimonial.count({ where: { ...scopeWhere, status: 'REJECTED' } }),
    prisma.testimonial.count({
      where: { ...scopeWhere, status: 'APPROVED', consentToPublish: true },
    }),
  ]);

  return {
    ok: true,
    data: {
      testimonials,
      counts: { pending, approved, rejected, consented },
    },
  };
}

export async function reviewTestimonial(params: {
  userId: string;
  role: string;
  body: unknown;
  ipAddress?: string;
}): Promise<ServiceResult<{ testimonial: unknown }>> {
  if (params.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only administrators can approve or reject testimonials for publication',
      status: 403,
    };
  }

  const parsed = reviewTestimonialSchema.safeParse(params.body);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: parsed.error.issues[0]?.message || 'Invalid review payload',
      status: 400,
    };
  }

  const existing = await prisma.testimonial.findUnique({
    where: { id: parsed.data.id },
    select: {
      id: true,
      caseId: true,
      status: true,
      consentToPublish: true,
      reviewNotes: true,
    },
  });

  if (!existing) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Testimonial not found',
      status: 404,
    };
  }

  if (
    parsed.data.consentToPublish === true &&
    existing.consentToPublish === false
  ) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message:
        'Administrators cannot grant publication consent on behalf of a patient; only the patient can opt in to publish.',
      status: 400,
    };
  }

  const nextConsent =
    parsed.data.consentToPublish !== undefined
      ? parsed.data.consentToPublish
      : existing.consentToPublish;

  const updated = await prisma.testimonial.update({
    where: { id: existing.id },
    data: {
      status: parsed.data.status,
      consentToPublish: nextConsent,
      reviewNotes:
        parsed.data.reviewNotes !== undefined ? parsed.data.reviewNotes : existing.reviewNotes,
      reviewedBy: params.userId,
      reviewedAt: new Date(),
    },
    include: {
      hospital: { select: { id: true, name: true, city: true } },
    },
  });

  await createAuditLog({
    actorId: params.userId,
    action: AUDIT_ACTIONS.REVIEW_TESTIMONIAL,
    entityType: 'Testimonial',
    entityId: updated.id,
    oldValue: {
      status: existing.status,
      consentToPublish: existing.consentToPublish,
    },
    newValue: {
      status: updated.status,
      consentToPublish: updated.consentToPublish,
    },
    ipAddress: params.ipAddress,
    route: '/api/v1/testimonials',
  });

  return { ok: true, data: { testimonial: updated } };
}

export async function listPublicApprovedTestimonials(limit = 20) {
  const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));
  const rows = await prisma.testimonial.findMany({
    where: {
      status: 'APPROVED',
      consentToPublish: true,
    },
    orderBy: [{ reviewedAt: 'desc' }, { createdAt: 'desc' }],
    take: safeLimit,
    select: {
      id: true,
      rating: true,
      headline: true,
      story: true,
      displayName: true,
      country: true,
      locale: true,
      specialisationName: true,
      createdAt: true,
      hospital: {
        select: { name: true, city: true },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    rating: row.rating,
    headline: row.headline,
    story: row.story,
    displayName: row.displayName,
    country: row.country,
    locale: row.locale,
    specialisationName: row.specialisationName,
    hospitalName: row.hospital?.name ?? null,
    hospitalCity: row.hospital?.city ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}
