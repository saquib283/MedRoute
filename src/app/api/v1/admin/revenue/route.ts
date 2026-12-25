import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import {
  convertCurrencyAmount,
  loadExchangeRates,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'month'; // 'month' | 'year' | 'all'
    if (period !== 'month' && period !== 'year' && period !== 'all') {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'BAD_REQUEST', message: "Invalid period. Allowed values: 'month', 'year', 'all'." },
        },
        { status: 400 }
      );
    }

    const now = new Date();
    let dateFilter: Date | undefined;
    if (period === 'month') {
      dateFilter = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (period === 'year') {
      dateFilter = new Date(now.getFullYear(), 0, 1);
    }

    const invoiceWhere: Record<string, unknown> = {
      status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] },
    };
    if (dateFilter) invoiceWhere.createdAt = { gte: dateFilter };

    // Fetch all realized invoices (excluding DRAFT, CANCELLED, REFUNDED)
    const invoices = await prisma.invoice.findMany({
      where: invoiceWhere,
      include: {
        hospital: { select: { id: true, name: true } },
      },
    });

    const REPORTING_CURRENCY = 'INR';
    const fxRates = await loadExchangeRates(prisma, { useBaseRates: true });
    const skippedCurrencies = new Set<string>();
    let skippedInvoiceCount = 0;

    const safeConvertToInr = (amount: number, srcCurrency: string): number | null => {
      try {
        return convertCurrencyAmount(amount, srcCurrency, REPORTING_CURRENCY, fxRates);
      } catch (convErr) {
        console.warn(`[Admin Revenue] Skipping unsupported currency "${srcCurrency}":`, convErr);
        skippedCurrencies.add(srcCurrency);
        return null;
      }
    };

    // Aggregate totals normalized to INR
    let totalRevenue = 0;
    let totalBilled = 0;
    let totalPaid = 0;
    let totalOutstanding = 0;
    let hospitalCommission = 0;
    let hotelCommission = 0;
    let facilitationRevenue = 0;
    let logisticsRevenue = 0;

    const revenueByHospital: Record<string, { name: string; commission: number; billed: number }> = {};

    for (const inv of invoices) {
      const srcCurrency = (inv.currency || REPORTING_CURRENCY).toUpperCase();
      const totalAmtInr = safeConvertToInr(Number(inv.totalAmount), srcCurrency);
      const paidAmtInr = safeConvertToInr(Number(inv.paidAmount), srcCurrency);
      const balanceDueInr = safeConvertToInr(Number(inv.balanceDue), srcCurrency);
      const hospComm = safeConvertToInr(Number(inv.commissionAmount) || 0, srcCurrency);
      const htlComm = safeConvertToInr(Number(inv.hotelCommissionAmount) || 0, srcCurrency);
      const facFee = safeConvertToInr(Number(inv.facilitationFeeAmount) || 0, srcCurrency);

      if (
        totalAmtInr === null ||
        paidAmtInr === null ||
        balanceDueInr === null ||
        hospComm === null ||
        htlComm === null ||
        facFee === null
      ) {
        skippedInvoiceCount += 1;
        continue;
      }

      totalBilled += totalAmtInr;
      totalPaid += paidAmtInr;
      totalOutstanding += balanceDueInr;

      if (inv.invoiceType === 'TREATMENT') {
        hospitalCommission += hospComm;
        hotelCommission += htlComm;
        facilitationRevenue += facFee;
        totalRevenue += hospComm + htlComm + facFee;
        const hName = inv.hospital?.name || 'Unknown';
        const hId = inv.hospitalId || 'unknown';
        if (!revenueByHospital[hId]) {
          revenueByHospital[hId] = { name: hName, commission: 0, billed: 0 };
        }
        revenueByHospital[hId].commission += hospComm;
        revenueByHospital[hId].billed += totalAmtInr;
      } else if (inv.invoiceType === 'ACCOMMODATION') {
        const amt = htlComm || hospComm;
        hotelCommission += amt;
        totalRevenue += amt;
      } else if (inv.invoiceType === 'FACILITATION_FEE') {
        const amt = facFee || totalAmtInr;
        facilitationRevenue += amt;
        totalRevenue += amt;
      } else if (inv.invoiceType === 'LOGISTICS') {
        const amt = hospComm + htlComm + facFee;
        logisticsRevenue += amt;
        totalRevenue += amt;
      } else {
        totalRevenue += hospComm + htlComm + facFee;
      }
    }

    // Case stats
    const totalCases = await prisma.case.count(dateFilter ? { where: { createdAt: { gte: dateFilter } } } : undefined);
    const activeCases = await prisma.case.count({ where: { status: { notIn: ['CLOSED'] } } });

    // Invoice status distribution
    const statusCounts = await prisma.invoice.groupBy({
      by: ['status'],
      _count: true,
      where: dateFilter ? { createdAt: { gte: dateFilter } } : undefined,
    });

    return NextResponse.json({
      success: true,
      data: {
        reportingCurrency: REPORTING_CURRENCY,
        summary: {
          totalRevenue: roundCurrencyAmount(totalRevenue),
          totalBilled: roundCurrencyAmount(totalBilled),
          totalPaid: roundCurrencyAmount(totalPaid),
          totalOutstanding: roundCurrencyAmount(totalOutstanding),
          hospitalCommission: roundCurrencyAmount(hospitalCommission),
          hotelCommission: roundCurrencyAmount(hotelCommission),
          facilitationRevenue: roundCurrencyAmount(facilitationRevenue),
          logisticsRevenue: roundCurrencyAmount(logisticsRevenue),
        },
        cases: { total: totalCases, active: activeCases },
        revenueByHospital: Object.values(revenueByHospital)
          .map((h) => ({
            name: h.name,
            commission: roundCurrencyAmount(h.commission),
            billed: roundCurrencyAmount(h.billed),
          }))
          .sort((a, b) => b.commission - a.commission),
        invoiceStatusDistribution: statusCounts.map(s => ({ status: s.status, count: s._count })),
        period,
        ...(skippedInvoiceCount > 0
          ? {
              skippedInvoiceCount,
              skippedCurrencies: Array.from(skippedCurrencies),
            }
          : {}),
      },
    });
  } catch (err) {
    console.error('Failed to load revenue data:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
