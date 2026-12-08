'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital International Patient Services (IPS) Command Center
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  FileSpreadsheet,
  Plane,
  Receipt,
  CheckCircle2,
  Clock,
  ArrowRight,
  Percent,
} from 'lucide-react';

interface HospitalDashboardData {
  hospital: {
    id: string;
    name: string;
    city: string;
    accreditation: string | null;
    commissionRate: number | null;
  };
  stats: {
    totalQuotes: number;
    acceptedQuotes: number;
    pendingQuotes: number;
    activeInpatients: number;
    visaLettersIssued: number;
    grossHospitalBilled: number;
    commissionDueToMedroute: number;
    commissionRate: number | null;
  };
  recentQuotes: {
    id: string;
    title: string;
    estimatedCost: number;
    currency: string;
    status: string;
    createdAt: string;
    case?: { patient?: { nationality: string; user?: { fullName: string } } };
    doctor?: { fullName: string };
  }[];
  recentReferrals: {
    id: string;
    status: string;
    createdAt: string;
    patient?: { nationality: string; user?: { fullName: string } };
    hospitalQuotes: { id: string; status: string }[];
  }[];
}

export default function HospitalDashboardPage() {
  const t = useTranslations('portals.hospital.dashboard');
  const tErrors = useTranslations('errors');
  const [data, setData] = useState<HospitalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/hospital/dashboard');
      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data);
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadError')));
      }
    } catch {
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => fetchDashboard());
  }, [fetchDashboard]);

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-surface-500 font-medium">{t('loading')}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <EmptyState
          title={t('noAccountTitle')}
          description={t('noAccountDesc')}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={data.hospital.name}
        subtitle={t('subtitle', {
          city: data.hospital.city,
          accreditation: data.hospital.accreditation || t('defaultAccreditation'),
        })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/hospital/cases"
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>{t('referralsBtn', { count: data.stats.pendingQuotes })}</span>
            </Link>
            <Link
              href="/hospital/visa"
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-md bg-white hover:bg-surface-50 text-surface-700 border border-surface-300 text-xs font-medium transition-colors"
            >
              <Plane className="w-4 h-4" aria-hidden="true" />
              <span>{t('issueVisaBtn')}</span>
            </Link>
          </div>
        }
      />

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('quotesSubmitted')}
          value={data.stats.totalQuotes}
          subtitle={t('quotesSub', {
            accepted: data.stats.acceptedQuotes,
            pending: data.stats.pendingQuotes,
          })}
          variant="default"
          icon={<FileSpreadsheet className="w-5 h-5" />}
        />
        <StatCard
          title={t('visaLettersIssued')}
          value={data.stats.visaLettersIssued}
          subtitle={t('visaLettersSub')}
          variant="primary"
          icon={<Plane className="w-5 h-5" />}
        />
        <StatCard
          title={t('grossBilling')}
          value={
            <PriceTag
              size="2xl"
              amountInINR={data.stats.grossHospitalBilled}
              sourceCurrency="USD"
            />
          }
          subtitle={t('grossBillingSub')}
          variant="success"
          icon={<Receipt className="w-5 h-5" />}
        />
        <StatCard
          title={t('facilitationFee')}
          value={
            <PriceTag
              size="2xl"
              amountInINR={data.stats.commissionDueToMedroute}
              sourceCurrency="USD"
            />
          }
          subtitle={
            data.stats.commissionRate != null
              ? t('contractedRateSub', { rate: data.stats.commissionRate })
              : t('agreementRateSub')
          }
          variant="warning"
          icon={<Percent className="w-5 h-5" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Quotes Pipeline */}
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-surface-200">
            <div>
              <h2 className="text-base font-semibold text-surface-900">{t('opinionsTitle')}</h2>
              <p className="text-xs text-surface-500">{t('opinionsSubtitle')}</p>
            </div>
            <Link
              href="/hospital/cases"
              className="inline-flex items-center gap-1 min-h-11 px-3 rounded-md text-xs font-medium text-surface-700 hover:bg-surface-100 transition-colors"
            >
              <span>{t('viewAll')}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
            </Link>
          </div>

          {data.recentQuotes.length === 0 ? (
            <EmptyState
              title={t('noQuotesTitle')}
              description={t('noQuotesDesc')}
              className="py-8"
            />
          ) : (
            <div className="divide-y divide-surface-200">
              {data.recentQuotes.map((q) => (
                <div key={q.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <span className="font-semibold text-surface-900 block truncate">{q.title}</span>
                    <p className="text-surface-500 text-xs">
                      {t('patientLabel', { name: q.case?.patient?.user?.fullName || t('patientFallback') })}
                      {q.case?.patient?.nationality ? ` (${q.case.patient.nationality})` : ''}
                      {q.doctor?.fullName ? ` · ${formatDoctorDisplayName(q.doctor.fullName)}` : ''}
                    </p>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <span className="font-mono font-semibold text-surface-900 text-sm block tabular-nums">
                      <PriceTag amountInINR={q.estimatedCost} sourceCurrency={q.currency || 'USD'} showCode />
                    </span>
                    <StatusBadge status={q.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Right Col: Quick Referral Inflow */}
        <Card className="lg:col-span-1 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-surface-200">
            <h2 className="text-base font-semibold text-surface-900">{t('referralsTitle')}</h2>
            <Link
              href="/hospital/cases"
              className="inline-flex items-center min-h-11 px-3 rounded-md text-xs font-medium text-surface-700 hover:bg-surface-100 transition-colors"
            >
              {t('allBtn')}
            </Link>
          </div>

          {data.recentReferrals.length === 0 ? (
            <p className="text-xs text-surface-500 py-6 text-center">{t('noReferrals')}</p>
          ) : (
            <div className="space-y-3">
              {data.recentReferrals.map((r) => {
                const hasQuote = r.hospitalQuotes.length > 0;
                return (
                  <div key={r.id} className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-surface-900 truncate">
                        {r.patient?.user?.fullName || t('patientFallback')}
                      </span>
                      {r.patient?.nationality && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-primary-50 text-primary-700 border border-primary-200 shrink-0">
                          {r.patient.nationality}
                        </span>
                      )}
                    </div>
                    <p className="text-surface-500 font-mono text-xs truncate">
                      {t('refLabel', { id: r.id })}
                    </p>
                    <div className="pt-1 flex items-center justify-between">
                      {hasQuote ? (
                        <span className="text-success-700 font-semibold text-xs flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> {t('quoteProvided')}
                        </span>
                      ) : (
                        <span className="text-warning-700 font-semibold text-xs flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {t('opinionPending')}
                        </span>
                      )}
                      <Link href="/hospital/cases" className="min-h-9 inline-flex items-center text-primary-700 font-semibold text-xs hover:underline">
                        {t('reviewLink')}
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
