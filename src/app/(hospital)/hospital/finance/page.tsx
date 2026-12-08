'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital B2B Billing, Settlement & Commission Reconciliation
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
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
  const t = useTranslations('portals.hospital.finance');
  const { convert, format } = useCurrency();
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');

  const fetchFinance = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/hospital/finance');
      const json = await res.json();
      if (json.success && json.data) {
        setSummary(json.data.summary);
        setLedger(json.data.ledger);
      }
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => fetchFinance());
  }, [fetchFinance]);

  const filteredLedger = ledger.filter((item) => {
    if (filter === 'SETTLED') return item.settlementStatus === 'SETTLED';
    if (filter === 'PENDING') return item.settlementStatus === 'PENDING_COLLECTION';
    return true;
  });

  const normalizedTotals = useMemo(() => {
    let grossINR = 0;
    let commissionINR = 0;
    let netINR = 0;
    const currencies = new Set<string>();
    for (const item of ledger) {
      const cur = item.currency || 'USD';
      currencies.add(cur);
      grossINR += convert(item.grossAmount, cur);
      commissionINR += convert(item.commissionAmount, cur);
      netINR += convert(item.netPayableToHospital, cur);
    }
    return {
      grossINR,
      commissionINR,
      netINR,
      isMixedCurrency: currencies.size > 1,
      uniformCurrency: currencies.size === 1 ? Array.from(currencies)[0] : null,
    };
  }, [ledger, convert]);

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
    const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = filteredLedger.map((l) => [
      csvCell(l.invoiceNumber),
      csvCell(l.patientName),
      csvCell(l.patientNationality),
      csvCell(l.currency || 'USD'),
      csvCell(l.grossAmount),
      csvCell(`${l.commissionRate}%`),
      csvCell(l.commissionAmount),
      csvCell(l.netPayableToHospital),
      csvCell(l.settlementStatus),
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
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
              ledger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <span className="tabular-nums">{format(normalizedTotals.grossINR, 'INR')}</span>
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalGross}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'USD'}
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
              ledger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <span className="tabular-nums">{format(normalizedTotals.commissionINR, 'INR')}</span>
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalCommission}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'USD'}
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
              ledger.length > 0 && normalizedTotals.isMixedCurrency ? (
                <span className="tabular-nums">{format(normalizedTotals.netINR, 'INR')}</span>
              ) : (
                <PriceTag
                  size="2xl"
                  amountInINR={summary.totalNetHospital}
                  sourceCurrency={normalizedTotals.uniformCurrency || 'USD'}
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

      {/* Ledger Table */}
      <Card className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-surface-200">
          <div>
            <h2 className="text-base font-semibold text-surface-900">{t('ledgerTitle')}</h2>
            <p className="text-xs text-surface-500">{t('ledgerSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-surface-100 p-1 text-xs font-semibold border border-surface-200">
              {(['ALL', 'SETTLED', 'PENDING'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`min-h-10 px-3 py-1 rounded-md transition-colors ${
                    filter === key ? 'bg-white text-surface-900 shadow-xs' : 'text-surface-600'
                  }`}
                >
                  {t(`filters.${key}`)}
                </button>
              ))}
            </div>

            <Button size="sm" variant="secondary" onClick={handleExportCsv}>
              <Download className="w-4 h-4" /> {t('exportCsvBtn')}
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : filteredLedger.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            className="py-10"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="uppercase text-surface-500 font-semibold border-b border-surface-200">
                  <th className="pb-2.5 px-3">{t('colInvoiceNo')}</th>
                  <th className="pb-2.5 px-3">{t('colPatient')}</th>
                  <th className="pb-2.5 px-3">{t('colGrossBilled')}</th>
                  <th className="pb-2.5 px-3">{t('colFeeRate', { rate: summary?.commissionRate ?? 0 })}</th>
                  <th className="pb-2.5 px-3">{t('colNetPayout')}</th>
                  <th className="pb-2.5 px-3">{t('colInvoiceStatus')}</th>
                  <th className="pb-2.5 px-3 text-right">{t('colSettlement')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {filteredLedger.map((item) => (
                  <tr key={item.id} className="hover:bg-surface-50">
                    <td className="py-3 px-3 font-mono font-semibold text-primary-700">{item.invoiceNumber}</td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-surface-900 block">{item.patientName}</span>
                      <span className="text-xs text-surface-500">{item.patientNationality}</span>
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-surface-900">
                      <PriceTag amountInINR={item.grossAmount} sourceCurrency={item.currency || 'USD'} />
                    </td>
                    <td className="py-3 px-3 font-mono font-medium text-primary-800">
                      <PriceTag amountInINR={item.commissionAmount} sourceCurrency={item.currency || 'USD'} />
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-success-700">
                      <PriceTag amountInINR={item.netPayableToHospital} sourceCurrency={item.currency || 'USD'} />
                    </td>
                    <td className="py-3 px-3"><StatusBadge status={item.status} /></td>
                    <td className="py-3 px-3 text-right">
                      {item.settlementStatus === 'SETTLED' ? (
                        <span className="inline-flex items-center gap-1 text-success-700 font-semibold text-xs">
                          <CheckCircle2 className="w-3.5 h-3.5" /> {t('settledStatus')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-warning-700 font-semibold text-xs">
                          <Clock className="w-3.5 h-3.5" /> {t('pendingCollectionStatus')}
                        </span>
                      )}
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
