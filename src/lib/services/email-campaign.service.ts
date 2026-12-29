/**
 * Afzal Healthcare — Email Campaign Service
 * Handles recipient resolution, XSS-safe template interpolation,
 * immediate campaign dispatch, and scheduled queue processing.
 */

import prisma from '@/lib/prisma';
import type { UserRole } from '@prisma/client';
import { normalizeLocale, type AppLocale } from '@/i18n/config';
import {
  sanitizeEmailHtml,
  interpolateCampaignTemplate,
  type CampaignRecipientContext,
} from '@/lib/validation/email-sanitizer';

const LIGHTWEIGHT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RECIPIENT_USER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  preferredLocale: true,
  patient: {
    select: {
      nationality: true,
      cases: {
        select: { status: true },
        orderBy: { createdAt: 'desc' as const },
        take: 1,
      },
    },
  },
} as const;

export interface CampaignRecipientRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  preferredLocale?: string | null;
  patient?: {
    nationality?: string | null;
    cases?: Array<{ status: string }>;
  } | null;
}

export async function findCampaignRecipients(
  targetRole: string
): Promise<CampaignRecipientRow[]> {
  if (targetRole === 'LEADS_ACTIVE') {
    if (typeof prisma?.lead?.findMany !== 'function') {
      return [];
    }

    const activeLeads = await prisma.lead.findMany({
      where: {
        status: { notIn: ['CONVERTED', 'LOST'] },
        email: { not: null },
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        nationality: true,
        preferredLanguage: true,
        status: true,
      },
    });

    const seenEmails = new Set<string>();
    const recipients: CampaignRecipientRow[] = [];

    for (const lead of activeLeads) {
      const normalizedEmail = lead.email?.trim().toLowerCase();
      if (
        !normalizedEmail ||
        !LIGHTWEIGHT_EMAIL_REGEX.test(normalizedEmail) ||
        seenEmails.has(normalizedEmail)
      ) {
        continue;
      }
      seenEmails.add(normalizedEmail);
      recipients.push({
        id: lead.id,
        fullName: lead.fullName,
        email: normalizedEmail,
        role: 'LEAD',
        preferredLocale: lead.preferredLanguage ? normalizeLocale(lead.preferredLanguage) : 'en',
        patient: {
          nationality: lead.nationality,
          cases: [{ status: lead.status }],
        },
      });
    }

    return recipients;
  }

  const userWhere: Record<string, unknown> = { isActive: true };
  if (targetRole !== 'ALL') {
    userWhere.role = targetRole as UserRole;
  }

  return prisma.user.findMany({
    where: userWhere,
    select: RECIPIENT_USER_SELECT,
  });
}

function toRecipientContext(user: CampaignRecipientRow): CampaignRecipientContext {
  return {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    nationality: user.patient?.nationality ?? null,
    caseStatus: user.patient?.cases?.[0]?.status ?? null,
  };
}

export interface CampaignTemplateVariant {
  name?: string;
  locale?: string | null;
  category?: string | null;
  subject: string;
  body: string;
}

export function getTemplateBaseKey(name: string): string {
  return name
    .replace(/\s*\((?:EN|UZ|RU|en|uz|ru)\)\s*$/i, '')
    .replace(/\s*[-—]\s*(?:EN|UZ|RU|en|uz|ru)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function resolveLocalizedTemplateVariants(
  baseTemplate: CampaignTemplateVariant
): Promise<Map<AppLocale, { subject: string; body: string; locale: AppLocale }>> {
  const defaultLocale = normalizeLocale(baseTemplate.locale ?? 'en');
  const cleanDefaultBody = sanitizeEmailHtml(baseTemplate.body);
  const byLocale = new Map<AppLocale, { subject: string; body: string; locale: AppLocale }>([
    [
      defaultLocale,
      { subject: baseTemplate.subject, body: cleanDefaultBody, locale: defaultLocale },
    ],
  ]);

  if (
    !baseTemplate.name ||
    typeof prisma?.emailTemplate?.findMany !== 'function'
  ) {
    return byLocale;
  }

  const baseKey = getTemplateBaseKey(baseTemplate.name);
  const siblings = await prisma.emailTemplate.findMany({
    where: {
      isActive: true,
      ...(baseTemplate.category ? { category: baseTemplate.category } : {}),
    },
    select: {
      name: true,
      locale: true,
      subject: true,
      body: true,
    },
  });

  if (!Array.isArray(siblings)) {
    return byLocale;
  }

  for (const sib of siblings) {
    if (getTemplateBaseKey(sib.name) !== baseKey) continue;
    const sibLocale = normalizeLocale(sib.locale);
    if (!byLocale.has(sibLocale)) {
      byLocale.set(sibLocale, {
        subject: sib.subject,
        body: sanitizeEmailHtml(sib.body),
        locale: sibLocale,
      });
    }
  }

  return byLocale;
}

export function pickVariantForRecipient(
  recipientLocale: string | null | undefined,
  variantsByLocale: Map<AppLocale, { subject: string; body: string; locale: AppLocale }>,
  fallback: { subject: string; body: string; locale: AppLocale }
) {
  const normalized = normalizeLocale(recipientLocale ?? fallback.locale);
  return variantsByLocale.get(normalized) ?? variantsByLocale.get('en') ?? fallback;
}

function buildNotifications(
  campaignId: string,
  baseTemplate: CampaignTemplateVariant,
  recipients: CampaignRecipientRow[],
  variantsByLocale: Map<AppLocale, { subject: string; body: string; locale: AppLocale }>
) {
  const fallback = {
    subject: baseTemplate.subject,
    body: sanitizeEmailHtml(baseTemplate.body),
    locale: normalizeLocale(baseTemplate.locale ?? 'en'),
  };
  return recipients.map((user) => {
    const ctx = toRecipientContext(user);
    const chosen = pickVariantForRecipient(user.preferredLocale, variantsByLocale, fallback);
    return {
      userId: user.id,
      channel: 'EMAIL' as const,
      title: interpolateCampaignTemplate(chosen.subject, ctx, { escapeHtml: false }),
      body: interpolateCampaignTemplate(chosen.body, ctx, { escapeHtml: true }),
      triggerEvent: `CAMPAIGN:${campaignId}`,
    };
  });
}

/**
 * Dispatch a campaign to a pre-resolved or queried set of active target users,
 * resolving localized template variants (`en` / `uz` / `ru`) per recipient preference
 * and persisting EMAIL notifications.
 */
export async function dispatchCampaignToRecipients(
  campaignId: string,
  template: CampaignTemplateVariant,
  targetRole: string,
  now: Date = new Date(),
  preloadedRecipients?: CampaignRecipientRow[]
) {
  const targetUsers =
    preloadedRecipients ?? (await findCampaignRecipients(targetRole));

  const validRecipients: CampaignRecipientRow[] = [];
  let failedCount = 0;
  for (const recipient of targetUsers) {
    const normalizedEmail = recipient.email?.trim().toLowerCase() ?? '';
    if (!normalizedEmail || !LIGHTWEIGHT_EMAIL_REGEX.test(normalizedEmail)) {
      failedCount += 1;
      continue;
    }
    validRecipients.push({ ...recipient, email: normalizedEmail });
  }

  let notificationsCreated = 0;

  if (validRecipients.length > 0) {
    const variantsByLocale = await resolveLocalizedTemplateVariants(template);
    const fallback = {
      subject: template.subject,
      body: sanitizeEmailHtml(template.body),
      locale: normalizeLocale(template.locale ?? 'en'),
    };

    if (targetRole === 'LEADS_ACTIVE') {
      const leadActivities = validRecipients.map((leadRecipient) => {
        const ctx = toRecipientContext(leadRecipient);
        const chosen = pickVariantForRecipient(
          leadRecipient.preferredLocale,
          variantsByLocale,
          fallback
        );
        const interpolatedSubject = interpolateCampaignTemplate(chosen.subject, ctx, {
          escapeHtml: false,
        });
        const interpolatedBody = interpolateCampaignTemplate(chosen.body, ctx, {
          escapeHtml: true,
        });

        return {
          leadId: leadRecipient.id,
          actorId: null,
          activityType: 'EMAIL' as const,
          summary: `Campaign: ${interpolatedSubject}`.slice(0, 191),
          details: {
            campaignId,
            locale: chosen.locale,
            subject: interpolatedSubject,
            bodyLength: interpolatedBody.length,
            smtpDelivered: false,
          },
        };
      });

      if (typeof prisma?.leadActivity?.createMany === 'function') {
        await prisma.leadActivity.createMany({ data: leadActivities });
      }
      notificationsCreated = validRecipients.length;

      console.warn(
        `[Lead Nurture Campaign] Campaign (ID: ${campaignId}) queued ${validRecipients.length} sanitized HTML lead activity records (${failedCount} invalid skipped). External SMTP delivery is stubbed — no outbound email was sent.`
      );
    } else {
      const notifications = buildNotifications(
        campaignId,
        template,
        validRecipients,
        variantsByLocale
      );
      await prisma.notification.createMany({ data: notifications });
      notificationsCreated = validRecipients.length;

      console.warn(
        `[Email Campaign] Campaign (ID: ${campaignId}) queued ${validRecipients.length} EMAIL notification records (${failedCount} invalid skipped). External SMTP delivery is stubbed — no outbound email was sent.`
      );
    }
  }

  const finalStatus =
    notificationsCreated === 0 && failedCount > 0 ? 'FAILED' : 'SENT';

  const updatedCampaign = await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      status: finalStatus,
      sentCount: notificationsCreated,
      failedCount,
      sentAt: now,
    },
    include: { template: { select: { name: true, subject: true } } },
  });

  return {
    campaign: updatedCampaign,
    notificationsCreated,
    failedCount,
    deliveryMode: 'NOTIFICATION_QUEUE_STUB' as const,
    smtpDelivered: false as const,
  };
}

/**
 * Create and immediately dispatch a campaign if active recipients exist.
 */
export async function dispatchImmediateCampaign(
  input: {
    name: string;
    templateId: string;
    template: {
      name: string;
      locale?: string | null;
      category?: string | null;
      subject: string;
      body: string;
    };
    targetRole: string;
    createdBy: string;
  },
  now: Date = new Date()
) {
  const targetUsers = await findCampaignRecipients(input.targetRole);
  if (targetUsers.length === 0) {
    return {
      ok: false as const,
      error: 'No active recipients found for this audience',
    };
  }

  const campaign = await prisma.emailCampaign.create({
    data: {
      name: input.name,
      templateId: input.templateId,
      targetRole: input.targetRole,
      status: 'QUEUED',
      createdBy: input.createdBy,
    },
  });

  const dispatched = await dispatchCampaignToRecipients(
    campaign.id,
    input.template,
    input.targetRole,
    now,
    targetUsers
  );

  console.log(
    `[Email Campaign] Campaign "${input.name}" (ID: ${campaign.id}) ` +
      `dispatched to ${dispatched.notificationsCreated} ${input.targetRole} users. ` +
      `Template: "${input.template.name}". SMTP send stubbed — ready for provider integration.`
  );

  return {
    ok: true as const,
    campaign: dispatched.campaign,
    notificationsCreated: dispatched.notificationsCreated,
  };
}

/**
 * Process all queued campaigns whose scheduledAt <= now.
 */
export async function processQueuedCampaigns(
  now: Date = new Date()
): Promise<{ processedCampaigns: number; notificationsCreated: number }> {
  const queued = await prisma.emailCampaign.findMany({
    where: {
      status: 'QUEUED',
      scheduledAt: { lte: now },
    },
    include: { template: true },
  });

  let processedCampaigns = 0;
  let notificationsCreated = 0;

  for (const camp of queued) {
    // Claim queued campaign atomically without prematurely marking it SENT before dispatch
    const claimed = await prisma.emailCampaign.updateMany({
      where: { id: camp.id, status: 'QUEUED', sentAt: null },
      data: { sentAt: now },
    });
    if (claimed.count === 0) continue;

    if (!camp.template || camp.template.isActive === false) {
      await prisma.emailCampaign.update({
        where: { id: camp.id },
        data: { status: 'FAILED', failedCount: { increment: 1 } },
      });
      console.warn(
        `[Scheduled Email Campaign] Skipping campaign "${camp.name}" (ID: ${camp.id}): referenced template is missing or inactive (smtpDelivered: false).`
      );
      continue;
    }

    try {
      const dispatched = await dispatchCampaignToRecipients(
        camp.id,
        camp.template,
        camp.targetRole,
        now
      );
      processedCampaigns += 1;
      notificationsCreated += dispatched.notificationsCreated;
      console.warn(
        `[Scheduled Email Campaign] Campaign "${camp.name}" processed (${dispatched.notificationsCreated} queued, ${dispatched.failedCount} failed, smtpDelivered: false). External SMTP delivery is stubbed.`
      );
    } catch (err) {
      try {
        await prisma.emailCampaign.update({
          where: { id: camp.id },
          data: { status: 'FAILED' },
        });
      } catch {
        // Preserve original dispatch error if rollback fails
      }
      throw err;
    }
  }

  return {
    processedCampaigns,
    notificationsCreated,
  };
}
