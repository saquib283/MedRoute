'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital B2B Billing, Settlement & Commission Reconciliation
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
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
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  Download,
  CheckCircle2,
  Clock,
  Receipt,
  Percent,
} from 'lucide-react';

interface FinanceSummary {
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
  settlementStatus: string;
}

export default function HospitalFinancePage() {
  const locale = useLocale();
  const t = useTranslations('portals.hospital.finance');
  const tErrors = useTranslations('errors');
  const { convert } = useCurrency();
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState('ALL');

  const fetchFinance = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await fetch('/api/v1/hospital/finance');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setSummary(json.data.summary);
        setLedger(json.data.ledger);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('loadError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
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
    return true;
  });

  const activeLedger = useMemo(
    () =>
      ledger.filter(
        (item) => item.status !== 'CANCELLED' && item.status !== 'REFUNDED'
      ),
    [ledger]
  );

  const normalizedTotals = useMemo(() => {
    let grossINR = 0;
    let commissionINR = 0;
    let netINR = 0;
    const currencies = new Set<string>();
    for (const item of activeLedger) {
      const cur = item.currency || 'INR';
      currencies.add(cur);
      grossINR += convert(item.grossAmount, 'INR', cur);
      commissionINR += convert(item.commissionAmount, 'INR', cur);
      netINR += convert(item.netPayableToHospital, 'INR', cur);
    }
    return {
      grossINR,
      commissionINR,
      netINR,
      isMixedCurrency: currencies.size > 1,
      uniformCurrency: currencies.size === 1 ? Array.from(currencies)[0] : null,
    };
  }, [activeLedger, convert]);

  const handleExportCsv = () => {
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
    ];
    const csvCell = (val: string | number) => {
      const str = String(val);
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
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
    ]);

    const csvContent =
      '\uFEFF' + [headers.map(csvCell).join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `B2B-Hospital-Settlement-${new Date().toISOString().slice(0, 10)}.csv`;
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

      {/* Summary KPI Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title={t('grossTitle')}
            value={
              activeLedger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <PriceTag
                  size="2xl"
                  amountInINR={normalizedTotals.grossINR}
                  sourceCurrency="INR"
                />
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalGross}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'INR'}
                />
              )
            }
            subtitle={
              normalizedTotals.isMixedCurrency
                ? t('grossMixedSub', { count: summary.totalInvoices })
                : t('grossSub', { count: summary.totalInvoices })
            }
            variant="default"
            icon={<Receipt className="w-5 h-5" />}
          />
          <StatCard
            title={t('feeTitle')}
            value={
              activeLedger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <PriceTag
                  size="2xl"
                  amountInINR={normalizedTotals.commissionINR}
                  sourceCurrency="INR"
                />
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalCommission}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'INR'}
                />
              )
            }
            subtitle={t('feeSub', { rate: summary.commissionRate })}
            variant="primary"
            icon={<Percent className="w-5 h-5" />}
          />
          <StatCard
            title={t('netTitle')}
            value={
              activeLedger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <PriceTag
                  size="2xl"
                  amountInINR={normalizedTotals.netINR}
                  sourceCurrency="INR"
                />
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalNetHospital}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'INR'}
                />
              )
            }
            subtitle={t('netSub')}
            variant="success"
            icon={<CheckCircle2 className="w-5 h-5" />}
          />
          <StatCard
            title={t('filterCountTitle')}
            value={filteredLedger.length}
            subtitle={t('showingSub', { filter: t(`filters.${filter}`) })}
            variant="default"
            icon={<Clock className="w-5 h-5" />}
          />
        </div>
      )}

      {/* Compact 5-Column Settlement Table inside flush Card padding="none" */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-surface-900">{t('ledgerTitle')}</h2>
            <p className="text-xs text-surface-500 mt-0.5">{t('ledgerSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              variant="pills"
              activeTab={filter}
              onChange={setFilter}
              tabs={(['ALL', 'SETTLED', 'PENDING'] as const).map((key) => ({
                id: key,
                label: t(`filters.${key}`),
              }))}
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
                        className="text-success-700"
                      />
                    </TableCell>
                    <TableCell dataLabel={t('colSettlement')} align="end">
                      <div className="inline-flex flex-col items-end gap-1">
                        <StatusBadge status={item.status} />
                        {item.settlementStatus === 'PROCESSED' || item.settlementStatus === 'SETTLED' ? (
                          <span className="inline-flex items-center gap-1 text-success-700 font-medium text-xs">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t('settledStatus')}</span>
                          </span>
                        ) : item.settlementStatus === 'DISPUTED' ? (
                          <StatusBadge status={item.settlementStatus} />
                        ) : item.status === 'CANCELLED' || item.status === 'REFUNDED' ? null : (
                          <span className="inline-flex items-center gap-1 text-warning-700 font-medium text-xs">
                            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t('pendingCollectionStatus')}</span>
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
