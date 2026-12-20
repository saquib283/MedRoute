import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { resolveScopedHospitalContext } from '@/lib/hospital/hospital-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHospitalContext(request);
    if (error || !context) return error!;

    const { hospitalId, hospital } = context;

    const invoices = await prisma.invoice.findMany({
      where: {
        hospitalId,
        status: { not: 'DRAFT' },
      },
      select: {
        id: true,
        invoiceNumber: true,
        subtotal: true,
        totalAmount: true,
        currency: true,
        commissionRate: true,
        commissionAmount: true,
        status: true,
        issuedAt: true,
        case: {
          select: {
            patient: {
              select: {
                nationality: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        payments: {
          select: { paidAt: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const defaultCommissionRate = Number(hospital.commissionRate || 10);

    const ledger = invoices.map((inv) => {
      const grossAmount = Number(inv.totalAmount);
      const commissionBase =
        inv.subtotal !== null && inv.subtotal !== undefined
          ? Number(inv.subtotal)
          : grossAmount;
      const effectiveRate = Number(inv.commissionRate ?? defaultCommissionRate);
      const commissionAmount =
        inv.commissionAmount !== null && inv.commissionAmount !== undefined
          ? Number(inv.commissionAmount)
          : commissionBase * (effectiveRate / 100);
      const netPayableToHospital = grossAmount - commissionAmount;
      const settlementStatus =
        inv.status === 'PAID'
          ? 'SETTLED'
          : inv.status === 'CANCELLED'
            ? 'CANCELLED'
            : inv.status === 'REFUNDED'
              ? 'REFUNDED'
              : 'PENDING_COLLECTION';

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        patientName: inv.case?.patient?.user?.fullName || 'International Patient',
        patientNationality: inv.case?.patient?.nationality || 'International',
        grossAmount,
        currency: inv.currency || 'INR',
        commissionRate: effectiveRate,
        commissionAmount,
        netPayableToHospital,
        status: inv.status,
        issuedAt: inv.issuedAt,
        paidAt: inv.payments?.[0]?.paidAt || null,
        settlementStatus,
      };
    });

    const activeLedger = ledger.filter((item) => item.status !== 'CANCELLED' && item.status !== 'REFUNDED');
    const totalGross = activeLedger.reduce((sum, item) => sum + item.grossAmount, 0);
    const totalCommission = activeLedger.reduce((sum, item) => sum + item.commissionAmount, 0);
    const totalNetHospital = activeLedger.reduce((sum, item) => sum + item.netPayableToHospital, 0);

    return apiSuccess({
      hospital: {
        name: hospital.name,
        city: hospital.city,
        commissionRate: hospital.commissionRate,
      },
      summary: {
        totalInvoices: activeLedger.length,
        totalGross,
        totalCommission,
        totalNetHospital,
        commissionRate: defaultCommissionRate,
      },
      ledger,
    });
  } catch (err) {
    console.error('Failed to fetch hospital finance ledger:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch finance records', 500);
  }
}
