'use client';

/**
 * Afzal Healthcare — Admin Advanced Analytics
 * 4-tab progressive disclosure across Overview, Finance & Forex (live useCurrency / PriceTag),
 * Leads & Partners, and Clinical Network.
 */

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PriceTag } from '@/components/ui/PriceTag';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { localizeEnumLabel } from '@/lib/i18n/format';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Lock,
  Percent,
  ShieldAlert,
  Stethoscope,
  TrendingUp,
  Users,
} from 'lucide-react';

interface AnalyticsData {
  platformTotals: {
    totalUsers: number;
    totalPatients: number;
    totalHospitals: number;
    totalDoctors: number;
    totalAppointments: number;
    totalCases: number;
    totalCampaigns: number;
    totalTemplates: number;
  };
  nationalityDistribution: { nationality: string; count: number }[];
  monthlyRegistrations: {
    month: string;
    patients: number;
    managers: number;
    doctors: number;
    admins: number;
    total: number;
  }[];
  appointmentTypeBreakdown: { type: string; count: number }[];
  hospitalUtilization: {
    id: string;
    name: string;
    city: string;
    appointments: number;
    doctors: number;
    commissionRate: number;
    effectiveCommissionRate: number;
    hasActiveOverride: boolean;
  }[];
  doctorLeaderboard: {
    id: string;
    name: string;
    specialisation: string;
    hospital: string;
    appointments: number;
  }[];
  caseLifecycle: {
    totalCases: number;
    closedCases: number;
    completionRate: number;
    avgDurationDays: number;
  };
  revenueEstimates: {
    reportingCurrency?: string;
    completedAppointments: number;
    avgCommissionRate: number;
    activeCommissionOverrides: number;
    medicalBilling: {
      totalInvoiced: number;
      totalCollected: number;
      totalOutstanding: number;
      estimatedHospitalCommission: number;
    };
    invoiceTotals?: {
      reportingCurrency: string;
      totalInvoiced: number;
      totalCollected: number;
      totalOutstanding: number;
      totalPlatformCommission: number;
    };
    accommodations: {
      activeBookings: number;
      grossRevenueUsd: number;
      partnerCommissionUsd: number;
    };
  };
  leadsFunnel?: {
    totalLeads: number;
    activeLeads: number;
    convertedLeads: number;
    lostLeads: number;
    conversionRatePercent: number;
    avgFirstResponseMinutes: number;
    slaBreachCount: number;
    slaCompliancePercent: number;
    stageCounts: Array<{ status: string; count: number }>;
    sourceBreakdown: Array<{ source: string; count: number; convertedCount: number }>;
    lostReasonBreakdown: Array<{ reason: string; count: number }>;
    partnerPerformance: Array<{
      id: string;
      name: string;
      code: string;
      partnerType: string;
      country: string;
      commissionPercent: number;
      totalLeads: number;
      convertedLeads: number;
      conversionRatePercent: number;
      attributedCases: number;
      attributedRevenueUsd: number;
      estimatedPartnerCommissionUsd: number;
    }>;
  };
}

const APPT_TYPE_COLORS: Record<string, string> = {
  CONSULTATION: 'var(--color-primary-500)',
  SECOND_OPINION: 'var(--color-primary-700)',
  DIAGNOSTIC_TESTS: 'var(--color-info-500)',
  PRE_OP_ASSESSMENT: 'var(--color-warning-500)',
  THERAPY_SESSION: 'var(--color-success-600)',
  SURGERY: 'var(--color-danger-500)',
  POST_OP_REVIEW: 'var(--color-info-700)',
};

export default function AnalyticsPage() {
  const t = useTranslations('admin.analytics');
  const tEnums = useTranslations('enums');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'finance' | 'leads' | 'network'>('overview');
  const { currentCurrency, currencyMeta, getInverseRate } = useCurrency();

  const getApptTypeLabel = (type: string) =>
    t.has(`apptTypes.${type}`) ? t(`apptTypes.${type}`) : localizeEnumLabel(type, tEnums, 'label');

  useEffect(() => {
    let cancelled = false;
    async function fetchAnalytics() {
      try {
        const res = await fetch('/api/v1/admin/analytics');
        const json = await res.json();
        if (!cancelled) {
          if (json.success) {
            setData(json.data);
          } else if (res.status === 403) {
            setAccessDenied(true);
          }
        }
      } catch (err) {
        console.error('Analytics fetch error:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    const timer = setTimeout(() => {
      void fetchAnalytics();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[500px]">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="max-w-md mx-auto text-center py-16 animate-fade-in">
        <div className="w-12 h-12 rounded-md bg-danger-50 text-danger-600 border border-danger-200 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('accessDeniedTitle')}</h2>
        <p className="text-sm text-surface-500 mt-1.5">
          {t('accessDeniedDesc')}
        </p>
      </div>
    );
  }

  if (!data) return null;

  const p = data.platformTotals;
  const rev = data.revenueEstimates;
  const billingSourceCurrency = rev.reportingCurrency || 'USD';
  const funnel = data.leadsFunnel;
  const maxStageCount = funnel ? Math.max(...funnel.stageCounts.map((s) => s.count), 1) : 1;
  const maxSourceCount = funnel ? Math.max(...funnel.sourceBreakdown.map((s) => s.count), 1) : 1;
  const maxMonthly = Math.max(...data.monthlyRegistrations.map((m) => m.total), 1);
  const maxNationality = data.nationalityDistribution[0]?.count || 1;
  const totalApptTypes = data.appointmentTypeBreakdown.reduce((s, a) => s + a.count, 0) || 1;
  const maxHospAppt = data.hospitalUtilization[0]?.appointments || 1;
  const maxDocAppt = data.doctorLeaderboard[0]?.appointments || 1;
  const collectionPct =
    rev.medicalBilling.totalInvoiced > 0
      ? Math.min(
          100,
          Math.round((rev.medicalBilling.totalCollected / rev.medicalBilling.totalInvoiced) * 100)
        )
      : 0;
  const inverseInrRate = getInverseRate(currentCurrency);

  const analyticsTabs = [
    {
      id: 'overview',
      label: t('tabOverview'),
      icon: <BarChart3 className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'finance',
      label: t('tabFinance'),
      icon: <DollarSign className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'leads',
      label: t('tabLeads'),
      icon: <Users className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'network',
      label: t('tabNetwork'),
      icon: <Building2 className="w-4 h-4" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header (Preserving Task 4 Hub Cross-Links) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-[13px] sm:text-sm text-surface-500 mt-1 leading-relaxed">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/revenue"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('revenueReportsLink')}
          </Link>
          <Link
            href="/admin/billing"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('billingCommLink')}
          </Link>
        </div>
      </div>

      {/* 4-Tab Progressive Disclosure Navigation */}
      <Tabs
        tabs={analyticsTabs}
        activeTab={activeTab}
        onChange={(tabId) =>
          setActiveTab(tabId as 'overview' | 'finance' | 'leads' | 'network')
        }
      />

      {/* ─── Tab 1: Overview ─────────────────────────────────────────────── */}
      {activeTab === 'overview' && (
        <TabPanel className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiPatientsTitle')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
                    {p.totalPatients}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {t('kpiPatientsSub', { count: p.totalUsers })}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiCasesTitle')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
                    {p.totalCases}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {t('kpiCasesSub', { closed: data.caseLifecycle.closedCases, rate: data.caseLifecycle.completionRate })}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Briefcase className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiApptsTitle')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
                    {p.totalAppointments}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {t('kpiApptsSub', { completed: rev.completedAppointments })}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiNetworkTitle')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
                    {p.totalHospitals}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {t('kpiNetworkSub', {
                      doctors: p.totalDoctors,
                      campaigns: p.totalCampaigns,
                      templates: p.totalTemplates,
                    })}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card padding="lg" className="lg:col-span-2">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                {t('monthlyRegsTitle')}
              </h2>
              <p className="text-[13px] text-surface-500 mt-1 mb-5 leading-relaxed">{t('monthlyRegsSub')}</p>
              <div className="flex items-end gap-1.5 h-40">
                {data.monthlyRegistrations.map((m) => {
                  const pct = Math.max((m.total / maxMonthly) * 100, 4);
                  const label = m.month.split('-')[1];
                  return (
                    <div
                      key={m.month}
                      className="flex-1 flex flex-col items-center gap-1 group"
                      title={t('monthlyTooltip', {
                        month: m.month,
                        total: m.total,
                        patients: m.patients,
                        managers: m.managers,
                        doctors: m.doctors,
                      })}
                    >
                      <span className="text-xs font-medium tabular-nums text-surface-600 opacity-0 group-hover:opacity-100 transition-opacity">
                        {m.total}
                      </span>
                      <div
                        className="w-full rounded-t-sm bg-primary-600 hover:bg-primary-700 transition-colors cursor-pointer"
                        style={{ height: `${pct}%`, minHeight: '4px' }}
                      />
                      <span className="text-xs font-medium tabular-nums text-surface-500">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card padding="lg">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 mb-5">{t('apptTypesTitle')}</h2>
              <div className="space-y-4">
                {data.appointmentTypeBreakdown.map((a) => {
                  const pct = Math.round((a.count / totalApptTypes) * 100);
                  return (
                    <div key={a.type} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-surface-700">
                          {getApptTypeLabel(a.type)}
                        </span>
                        <span className="text-surface-500 tabular-nums">
                          {a.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-[width] duration-500"
                          style={{
                            width: `${pct}%`,
                            backgroundColor:
                              APPT_TYPE_COLORS[a.type] || 'var(--color-surface-400)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
                {data.appointmentTypeBreakdown.length === 0 && (
                  <p className="text-sm text-surface-500 text-center py-4">
                    {t('noApptData')}
                  </p>
                )}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card padding="lg">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                {t('nationalityTitle')}
              </h2>
              <p className="text-[13px] text-surface-500 mt-1 mb-5 leading-relaxed">{t('nationalitySub')}</p>
              <div className="space-y-2.5">
                {data.nationalityDistribution.map((n, i) => {
                  const pct = Math.round((n.count / maxNationality) * 100);
                  return (
                    <div key={n.nationality} className="flex items-center gap-3">
                      <span className="text-xs font-medium tabular-nums text-surface-500 w-5 text-end">
                        {i + 1}
                      </span>
                      <div className="flex-1">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-medium text-surface-700">{n.nationality}</span>
                          <span className="text-surface-600 font-medium tabular-nums">
                            {n.count}
                          </span>
                        </div>
                        <div className="h-1.5 bg-surface-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary-600 transition-[width] duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                {data.nationalityDistribution.length === 0 && (
                  <p className="text-sm text-surface-500 text-center py-4">
                    {t('noNationalityData')}
                  </p>
                )}
              </div>
            </Card>

            <Card padding="lg">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 mb-5">
                {t('lifecycleTitle')}
              </h2>
              <div className="grid grid-cols-2 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
                <div className="p-4 bg-white">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('totalCasesLabel')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.totalCases}
                  </p>
                </div>
                <div className="p-4 bg-white">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('closedCasesLabel')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.closedCases}
                  </p>
                </div>
                <div className="p-4 bg-white">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('completionRateLabel')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.completionRate}%
                  </p>
                </div>
                <div className="p-4 bg-white">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('avgDurationLabel')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {t('avgDurationDays', { days: data.caseLifecycle.avgDurationDays })}
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </TabPanel>
      )}

      {/* ─── Tab 2: Finance & Forex ──────────────────────────────────────── */}
      {activeTab === 'finance' && (
        <TabPanel className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finTotalInvoiced')}</p>
              <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalInvoiced}
                  sourceCurrency={billingSourceCurrency}
                  size="inherit"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1">{t('finActiveMedicalBills')}</p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finCollected')}</p>
              <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-success-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalCollected}
                  sourceCurrency={billingSourceCurrency}
                  size="inherit"
                  className="text-success-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1 tabular-nums">
                {t('finCollectionRate', { pct: collectionPct })}
              </p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finOutstanding')}</p>
              <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-warning-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalOutstanding}
                  sourceCurrency={billingSourceCurrency}
                  size="inherit"
                  className="text-warning-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1">{t('finPendingSettlement')}</p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finEstCommission')}</p>
              <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-primary-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.estimatedHospitalCommission}
                  sourceCurrency={billingSourceCurrency}
                  size="inherit"
                  className="text-primary-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1 tabular-nums">
                {t('finActiveOverridesCount', { count: rev.activeCommissionOverrides })}
              </p>
            </Card>
          </div>

          {rev.invoiceTotals && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden tabular-nums">
              <div className="bg-white px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Formal Invoices Billed
                </p>
                <p className="text-xl font-bold tracking-[-0.02em] text-surface-900 mt-1">
                  <PriceTag
                    amountInINR={rev.invoiceTotals.totalInvoiced}
                    sourceCurrency={rev.invoiceTotals.reportingCurrency}
                    size="inherit"
                  />
                </p>
              </div>
              <div className="bg-white px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Formal Invoices Collected
                </p>
                <p className="text-xl font-bold tracking-[-0.02em] text-success-800 mt-1">
                  <PriceTag
                    amountInINR={rev.invoiceTotals.totalCollected}
                    sourceCurrency={rev.invoiceTotals.reportingCurrency}
                    size="inherit"
                    className="text-success-800"
                  />
                </p>
              </div>
              <div className="bg-white px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Formal Invoices Outstanding
                </p>
                <p className="text-xl font-bold tracking-[-0.02em] text-warning-800 mt-1">
                  <PriceTag
                    amountInINR={rev.invoiceTotals.totalOutstanding}
                    sourceCurrency={rev.invoiceTotals.reportingCurrency}
                    size="inherit"
                    className="text-warning-800"
                  />
                </p>
              </div>
              <div className="bg-white px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Platform Commission (Invoices)
                </p>
                <p className="text-xl font-bold tracking-[-0.02em] text-primary-800 mt-1">
                  <PriceTag
                    amountInINR={rev.invoiceTotals.totalPlatformCommission}
                    sourceCurrency={rev.invoiceTotals.reportingCurrency}
                    size="inherit"
                    className="text-primary-800"
                  />
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card padding="lg" className="lg:col-span-2 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                    {t('finIntelligenceTitle')}
                  </h2>
                  <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                    {t('finIntelligenceSub')}
                  </p>
                </div>
                <Badge variant="warning" size="sm">
                  {t('finActiveOverridesBadge', { count: rev.activeCommissionOverrides })}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-surface-600">
                    {t('finCollectionRateLabel')}
                  </span>
                  <span className="font-semibold tabular-nums text-surface-900">
                    {collectionPct}%
                  </span>
                </div>
                <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary-600 transition-[width] duration-500"
                    style={{ width: `${collectionPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-surface-200">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finDisplayCurrency')}</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {currencyMeta.flag} {currentCurrency} ({currencyMeta.name})
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finLiveFxRef')}</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {currentCurrency === 'INR'
                      ? t('finBaseCurrencyVal')
                      : t('finInverseFxVal', { code: currentCurrency, rate: inverseInrRate.toFixed(2) })}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('finAvgBaseComm')}</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {t('finAvgBaseCommVal', { rate: rev.avgCommissionRate, count: rev.completedAppointments })}
                  </p>
                </div>
              </div>
            </Card>

            <Card padding="lg" className="flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('hotelRevTitle')}</h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                  {t('hotelRevSub')}
                </p>
              </div>

              <div className="divide-y divide-surface-200 border-y border-surface-200">
                <div className="flex items-center justify-between py-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('hotelActiveBookings')}</span>
                  <span className="text-xl font-bold tracking-[-0.02em] tabular-nums text-surface-900">
                    {rev.accommodations.activeBookings}
                  </span>
                </div>
                <div className="flex items-center justify-between py-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('hotelGrossVolume')}</span>
                  <span className="text-xl font-bold tracking-[-0.02em] tabular-nums text-surface-900">
                    <PriceTag
                      amountInINR={rev.accommodations.grossRevenueUsd}
                      sourceCurrency="USD"
                      size="inherit"
                    />
                  </span>
                </div>
                <div className="flex items-center justify-between py-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.05em] text-primary-700">{t('hotelPartnerCommission')}</span>
                  <span className="text-xl font-bold tracking-[-0.02em] tabular-nums text-primary-800">
                    <PriceTag
                      amountInINR={rev.accommodations.partnerCommissionUsd}
                      sourceCurrency="USD"
                      size="inherit"
                      className="text-primary-800"
                    />
                  </span>
                </div>
              </div>

              <Link
                href="/admin/settings/currency"
                className="inline-flex items-center justify-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
              >
                {t('manageFxRatesBtn')}
              </Link>
            </Card>
          </div>
        </TabPanel>
      )}

      {/* ─── Tab 3: Leads & Partners ─────────────────────────────────────── */}
      {activeTab === 'leads' && (
        <TabPanel className="space-y-6">
          {!funnel ? (
            <Card padding="lg" className="text-center py-12">
              <p className="text-sm text-surface-500">
                {t('noFunnelData')}
              </p>
            </Card>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                    {t('funnelTitle')}
                  </h2>
                  <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                    {t('funnelSub')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/admin/leads"
                    className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                  >
                    {t('openLeadsCrmLink')}
                  </Link>
                  <Link
                    href="/admin/referral-partners"
                    className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                  >
                    {t('manageB2bLink')}
                  </Link>
                </div>
              </div>

              {/* 4 Headline KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiTotalLeads')}</p>
                      <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                        {funnel.totalLeads}
                      </p>
                      <p className="text-xs text-surface-500 mt-1 tabular-nums">
                        {t('kpiTotalLeadsSub', { active: funnel.activeLeads, lost: funnel.lostLeads })}
                      </p>
                    </div>
                    <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <Users className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                </Card>

                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiConvertedLeads')}</p>
                      <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-success-700 mt-1">
                        {funnel.convertedLeads}
                      </p>
                      <p className="text-xs text-surface-500 mt-1 tabular-nums">
                        {t('kpiConvertedSub', { rate: funnel.conversionRatePercent })}
                      </p>
                    </div>
                    <div className="w-9 h-9 rounded-md bg-success-50 text-success-700 border border-success-200 flex items-center justify-center shrink-0">
                      <TrendingUp className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                </Card>

                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiAvgFirstResponse')}</p>
                      <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                        {t('kpiAvgResponseMin', { min: funnel.avgFirstResponseMinutes })}
                      </p>
                      <p className="text-xs text-surface-500 mt-1">{t('kpiSpeedToLeadSub')}</p>
                    </div>
                    <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                </Card>

                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiSlaCompliance')}</p>
                      <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-primary-700 mt-1">
                        {funnel.slaCompliancePercent}%
                      </p>
                      <p
                        className={`text-xs mt-1 tabular-nums ${
                          funnel.slaBreachCount > 0
                            ? 'text-danger-700 font-medium'
                            : 'text-surface-500'
                        }`}
                      >
                        {t('kpiSlaBreaches', { count: funnel.slaBreachCount })}
                      </p>
                    </div>
                    <div
                      className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                        funnel.slaBreachCount > 0
                          ? 'bg-danger-50 text-danger-700 border-danger-200'
                          : 'bg-primary-50 text-primary-700 border-primary-200'
                      }`}
                    >
                      {funnel.slaBreachCount > 0 ? (
                        <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card padding="lg" className="lg:col-span-2">
                  <h3 className="text-[15px] font-semibold text-surface-900">
                    {t('stageDistTitle')}
                  </h3>
                  <p className="text-[13px] text-surface-500 mt-1 mb-4 leading-relaxed">
                    {t('stageDistSub')}
                  </p>
                  <div className="space-y-3">
                    {funnel.stageCounts.map((stage) => {
                      const pct = Math.round((stage.count / maxStageCount) * 100);
                      const barColor =
                        stage.status === 'CONVERTED'
                          ? 'bg-success-600'
                          : stage.status === 'LOST'
                            ? 'bg-surface-400'
                            : 'bg-primary-600';
                      return (
                        <div key={stage.status} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-surface-700">
                              {localizeEnumLabel(stage.status, tEnums, 'status')}
                            </span>
                            <span className="font-semibold tabular-nums text-surface-900">
                              {stage.count}
                            </span>
                          </div>
                          <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-[width] duration-500 ${barColor}`}
                              style={{ width: `${stage.count > 0 ? Math.max(pct, 4) : 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>

                <Card padding="lg" className="space-y-6">
                  <div>
                    <h3 className="text-[15px] font-semibold text-surface-900">
                      {t('sourceAttrTitle')}
                    </h3>
                    <p className="text-[13px] text-surface-500 mt-1 mb-3 leading-relaxed">
                      {t('sourceAttrSub')}
                    </p>
                    <div className="space-y-2.5">
                      {funnel.sourceBreakdown.length === 0 ? (
                        <p className="text-xs text-surface-500 py-3">
                          {t('noLeadSources')}
                        </p>
                      ) : (
                        funnel.sourceBreakdown.map((src) => {
                          const pct = Math.round((src.count / maxSourceCount) * 100);
                          return (
                            <div key={src.source} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-surface-700">
                                  {localizeEnumLabel(src.source, tEnums, 'label')}
                                </span>
                                <span className="tabular-nums text-surface-600">
                                  <span className="font-semibold text-surface-900">
                                    {src.count}
                                  </span>{' '}
                                  {t('sourceConvertedSuffix', { count: src.convertedCount })}
                                </span>
                              </div>
                              <div className="h-1.5 bg-surface-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-primary-600"
                                  style={{ width: `${Math.max(pct, 6)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="border-t border-surface-200 pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 mb-2">
                      {t('lostReasonsTitle')}
                    </h3>
                    {funnel.lostReasonBreakdown.length === 0 ? (
                      <p className="text-xs text-surface-500">{t('noLostLeads')}</p>
                    ) : (
                      <div className="divide-y divide-surface-200">
                        {funnel.lostReasonBreakdown.map((item) => (
                          <div
                            key={item.reason}
                            className="flex items-center justify-between py-2 text-xs"
                          >
                            <span className="text-surface-700 font-medium truncate pe-2">
                              {localizeEnumLabel(item.reason, tEnums, 'label')}
                            </span>
                            <span className="font-semibold tabular-nums text-surface-900 shrink-0">
                              {item.count}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>
              </div>

              <Card padding="none" className="overflow-hidden">
                <div className="px-5 py-4 border-b border-surface-200 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold text-surface-900">
                      {t('b2bRoiTitle')}
                    </h3>
                    <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                      {t('b2bRoiSub')}
                    </p>
                  </div>
                  <Badge variant="primary">{t('b2bBadge')}</Badge>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow hover={false}>
                      <TableHead className="px-5">{t('thPartner')}</TableHead>
                      <TableHead className="px-5">{t('thCountry')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thCommPct')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thLeads')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thConverted')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thCases')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thAttrRevenue')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thEstComm')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {funnel.partnerPerformance.length === 0 ? (
                      <TableRow hover={false}>
                        <TableCell colSpan={8} align="center" className="px-5 py-8 text-surface-500">
                          {t('noPartnerPerfData')}
                        </TableCell>
                      </TableRow>
                    ) : (
                      funnel.partnerPerformance.map((partner) => (
                        <TableRow key={partner.id}>
                          <TableCell dataLabel={t('thPartner')} className="px-5 py-3.5">
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-medium text-surface-900">{partner.name}</p>
                              <p className="text-xs font-mono text-surface-500">{partner.code}</p>
                            </div>
                          </TableCell>
                          <TableCell dataLabel={t('thCountry')} className="px-5 py-3.5 text-surface-600">
                            {partner.country}
                          </TableCell>
                          <TableCell dataLabel={t('thCommPct')} align="end" numeric className="px-5 py-3.5 font-medium text-surface-700">
                            {partner.commissionPercent.toFixed(1)}%
                          </TableCell>
                          <TableCell dataLabel={t('thLeads')} align="end" numeric className="px-5 py-3.5 font-semibold text-surface-900">
                            {partner.totalLeads}
                          </TableCell>
                          <TableCell dataLabel={t('thConverted')} align="end" numeric className="px-5 py-3.5 text-surface-700">
                            <div className="inline-flex items-baseline gap-1">
                              <span className="font-semibold text-surface-900">
                                {partner.convertedLeads}
                              </span>
                              <span className="text-xs text-surface-500">
                                ({partner.conversionRatePercent}%)
                              </span>
                            </div>
                          </TableCell>
                          <TableCell dataLabel={t('thCases')} align="end" numeric className="px-5 py-3.5 font-semibold text-surface-900">
                            {partner.attributedCases}
                          </TableCell>
                          <TableCell dataLabel={t('thAttrRevenue')} align="end" numeric className="px-5 py-3.5 font-semibold text-surface-900">
                            <PriceTag
                              amountInINR={partner.attributedRevenueUsd}
                              sourceCurrency="USD"
                              size="sm"
                            />
                          </TableCell>
                          <TableCell dataLabel={t('thEstComm')} align="end" numeric className="px-5 py-3.5 font-semibold text-primary-800">
                            <PriceTag
                              amountInINR={partner.estimatedPartnerCommissionUsd}
                              sourceCurrency="USD"
                              size="sm"
                              className="text-primary-800"
                            />
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </Card>
            </>
          )}
        </TabPanel>
      )}

      {/* ─── Tab 4: Clinical Network ─────────────────────────────────────── */}
      {activeTab === 'network' && (
        <TabPanel className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('netPartnerHospitals')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {p.totalHospitals}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('netAttendingDoctors')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {p.totalDoctors}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Stethoscope className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('netAvgBaseComm')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
                    {rev.avgCommissionRate}%
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                  <Percent className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('netActiveOverrides')}</p>
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-warning-800 mt-1">
                    {rev.activeCommissionOverrides}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-warning-50 text-warning-700 border border-warning-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>
          </div>

          {/* Hospital Utilization Table — Full Width */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('hospUtilTitle')}</h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                {t('hospUtilSub')}
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead className="px-5">{t('thHospital')}</TableHead>
                  <TableHead className="px-5">{t('thCity')}</TableHead>
                  <TableHead align="end" className="px-5">{t('thDoctors')}</TableHead>
                  <TableHead align="end" className="px-5">{t('thComm')}</TableHead>
                  <TableHead align="end" className="px-5">{t('thAppts')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.hospitalUtilization.length === 0 ? (
                  <TableRow hover={false}>
                    <TableCell colSpan={5} align="center" className="px-5 py-8 text-surface-500">
                      {t('noHospitalData')}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.hospitalUtilization.map((h, i) => {
                    const pct = Math.round((h.appointments / maxHospAppt) * 100);
                    const displayRate = h.effectiveCommissionRate ?? h.commissionRate;
                    return (
                      <TableRow key={h.id}>
                        <TableCell dataLabel={t('thHospital')} className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 h-6 rounded-md bg-surface-100 border border-surface-200 text-surface-600 flex items-center justify-center text-xs font-medium tabular-nums shrink-0">
                              {i + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-medium text-surface-900">{h.name}</p>
                              <div className="h-1 bg-surface-100 rounded-full overflow-hidden mt-1 w-36">
                                <div
                                  className="h-full rounded-full bg-primary-600 transition-[width] duration-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thCity')} className="px-5 py-3.5 text-surface-600">{h.city}</TableCell>
                        <TableCell dataLabel={t('thDoctors')} align="end" numeric className="px-5 py-3.5 text-surface-700">
                          {h.doctors}
                        </TableCell>
                        <TableCell dataLabel={t('thComm')} align="end" numeric className="px-5 py-3.5 text-surface-700">
                          <div className="space-y-0.5 min-w-0">
                            <span>{displayRate}%</span>
                            {h.hasActiveOverride && (
                              <span className="block text-xs text-warning-700 font-medium">
                                {t('overrideBaseNote', { rate: h.commissionRate })}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thAppts')} align="end" numeric className="px-5 py-3.5 font-semibold text-surface-900">
                          {h.appointments}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>

          {/* Doctor Consultation Leaderboard */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                {t('docLeaderboardTitle')}
              </h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('docLeaderboardSub')}</p>
            </div>
            <div className="divide-y divide-surface-200">
              {data.doctorLeaderboard.map((d, i) => {
                const pct = Math.round((d.appointments / maxDocAppt) * 100);
                return (
                  <div key={d.id} className="px-5 py-3.5 hover:bg-surface-100/60 transition-colors">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 h-6 rounded-md bg-surface-100 border border-surface-200 text-surface-600 flex items-center justify-center text-xs font-medium tabular-nums">
                          {i + 1}
                        </span>
                        <div>
                          <p className="text-sm font-medium text-surface-900">{d.name}</p>
                          <p className="text-xs text-surface-500">
                            {d.specialisation} • {d.hospital}
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-surface-900">
                        {d.appointments}
                      </span>
                    </div>
                    <div className="h-1.5 bg-surface-100 rounded-full overflow-hidden ms-8">
                      <div
                        className="h-full rounded-full bg-primary-600 transition-[width] duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {data.doctorLeaderboard.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-surface-500">
                  {t('noDoctorData')}
                </div>
              )}
            </div>
          </Card>
        </TabPanel>
      )}
    </div>
  );
}
