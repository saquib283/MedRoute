'use client';

/**
 * Afzal Healthcare — Admin Advanced Analytics
 * 4-tab progressive disclosure across Overview, Finance & Forex (live useCurrency / PriceTag),
 * Leads & Partners, and Clinical Network.
 */

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { PriceTag } from '@/components/ui/PriceTag';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  LEAD_LOST_REASON_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
} from '@/lib/constants';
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
    completedAppointments: number;
    avgCommissionRate: number;
    activeCommissionOverrides: number;
    medicalBilling: {
      totalInvoiced: number;
      totalCollected: number;
      totalOutstanding: number;
      estimatedHospitalCommission: number;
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

const APPT_TYPE_LABELS: Record<string, string> = {
  CONSULTATION: 'Consultation',
  PRE_OP_ASSESSMENT: 'Pre-op Assessment',
  SURGERY: 'Surgery',
  POST_OP_REVIEW: 'Post-op Review',
};

const APPT_TYPE_COLORS: Record<string, string> = {
  CONSULTATION: 'var(--color-primary-500)',
  PRE_OP_ASSESSMENT: 'var(--color-warning-500)',
  SURGERY: 'var(--color-danger-500)',
  POST_OP_REVIEW: 'var(--color-info-600)',
};

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'finance' | 'leads' | 'network'>('overview');
  const { currentCurrency, currencyMeta, getInverseRate } = useCurrency();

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
        <h2 className="text-base font-semibold text-surface-900">Access denied</h2>
        <p className="text-sm text-surface-500 mt-1.5">
          Only administrators can access advanced analytics.
        </p>
      </div>
    );
  }

  if (!data) return null;

  const p = data.platformTotals;
  const rev = data.revenueEstimates;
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
      label: 'Overview',
      icon: <BarChart3 className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'finance',
      label: 'Finance & Forex',
      icon: <DollarSign className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'leads',
      label: 'Leads & Partners',
      icon: <Users className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'network',
      label: 'Clinical Network',
      icon: <Building2 className="w-4 h-4" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header (Preserving Task 4 Hub Cross-Links) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">
            Advanced Analytics
          </h1>
          <p className="text-sm text-surface-500 mt-1">
            Platform insights, trends, financial settlement, and operational intelligence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/revenue"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            Revenue Reports
          </Link>
          <Link
            href="/admin/billing"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            Billing &amp; Commissions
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
                  <p className="text-xs font-medium text-surface-500">Registered Patients</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                    {p.totalPatients}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {p.totalUsers} total active users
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
                  <p className="text-xs font-medium text-surface-500">Clinical Cases</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                    {p.totalCases}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {data.caseLifecycle.closedCases} closed ({data.caseLifecycle.completionRate}%)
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
                  <p className="text-xs font-medium text-surface-500">Appointments</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                    {p.totalAppointments}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {rev.completedAppointments} completed consultations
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
                  <p className="text-xs font-medium text-surface-500">Care Network &amp; Outreach</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                    {p.totalHospitals}
                  </p>
                  <p className="text-xs text-surface-500 tabular-nums">
                    {p.totalDoctors} doctors · {p.totalCampaigns} campaigns · {p.totalTemplates}{' '}
                    templates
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
              <h2 className="text-base font-semibold text-surface-900 mb-0.5">
                Monthly user registrations
              </h2>
              <p className="text-xs text-surface-500 mb-5">Last 12 months</p>
              <div className="flex items-end gap-1.5 h-40">
                {data.monthlyRegistrations.map((m) => {
                  const pct = Math.max((m.total / maxMonthly) * 100, 4);
                  const label = m.month.split('-')[1];
                  return (
                    <div
                      key={m.month}
                      className="flex-1 flex flex-col items-center gap-1 group"
                      title={`${m.month}: ${m.total} registrations (${m.patients}P / ${m.managers}M / ${m.doctors}D)`}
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
              <h2 className="text-base font-semibold text-surface-900 mb-5">Appointment types</h2>
              <div className="space-y-4">
                {data.appointmentTypeBreakdown.map((a) => {
                  const pct = Math.round((a.count / totalApptTypes) * 100);
                  return (
                    <div key={a.type} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-surface-700">
                          {APPT_TYPE_LABELS[a.type] || a.type}
                        </span>
                        <span className="text-surface-500 tabular-nums">
                          {a.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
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
                    No appointment data yet.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card padding="lg">
              <h2 className="text-base font-semibold text-surface-900 mb-0.5">
                Patient nationality distribution
              </h2>
              <p className="text-xs text-surface-500 mb-5">Top 15 countries of origin</p>
              <div className="space-y-2.5">
                {data.nationalityDistribution.map((n, i) => {
                  const pct = Math.round((n.count / maxNationality) * 100);
                  return (
                    <div key={n.nationality} className="flex items-center gap-3">
                      <span className="text-xs font-medium tabular-nums text-surface-400 w-5 text-right">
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
                            className="h-full rounded-full bg-primary-600 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                {data.nationalityDistribution.length === 0 && (
                  <p className="text-sm text-surface-500 text-center py-4">
                    No patient nationality data yet.
                  </p>
                )}
              </div>
            </Card>

            <Card padding="lg">
              <h2 className="text-base font-semibold text-surface-900 mb-5">
                Case lifecycle metrics
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 bg-surface-100 rounded-md border border-surface-200">
                  <p className="text-xs font-medium text-surface-500">Total cases</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.totalCases}
                  </p>
                </div>
                <div className="p-4 bg-surface-100 rounded-md border border-surface-200">
                  <p className="text-xs font-medium text-surface-500">Closed cases</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.closedCases}
                  </p>
                </div>
                <div className="p-4 bg-surface-100 rounded-md border border-surface-200">
                  <p className="text-xs font-medium text-surface-500">Completion rate</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.completionRate}%
                  </p>
                </div>
                <div className="p-4 bg-surface-100 rounded-md border border-surface-200">
                  <p className="text-xs font-medium text-surface-500">Average duration</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                    {data.caseLifecycle.avgDurationDays}d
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
              <p className="text-xs font-medium text-surface-500">Total invoiced</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalInvoiced}
                  sourceCurrency="USD"
                  size="inherit"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1">Active medical bills</p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-medium text-success-700">Collected</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-success-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalCollected}
                  sourceCurrency="USD"
                  size="inherit"
                  className="text-success-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1 tabular-nums">
                {collectionPct}% collection rate
              </p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-medium text-warning-700">Outstanding</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-warning-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.totalOutstanding}
                  sourceCurrency="USD"
                  size="inherit"
                  className="text-warning-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1">Pending patient settlement</p>
            </Card>

            <Card padding="md">
              <p className="text-xs font-medium text-primary-700">Est. hospital commission</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-primary-800 mt-1">
                <PriceTag
                  amountInINR={rev.medicalBilling.estimatedHospitalCommission}
                  sourceCurrency="USD"
                  size="inherit"
                  className="text-primary-800"
                />
              </p>
              <p className="text-xs text-surface-500 mt-1 tabular-nums">
                {rev.activeCommissionOverrides} active override
                {rev.activeCommissionOverrides === 1 ? '' : 's'}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card padding="lg" className="lg:col-span-2 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-surface-900">
                    Financial &amp; commission intelligence
                  </h2>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Non-cancelled MedicalBill settlement totals &amp; date-bound hospital commission
                    estimates
                  </p>
                </div>
                <Badge variant="warning" size="sm">
                  {rev.activeCommissionOverrides} Active Override
                  {rev.activeCommissionOverrides === 1 ? '' : 's'}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-surface-600">
                    Medical billing collection rate
                  </span>
                  <span className="font-semibold tabular-nums text-surface-900">
                    {collectionPct}%
                  </span>
                </div>
                <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary-600 transition-all duration-500"
                    style={{ width: `${collectionPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-surface-200">
                <div className="p-3 rounded-md bg-surface-100 border border-surface-200">
                  <p className="text-xs text-surface-500 font-medium">Display currency</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {currencyMeta.flag} {currentCurrency} ({currencyMeta.name})
                  </p>
                </div>
                <div className="p-3 rounded-md bg-surface-100 border border-surface-200">
                  <p className="text-xs text-surface-500 font-medium">Live FX reference</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {currentCurrency === 'INR'
                      ? 'Base currency (1.00 INR)'
                      : `1 ${currentCurrency} ≈ ₹${inverseInrRate.toFixed(2)} INR`}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-surface-100 border border-surface-200">
                  <p className="text-xs text-surface-500 font-medium">Average base commission</p>
                  <p className="text-sm font-semibold text-surface-900 mt-1 tabular-nums">
                    {rev.avgCommissionRate}% ({rev.completedAppointments} completed appts)
                  </p>
                </div>
              </div>
            </Card>

            <Card padding="lg" className="flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-base font-semibold text-surface-900">Partner hotel revenue</h2>
                <p className="text-xs text-surface-500 mt-0.5">
                  Confirmed, checked-in, and completed accommodations
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 rounded-md bg-surface-100 border border-surface-200">
                  <span className="text-xs font-medium text-surface-600">Active bookings</span>
                  <span className="text-lg font-semibold tracking-tight tabular-nums text-surface-900">
                    {rev.accommodations.activeBookings}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-md bg-surface-100 border border-surface-200">
                  <span className="text-xs font-medium text-surface-600">Gross volume</span>
                  <span className="text-lg font-semibold tracking-tight tabular-nums text-surface-900">
                    <PriceTag
                      amountInINR={rev.accommodations.grossRevenueUsd}
                      sourceCurrency="USD"
                      size="inherit"
                    />
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-md bg-primary-50 border border-primary-200">
                  <span className="text-xs font-medium text-primary-700">Partner commission</span>
                  <span className="text-lg font-semibold tracking-tight tabular-nums text-primary-800">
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
                Manage Exchange Rates →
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
                No CRM funnel or referral partner telemetry available yet.
              </p>
            </Card>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-surface-900">
                    Leads Acquisition &amp; Conversion Funnel
                  </h2>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Pre-conversion inquiry velocity, speed-to-lead SLA compliance, and B2B referral
                    partner ROI
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/admin/leads"
                    className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                  >
                    Open Leads CRM
                  </Link>
                  <Link
                    href="/admin/referral-partners"
                    className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                  >
                    Manage B2B Partners
                  </Link>
                </div>
              </div>

              {/* 4 Headline KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-surface-500">Total leads</p>
                      <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                        {funnel.totalLeads}
                      </p>
                      <p className="text-xs text-surface-500 mt-1 tabular-nums">
                        {funnel.activeLeads} active · {funnel.lostLeads} lost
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
                      <p className="text-xs font-medium text-surface-500">Converted leads</p>
                      <p className="text-2xl font-semibold tracking-tight tabular-nums text-success-700 mt-1">
                        {funnel.convertedLeads}
                      </p>
                      <p className="text-xs text-surface-500 mt-1 tabular-nums">
                        {funnel.conversionRatePercent}% conversion rate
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
                      <p className="text-xs font-medium text-surface-500">Avg first response</p>
                      <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
                        {funnel.avgFirstResponseMinutes}m
                      </p>
                      <p className="text-xs text-surface-500 mt-1">Speed-to-lead average</p>
                    </div>
                    <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" aria-hidden="true" />
                    </div>
                  </div>
                </Card>

                <Card padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-surface-500">SLA compliance</p>
                      <p className="text-2xl font-semibold tracking-tight tabular-nums text-primary-700 mt-1">
                        {funnel.slaCompliancePercent}%
                      </p>
                      <p
                        className={`text-xs mt-1 tabular-nums ${
                          funnel.slaBreachCount > 0
                            ? 'text-danger-700 font-medium'
                            : 'text-surface-500'
                        }`}
                      >
                        {funnel.slaBreachCount} SLA breach
                        {funnel.slaBreachCount === 1 ? '' : 'es'}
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
                  <h3 className="text-base font-semibold text-surface-900 mb-0.5">
                    Pipeline stage distribution
                  </h3>
                  <p className="text-xs text-surface-500 mb-4">
                    Lead progression across all 9 clinical triage &amp; conversion stages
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
                              {LEAD_STATUS_LABELS[stage.status] || stage.status}
                            </span>
                            <span className="font-semibold tabular-nums text-surface-900">
                              {stage.count}
                            </span>
                          </div>
                          <div className="h-2 bg-surface-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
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
                    <h3 className="text-base font-semibold text-surface-900 mb-0.5">
                      Source attribution
                    </h3>
                    <p className="text-xs text-surface-500 mb-3">
                      Inquiries &amp; conversions by channel
                    </p>
                    <div className="space-y-2.5">
                      {funnel.sourceBreakdown.length === 0 ? (
                        <p className="text-xs text-surface-500 py-3">
                          No lead sources recorded yet.
                        </p>
                      ) : (
                        funnel.sourceBreakdown.map((src) => {
                          const pct = Math.round((src.count / maxSourceCount) * 100);
                          return (
                            <div key={src.source} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-surface-700">
                                  {LEAD_SOURCE_LABELS[src.source] || src.source}
                                </span>
                                <span className="tabular-nums text-surface-600">
                                  <span className="font-semibold text-surface-900">
                                    {src.count}
                                  </span>{' '}
                                  ({src.convertedCount} conv.)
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
                    <h3 className="text-xs font-semibold text-surface-800 mb-2">
                      Lost reason diagnostics
                    </h3>
                    {funnel.lostReasonBreakdown.length === 0 ? (
                      <p className="text-xs text-surface-500">No lost leads recorded.</p>
                    ) : (
                      <div className="space-y-2">
                        {funnel.lostReasonBreakdown.map((item) => (
                          <div
                            key={item.reason}
                            className="flex items-center justify-between p-2 rounded-md bg-surface-100 border border-surface-200 text-xs"
                          >
                            <span className="text-surface-700 font-medium truncate pr-2">
                              {LEAD_LOST_REASON_LABELS[item.reason] || item.reason}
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
                    <h3 className="text-base font-semibold text-surface-900">
                      B2B Referral Partner ROI
                    </h3>
                    <p className="text-xs text-surface-500 mt-0.5">
                      Attributed leads, patient conversions, MedicalBill revenue, and estimated
                      partner commissions
                    </p>
                  </div>
                  <Badge variant="primary">B2B Attribution</Badge>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-surface-200 bg-surface-100">
                        <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Partner
                        </th>
                        <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Country
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Comm. %
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Leads
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Converted
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Cases
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Attributed Revenue
                        </th>
                        <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                          Est. Commission
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-200">
                      {funnel.partnerPerformance.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-5 py-8 text-center text-sm text-surface-500"
                          >
                            No B2B referral partner performance data yet.
                          </td>
                        </tr>
                      ) : (
                        funnel.partnerPerformance.map((partner) => (
                          <tr
                            key={partner.id}
                            className="hover:bg-surface-100/60 transition-colors"
                          >
                            <td className="px-5 py-3.5 text-sm">
                              <p className="font-medium text-surface-900">{partner.name}</p>
                              <p className="text-xs font-mono text-surface-500">{partner.code}</p>
                            </td>
                            <td className="px-5 py-3.5 text-sm text-surface-600">
                              {partner.country}
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right font-medium tabular-nums text-surface-700">
                              {partner.commissionPercent.toFixed(1)}%
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right font-semibold tabular-nums text-surface-900">
                              {partner.totalLeads}
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right tabular-nums text-surface-700">
                              <span className="font-semibold text-surface-900">
                                {partner.convertedLeads}
                              </span>{' '}
                              <span className="text-xs text-surface-500">
                                ({partner.conversionRatePercent}%)
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right font-semibold tabular-nums text-surface-900">
                              {partner.attributedCases}
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right font-semibold tabular-nums text-surface-900">
                              <PriceTag
                                amountInINR={partner.attributedRevenueUsd}
                                sourceCurrency="USD"
                                size="sm"
                              />
                            </td>
                            <td className="px-5 py-3.5 text-sm text-right font-semibold tabular-nums text-primary-800">
                              <PriceTag
                                amountInINR={partner.estimatedPartnerCommissionUsd}
                                sourceCurrency="USD"
                                size="sm"
                                className="text-primary-800"
                              />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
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
                  <p className="text-xs font-medium text-surface-500">Partner hospitals</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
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
                  <p className="text-xs font-medium text-surface-500">Attending doctors</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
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
                  <p className="text-xs font-medium text-surface-500">Avg base commission</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1">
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
                  <p className="text-xs font-medium text-surface-500">Active overrides</p>
                  <p className="text-2xl font-semibold tracking-tight tabular-nums text-warning-800 mt-1">
                    {rev.activeCommissionOverrides}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-md bg-warning-50 text-warning-700 border border-warning-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Hospital Utilization Table */}
            <Card padding="none" className="overflow-hidden">
              <div className="px-5 py-4 border-b border-surface-200">
                <h2 className="text-base font-semibold text-surface-900">Hospital utilization</h2>
                <p className="text-xs text-surface-500 mt-0.5">
                  Top 10 partner hospitals by appointment volume and effective commission rate
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-200 bg-surface-100">
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                        Hospital
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                        City
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                        Doctors
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                        Comm.
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                        Appts
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-200">
                    {data.hospitalUtilization.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-5 py-8 text-center text-sm text-surface-500"
                        >
                          No hospital data yet.
                        </td>
                      </tr>
                    ) : (
                      data.hospitalUtilization.map((h, i) => {
                        const pct = Math.round((h.appointments / maxHospAppt) * 100);
                        const displayRate = h.effectiveCommissionRate ?? h.commissionRate;
                        return (
                          <tr key={h.id} className="hover:bg-surface-100/60 transition-colors">
                            <td className="px-4 py-3 text-sm">
                              <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-md bg-surface-100 border border-surface-200 text-surface-600 flex items-center justify-center text-xs font-medium tabular-nums shrink-0">
                                  {i + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-medium text-surface-900 truncate">{h.name}</p>
                                  <div className="h-1 bg-surface-100 rounded-full overflow-hidden mt-1 w-28">
                                    <div
                                      className="h-full rounded-full bg-primary-600"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-sm text-surface-600">{h.city}</td>
                            <td className="px-4 py-3 text-sm text-right tabular-nums text-surface-700">
                              {h.doctors}
                            </td>
                            <td className="px-4 py-3 text-sm text-right tabular-nums text-surface-700">
                              <span>{displayRate}%</span>
                              {h.hasActiveOverride && (
                                <span className="block text-xs text-warning-700 font-medium">
                                  Override (base {h.commissionRate}%)
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm text-right font-semibold tabular-nums text-surface-900">
                              {h.appointments}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Doctor Consultation Leaderboard */}
            <Card padding="none" className="overflow-hidden">
              <div className="px-5 py-4 border-b border-surface-200">
                <h2 className="text-base font-semibold text-surface-900">
                  Doctor consultation leaderboard
                </h2>
                <p className="text-xs text-surface-500 mt-0.5">Top 10 by total appointments</p>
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
                      <div className="h-1.5 bg-surface-100 rounded-full overflow-hidden ml-8">
                        <div
                          className="h-full rounded-full bg-primary-600 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {data.doctorLeaderboard.length === 0 && (
                  <div className="px-5 py-8 text-center text-sm text-surface-500">
                    No doctor data yet.
                  </div>
                )}
              </div>
            </Card>
          </div>
        </TabPanel>
      )}
    </div>
  );
}
