import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { z } from 'zod';
import { generateInvoiceNumber } from '@/lib/constants';
import {
  roundCurrencyAmount,
  sanitizeInvoiceForViewer,
  syncCaseInvoiceTotals,
} from '@/lib/services/billing.service';

const createInvoiceSchema = z.object({
  caseId: z.string(),
  hospitalId: z.string().optional(),
  invoiceType: z.enum(['TREATMENT', 'ACCOMMODATION', 'LOGISTICS', 'FACILITATION_FEE']),
  currency: z.string().default('INR'),
  notes: z.string().optional(),
  dueDate: z.string().optional(),
  lineItems: z.array(z.object({
    description: z.string().min(1),
    quantity: z.number().int().positive().default(1),
    unitPrice: z.number().positive(),
    category: z.string().optional(),
  })).min(1),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');
    const status = searchParams.get('status');
    const invoiceType = searchParams.get('invoiceType');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (status) where.status = status;
    if (invoiceType) where.invoiceType = invoiceType;
    if (userRole === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: userId },
          { patient: { assignedManagerId: userId } },
        ],
      };
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true } },
        case: {
          select: {
            id: true,
            status: true,
            patient: {
              select: {
                id: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, userRole)
    );

    return NextResponse.json({ success: true, data: { invoices: sanitizedInvoices } });
  } catch (err) {
    console.error('Failed to load invoices:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const { caseId, hospitalId, invoiceType, currency, notes, dueDate, lineItems } = parsed.data;

    // Verify case access
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        patient: { select: { assignedManagerId: true } },
      },
    });
    if (!caseRecord) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }
    if (
      userRole === 'MANAGER' &&
      caseRecord.managerId !== userId &&
      caseRecord.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Not authorized for this case' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && caseRecord.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot create invoice on a closed case' }, { status: 400 });
    }
    if (dueDate && Number.isNaN(new Date(dueDate).getTime())) {
      return NextResponse.json({ error: 'Invalid dueDate' }, { status: 400 });
    }

    // Validate hospitalId exists if provided
    let hospitalRecord: { id: string; commissionRate: unknown } | null = null;
    if (hospitalId) {
      hospitalRecord = await prisma.hospital.findUnique({ where: { id: hospitalId } });
      if (!hospitalRecord) {
        return NextResponse.json({ error: 'Hospital not found' }, { status: 400 });
      }
    }

    // Get system configs for defaults
    const configs = await prisma.systemConfig.findMany({
      where: {
        key: { in: ['defaultCommissionRate', 'defaultHotelCommission', 'taxRate', 'invoicePrefix'] },
      },
    });
    const configMap = Object.fromEntries(configs.map(c => [c.key, c.value]));

    // Calculate subtotal with consistent 2-decimal currency rounding
    const processedItems = lineItems.map((item, idx) => ({
      ...item,
      totalPrice: roundCurrencyAmount(item.unitPrice * item.quantity),
      sortOrder: idx,
    }));
    const subtotal = roundCurrencyAmount(
      processedItems.reduce((sum, item) => sum + item.totalPrice, 0)
    );

    // Determine commission rate based on invoice type
    let commissionRate = 0;
    if (invoiceType === 'TREATMENT' && hospitalId) {
      const parsedDefault = parseFloat(configMap.defaultCommissionRate ?? '20');
      commissionRate = hospitalRecord?.commissionRate
        ? Number(hospitalRecord.commissionRate)
        : Number.isFinite(parsedDefault) && parsedDefault >= 0 && parsedDefault <= 100
          ? parsedDefault
          : 20;
    } else if (invoiceType === 'ACCOMMODATION') {
      const parsedHotel = parseFloat(configMap.defaultHotelCommission ?? '15');
      commissionRate =
        Number.isFinite(parsedHotel) && parsedHotel >= 0 && parsedHotel <= 100
          ? parsedHotel
          : 15;
    }

    const parsedTaxRate = parseFloat(configMap.taxRate ?? '18');
    const taxRate =
      Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
        ? parsedTaxRate
        : 18;
    const taxAmount = roundCurrencyAmount(subtotal * (taxRate / 100));
    const commissionAmount = roundCurrencyAmount(subtotal * (commissionRate / 100));
    const totalAmount = roundCurrencyAmount(subtotal + taxAmount);
    const balanceDue = totalAmount;

    // Generate collision-safe high-entropy invoice number (retry on P2002)
    const prefix = configMap.invoicePrefix || 'MR-INV';
    let invoice: Awaited<ReturnType<typeof prisma.invoice.create>> | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const invoiceNumber = generateInvoiceNumber(prefix, crypto.randomInt(100000, 999999));
      try {
        invoice = await prisma.invoice.create({
          data: {
            caseId,
            hospitalId: hospitalId || null,
            invoiceNumber,
            invoiceType: invoiceType as 'TREATMENT' | 'ACCOMMODATION' | 'LOGISTICS' | 'FACILITATION_FEE',
            subtotal,
            taxRate,
            taxAmount,
            commissionRate,
            commissionAmount,
            totalAmount,
            paidAmount: 0,
            balanceDue,
            currency,
            notes,
            dueDate: dueDate ? new Date(dueDate) : undefined,
            createdBy: userId,
            lineItems: {
              create: processedItems.map(item => ({
                description: item.description,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                totalPrice: item.totalPrice,
                category: item.category,
                sortOrder: item.sortOrder,
              })),
            },
          },
          include: {
            lineItems: { orderBy: { sortOrder: 'asc' } },
            hospital: { select: { id: true, name: true } },
          },
        });
        break;
      } catch (createErr) {
        const isUniqueViolation =
          typeof createErr === 'object' &&
          createErr !== null &&
          'code' in createErr &&
          (createErr as { code?: string }).code === 'P2002';
        if (!isUniqueViolation || attempt === 4) {
          throw createErr;
        }
      }
    }

    if (!invoice) {
      throw new Error('Failed to generate unique invoice number');
    }

    await syncCaseInvoiceTotals(prisma, caseId);

    void createAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'Invoice',
      entityId: invoice.id,
      newValue: {
        invoiceNumber: invoice.invoiceNumber,
        caseId,
        hospitalId: hospitalId || null,
        invoiceType,
        totalAmount,
        currency,
      },
      ipAddress: getClientIP(request),
      route: '/api/v1/manager/invoices',
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          invoice: sanitizeInvoiceForViewer(invoice as unknown as Record<string, unknown>, userRole),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Failed to create invoice:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
