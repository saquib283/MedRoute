'use client';

/**
 * Afzal Healthcare — Partner Hotel Commission & Settlement Ledger
 * Separates USD stay commission economics from INR remittance vouchers under clear view tabs.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, Landmark, Receipt } from 'lucide-react';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { PriceTag } from '@/components/ui/PriceTag';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';

interface LedgerBooking {
  id: string;
  bookingNo: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  numNights?: number;
  nights?: number;
  roomType: string;
  totalAmountUsd: number;
  commissionAmountUsd: number;
  netPartnerPayoutUsd?: number;
  patient: {
    nationality: string;
    user: { fullName: string };
  };
}

interface SettlementRow {
  id: string;
  settlementNumber: string;
  invoiceRef?: string | null;
  currency?: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netPayable: number;
  status: string;
  paymentReference: string | null;
  paidAt: string | null;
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
    totalsByCurrency?: Record<
      string,
      { gross: number; commission: number; netPayable: number; count: number }
    >;
    settlementCount: number;
  };
  bookings: LedgerBooking[];
  settlements: SettlementRow[];
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export default function HotelFinancePage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.finance');
  const tNav = useTranslations('portals.hotel.nav');
  const tErrors = useTranslations('errors');
  const { formatExact } = useCurrency();

  const [data, setData] = useState<FinancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'ledger' | 'vouchers'>('ledger');

  const loadFinance = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/v1/hotel/finance');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setData(json.data as FinancePayload);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('networkError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/finance')
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success && json.data) {
          setData(json.data as FinancePayload);
        } else {
          const msg = translateApiError(json.error, tErrors, t('loadError'));
          setErrorMessage(msg);
          toast.error(msg);
        }
      })
      .catch(() => {
        if (active) {
          const msg = t('networkError');
          setErrorMessage(msg);
          toast.error(msg);
        }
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
      escapeCsvCell(b.bookingNo),
      escapeCsvCell(b.patient.user.fullName),
      escapeCsvCell(b.patient.nationality),
      escapeCsvCell(b.roomType),
      escapeCsvCell(new Date(b.checkInDate).toISOString().slice(0, 10)),
      escapeCsvCell(new Date(b.checkOutDate).toISOString().slice(0, 10)),
      escapeCsvCell(b.numNights ?? b.nights ?? 0),
      escapeCsvCell(b.status),
      escapeCsvCell((b.totalAmountUsd ?? 0).toFixed(2)),
      escapeCsvCell((b.commissionAmountUsd ?? 0).toFixed(2)),
      escapeCsvCell((b.netPartnerPayoutUsd ?? 0).toFixed(2)),
    ]);
    const csv = `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel-commission-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(t('exportSuccessToast'));
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label={t('title')} className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-24 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-72 bg-surface-150 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (errorMessage && !data) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadFinance()}>
            {t('retry')}
          </Button>
        </div>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card>
        <EmptyState title={t('unavailableTitle')} description={t('unavailableDesc')} />
      </Card>
    );
  }

  const { hotel, summary, bookings, settlements } = data;
  const settledInrCount =
    summary.totalsByCurrency?.INR?.count ??
    settlements.filter(
      (s) => s.status === 'PROCESSED' && (s.currency || 'INR').toUpperCase() === 'INR'
    ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { hotel: hotel.name, rate: hotel.commissionPercent })}
        breadcrumbs={[
          { label: tNav('portalHomeLabel'), href: '/hotel/dashboard' },
          { label: t('breadcrumbFinance') },
        ]}
        actions={
          <Button variant="secondary" onClick={handleExportCsv}>
            <Download className="w-4 h-4 me-1.5" aria-hidden="true" />
            {t('exportCsvBtn')}
          </Button>
        }
      />

      {/* Currency-Separated Overview: USD Stay Economics vs INR Disbursed Settlements */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-9 bg-white border border-surface-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-2.5 bg-surface-50 border-b border-surface-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-surface-700">
              {t('usdSectionTitle')}
            </span>
            <span className="text-xs font-mono font-medium text-surface-500">USD</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-surface-200 flex-1">
            <div className="bg-white px-5 py-4">
              <p className="text-xs font-medium text-surface-500">{t('grossTariff')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={summary.totalGrossUsd}
                  sourceCurrency="USD"
                  currency="USD"
                  showCode
                  size="lg"
                />
              </div>
              <p className="text-xs text-surface-500 mt-1">
                {t('grossSub', {
                  total: summary.totalBookings,
                  active: summary.activeStayCount,
                })}
              </p>
            </div>

            <div className="bg-white px-5 py-4">
              <p className="text-xs font-medium text-surface-500">{t('platformFee')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={summary.totalCommissionUsd}
                  sourceCurrency="USD"
                  currency="USD"
                  showCode
                  size="lg"
                />
              </div>
              <p className="text-xs text-surface-500 mt-1">
                {t('feeSub', { rate: hotel.commissionPercent })}
              </p>
            </div>

            <div className="bg-white px-5 py-4">
              <p className="text-xs font-medium text-surface-500">{t('netEarnings')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={summary.totalNetPayoutUsd}
                  sourceCurrency="USD"
                  currency="USD"
                  showCode
                  size="lg"
                  className="text-success-700"
                />
              </div>
              <p className="text-xs text-surface-500 mt-1">{t('netSub')}</p>
            </div>

            <div className="bg-white px-5 py-4">
              <p className="text-xs font-medium text-surface-500">{t('completedNetLabel')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={summary.completedNetUsd}
                  sourceCurrency="USD"
                  currency="USD"
                  showCode
                  size="lg"
                />
              </div>
              <p className="text-xs text-surface-500 mt-1 tabular-nums">
                {t('completedGrossSub', {
                  amount: `${formatExact(summary.completedGrossUsd, 'USD')} USD`,
                })}
              </p>
            </div>
          </div>
        </div>

        {/* Distinct INR Settlement Card */}
        <div className="xl:col-span-3 bg-primary-50/40 border border-surface-200 rounded-lg overflow-hidden flex flex-col justify-between">
          <div className="px-5 py-2.5 bg-surface-50 border-b border-surface-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-surface-700">
              {t('inrSectionTitle')}
            </span>
            <span className="text-xs font-mono font-medium text-primary-700">INR</span>
          </div>
          <div className="px-5 py-4 flex items-center justify-between gap-3 flex-1">
            <div>
              <p className="text-xs font-medium text-surface-600">{t('settledTotalLabel')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={summary.totalSettledInr}
                  sourceCurrency="INR"
                  currency="INR"
                  showCode
                  size="lg"
                />
              </div>
              <p className="text-xs text-surface-600 mt-1">
                {t('vouchersSubProcessed', { count: settledInrCount })}
              </p>
            </div>
            <div className="p-2.5 rounded-md bg-white border border-surface-200 text-primary-700 shrink-0" aria-hidden="true">
              <Landmark className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Tabbed Ledgers */}
      <Card padding="none" className="border-surface-200 overflow-hidden">
        <div className="px-5 pt-3 bg-white">
          <Tabs
            variant="underline"
            activeTab={activeTab}
            onChange={(val) => setActiveTab(val as 'ledger' | 'vouchers')}
            tabs={[
              {
                id: 'ledger',
                label: t('tabStayLedger'),
                icon: <Receipt className="w-4 h-4" aria-hidden="true" />,
                badge: bookings.length,
              },
              {
                id: 'vouchers',
                label: t('tabSettlements'),
                icon: <Landmark className="w-4 h-4" aria-hidden="true" />,
                badge: settlements.length,
              },
            ]}
          />
        </div>

        {activeTab === 'ledger' ? (
          <TabPanel>
            <div className="px-5 py-3.5 bg-surface-50 border-b border-surface-200">
              <p className="text-xs text-surface-600">{t('ledgerSubtitle')}</p>
            </div>
            {bookings.length === 0 ? (
              <div className="p-6">
                <EmptyState title={t('ledgerEmptyTitle')} description={t('ledgerEmptyDesc')} />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead>{t('colBooking')}</TableHead>
                    <TableHead>{t('colGuest')}</TableHead>
                    <TableHead>{t('colStayNights')}</TableHead>
                    <TableHead align="end">{t('colGrossTariff')}</TableHead>
                    <TableHead align="end">{t('colAfzalFee')}</TableHead>
                    <TableHead align="end">{t('colNetPayout')}</TableHead>
                    <TableHead>{t('colStatus')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bookings.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell dataLabel={t('colBooking')} className="py-3.5">
                        <div>
                          <p className="font-mono text-xs font-semibold text-surface-900 tabular-nums">
                            {b.bookingNo}
                          </p>
                          <p className="text-xs text-surface-500 mt-0.5">{b.roomType}</p>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('colGuest')} className="py-3.5">
                        <div>
                          <p className="font-medium text-surface-900">{b.patient.user.fullName}</p>
                          <p className="text-xs text-surface-500 mt-0.5">{b.patient.nationality}</p>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('colStayNights')} className="py-3.5 text-xs text-surface-600 tabular-nums">
                        <div>
                          <p>
                            {formatLocalizedDate(b.checkInDate, locale)} →{' '}
                            {formatLocalizedDate(b.checkOutDate, locale)}
                          </p>
                          <p className="text-surface-500 mt-0.5">
                            {t('nightsCount', { count: b.numNights ?? b.nights ?? 0 })}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('colGrossTariff')} align="end" className="py-3.5 font-medium">
                        <PriceTag
                          amountInINR={b.totalAmountUsd}
                          sourceCurrency="USD"
                          currency="USD"
                          showCode
                          size="sm"
                        />
                      </TableCell>
                      <TableCell dataLabel={t('colAfzalFee')} align="end" className="py-3.5 text-surface-600">
                        <PriceTag
                          amountInINR={b.commissionAmountUsd}
                          sourceCurrency="USD"
                          currency="USD"
                          showCode
                          size="sm"
                        />
                      </TableCell>
                      <TableCell dataLabel={t('colNetPayout')} align="end" className="py-3.5 font-semibold text-success-700">
                        <PriceTag
                          amountInINR={b.netPartnerPayoutUsd ?? 0}
                          sourceCurrency="USD"
                          currency="USD"
                          showCode
                          size="sm"
                          className="text-success-700"
                        />
                      </TableCell>
                      <TableCell dataLabel={t('colStatus')} className="py-3.5">
                        <StatusBadge status={b.status} size="sm" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TabPanel>
        ) : (
          <TabPanel>
            <div className="px-5 py-3.5 bg-surface-50 border-b border-surface-200">
              <p className="text-xs text-surface-600">{t('vouchersSubtitle')}</p>
            </div>
            {settlements.length === 0 ? (
              <div className="p-6">
                <EmptyState title={t('vouchersEmptyTitle')} description={t('vouchersEmptyDesc')} />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead>{t('colVoucherNo')}</TableHead>
                    <TableHead>{t('colInvoiceRef')}</TableHead>
                    <TableHead align="end">{t('colGrossAmount')}</TableHead>
                    <TableHead align="end">{t('colCommission')}</TableHead>
                    <TableHead align="end">{t('colNetPayable')}</TableHead>
                    <TableHead>{t('colUtrRef')}</TableHead>
                    <TableHead>{t('colStatus')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settlements.map((s) => {
                    const rowCurrency = (s.currency || 'INR').toUpperCase();
                    return (
                    <TableRow key={s.id}>
                      <TableCell dataLabel={t('colVoucherNo')} className="py-3.5 font-mono text-xs font-semibold text-surface-900 tabular-nums">
                        {s.settlementNumber}
                      </TableCell>
                      <TableCell dataLabel={t('colInvoiceRef')} className="py-3.5 font-mono text-xs text-surface-600 tabular-nums">
                        {s.invoiceRef || '—'}
                      </TableCell>
                      <TableCell dataLabel={t('colGrossAmount')} align="end" className="py-3.5">
                        <PriceTag
                          amountInINR={s.grossAmount}
                          sourceCurrency={rowCurrency}
                          currency={rowCurrency}
                          showCode
                          size="sm"
                        />
                      </TableCell>
                      <TableCell dataLabel={t('colCommission')} align="end" className="py-3.5 text-xs text-surface-600 tabular-nums">
                        <span>
                          {s.commissionRate}% (
                          <PriceTag
                            amountInINR={s.commissionAmount}
                            sourceCurrency={rowCurrency}
                            currency={rowCurrency}
                            showCode
                            size="sm"
                          />
                          )
                        </span>
                      </TableCell>
                      <TableCell dataLabel={t('colNetPayable')} align="end" className="py-3.5 font-semibold text-success-700">
                        <PriceTag
                          amountInINR={s.netPayable}
                          sourceCurrency={rowCurrency}
                          currency={rowCurrency}
                          showCode
                          size="sm"
                          className="text-success-700"
                        />
                      </TableCell>
                      <TableCell dataLabel={t('colUtrRef')} className="py-3.5 text-xs text-surface-600">
                        {s.paymentReference ? (
                          <span className="font-mono text-surface-900">{s.paymentReference}</span>
                        ) : (
                          <span>—</span>
                        )}
                      </TableCell>
                      <TableCell dataLabel={t('colStatus')} className="py-3.5">
                        <StatusBadge status={s.status} size="sm" />
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </TabPanel>
        )}
      </Card>
    </div>
  );
}
