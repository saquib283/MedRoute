'use client';

/**
 * Afzal Healthcare — Admin Revenue Dashboard
 * Comprehensive revenue analytics with commission breakdowns.
 */

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { PageHeader } from '@/components/ui/PageHeader';
import { PriceTag } from '@/components/ui/PriceTag';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  DollarSign, TrendingUp, Building2, Hotel, Receipt,
  PieChart, BarChart3, ArrowUpRight, CreditCard
} from 'lucide-react';

interface RevenueSummary {
  totalRevenue: number;
  totalBilled: number;
  totalPaid: number;
  totalOutstanding: number;
  hospitalCommission: number;
  hotelCommission: number;
  facilitationRevenue: number;
  logisticsRevenue: number;
}

interface HospitalRevenue {
  name: string;
  commission: number;
  billed: number;
}

interface InvoiceStatusCount {
  status: string;
  count: number;
}

export default function RevenueDashboardPage() {
  const t = useTranslations('admin.revenue');
  const [period, setPeriod] = useState('month');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [revenueByHospital, setRevenueByHospital] = useState<HospitalRevenue[]>([]);
  const [invoiceStats, setInvoiceStats] = useState<InvoiceStatusCount[]>([]);
  const [caseStats, setCaseStats] = useState<{ total: number; active: number }>({ total: 0, active: 0 });
  const { format } = useCurrency();

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setLoading(true);
    });
    fetch(`/api/v1/admin/revenue?period=${period}`)
      .then(r => r.json())
      .then(d => {
        if (!cancelled && d.success) {
          setSummary(d.data.summary);
          setRevenueByHospital(d.data.revenueByHospital);
          setInvoiceStats(d.data.invoiceStatusDistribution);
          setCaseStats(d.data.cases);
        }
      })
      .catch(err => console.error('Revenue fetch failed:', err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const periodTabs = [
    { id: 'month', label: t('periodMonth') },
    { id: 'year', label: t('periodYear') },
    { id: 'all', label: t('periodAll') },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbAnalytics'), href: '/admin/analytics' },
          { label: t('breadcrumbReports') },
        ]}
        actions={
          <Link
            href="/admin/analytics"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('backAnalyticsBtn')}
          </Link>
        }
      />

      {/* Period Filter */}
      <Tabs tabs={periodTabs} activeTab={period} onChange={setPeriod} variant="pills" />

      {loading ? (
        <div className="flex items-center justify-center min-h-[300px]">
          <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : !summary ? (
        <EmptyState title={t('emptyTitle')} description={t('emptyDesc')} />
      ) : (
        <>
          {/* Primary Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title={t('statTotalRevenue')}
              value={format(summary.totalRevenue, 'INR')}
              subtitle={t('statCommissionSub')}
              icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
              variant="success"
            />
            <StatCard
              title={t('statTotalBilled')}
              value={format(summary.totalBilled, 'INR')}
              subtitle={t('statCasesSub', { count: caseStats.total })}
              icon={<Receipt className="w-5 h-5" aria-hidden="true" />}
              variant="primary"
            />
            <StatCard
              title={t('statTotalCollected')}
              value={format(summary.totalPaid, 'INR')}
              icon={<CreditCard className="w-5 h-5" aria-hidden="true" />}
            />
            <StatCard
              title={t('statOutstanding')}
              value={format(summary.totalOutstanding, 'INR')}
              subtitle={t('statActiveSub', { count: caseStats.active })}
              icon={<DollarSign className="w-5 h-5" aria-hidden="true" />}
              variant={summary.totalOutstanding > 0 ? 'warning' : 'default'}
            />
          </div>

          {/* Revenue Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Commission Breakdown */}
            <Card className="p-6 bg-white border border-surface-200">
              <h3 className="text-sm font-bold text-surface-900 mb-5 flex items-center gap-2">
                <PieChart className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('breakdownHeading')}
              </h3>
              <div className="space-y-4">
                {[
                  { label: t('hospitalCommission'), value: summary.hospitalCommission, color: 'bg-primary-500', icon: <Building2 className="w-4 h-4" aria-hidden="true" /> },
                  { label: t('hotelCommission'), value: summary.hotelCommission, color: 'bg-info-500', icon: <Hotel className="w-4 h-4" aria-hidden="true" /> },
                  { label: t('facilitationFees'), value: summary.facilitationRevenue, color: 'bg-success-500', icon: <Receipt className="w-4 h-4" aria-hidden="true" /> },
                  { label: t('logisticsRevenue'), value: summary.logisticsRevenue, color: 'bg-warning-500', icon: <ArrowUpRight className="w-4 h-4" aria-hidden="true" /> },
                ].map((item, idx) => {
                  const pct = summary.totalRevenue > 0 ? (item.value / summary.totalRevenue * 100) : 0;
                  return (
                    <div key={idx} className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 text-surface-700 font-medium">
                          {item.icon} {item.label}
                        </span>
                        <PriceTag amountInINR={item.value} size="sm" />
                      </div>
                      <div className="w-full bg-surface-100 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all duration-500 ${item.color}`}
                          style={{ width: `${Math.min(100, Math.max(pct, item.value > 0 ? 2 : 0))}%` }}
                        />
                      </div>
                      <p className="text-xs text-surface-500 text-right font-medium tabular-nums">{pct.toFixed(1)}%</p>
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Invoice Status Distribution */}
            <Card className="p-6 bg-white border border-surface-200">
              <h3 className="text-sm font-bold text-surface-900 mb-5 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('invoiceStatusHeading')}
              </h3>
              {invoiceStats.length === 0 ? (
                <EmptyState title={t('noInvoicesTitle')} description={t('noInvoicesDesc')} />
              ) : (
                <div className="space-y-3">
                  {invoiceStats.map((stat) => (
                    <div key={stat.status} className="flex items-center justify-between p-3 rounded-lg bg-surface-50 hover:bg-surface-100 transition-colors">
                      <div className="flex items-center gap-3">
                        <StatusBadge status={stat.status} size="md" />
                      </div>
                      <span className="text-lg font-bold text-surface-900 tabular-nums">{stat.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Revenue by Hospital */}
          <Card className="p-6 bg-white border border-surface-200">
            <h3 className="text-sm font-bold text-surface-900 mb-5 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('byHospitalHeading')}
            </h3>
            {revenueByHospital.length === 0 ? (
              <EmptyState title={t('noHospitalRevTitle')} description={t('noHospitalRevDesc')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-surface-600 uppercase border-b border-surface-200">
                      <th className="text-left pb-3 font-semibold">{t('colHospital')}</th>
                      <th className="text-right pb-3 font-semibold">{t('colTotalBilled')}</th>
                      <th className="text-right pb-3 font-semibold">{t('colCommissionEarned')}</th>
                      <th className="text-right pb-3 font-semibold">{t('colMargin')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revenueByHospital.map((h, idx) => (
                      <tr key={idx} className="border-b border-surface-100 hover:bg-surface-50 transition-colors">
                        <td className="py-3 font-semibold text-surface-900">{h.name}</td>
                        <td className="py-3 text-right text-surface-700"><PriceTag amountInINR={h.billed} size="xs" /></td>
                        <td className="py-3 text-right font-bold text-success-700"><PriceTag amountInINR={h.commission} size="xs" className="text-success-700" /></td>
                        <td className="py-3 text-right text-surface-500 tabular-nums">{h.billed > 0 ? `${(h.commission / h.billed * 100).toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
