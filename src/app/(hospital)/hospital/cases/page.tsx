'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Referral Inbox & Medical Opinion / Quotation Builder
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  FileSpreadsheet,
  PlusCircle,
  FileText,
  CheckCircle2,
  Search,
  ChevronDown,
} from 'lucide-react';

function formatProfileItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const name = obj.name || obj.title || obj.condition || '';
    const extra = [obj.dosage, obj.frequency, obj.date, obj.notes]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(' • ');
    if (name && extra) return `${String(name)} (${extra})`;
    if (name) return String(name);
    return JSON.stringify(item);
  }
  return String(item ?? '');
}

function normalizeProfileList(items: unknown[] | undefined | null): string[] {
  if (!Array.isArray(items)) return [];
  return items.map(formatProfileItem).filter((v) => v.trim().length > 0);
}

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
      allergies?: unknown[];
      medications?: unknown[];
      currentMedications?: unknown[];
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
    description?: string | null;
    estimatedCost: number;
    currency: string;
    estimatedStayDays: number;
    icuDays?: number;
    status: string;
    doctor?: { fullName: string; specialisation?: { name: string } };
  }[];
}

export default function HospitalCasesPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('portals.hospital.cases');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [quoteFilter, setQuoteFilter] = useState<'ALL' | 'NEEDS_QUOTE' | 'QUOTED'>('ALL');
  const [expandedCaseIds, setExpandedCaseIds] = useState<Record<string, boolean>>({});
  const [confirmUpdateCase, setConfirmUpdateCase] = useState<CaseItem | null>(null);

  const toggleCaseDetails = (id: string) => {
    setExpandedCaseIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const fetchCases = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const caseRes = await fetch('/api/v1/hospital/cases');
      const caseJson = await caseRes.json().catch(() => ({}));

      if (caseRes.ok && caseJson.success && Array.isArray(caseJson.data?.cases)) {
        setCases(caseJson.data.cases);
      } else {
        const msg = translateApiError(caseJson.error, tErrors, t('loadError'));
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

      {!loading && !errorMessage && cases.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Tabs
            variant="pills"
            activeTab={quoteFilter}
            onChange={(val) => setQuoteFilter(val as 'ALL' | 'NEEDS_QUOTE' | 'QUOTED')}
            tabs={(['ALL', 'NEEDS_QUOTE', 'QUOTED'] as const).map((tabId) => ({
              id: tabId,
              label: t(`filters.${tabId}`),
            }))}
          />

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
      ) : errorMessage ? (
        <Card className="p-5 border-danger-200 bg-danger-50/50">
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchCases()}>
              {t('retry')}
            </Button>
          </div>
        </Card>
      ) : filteredCases.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="w-6 h-6" />}
          title={cases.length === 0 ? t('emptyNoCasesTitle') : t('emptyNoMatchTitle')}
          description={cases.length === 0 ? t('emptyNoCasesDesc') : t('emptyNoMatchDesc')}
        />
      ) : (
        <div className="space-y-4">
          {filteredCases.map((c) => {
            const hasQuote = c.hospitalQuotes.length > 0;
            const latestQuote = c.hospitalQuotes[0];
            const isExpanded = Boolean(expandedCaseIds[c.id]);
            const docCount = c.patient.documents?.length ?? 0;
            const allergiesItems = normalizeProfileList(c.patient.medicalProfile?.allergies);
            const allergiesList = allergiesItems.length
              ? allergiesItems.join(', ')
              : t('noneReported');
            const medsSource = c.patient.medicalProfile?.medications?.length
              ? c.patient.medicalProfile.medications
              : c.patient.medicalProfile?.currentMedications;
            const medsItems = normalizeProfileList(medsSource);
            const medsList = medsItems.length ? medsItems.join(', ') : t('noneReported');
            const isClosedCase = c.status === 'CLOSED';

            return (
              <Card key={c.id} className="space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-base text-surface-900">
                        {c.patient.user.fullName}
                      </span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-primary-50 text-primary-700 border border-primary-200">
                        {c.patient.nationality}
                      </span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-surface-100 text-surface-700 border border-surface-200">
                        {t('urgencyBadge', {
                          level: localizeEnumLabel(c.patient.urgencyLevel, tEnums, 'label'),
                        })}
                      </span>
                      <StatusBadge status={c.status} />
                    </div>

                    <p className="text-sm text-surface-800 font-medium line-clamp-1">
                      <span className="text-surface-500 font-normal">{t('conditionHeading')}: </span>
                      {c.patient.medicalCondition || t('notSpecified')}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-surface-500 tabular-nums">
                      <span>
                        {t('referredDate', {
                          date: formatLocalizedDate(c.createdAt, locale, 'short'),
                        })}
                      </span>
                      <span>·</span>
                      <span>
                        {t('refLabel')} <span className="font-mono">{c.id}</span>
                      </span>
                      <span>·</span>
                      <span>
                        {t('docsHeading')}: {docCount}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasQuote && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-success-50 text-success-700 border border-success-200 text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-success-600" aria-hidden="true" />
                        <span>{t('quoteSubmittedBadge')}</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleCaseDetails(c.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-surface-100 text-xs font-medium text-surface-700 transition-colors"
                    >
                      <span>{isExpanded ? tActions('close') : tActions('view')}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {isClosedCase ? (
                      <Button type="button" variant="secondary" size="sm" disabled>
                        <PlusCircle className="w-4 h-4" aria-hidden="true" />
                        <span>{hasQuote ? t('submitUpdatedQuoteBtn') : t('submitOpinionQuoteBtn')}</span>
                      </Button>
                    ) : hasQuote ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmUpdateCase(c)}
                      >
                        <PlusCircle className="w-4 h-4" aria-hidden="true" />
                        <span>{t('submitUpdatedQuoteBtn')}</span>
                      </Button>
                    ) : (
                      <Link
                        href={`/hospital/cases/${c.id}/opinion`}
                        className="inline-flex items-center justify-center gap-2 font-medium rounded-md transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 px-3 py-1.5 text-[13px] min-h-11 shadow-2xs bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20"
                      >
                        <PlusCircle className="w-4 h-4" aria-hidden="true" />
                        <span>{t('submitOpinionQuoteBtn')}</span>
                      </Link>
                    )}
                  </div>
                </div>

                {/* Compact Latest Quote Summary Bar when collapsed */}
                {!isExpanded && latestQuote && (
                  <div className="px-3.5 py-2.5 bg-surface-50 rounded-md border border-surface-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-surface-900 truncate">
                        {latestQuote.title}
                      </span>
                      <span className="text-surface-500 tabular-nums shrink-0">
                        · {t('stayDays', { days: latestQuote.estimatedStayDays })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-semibold text-primary-800 tabular-nums">
                        <PriceTag
                          amountInINR={latestQuote.estimatedCost}
                          sourceCurrency={latestQuote.currency || 'USD'}
                          size="xs"
                          showCode
                        />
                      </span>
                      <StatusBadge status={latestQuote.status} />
                    </div>
                  </div>
                )}

                {/* Collapsible Clinical Notes, Documents & Submitted Quotations */}
                {isExpanded && (
                  <div className="pt-3.5 border-t border-surface-200 space-y-3.5">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-sm">
                      <div className="p-3 bg-surface-50 rounded-md space-y-1">
                        <span className="font-semibold text-surface-600 text-xs block">
                          {t('conditionHeading')}
                        </span>
                        <p className="text-surface-800 font-medium leading-relaxed">
                          {c.patient.medicalCondition || t('notSpecified')}
                        </p>
                        {c.patient.medicalProfile?.diagnosisSummary && (
                          <p className="text-xs text-surface-600 leading-relaxed pt-1 border-t border-surface-200">
                            {c.patient.medicalProfile.diagnosisSummary}
                          </p>
                        )}
                      </div>

                      <div className="p-3 bg-surface-50 rounded-md space-y-1">
                        <span className="font-semibold text-surface-600 text-xs block">
                          {t('allergiesMedsHeading')}
                        </span>
                        <p className="text-surface-800 text-xs leading-relaxed">
                          {t('allergiesMedsSummary', { allergies: allergiesList, meds: medsList })}
                        </p>
                      </div>

                      <div className="p-3 bg-surface-50 rounded-md space-y-1.5">
                        <span className="font-semibold text-surface-600 text-xs block">
                          {t('docsHeading')}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {c.patient.documents && c.patient.documents.length > 0 ? (
                            c.patient.documents.map((d) => (
                              <a
                                key={d.id}
                                href={d.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 min-h-11 text-xs font-medium text-primary-700 bg-white px-2.5 py-1 rounded-md border border-primary-200 hover:bg-primary-50 transition-colors"
                              >
                                <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate max-w-[180px]">{d.fileName}</span>
                              </a>
                            ))
                          ) : (
                            <span className="text-xs text-surface-500">{t('noDocs')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {c.hospitalQuotes.length > 0 && (
                      <div className="p-3.5 bg-surface-50 rounded-md space-y-2.5 text-sm">
                        <span className="text-xs font-semibold text-surface-700 block">
                          {t('submittedQuotesHeading')}
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {c.hospitalQuotes.map((q) => (
                            <div
                              key={q.id}
                              className="p-3 bg-white rounded-md border border-surface-200 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-semibold text-surface-900 block truncate">
                                    {q.title}
                                  </span>
                                  <span className="text-xs text-surface-500 tabular-nums">
                                    {q.doctor?.fullName
                                      ? `${formatDoctorDisplayName(q.doctor.fullName)} · `
                                      : ''}
                                    {t('stayDays', { days: q.estimatedStayDays })}
                                  </span>
                                </div>
                                <div className="text-end shrink-0 space-y-1">
                                  <span className="font-semibold text-primary-800 text-sm block tabular-nums">
                                    <PriceTag
                                      amountInINR={q.estimatedCost}
                                      sourceCurrency={q.currency || 'USD'}
                                      showCode
                                    />
                                  </span>
                                  <StatusBadge status={q.status} />
                                </div>
                              </div>
                              {q.description && (
                                <p className="text-xs text-surface-600 leading-relaxed pt-1.5 border-t border-surface-100">
                                  {q.description}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmUpdateCase)}
        title={t('confirmTitle')}
        message={t('confirmMessage')}
        details={
          confirmUpdateCase
            ? ([
                {
                  label: t('detailCaseRef'),
                  value: `${confirmUpdateCase.patient.user.fullName} · ${confirmUpdateCase.id}`,
                },
                ...(confirmUpdateCase.hospitalQuotes[0]
                  ? [
                      {
                        label: t('detailProcedure'),
                        value: t('detailStaySummary', {
                          title: confirmUpdateCase.hospitalQuotes[0].title,
                          stayDays: confirmUpdateCase.hospitalQuotes[0].estimatedStayDays,
                          icuDays: confirmUpdateCase.hospitalQuotes[0].icuDays ?? 0,
                        }),
                      },
                    ]
                  : []),
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('submitUpdatedQuoteBtn')}
        variant="primary"
        onCancel={() => setConfirmUpdateCase(null)}
        onConfirm={() => {
          if (!confirmUpdateCase) return;
          const targetId = confirmUpdateCase.id;
          setConfirmUpdateCase(null);
          router.push(`/hospital/cases/${targetId}/opinion`);
        }}
      />
    </div>
  );
}
