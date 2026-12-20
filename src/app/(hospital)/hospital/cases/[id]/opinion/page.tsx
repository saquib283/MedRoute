'use client';

/**
 * Afzal Healthcare (MediRoute India) — Dedicated Hospital Medical Opinion & Quotation Page
 * Full-page clinical assessment, stay/ICU planning, package pricing, and inclusions/exclusions builder.
 */

import React, { use, useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertCircle,
  ArrowLeft,
  BedDouble,
  DollarSign,
  FileSpreadsheet,
  FileText,
  Plus,
  Send,
  Stethoscope,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';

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
    estimatedCost: number;
    currency: string;
    estimatedStayDays: number;
    status: string;
    doctor?: { fullName: string; specialisation?: { name: string } };
  }[];
}

interface DoctorItem {
  id: string;
  fullName: string;
  isActive?: boolean;
  specialisation?: { name: string };
}

type FieldErrors = Partial<
  Record<'title' | 'description' | 'estimatedStayDays' | 'icuDays' | 'estimatedCost', string>
>;

function parseCommaTags(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function mergeUniqueTags(existing: string[], incoming: string[]): string[] {
  const next = [...existing];
  for (const tag of incoming) {
    if (!next.some((item) => item.toLowerCase() === tag.toLowerCase())) {
      next.push(tag);
    }
  }
  return next;
}

export default function HospitalCaseOpinionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: caseId } = use(params);
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('portals.hospital.cases');
  const tCreate = useTranslations('portals.createPages.hospitalOpinion');
  const tCommon = useTranslations('portals.createPages.common');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const descId = useId();
  const inclusionsInputId = useId();
  const exclusionsInputId = useId();

  const [caseItem, setCaseItem] = useState<CaseItem | null>(null);
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Form Fields
  const [title, setTitle] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedStayDays, setEstimatedStayDays] = useState('5');
  const [icuDays, setIcuDays] = useState('1');
  const [roomCategory, setRoomCategory] = useState('DELUXE_SINGLE');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [inclusions, setInclusions] = useState<string[]>([]);
  const [inclusionInput, setInclusionInput] = useState('');
  const [exclusions, setExclusions] = useState<string[]>([]);
  const [exclusionInput, setExclusionInput] = useState('');

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [confirmQuoteOpen, setConfirmQuoteOpen] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  const loadContext = useCallback(async () => {
    try {
      setLoading(true);
      const [caseRes, docRes] = await Promise.all([
        fetch('/api/v1/hospital/cases'),
        fetch('/api/v1/hospital/doctors'),
      ]);

      const caseJson = await caseRes.json();
      const docJson = await docRes.json();

      let matchedCase: CaseItem | null = null;
      if (caseJson.success && Array.isArray(caseJson.data?.cases)) {
        matchedCase =
          (caseJson.data.cases as CaseItem[]).find((item) => item.id === caseId) ?? null;
      }
      setCaseItem(matchedCase);

      let loadedDoctors: DoctorItem[] = [];
      if (docJson.success && Array.isArray(docJson.data?.doctors)) {
        loadedDoctors = docJson.data.doctors as DoctorItem[];
        setDoctors(loadedDoctors);
      }

      const defaultTitle = matchedCase
        ? t('defaultPackageTitle', { name: matchedCase.patient.user.fullName })
        : '';
      const defaultDoctor =
        (loadedDoctors.find((d) => d.isActive !== false) ?? loadedDoctors[0])?.id || '';

      setTitle(defaultTitle);
      setDoctorId(defaultDoctor);
      setInitialSnapshot(
        JSON.stringify({
          title: defaultTitle,
          doctorId: defaultDoctor,
          description: '',
          estimatedStayDays: '5',
          icuDays: '1',
          roomCategory: 'DELUXE_SINGLE',
          estimatedCost: '',
          currency: 'USD',
          inclusions: [],
          exclusions: [],
          inclusionInput: '',
          exclusionInput: '',
        })
      );
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [caseId, t]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadContext();
    });
  }, [loadContext]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        title,
        doctorId,
        description,
        estimatedStayDays,
        icuDays,
        roomCategory,
        estimatedCost,
        currency,
        inclusions,
        exclusions,
        inclusionInput,
        exclusionInput,
      }),
    [
      title,
      doctorId,
      description,
      estimatedStayDays,
      icuDays,
      roomCategory,
      estimatedCost,
      currency,
      inclusions,
      exclusions,
      inclusionInput,
      exclusionInput,
    ]
  );

  const isDirty =
    !loading &&
    !submittingQuote &&
    !submittedSuccessfully &&
    Boolean(caseItem) &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;

  useUnsavedChangesGuard(isDirty, tCommon('unsavedWarning'));

  const clearError = (field: keyof FieldErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleAddInclusion = () => {
    const parsed = parseCommaTags(inclusionInput);
    if (parsed.length === 0) return;
    setInclusions((prev) => mergeUniqueTags(prev, parsed));
    setInclusionInput('');
  };

  const handleRemoveInclusion = (itemToRemove: string) => {
    setInclusions((prev) => prev.filter((item) => item !== itemToRemove));
  };

  const handleAddExclusion = () => {
    const parsed = parseCommaTags(exclusionInput);
    if (parsed.length === 0) return;
    setExclusions((prev) => mergeUniqueTags(prev, parsed));
    setExclusionInput('');
  };

  const handleRemoveExclusion = (itemToRemove: string) => {
    setExclusions((prev) => prev.filter((item) => item !== itemToRemove));
  };

  const parsedCost = parseFloat(estimatedCost);
  const parsedStayDays = parseInt(estimatedStayDays, 10);
  const parsedIcuDays = parseInt(icuDays, 10);

  const finalInclusions = useMemo(
    () => mergeUniqueTags(inclusions, parseCommaTags(inclusionInput)),
    [inclusions, inclusionInput]
  );
  const finalExclusions = useMemo(
    () => mergeUniqueTags(exclusions, parseCommaTags(exclusionInput)),
    [exclusions, exclusionInput]
  );

  const handleSubmitQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseItem || caseItem.status === 'CLOSED') return;

    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = t('validationRequired');
    if (!description.trim()) nextErrors.description = t('validationRequired');
    if (!Number.isFinite(parsedStayDays) || parsedStayDays < 1) {
      nextErrors.estimatedStayDays = t('validationRequired');
    }
    if (!Number.isFinite(parsedIcuDays) || parsedIcuDays < 0) {
      nextErrors.icuDays = t('validationRequired');
    }
    if (!estimatedCost || !Number.isFinite(parsedCost) || parsedCost <= 0) {
      nextErrors.estimatedCost = t('validationRequired');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast.error(t('validationRequired'));
      return;
    }

    setConfirmQuoteOpen(true);
  };

  const executeSubmitQuote = async () => {
    if (!caseItem) return;
    try {
      setSubmittingQuote(true);
      const res = await fetch('/api/v1/hospital/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: caseItem.id,
          doctorId: doctorId || null,
          title: title.trim(),
          description: description.trim(),
          estimatedStayDays: parsedStayDays,
          icuDays: parsedIcuDays,
          roomCategory,
          estimatedCost: parsedCost,
          currency,
          inclusions: finalInclusions,
          exclusions: finalExclusions,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSubmittedSuccessfully(true);
        toast.success(t('submitSuccess'));
        router.push('/hospital/cases');
      } else {
        toast.error(translateApiError(json.error, tErrors, t('submitFailed')));
      }
    } catch {
      toast.error(t('submitNetworkError'));
    } finally {
      setSubmittingQuote(false);
      setConfirmQuoteOpen(false);
    }
  };

  const numTag = LOCALE_META[normalizeLocale(locale)].intlTag;

  const selectedDoctor = useMemo(
    () => doctors.find((d) => d.id === doctorId) ?? null,
    [doctors, doctorId]
  );

  const doctorOptions = useMemo(
    () =>
      doctors.map((d) => ({
        value: d.id,
        label: `${formatDoctorDisplayName(d.fullName)} (${d.specialisation?.name || t('specialistDefault')})`,
        disabled: d.isActive === false,
      })),
    [doctors, t]
  );

  if (loading) {
    return <PageLoader label={tCreate('loadingCase')} />;
  }

  if (!caseItem) {
    return (
      <div className="space-y-6 animate-fade-in">
        <PageHeader
          title={tCreate('title')}
          subtitle={tCreate('subtitle')}
          breadcrumbs={[
            { label: tCreate('portalCrumb'), href: '/hospital/dashboard' },
            { label: tCreate('casesCrumb'), href: '/hospital/cases' },
            { label: tCreate('title') },
          ]}
          actions={
            <Link
              href="/hospital/cases"
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              <span>{tCommon('backBtn')}</span>
            </Link>
          }
        />
        <Card>
          <EmptyState
            icon={<FileSpreadsheet className="w-6 h-6" aria-hidden="true" />}
            title={tCreate('caseNotFoundTitle')}
            description={tCreate('caseNotFoundDesc')}
            action={
              <Link
                href="/hospital/cases"
                className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-sm font-medium shadow-2xs transition-colors"
              >
                <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                <span>{tCommon('backBtn')}</span>
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const allergiesItems = normalizeProfileList(caseItem.patient.medicalProfile?.allergies);
  const allergiesList = allergiesItems.length
    ? allergiesItems.join(', ')
    : t('noneReported');
  const medsSource = caseItem.patient.medicalProfile?.medications?.length
    ? caseItem.patient.medicalProfile.medications
    : caseItem.patient.medicalProfile?.currentMedications;
  const medsItems = normalizeProfileList(medsSource);
  const medsList = medsItems.length ? medsItems.join(', ') : t('noneReported');
  const isClosedCase = caseItem.status === 'CLOSED';

  const checklistItems = [
    {
      id: 'titleCost',
      label: tCreate('checkTitleCost'),
      done: Boolean(title.trim() && Number.isFinite(parsedCost) && parsedCost > 0),
      required: true,
    },
    {
      id: 'narrative',
      label: tCreate('checkNarrative'),
      done: Boolean(description.trim()),
      required: true,
    },
    {
      id: 'doctor',
      label: tCreate('checkDoctor'),
      done: Boolean(doctorId),
      required: false,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('title')}
        subtitle={tCreate('subtitle')}
        breadcrumbs={[
          { label: tCreate('portalCrumb'), href: '/hospital/dashboard' },
          { label: tCreate('casesCrumb'), href: '/hospital/cases' },
          { label: caseItem.patient.user.fullName },
        ]}
        actions={
          <Link
            href="/hospital/cases"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{tCommon('backBtn')}</span>
          </Link>
        }
      />

      {/* Referred Patient Context Header Card */}
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-surface-200">
          <div className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-surface-500 block">
              {tCreate('caseSummaryHeading')}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-surface-900">
                {caseItem.patient.user.fullName}
              </h2>
              <Badge variant="primary">{caseItem.patient.nationality}</Badge>
              <Badge>
                {t('urgencyBadge', {
                  level: localizeEnumLabel(caseItem.patient.urgencyLevel, tEnums, 'label'),
                })}
              </Badge>
              <StatusBadge status={caseItem.status} size="md" />
            </div>
          </div>
          <div className="text-xs text-surface-500 shrink-0">
            {t('referredDate', {
              date: formatLocalizedDate(caseItem.createdAt, locale, 'short'),
            })}{' '}
            · {t('refLabel')} <span className="font-mono text-surface-700">{caseItem.id}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
            <span className="font-semibold text-surface-500 text-xs uppercase block">
              {t('conditionHeading')}
            </span>
            <p className="text-surface-800 font-medium leading-relaxed">
              {caseItem.patient.medicalCondition || t('notSpecified')}
            </p>
          </div>

          <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
            <span className="font-semibold text-surface-500 text-xs uppercase block">
              {t('allergiesMedsHeading')}
            </span>
            <p className="text-surface-800 font-medium leading-relaxed">
              {t('allergiesMedsSummary', { allergies: allergiesList, meds: medsList })}
            </p>
          </div>

          <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
            <span className="font-semibold text-surface-500 text-xs uppercase block">
              {t('docsHeading')}
            </span>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {caseItem.patient.documents && caseItem.patient.documents.length > 0 ? (
                caseItem.patient.documents.map((d) => (
                  <a
                    key={d.id}
                    href={d.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 min-h-11 text-[13px] font-medium text-primary-700 bg-primary-50 px-2.5 py-1 rounded border border-primary-200 hover:bg-primary-100 transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{d.fileName}</span>
                  </a>
                ))
              ) : (
                <span className="text-surface-500">{t('noDocs')}</span>
              )}
            </div>
          </div>
        </div>

        {caseItem.hospitalQuotes.length > 0 && (
          <div className="p-3.5 bg-surface-50 rounded-lg border border-surface-200 space-y-2.5 text-sm">
            <span className="font-semibold text-surface-700 block">
              {tCreate('previousQuotesHeading', { count: caseItem.hospitalQuotes.length })}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {caseItem.hospitalQuotes.map((q) => (
                <div
                  key={q.id}
                  className="p-3 bg-white rounded-lg border border-surface-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-surface-900 block truncate">
                      {q.title}
                    </span>
                    <span className="text-[13px] text-surface-500 tabular-nums">
                      {q.doctor?.fullName ? `${formatDoctorDisplayName(q.doctor.fullName)} · ` : ''}
                      {t('stayDays', { days: q.estimatedStayDays })}
                    </span>
                  </div>
                  <div className="text-end shrink-0 space-y-1">
                    <span className="font-mono font-semibold text-primary-800 text-sm block tabular-nums">
                      <PriceTag
                        amountInINR={q.estimatedCost}
                        sourceCurrency={q.currency || 'USD'}
                        showCode
                      />
                    </span>
                    <StatusBadge status={q.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <form
        onSubmit={handleSubmitQuote}
        noValidate
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Section 1: Clinical Opinion & Lead Specialist */}
          <FormSectionCard
            icon={<Stethoscope className="w-4 h-4" />}
            title={tCreate('opinionSection')}
            description={tCreate('opinionDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('packageTitleLabel')}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearError('title');
                }}
                error={errors.title}
                required
              />

              <Select
                label={t('specialistLabel')}
                searchable
                value={doctorId}
                onChange={(val) => setDoctorId(val)}
                options={doctorOptions}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={descId}
                className="block text-[13px] font-medium text-surface-700"
              >
                {t('clinicalOpinionLabel')}
                <span className="text-danger-600 ms-0.5">*</span>
              </label>
              <textarea
                id={descId}
                rows={4}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearError('description');
                }}
                placeholder={t('clinicalOpinionPlaceholder')}
                aria-invalid={errors.description ? 'true' : 'false'}
                className={`w-full px-3 py-2.5 bg-white border rounded-md text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none transition-colors ${
                  errors.description
                    ? 'border-danger-500 focus:border-danger-600'
                    : 'border-surface-400 hover:border-surface-600 focus:border-primary-600'
                }`}
                required
              />
              {errors.description && (
                <p role="alert" className="text-[13px] text-danger-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {errors.description}
                </p>
              )}
            </div>
          </FormSectionCard>

          {/* Section 2: Hospital Stay, ICU & Room Planning */}
          <FormSectionCard
            icon={<BedDouble className="w-4 h-4" />}
            title={tCreate('staySection')}
            description={tCreate('stayDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input
                label={t('totalStayLabel')}
                type="number"
                min="1"
                step="1"
                value={estimatedStayDays}
                onChange={(e) => {
                  setEstimatedStayDays(e.target.value);
                  clearError('estimatedStayDays');
                }}
                error={errors.estimatedStayDays}
                className="font-mono tabular-nums"
                required
              />

              <Input
                label={t('icuDaysLabel')}
                type="number"
                min="0"
                step="1"
                value={icuDays}
                onChange={(e) => {
                  setIcuDays(e.target.value);
                  clearError('icuDays');
                }}
                error={errors.icuDays}
                className="font-mono tabular-nums"
                required
              />

              <Select
                label={t('roomCatLabel')}
                value={roomCategory}
                onChange={(val) => setRoomCategory(val)}
                options={[
                  { value: 'DELUXE_SINGLE', label: t('roomCategories.DELUXE_SINGLE') },
                  { value: 'EXECUTIVE_SUITE', label: t('roomCategories.EXECUTIVE_SUITE') },
                  { value: 'TWIN_SHARING', label: t('roomCategories.TWIN_SHARING') },
                ]}
              />
            </div>
          </FormSectionCard>

          {/* Section 3: Estimated Package Quote & Inclusions */}
          <FormSectionCard
            icon={<DollarSign className="w-4 h-4" />}
            title={tCreate('pricingSection')}
            description={tCreate('pricingDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Input
                  label={t('estimatedCostLabel')}
                  type="number"
                  min="1"
                  step="0.01"
                  value={estimatedCost}
                  onChange={(e) => {
                    setEstimatedCost(e.target.value);
                    clearError('estimatedCost');
                  }}
                  placeholder={t('estimatedCostPlaceholder')}
                  error={errors.estimatedCost}
                  className="font-mono font-semibold tabular-nums"
                  required
                />
                {Number.isFinite(parsedCost) && parsedCost > 0 && (
                  <div className="text-xs text-surface-600 flex items-center gap-1.5 flex-wrap">
                    <PriceTag
                      amountInINR={parsedCost}
                      sourceCurrency={currency}
                      size="xs"
                      showCode
                      showOriginalINR
                      className="font-semibold text-surface-800"
                    />
                  </div>
                )}
              </div>

              <Select
                label={t('currencyLabel')}
                value={currency}
                onChange={(val) => setCurrency(val)}
                options={[
                  { value: 'USD', label: 'USD ($)' },
                  { value: 'INR', label: 'INR (₹)' },
                  { value: 'EUR', label: 'EUR (€)' },
                  { value: 'GBP', label: 'GBP (£)' },
                  { value: 'AED', label: 'AED (د.إ)' },
                ]}
              />
            </div>

            {/* Inclusions Chip Builder */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                <div className="flex-1">
                  <Input
                    id={inclusionsInputId}
                    label={t('inclusionsLabel')}
                    value={inclusionInput}
                    onChange={(e) => setInclusionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddInclusion();
                      }
                    }}
                    placeholder={tCreate('inclusionsAddPlaceholder')}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleAddInclusion}
                  className="shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{tCreate('addTagBtn')}</span>
                </Button>
              </div>

              {inclusions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {inclusions.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 min-h-11 ps-3 pe-1 bg-success-50 border border-success-200 text-success-800 rounded-md text-xs font-medium"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveInclusion(item)}
                        aria-label={tCreate('removeTagAria', { item })}
                        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded text-success-700 hover:text-danger-700 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Exclusions Chip Builder */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                <div className="flex-1">
                  <Input
                    id={exclusionsInputId}
                    label={t('exclusionsLabel')}
                    value={exclusionInput}
                    onChange={(e) => setExclusionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddExclusion();
                      }
                    }}
                    placeholder={tCreate('exclusionsAddPlaceholder')}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleAddExclusion}
                  className="shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{tCreate('addTagBtn')}</span>
                </Button>
              </div>

              {exclusions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {exclusions.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 min-h-11 ps-3 pe-1 bg-surface-100 border border-surface-300 text-surface-800 rounded-md text-xs font-medium"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExclusion(item)}
                        aria-label={tCreate('removeTagAria', { item })}
                        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded text-surface-500 hover:text-danger-700 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          {/* Live Quote Summary Preview Card */}
          <Card className="space-y-4">
            <div className="pb-3 border-b border-surface-200 space-y-1">
              <h2 className="text-sm font-semibold text-surface-900">
                {tCreate('summaryTitle')}
              </h2>
              <p className="text-xs text-surface-600 truncate">
                {title.trim() || t('packageTitleLabel')}
              </p>
            </div>

            <div className="p-3.5 bg-surface-50 border border-surface-200 rounded-lg space-y-1">
              <span className="text-xs text-surface-500 block">
                {t('estimatedCostLabel')}
              </span>
              <PriceTag
                amountInINR={Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : null}
                sourceCurrency={currency}
                size="2xl"
                showCode
                showOriginalINR
                className="text-primary-900"
              />
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3 py-1 border-b border-surface-100">
                <dt className="text-surface-500">{t('specialistLabel')}</dt>
                <dd className="text-surface-900 font-medium text-end truncate max-w-48">
                  {selectedDoctor ? formatDoctorDisplayName(selectedDoctor.fullName) : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-surface-100">
                <dt className="text-surface-500">{t('totalStayLabel')}</dt>
                <dd className="text-surface-900 font-semibold font-mono tabular-nums">
                  {t('stayDays', {
                    days: Number.isFinite(parsedStayDays) && parsedStayDays > 0 ? parsedStayDays : 0,
                  })}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-surface-100">
                <dt className="text-surface-500">{t('icuDaysLabel')}</dt>
                <dd className="text-surface-900 font-semibold font-mono tabular-nums">
                  {Number.isFinite(parsedIcuDays) && parsedIcuDays >= 0 ? parsedIcuDays : 0}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-surface-100">
                <dt className="text-surface-500">{t('roomCatLabel')}</dt>
                <dd className="text-surface-900 font-medium text-end">
                  {t(`roomCategories.${roomCategory}`)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Badge variant={finalInclusions.length > 0 ? 'success' : 'default'}>
                {t('inclusionsLabel').replace(/\s*\(.*\)$/, '')}: {finalInclusions.length}
              </Badge>
              <Badge variant={finalExclusions.length > 0 ? 'warning' : 'default'}>
                {t('exclusionsLabel').replace(/\s*\(.*\)$/, '')}: {finalExclusions.length}
              </Badge>
            </div>
          </Card>

          <ReadinessChecklistCard
            title={tCommon('checklistTitle')}
            items={checklistItems}
            requiredTag={tCommon('requiredTag')}
            recommendedTag={tCommon('recommendedTag')}
          />

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={submittingQuote}
              disabled={submittingQuote || isClosedCase}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{t('submitQuoteBtn')}</span>
            </Button>

            <Link
              href="/hospital/cases"
              className="w-full min-h-11 inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {tCommon('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmQuoteOpen}
        title={t('confirmTitle')}
        message={t('confirmMessage')}
        details={[
          {
            label: t('detailCaseRef'),
            value: `${caseItem.patient.user.fullName} · ${caseItem.id}`,
          },
          {
            label: t('detailCost'),
            value: `${currency} ${Number(estimatedCost || 0).toLocaleString(numTag, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`,
          },
          {
            label: t('detailProcedure'),
            value: t('detailStaySummary', {
              title: title.trim(),
              stayDays: estimatedStayDays,
              icuDays,
            }),
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmBtn')}
        variant="warning"
        loading={submittingQuote}
        onConfirm={() => void executeSubmitQuote()}
        onCancel={() => setConfirmQuoteOpen(false)}
      />
    </div>
  );
}
