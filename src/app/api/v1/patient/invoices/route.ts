import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    const invoices = await prisma.invoice.findMany({
      where: { case: { patientId: patient.id }, status: { not: 'DRAFT' } },
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true } },
        case: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );

    return apiSuccess({ invoices: sanitizedInvoices });
  } catch (err) {
    console.error('Failed to load patient invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load invoices', 500);
  }
}
