'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Referral Inbox & Medical Opinion / Quotation Builder
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
} from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  FileSpreadsheet,
  PlusCircle,
  FileText,
  CheckCircle2,
  Search,
} from 'lucide-react';

interface CaseItem {
  id: string;
  status: string;
  createdAt: string;
  patient: {
    nationality: string;
    bloodGroup: string | null;
    medicalCondition: string | null;
    urgencyLevel: string;
    user: { fullName: string };
    medicalProfile?: {
      diagnosisSummary?: string;
      allergies?: string[];
      medications?: string[];
      currentMedications?: string[];
    } | null;
    documents?: {
      id: string;
      category: string;
      fileName: string;
      fileUrl: string;
      createdAt: string;
    }[];
  };
  hospitalQuotes: {
    id: string;
    title: string;
    estimatedCost: number;
    currency: string;
    estimatedStayDays: number;
    status: string;
    doctor?: { fullName: string; specialisation?: { name: string } };
  }[];
}

export default function HospitalCasesPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hospital.cases');
  const tEnums = useTranslations('enums');

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [quoteFilter, setQuoteFilter] = useState<'ALL' | 'NEEDS_QUOTE' | 'QUOTED'>('ALL');

  const fetchCases = useCallback(async () => {
    try {
      setLoading(true);
      const caseRes = await fetch('/api/v1/hospital/cases');
      const caseJson = await caseRes.json();

      if (caseJson.success && caseJson.data?.cases) {
        setCases(caseJson.data.cases);
      }
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => fetchCases());
  }, [fetchCases]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      const hasQuote = c.hospitalQuotes.length > 0;
      if (quoteFilter === 'NEEDS_QUOTE' && hasQuote) return false;
      if (quoteFilter === 'QUOTED' && !hasQuote) return false;
      if (!q) return true;
      return (
        c.patient.user.fullName.toLowerCase().includes(q) ||
        c.patient.nationality.toLowerCase().includes(q) ||
        (c.patient.medicalCondition || '').toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
      );
    });
  }, [cases, searchQuery, quoteFilter]);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbRoot'), href: '/hospital/dashboard' },
          { label: t('breadcrumbCases') },
        ]}
      />

      {!loading && cases.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-surface-100 p-1 text-[13px] font-medium border border-surface-200 self-start">
            {(['ALL', 'NEEDS_QUOTE', 'QUOTED'] as const).map((tabId) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setQuoteFilter(tabId)}
                className={`min-h-10 px-3 py-1.5 rounded-md transition-colors ${
                  quoteFilter === tabId
                    ? 'bg-white text-surface-900 shadow-xs font-semibold'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                {t(`filters.${tabId}`)}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t('searchAria')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
        </div>
      )}

      {loading ? (
        <PageLoader />
      ) : filteredCases.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileSpreadsheet className="w-6 h-6" />}
            title={cases.length === 0 ? t('emptyNoCasesTitle') : t('emptyNoMatchTitle')}
            description={cases.length === 0 ? t('emptyNoCasesDesc') : t('emptyNoMatchDesc')}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredCases.map((c) => {
            const hasQuote = c.hospitalQuotes.length > 0;
            const allergiesList = c.patient.medicalProfile?.allergies?.length
              ? c.patient.medicalProfile.allergies.join(', ')
              : t('noneReported');
            const medsSource = c.patient.medicalProfile?.medications?.length
              ? c.patient.medicalProfile.medications
              : c.patient.medicalProfile?.currentMedications;
            const medsList = medsSource?.length ? medsSource.join(', ') : t('noneReported');

            return (
              <Card key={c.id} className="space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-surface-200">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-base text-surface-900">{c.patient.user.fullName}</span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary-50 text-primary-700 border border-primary-200">
                        {c.patient.nationality}
                      </span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-surface-100 text-surface-700">
                        {t('urgencyBadge', { level: localizeEnumLabel(c.patient.urgencyLevel, tEnums, 'label') })}
                      </span>
                    </div>
                    <p className="text-xs text-surface-500">
                      {t('referredDate', { date: formatLocalizedDate(c.createdAt, locale, 'short') })} · {t('refLabel')}{' '}
                      <span className="font-mono">{c.id}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasQuote && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success-50 text-success-700 border border-success-200 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4 text-success-600" aria-hidden="true" /> {t('quoteSubmittedBadge')}
                      </span>
                    )}
                    <Link
                      href={`/hospital/cases/${c.id}/opinion`}
                      className={`inline-flex items-center justify-center gap-2 font-medium rounded-md transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 px-3 py-1.5 text-[13px] min-h-11 shadow-2xs ${
                        hasQuote
                          ? 'bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600'
                          : 'bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20'
                      }`}
                    >
                      <PlusCircle className="w-4 h-4" aria-hidden="true" />{' '}
                      {hasQuote ? t('submitUpdatedQuoteBtn') : t('submitOpinionQuoteBtn')}
                    </Link>
                  </div>
                </div>

                {/* Patient Clinical Presentation */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">{t('conditionHeading')}</span>
                    <p className="text-surface-800 font-medium leading-relaxed">{c.patient.medicalCondition || t('notSpecified')}</p>
                  </div>

                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">{t('allergiesMedsHeading')}</span>
                    <p className="text-surface-800 font-medium leading-relaxed">
                      {t('allergiesMedsSummary', { allergies: allergiesList, meds: medsList })}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">{t('docsHeading')}</span>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {c.patient.documents && c.patient.documents.length > 0 ? (
                        c.patient.documents.map((d) => (
                          <a
                            key={d.id}
                            href={d.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 min-h-11 text-[13px] font-medium text-primary-700 bg-primary-50 px-2.5 py-1 rounded border border-primary-200 hover:bg-primary-100 transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" /> {d.fileName}
                          </a>
                        ))
                      ) : (
                        <span className="text-surface-500">{t('noDocs')}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Submitted Quotes by this hospital for this case */}
                {c.hospitalQuotes.length > 0 && (
                  <div className="p-3.5 bg-surface-50 rounded-lg border border-surface-200 space-y-2 text-sm">
                    <span className="font-semibold text-surface-700 block">{t('submittedQuotesHeading')}</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {c.hospitalQuotes.map((q) => (
                        <div key={q.id} className="p-3 bg-white rounded-lg border border-surface-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-surface-900 block truncate">{q.title}</span>
                            <span className="text-[13px] text-surface-500 tabular-nums">
                              {q.doctor?.fullName ? `${formatDoctorDisplayName(q.doctor.fullName)} · ` : ''}
                              {t('stayDays', { days: q.estimatedStayDays })}
                            </span>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <span className="font-mono font-semibold text-primary-800 text-sm block tabular-nums">
                              <PriceTag amountInINR={q.estimatedCost} sourceCurrency={q.currency || 'USD'} showCode />
                            </span>
                            <StatusBadge status={q.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
