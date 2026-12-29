'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital B2B Billing, Settlement & Commission Reconciliation
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import {
  Download,
  CheckCircle2,
  Clock,
  Receipt,
  Percent,
} from 'lucide-react';

interface FinanceSummary {
  reportingCurrency?: string;
  isMixedCurrency?: boolean;
  totalsByCurrency?: Record<
    string,
    { totalInvoices: number; totalGross: number; totalCommission: number; totalNetHospital: number }
  >;
  totalInvoices: number;
  totalGross: number;
  totalCommission: number;
  totalNetHospital: number;
  commissionRate: number;
}

interface LedgerItem {
  id: string;
  invoiceNumber: string;
  patientName: string;
  patientNationality: string;
  grossAmount: number;
  currency: string;
  commissionRate: number;
  commissionAmount: number;
  netPayableToHospital: number;
  status: string;
  issuedAt: string | null;
  paidAt: string | null;
  paymentReference?: string | null;
  settlementStatus: string;
}

function formatLocalDateStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function HospitalFinancePage() {
  const locale = useLocale();
  const t = useTranslations('portals.hospital.finance');
  const tErrors = useTranslations('errors');
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState('ALL');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchFinance = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await fetch('/api/v1/hospital/finance');
      const json = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (res.ok && json.success && json.data) {
        setSummary(json.data.summary);
        setLedger(json.data.ledger);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      if (!mountedRef.current) return;
      const msg = t('loadError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => fetchFinance());
  }, [fetchFinance]);

  const filteredLedger = ledger.filter((item) => {
    if (filter === 'SETTLED') {
      return item.settlementStatus === 'PROCESSED' || item.settlementStatus === 'SETTLED';
    }
    if (filter === 'PENDING') {
      return (
        ['PENDING', 'APPROVED', 'UNSETTLED', 'PENDING_COLLECTION'].includes(item.settlementStatus) &&
        item.status !== 'CANCELLED' &&
        item.status !== 'REFUNDED'
      );
    }
    if (filter === 'DISPUTED') {
      return item.settlementStatus === 'DISPUTED';
    }
    return true;
  });

  const hasRateOverride =
    summary !== null && ledger.some((item) => item.commissionRate !== summary.commissionRate);
  const reportingCurrency = summary?.reportingCurrency || 'INR';
  const isMixedCurrency = Boolean(summary?.isMixedCurrency);

  const handleExportCsv = () => {
    if (filteredLedger.length === 0) {
      toast.info(t('emptyTitle'));
      return;
    }
    toast.success(t('exportToast'));
    const headers = [
      t('csvHeaders.invoiceNo'),
      t('csvHeaders.patient'),
      t('csvHeaders.nationality'),
      t('csvHeaders.currency'),
      t('csvHeaders.grossBilled'),
      t('csvHeaders.commissionPercent'),
      t('csvHeaders.facilitationFee'),
      t('csvHeaders.netPayout'),
      t('csvHeaders.status'),
      'UTR Reference',
      'Paid Date',
    ];
    const csvCell = (val: string | number) => {
      const str = String(val);
      const trimmed = str.trim();
      const isPlainNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmed);
      const startsWithFormulaTrigger =
        trimmed.length > 0 &&
        (/^[=+@|%]/.test(trimmed) || (trimmed[0] === '-' && !isPlainNegativeNumber));
      const safe =
        str.startsWith('\t') || str.startsWith('\r') || startsWithFormulaTrigger
          ? `'${str}`
          : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = filteredLedger.map((l) => [
      csvCell(l.invoiceNumber),
      csvCell(l.patientName),
      csvCell(l.patientNationality),
      csvCell(l.currency || 'INR'),
      csvCell(l.grossAmount),
      csvCell(`${l.commissionRate}%`),
      csvCell(l.commissionAmount),
      csvCell(l.netPayableToHospital),
      csvCell(l.settlementStatus),
      csvCell(l.paymentReference || ''),
      csvCell(l.paidAt ? new Date(l.paidAt).toISOString().slice(0, 10) : ''),
    ]);

    const csvContent =
      '\uFEFF' + [headers.map(csvCell).join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `B2B-Hospital-Settlement-${formatLocalDateStamp()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbRoot'), href: '/hospital/dashboard' },
          { label: t('breadcrumbFinance') },
        ]}
      />

      {/* Summary KPI Cards — powered by server pre-tax hospital-only mid-market totals */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title={t('grossTitle')}
            value={
              <PriceTag
                size="2xl"
                amountInINR={summary.totalGross}
                sourceCurrency={reportingCurrency}
              />
            }
            subtitle={
              isMixedCurrency
                ? t('grossMixedSub', { count: summary.totalInvoices })
                : t('grossSub', { count: summary.totalInvoices })
            }
            variant="default"
            icon={<Receipt className="w-5 h-5" />}
          />
          <StatCard
            title={t('feeTitle')}
            value={
              <PriceTag
                size="2xl"
                amountInINR={summary.totalCommission}
                sourceCurrency={reportingCurrency}
              />
            }
            subtitle={
              hasRateOverride
                ? `${t('feeSub', { rate: summary.commissionRate })} (overrides apply)`
                : t('feeSub', { rate: summary.commissionRate })
            }
            variant="primary"
            icon={<Percent className="w-5 h-5" />}
          />
          <StatCard
            title={t('netTitle')}
            value={
              <PriceTag
                size="2xl"
                amountInINR={summary.totalNetHospital}
                sourceCurrency={reportingCurrency}
              />
            }
            subtitle={t('netSub')}
            variant="success"
            icon={<CheckCircle2 className="w-5 h-5" />}
          />
          <StatCard
            title={t('filterCountTitle')}
            value={filteredLedger.length}
            subtitle={t('showingSub', {
              filter: filter === 'DISPUTED' ? 'Disputed' : t(`filters.${filter}`),
            })}
            variant="default"
            icon={<Clock className="w-5 h-5" />}
          />
        </div>
      )}

      {/* Compact 5-Column Settlement Table inside flush Card padding="none" */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('ledgerTitle')}</h2>
            <p className="text-[13px] text-surface-500 mt-0.5">{t('ledgerSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              variant="pills"
              activeTab={filter}
              onChange={setFilter}
              tabs={[
                ...(['ALL', 'SETTLED', 'PENDING'] as const).map((key) => ({
                  id: key,
                  label: t(`filters.${key}`),
                })),
                ...(ledger.some((i) => i.settlementStatus === 'DISPUTED')
                  ? [
                      {
                        id: 'DISPUTED',
                        label: 'Disputed',
                        badge: ledger.filter((i) => i.settlementStatus === 'DISPUTED').length,
                      },
                    ]
                  : []),
              ]}
            />

            <Button size="sm" variant="secondary" onClick={handleExportCsv}>
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{t('exportCsvBtn')}</span>
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="p-6">
            <PageLoader compact />
          </div>
        ) : errorMessage ? (
          <div role="alert" className="p-6 flex flex-wrap items-center justify-between gap-4 bg-danger-50/50 border-t border-danger-200">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchFinance()}>
              {t('retry')}
            </Button>
          </div>
        ) : filteredLedger.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            className="py-10"
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('colInvoiceNo')}</TableHead>
                <TableHead>{t('colPatient')}</TableHead>
                <TableHead align="end">{t('colGrossBilled')}</TableHead>
                <TableHead align="end">{t('colNetPayout')}</TableHead>
                <TableHead align="end">{t('colSettlement')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLedger.map((item) => {
                const effectiveRate = item.commissionRate ?? summary?.commissionRate ?? 0;
                const dateDisplay = item.paidAt || item.issuedAt;
                return (
                  <TableRow key={item.id}>
                    <TableCell dataLabel={t('colInvoiceNo')}>
                      <div>
                        <span className="font-mono font-semibold text-primary-700 block">
                          {item.invoiceNumber}
                        </span>
                        {dateDisplay && (
                          <span className="text-xs text-surface-500 tabular-nums block mt-0.5">
                            {formatLocalizedDate(dateDisplay, locale, 'short')}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colPatient')}>
                      <div>
                        <span className="font-semibold text-surface-900 block">
                          {item.patientName}
                        </span>
                        <span className="text-xs text-surface-500 block mt-0.5">
                          {item.patientNationality}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colGrossBilled')} align="end" numeric>
                      <div>
                        <span className="font-semibold text-surface-900 block">
                          <PriceTag
                            amountInINR={item.grossAmount}
                            sourceCurrency={item.currency || 'INR'}
                            showCode={isMixedCurrency}
                          />
                        </span>
                        <span className="text-xs text-surface-500 block mt-0.5">
                          {t('colFeeRate', { rate: effectiveRate })}:{' '}
                          <PriceTag
                            amountInINR={item.commissionAmount}
                            sourceCurrency={item.currency || 'INR'}
                            size="xs"
                            className="font-normal text-surface-600"
                          />
                        </span>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colNetPayout')} align="end" numeric className="font-semibold text-success-700">
                      <PriceTag
                        amountInINR={item.netPayableToHospital}
                        sourceCurrency={item.currency || 'INR'}
                        showCode={isMixedCurrency}
                        className="text-success-700"
                      />
                    </TableCell>
                    <TableCell dataLabel={t('colSettlement')} align="end">
                      <div className="inline-flex flex-col items-end gap-1">
                        <StatusBadge status={item.status} />
                        {item.settlementStatus === 'PROCESSED' || item.settlementStatus === 'SETTLED' ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="inline-flex items-center gap-1 text-success-700 font-medium text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{t('settledStatus')}</span>
                            </span>
                            {item.paymentReference && (
                              <span className="text-xs font-mono text-surface-500 tabular-nums">
                                UTR {item.paymentReference}
                              </span>
                            )}
                          </div>
                        ) : item.settlementStatus === 'DISPUTED' ? (
                          <StatusBadge status={item.settlementStatus} />
                        ) : item.status === 'CANCELLED' || item.status === 'REFUNDED' ? null : (
                          <span className="inline-flex items-center gap-1 text-warning-700 font-medium text-xs">
                            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {item.status === 'PAID'
                                ? 'Pending Payout'
                                : t('pendingCollectionStatus')}
                            </span>
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
