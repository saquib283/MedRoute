/**
 * Afzal Healthcare — /api/v1/admin/email-templates
 * Full CRUD for email templates. Admin only.
 */

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';
import { z } from 'zod';

const MAX_EMAIL_BODY_LENGTH = 100_000;

const createTemplateSchema = z.object({
  name: z.string().min(1).max(100),
  locale: z.enum(['en', 'uz', 'ru']).default('en'),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(MAX_EMAIL_BODY_LENGTH),
  category: z.string().min(1).default('general'),
  placeholders: z.array(z.string()).optional(),
});

const updateTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(100).optional(),
  locale: z.enum(['en', 'uz', 'ru']).optional(),
  subject: z.string().min(1).max(200).optional(),
  body: z.string().min(1).max(MAX_EMAIL_BODY_LENGTH).optional(),
  category: z.string().min(1).optional(),
  placeholders: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

function summarizeTemplateBodyForAudit(html: string) {
  return {
    bodySha256: crypto.createHash('sha256').update(html).digest('hex'),
    bodyLength: html.length,
    bodyPreview: html.slice(0, 120),
  };
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const category = searchParams.get('category') || '';
    const locale = searchParams.get('locale') || '';
    const rawPage = parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = parseInt(searchParams.get('limit') || '20', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 20;

    const where: Record<string, unknown> = { isActive: true };
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { subject: { contains: search } },
      ];
    }
    if (category) {
      where.category = category;
    }
    if (locale && ['en', 'uz', 'ru'].includes(locale)) {
      where.locale = locale;
    }

    const [templates, total] = await Promise.all([
      prisma.emailTemplate.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.emailTemplate.count({ where }),
    ]);

    return apiSuccess({
      templates,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('[Email Templates GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch templates', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const result = createTemplateSchema.safeParse(parsedBody.data);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    // Check unique name
    const existing = await prisma.emailTemplate.findUnique({ where: { name: result.data.name } });
    if (existing) {
      if (!existing.isActive) {
        return apiError(
          ERROR_CODES.CONFLICT,
          'A deleted template with this name already exists. Please choose a different name or reactivate the existing template.',
          409
        );
      }
      return apiError(ERROR_CODES.CONFLICT, 'A template with this name already exists', 409);
    }

    const sanitizedBody = sanitizeEmailHtml(result.data.body);
    const template = await prisma.emailTemplate.create({
      data: {
        name: result.data.name,
        locale: result.data.locale,
        subject: result.data.subject,
        body: sanitizedBody,
        category: result.data.category,
        placeholders: result.data.placeholders || [],
        createdBy: authUser!.userId,
      },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.TEMPLATE_CREATE,
      entityType: 'EmailTemplate',
      entityId: template.id,
      newValue: {
        name: template.name,
        subject: template.subject,
        category: template.category,
        ...summarizeTemplateBodyForAudit(sanitizedBody),
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ template }, undefined, 201);
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'P2002') {
      return apiError(ERROR_CODES.CONFLICT, 'A template with this name already exists', 409);
    }
    console.error('[Email Templates POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create template', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const result = updateTemplateSchema.safeParse(parsedBody.data);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    const { id, ...rawUpdateData } = result.data;
    const sanitizedBody =
      rawUpdateData.body !== undefined ? sanitizeEmailHtml(rawUpdateData.body) : undefined;
    const updateData = {
      ...rawUpdateData,
      ...(sanitizedBody !== undefined ? { body: sanitizedBody } : {}),
    };

    const existing = await prisma.emailTemplate.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Template not found', 404);
    }

    const template = await prisma.emailTemplate.update({
      where: { id },
      data: updateData,
    });

    const { body: _ignoredBody, ...auditSafeFields } = updateData;
    void _ignoredBody;
    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.TEMPLATE_UPDATE,
      entityType: 'EmailTemplate',
      entityId: id,
      oldValue: {
        name: existing.name,
        subject: existing.subject,
        locale: existing.locale,
        ...summarizeTemplateBodyForAudit(existing.body),
      },
      newValue: {
        ...auditSafeFields,
        ...(sanitizedBody !== undefined ? summarizeTemplateBodyForAudit(sanitizedBody) : {}),
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ template });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'P2002') {
      return apiError(ERROR_CODES.CONFLICT, 'A template with this name already exists', 409);
    }
    if (code === 'P2025') {
      return apiError(ERROR_CODES.NOT_FOUND, 'Template not found', 404);
    }
    console.error('[Email Templates PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update template', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Template ID required', 400);
    }

    const existing = await prisma.emailTemplate.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Template not found', 404);
    }

    const queuedCampaignCount = await prisma.emailCampaign.count({
      where: { templateId: id, status: 'QUEUED' },
    });
    if (queuedCampaignCount > 0) {
      return apiError(
        ERROR_CODES.CONFLICT,
        `Cannot delete template while ${queuedCampaignCount} queued campaign(s) reference it. Cancel or process them first.`,
        409
      );
    }

    // Soft delete
    await prisma.emailTemplate.update({
      where: { id },
      data: { isActive: false },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.TEMPLATE_DELETE,
      entityType: 'EmailTemplate',
      entityId: id,
      oldValue: { name: existing.name },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ message: 'Template deleted' });
  } catch (err) {
    console.error('[Email Templates DELETE Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to delete template', 500);
  }
}
