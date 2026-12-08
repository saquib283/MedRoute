'use client';

/**
 * Afzal Healthcare — Partner Hotel Commission & Settlement Ledger
 * USD stay commission ledger, contracted rules, INR settlement vouchers, and CSV export.
 */

import React, { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  BadgeIndianRupee,
  Download,
  FileSpreadsheet,
  Landmark,
  Percent,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';

interface LedgerBooking {
  id: string;
  bookingNo: string;
  roomType: string;
  checkInDate: string;
  checkOutDate: string;
  numNights: number;
  totalAmountUsd: number;
  commissionAmountUsd: number;
  netPartnerPayoutUsd: number;
  status: string;
  patient: {
    nationality: string;
    user: { fullName: string };
  };
}

interface SettlementRow {
  id: string;
  settlementNumber: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netPayable: number;
  currency: string;
  status: string;
  paymentReference: string | null;
  paidAt: string | null;
  notes: string | null;
}

interface FinancePayload {
  hotel: {
    id: string;
    name: string;
    city: string;
    nightlyRateUsd: number;
    commissionPercent: number;
  };
  summary: {
    totalBookings: number;
    activeStayCount: number;
    totalGrossUsd: number;
    totalCommissionUsd: number;
    totalNetPayoutUsd: number;
    completedGrossUsd: number;
    completedNetUsd: number;
    totalSettledInr: number;
    settlementCount: number;
  };
  bookings: LedgerBooking[];
  settlements: SettlementRow[];
}

function csvEscape(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export default function HotelFinancePage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.finance');
  const tDash = useTranslations('portals.hotel.dashboard');
  const tErrors = useTranslations('errors');
  const [data, setData] = useState<FinancePayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/finance')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          setData(json.data as FinancePayload);
        } else {
          toast.error(translateApiError(json.error, tErrors, t('loadError')));
        }
      })
      .catch(() => {
        if (active) toast.error(t('networkError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, tErrors]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      t('csvHeaders.bookingNo'),
      t('csvHeaders.guestName'),
      t('csvHeaders.nationality'),
      t('csvHeaders.roomSuite'),
      t('csvHeaders.checkIn'),
      t('csvHeaders.checkOut'),
      t('csvHeaders.nights'),
      t('csvHeaders.status'),
      t('csvHeaders.grossUsd'),
      t('csvHeaders.commissionUsd'),
      t('csvHeaders.netUsd'),
    ];
    const rows = data.bookings.map((b) => [
      csvEscape(b.bookingNo),
      csvEscape(b.patient.user.fullName),
      csvEscape(b.patient.nationality),
      csvEscape(b.roomType),
      csvEscape(b.checkInDate.slice(0, 10)),
      csvEscape(b.checkOutDate.slice(0, 10)),
      csvEscape(b.numNights),
      csvEscape(b.status),
      csvEscape(b.totalAmountUsd.toFixed(2)),
      csvEscape(b.commissionAmountUsd.toFixed(2)),
      csvEscape(b.netPartnerPayoutUsd.toFixed(2)),
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel-settlement-ledger-${data.hotel.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t('exportSuccessToast'));
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-surface-150 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <EmptyState
          title={t('unavailableTitle')}
          description={t('unavailableDesc')}
        />
      </Card>
    );
  }

  const { hotel, summary, bookings, settlements } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { hotel: hotel.name, rate: hotel.commissionPercent })}
        breadcrumbs={[
          { label: tDash('breadcrumbDesk'), href: '/hotel/dashboard' },
          { label: t('breadcrumbFinance') },
        ]}
        actions={
          <Button variant="secondary" onClick={handleExportCsv} disabled={bookings.length === 0}>
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{t('exportCsvBtn')}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('grossTariff')}
          value={<PriceTag amountInINR={summary.totalGrossUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={t('grossSub', { total: summary.totalBookings, active: summary.activeStayCount })}
          icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
        />
        <StatCard
          title={t('platformFee')}
          value={<PriceTag amountInINR={summary.totalCommissionUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={t('feeSub', { rate: hotel.commissionPercent })}
          icon={<Percent className="w-5 h-5" aria-hidden="true" />}
          variant="warning"
        />
        <StatCard
          title={t('netEarnings')}
          value={<PriceTag amountInINR={summary.totalNetPayoutUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={t('netSub')}
          icon={<FileSpreadsheet className="w-5 h-5" aria-hidden="true" />}
          variant="primary"
        />
        <StatCard
          title={t('disbursedVouchers')}
          value={<PriceTag amountInINR={summary.totalSettledInr} sourceCurrency="INR" size="inherit" />}
          subtitle={t('vouchersSub', { count: summary.settlementCount })}
          icon={<Landmark className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <Card padding="none">
        <div className="px-5 py-4 border-b border-surface-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-surface-900">{t('ledgerTitle')}</h2>
            <p className="text-xs text-surface-500">{t('ledgerSubtitle')}</p>
          </div>
        </div>
        {bookings.length === 0 ? (
          <EmptyState
            title={t('ledgerEmptyTitle')}
            description={t('ledgerEmptyDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('colBooking')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colGuest')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colStayNights')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colGrossTariff')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colAfzalFee')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colNetPayout')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-surface-50/70 transition-colors">
                    <td className="px-4 py-3.5">
                      <p className="font-mono text-xs font-bold text-surface-900">{b.bookingNo}</p>
                      <p className="text-xs text-surface-500">{b.roomType}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-surface-900">{b.patient.user.fullName}</p>
                      <p className="text-xs text-surface-500">{b.patient.nationality}</p>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                      <p className="text-xs text-surface-800">
                        {formatLocalizedDate(b.checkInDate, locale, 'short')} – {formatLocalizedDate(b.checkOutDate, locale, 'short')}
                      </p>
                      <p className="text-xs text-surface-500">{t('nightsCount', { count: b.numNights })}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap">
                      <PriceTag amountInINR={b.totalAmountUsd} sourceCurrency="USD" size="sm" />
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap text-surface-600">
                      <PriceTag amountInINR={b.commissionAmountUsd} sourceCurrency="USD" size="xs" />
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap text-primary-700 font-semibold">
                      <PriceTag amountInINR={b.netPartnerPayoutUsd} sourceCurrency="USD" size="sm" />
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <StatusBadge status={b.status} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card padding="none">
        <div className="px-5 py-4 border-b border-surface-200">
          <h2 className="text-base font-bold text-surface-900">{t('vouchersTitle')}</h2>
          <p className="text-xs text-surface-500">{t('vouchersSubtitle')}</p>
        </div>
        {settlements.length === 0 ? (
          <EmptyState
            icon={<BadgeIndianRupee className="w-6 h-6" aria-hidden="true" />}
            title={t('vouchersEmptyTitle')}
            description={t('vouchersEmptyDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('colVoucherNo')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colGrossInr')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colCommission')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colNetPayableInr')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colUtrRef')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-50/70 transition-colors">
                    <td className="px-4 py-3.5 font-mono text-xs font-bold text-surface-900">
                      {s.settlementNumber}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <PriceTag amountInINR={s.grossAmount} sourceCurrency="INR" size="xs" />
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-surface-600">
                      {s.commissionRate}% (<PriceTag amountInINR={s.commissionAmount} sourceCurrency="INR" size="xs" />)
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-primary-700">
                      <PriceTag amountInINR={s.netPayable} sourceCurrency="INR" size="sm" />
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-mono text-xs text-surface-800">{s.paymentReference || t('pendingUtr')}</p>
                      {s.paidAt && (
                        <p className="text-xs text-surface-500">{formatLocalizedDate(s.paidAt, locale, 'short')}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <StatusBadge status={s.status} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
