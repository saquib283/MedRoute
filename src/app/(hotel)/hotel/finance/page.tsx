'use client';

/**
 * Afzal Healthcare — Partner Hotel Commission & Settlement Ledger
 * USD stay commission ledger, contracted rules, INR settlement vouchers, and CSV export.
 */

import React, { useEffect, useState } from 'react';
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
  invoiceId: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netPayable: number;
  currency: string;
  status: string;
  paymentReference: string | null;
  paidAt: string | null;
  notes: string | null;
  invoice?: {
    id: string;
    invoiceNumber: string;
    status: string;
  } | null;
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
          toast.error(json.error?.message || 'Unable to load hotel financial ledger');
        }
      })
      .catch(() => {
        if (active) toast.error('Failed to connect to hotel finance endpoint');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'Booking No',
      'Guest Name',
      'Nationality',
      'Room Suite',
      'Check-In',
      'Check-Out',
      'Nights',
      'Status',
      'Gross USD',
      'Commission USD',
      'Net Hotel Payout USD',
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

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel-settlement-ledger-${data.hotel.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Hotel commission ledger CSV exported');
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
          title="Financial ledger unavailable"
          description="Verify your account is linked to an active partner hotel."
        />
      </Card>
    );
  }

  const { hotel, summary, bookings, settlements } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission & Settlement Ledger"
        subtitle={`${hotel.name} · Contracted platform facilitation fee ${hotel.commissionPercent}%`}
        breadcrumbs={[
          { label: 'Partner Hotel Desk', href: '/hotel/dashboard' },
          { label: 'Billing & Settlements' },
        ]}
        actions={
          <Button variant="secondary" onClick={handleExportCsv} disabled={bookings.length === 0}>
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export CSV Ledger</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Gross Room Tariff"
          value={<PriceTag amountInINR={summary.totalGrossUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={`${summary.totalBookings} total reservations (${summary.activeStayCount} active)`}
          icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
        />
        <StatCard
          title="Platform Fee"
          value={<PriceTag amountInINR={summary.totalCommissionUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={`Contracted ${hotel.commissionPercent}% partner rate`}
          icon={<Percent className="w-5 h-5" aria-hidden="true" />}
          variant="warning"
        />
        <StatCard
          title="Net Hotel Earnings"
          value={<PriceTag amountInINR={summary.totalNetPayoutUsd} sourceCurrency="USD" size="inherit" />}
          subtitle="Gross tariff minus facilitation fee"
          icon={<FileSpreadsheet className="w-5 h-5" aria-hidden="true" />}
          variant="primary"
        />
        <StatCard
          title="Disbursed Vouchers"
          value={<PriceTag amountInINR={summary.totalSettledInr} sourceCurrency="INR" size="inherit" />}
          subtitle={`${summary.settlementCount} INR bank voucher${summary.settlementCount === 1 ? '' : 's'}`}
          icon={<Landmark className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <Card padding="none">
        <div className="px-5 py-4 border-b border-surface-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-surface-900">Stay-by-Stay Tariff &amp; Commission Ledger</h2>
            <p className="text-xs text-surface-500">Cancelled stays are excluded from gross and net payout totals</p>
          </div>
        </div>
        {bookings.length === 0 ? (
          <EmptyState
            title="No stay ledger entries yet"
            description="Patient hotel bookings will populate commission splits automatically."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Booking</th>
                  <th className="px-4 py-3 font-semibold">Guest</th>
                  <th className="px-4 py-3 font-semibold">Stay &amp; Nights</th>
                  <th className="px-4 py-3 font-semibold text-right">Gross Tariff</th>
                  <th className="px-4 py-3 font-semibold text-right">Afzal Fee</th>
                  <th className="px-4 py-3 font-semibold text-right">Net Hotel Payout</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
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
                        {new Date(b.checkInDate).toLocaleDateString()} – {new Date(b.checkOutDate).toLocaleDateString()}
                      </p>
                      <p className="text-xs text-surface-500">{b.numNights} nights</p>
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
          <h2 className="text-base font-bold text-surface-900">Partner Settlement Vouchers (INR Wire Remittances)</h2>
          <p className="text-xs text-surface-500">Approved and remitted partner payouts reconciled against master patient invoices</p>
        </div>
        {settlements.length === 0 ? (
          <EmptyState
            icon={<BadgeIndianRupee className="w-6 h-6" aria-hidden="true" />}
            title="No settlement vouchers issued yet"
            description="Consolidated INR remittance vouchers appear here once processed by Afzal Finance."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Voucher No</th>
                  <th className="px-4 py-3 font-semibold">Invoice Ref</th>
                  <th className="px-4 py-3 font-semibold text-right">Gross INR</th>
                  <th className="px-4 py-3 font-semibold text-right">Commission</th>
                  <th className="px-4 py-3 font-semibold text-right">Net Payable INR</th>
                  <th className="px-4 py-3 font-semibold">UTR / Reference</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-50/70 transition-colors">
                    <td className="px-4 py-3.5 font-mono text-xs font-bold text-surface-900">
                      {s.settlementNumber}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-surface-600">
                      {s.invoice?.invoiceNumber || s.invoiceId}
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
                      <p className="font-mono text-xs text-surface-800">{s.paymentReference || 'Pending UTR'}</p>
                      {s.paidAt && (
                        <p className="text-xs text-surface-500">{new Date(s.paidAt).toLocaleDateString()}</p>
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
