import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { z } from 'zod';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';

const updateInvoiceSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED']).optional(),
  notes: z.string().optional(),
  dueDate: z.string().optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true, address: true } },
        case: {
          select: {
            id: true,
            status: true,
            managerId: true,
            patient: {
              select: {
                id: true,
                nationality: true,
                assignedManagerId: true,
                user: { select: { fullName: true, email: true, phone: true } },
              },
            },
          },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (
      userRole === 'MANAGER' &&
      invoice.case.managerId !== userId &&
      invoice.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      data: {
        invoice: sanitizeInvoiceForViewer(invoice as unknown as Record<string, unknown>, userRole),
      },
    });
  } catch (err) {
    console.error('Failed to get invoice:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.invoice.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            status: true,
            managerId: true,
            patient: { select: { assignedManagerId: true } },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot update invoice on a closed case' }, { status: 400 });
    }

    const body = await request.json();
    const parsed = updateInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    if (parsed.data.dueDate !== undefined && Number.isNaN(new Date(parsed.data.dueDate).getTime())) {
      return NextResponse.json({ error: 'Invalid dueDate' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      updateData.status = parsed.data.status;
      if (parsed.data.status === 'SENT') updateData.issuedAt = new Date();
    }
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;
    if (parsed.data.dueDate !== undefined) updateData.dueDate = new Date(parsed.data.dueDate);

    const updated = await prisma.invoice.update({
      where: { id },
      data: updateData,
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        invoice: sanitizeInvoiceForViewer(updated as unknown as Record<string, unknown>, userRole),
      },
    });
  } catch (err) {
    console.error('Failed to update invoice:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
