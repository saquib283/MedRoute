/**
 * Mirrored from MedRoute src/lib/validation/leads-crm-schemas.ts (publicInquirySchema)
 * so client & BFF validation match the backend CRM contract 1:1.
 */

import { z } from 'zod';
import {
  LEAD_URGENCY_LEVELS,
  PREFERRED_TRAVEL_WINDOWS,
} from '@/marketing/lib/constants';

const PHONE_REGEX = /^\+?[0-9\s\-()]{6,20}$/;

function optionalTrimmedString(maxLen: number) {
  return z
    .string()
    .max(maxLen)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    });
}

const optionalEmailSchema = z
  .string()
  .max(191)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim().toLowerCase();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => !val || z.string().email().safeParse(val).success, {
    message: 'Invalid email address',
  });

const optionalPhoneSchema = z
  .string()
  .max(32)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => !val || PHONE_REGEX.test(val), {
    message: 'Invalid phone number format',
  });

const optionalTravelWindowSchema = z
  .union([z.enum(PREFERRED_TRAVEL_WINDOWS), z.literal('')])
  .nullable()
  .optional()
  .transform((val) => (val === '' ? null : val));

const optionalPositiveOrZeroNumberSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;
      return Number(trimmed);
    }
    return val;
  })
  .refine(
    (val) =>
      val === undefined ||
      val === null ||
      (!Number.isNaN(val) && val >= 0 && val <= 10_000_000),
    {
      message: 'Amount must be a valid non-negative number',
    }
  );

export const publicInquirySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(120, 'Full name must be at most 120 characters'),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    whatsappNumber: optionalPhoneSchema,
    nationality: z.string().trim().min(2, 'Nationality is required').max(100),
    countryOfResidence: optionalTrimmedString(100),
    preferredLanguage: optionalTrimmedString(60),
    medicalCondition: z
      .string()
      .trim()
      .min(5, 'Please briefly describe the medical condition')
      .max(4000, 'Medical condition summary is too long'),
    specialtyInterest: optionalTrimmedString(80),
    urgencyLevel: z.enum(LEAD_URGENCY_LEVELS).optional().default('ROUTINE'),
    hasDiagnosticReports: z.boolean().optional().default(false),
    passportReady: z.boolean().optional().default(false),
    preferredTravelWindow: optionalTravelWindowSchema,
    estimatedBudgetUsd: optionalPositiveOrZeroNumberSchema,
    referralCode: optionalTrimmedString(64),
    utmSource: optionalTrimmedString(120),
    utmMedium: optionalTrimmedString(120),
    utmCampaign: optionalTrimmedString(120),
    inquiryType: z.enum(['PATIENT', 'B2B_PARTNER']).optional(),
    websiteUrl: z.string().max(200).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.email && !data.phone && !data.whatsappNumber) {
      ctx.addIssue({
        code: 'custom',
        message: 'Provide at least a phone number, WhatsApp number, or email address',
        path: ['phone'],
      });
    }
  });

export const inquiryBffSchema = publicInquirySchema.and(
  z.object({
    locale: z.enum(['en', 'uz', 'ru']).optional().default('en'),
    turnstileToken: z.string().max(4096).optional(),
  })
);

export type PublicInquiryInput = z.infer<typeof publicInquirySchema>;
export type InquiryBffInput = z.infer<typeof inquiryBffSchema>;
