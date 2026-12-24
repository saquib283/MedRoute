'use client';

/**
 * Afzal Healthcare — Dedicated International Patient Inquiry Creation Workspace
 * Shared cleanly across Admin (/admin/leads/create) and Coordinator (/manager/leads/create).
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { COUNTRY_CODES, PhoneInput } from '@/components/ui/PhoneInput';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/components/ui/Toast';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { combineInternationalPhone } from '@/lib/validation/hotel-form';
import { COMMON_LANGUAGES, MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_URGENCY_LEVELS,
  PREFERRED_TRAVEL_WINDOWS,
  computeLeadScoreAndTemperature,
} from '@/lib/validation/leads-crm-schemas';
import {
  LeadTemperatureBadge,
  type CoordinatorOption,
  type DuplicateMatchItem,
  type LeadRecord,
  type ReferralPartnerOption,
} from './crm-helpers';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  ExternalLink,
  Phone,
  Plus,
  Save,
  Stethoscope,
  User,
} from 'lucide-react';

export interface LeadCreateWorkspaceProps {
  role: 'ADMIN' | 'MANAGER';
}

const DEFAULT_COUNTRY_CODE =
  COUNTRY_CODES.find((entry) => entry.code === '+998')?.code ??
  COUNTRY_CODES[0]?.code ??
  '+91';

const INITIAL_LEAD_STATE = {
  fullName: '',
  nationality: '',
  countryOfResidence: '',
  preferredLanguage: 'English',
  phoneCountryCode: DEFAULT_COUNTRY_CODE,
  phoneNumber: '',
  whatsappCountryCode: DEFAULT_COUNTRY_CODE,
  whatsappNumber: '',
  email: '',
  medicalCondition: '',
  specialtyInterest: '',
  urgencyLevel: 'ROUTINE',
  source: 'PHONE_CALL',
  preferredTravelWindow: '',
  estimatedBudgetUsd: '',
  referralPartnerId: '',
  assignedManagerId: '',
  hasDiagnosticReports: false,
  passportReady: false,
};

const INITIAL_SNAPSHOT = JSON.stringify(INITIAL_LEAD_STATE);

const KNOWN_CRM_LANGUAGES = new Set([
  'English',
  'Uzbek',
  'Russian',
  'Arabic',
  'French',
  'Hindi',
  'Urdu',
  'Bengali',
  'Swahili',
  'Somali',
  'Amharic',
  'Portuguese',
  'Spanish',
]);

export function LeadCreateWorkspace({ role }: LeadCreateWorkspaceProps) {
  const router = useRouter();
  const t = useTranslations('clinical.crm');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const conditionId = useId();

  const basePath = role === 'ADMIN' ? '/admin/leads' : '/manager/leads';
  const homeHref = role === 'ADMIN' ? '/admin/dashboard' : '/manager/dashboard';

  const [form, setForm] = useState(INITIAL_LEAD_STATE);
  const [partners, setPartners] = useState<ReferralPartnerOption[]>([]);
  const [coordinators, setCoordinators] = useState<CoordinatorOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdDuplicateState, setCreatedDuplicateState] = useState<{
    lead: LeadRecord;
    duplicates: DuplicateMatchItem[];
  } | null>(null);

  const getStatusLabel = useCallback(
    (s: string) =>
      (LEAD_STATUSES as readonly string[]).includes(s)
        ? t(`statuses.${s}`)
        : localizeEnumLabel(s, tEnums, 'status'),
    [t, tEnums]
  );

  const getSourceLabel = useCallback(
    (s: string) =>
      (LEAD_SOURCES as readonly string[]).includes(s)
        ? t(`sources.${s}`)
        : localizeEnumLabel(s, tEnums, 'label'),
    [t, tEnums]
  );

  const getLanguageLabel = useCallback(
    (lang: string) => (KNOWN_CRM_LANGUAGES.has(lang) ? t(`languages.${lang}`) : lang),
    [t]
  );

  const formatMatchedBy = useCallback(
    (matchedBy: ('EMAIL' | 'PHONE')[]) =>
      matchedBy
        .map((m) =>
          m === 'EMAIL' ? t('dossier.emailLabel') : m === 'PHONE' ? t('dossier.phoneLabel') : m
        )
        .join(' & '),
    [t]
  );

  useEffect(() => {
    let active = true;

    const loadReferenceData = async () => {
      try {
        const partnerRes = await fetch('/api/v1/referral-partners');
        if (partnerRes.ok) {
          const partnerJson = await partnerRes.json();
          if (active && partnerJson.success) {
            setPartners(partnerJson.data?.partners || []);
          }
        }
        if (role === 'ADMIN') {
          const mgrRes = await fetch('/api/v1/admin/users?role=MANAGER&limit=100');
          if (mgrRes.ok) {
            const mgrJson = await mgrRes.json();
            if (active && mgrJson.success) {
              setCoordinators(
                (mgrJson.data?.users || []).map(
                  (u: { id: string; fullName: string; email: string }) => ({
                    id: u.id,
                    fullName: u.fullName,
                    email: u.email,
                  })
                )
              );
            }
          }
        }
      } catch {
        // Non-fatal reference data failure
      }
    };

    void loadReferenceData();
    return () => {
      active = false;
    };
  }, [role]);

  const currentSnapshot = useMemo(() => JSON.stringify(form), [form]);
  const isDirty =
    !submitting &&
    !submittedSuccessfully &&
    !createdDuplicateState &&
    currentSnapshot !== INITIAL_SNAPSHOT;

  useUnsavedChangesGuard(isDirty, t('pipeline.createPage.unsavedWarning'));

  const combinedPhone = useMemo(
    () => combineInternationalPhone(form.phoneCountryCode, form.phoneNumber),
    [form.phoneCountryCode, form.phoneNumber]
  );
  const combinedWhatsapp = useMemo(
    () => combineInternationalPhone(form.whatsappCountryCode, form.whatsappNumber),
    [form.whatsappCountryCode, form.whatsappNumber]
  );

  const liveScorePreview = useMemo(() => {
    const budget = form.estimatedBudgetUsd.trim() ? Number(form.estimatedBudgetUsd) : null;
    return computeLeadScoreAndTemperature({
      urgencyLevel: form.urgencyLevel,
      hasDiagnosticReports: form.hasDiagnosticReports,
      medicalCondition: form.medicalCondition,
      specialtyInterest: form.specialtyInterest || null,
      passportReady: form.passportReady,
      preferredTravelWindow: form.preferredTravelWindow || null,
      estimatedBudgetUsd: budget !== null && Number.isFinite(budget) ? budget : null,
      source: form.source,
      email: form.email.trim() || null,
      phone: combinedPhone,
      whatsappNumber: combinedWhatsapp,
    });
  }, [form, combinedPhone, combinedWhatsapp]);

  const languageOptions: SelectOption[] = useMemo(
    () =>
      COMMON_LANGUAGES.map((lang) => ({
        value: lang,
        label: getLanguageLabel(lang),
      })),
    [getLanguageLabel]
  );

  const sourceOptions: SelectOption[] = useMemo(
    () =>
      LEAD_SOURCES.map((src) => ({
        value: src,
        label: getSourceLabel(src),
      })),
    [getSourceLabel]
  );

  const urgencyOptions: SelectOption[] = useMemo(
    () =>
      LEAD_URGENCY_LEVELS.map((u) => ({
        value: u,
        label: t(`urgencies.${u}`),
      })),
    [t]
  );

  const specialtyOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.createModal.selectSpecialtyPlaceholder') },
      ...MVT_SPECIALTY_OPTIONS.map((opt) => ({
        value: opt.value,
        label: t(`specialties.${opt.value}`),
      })),
    ],
    [t]
  );

  const travelWindowOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.createModal.notSpecified') },
      ...PREFERRED_TRAVEL_WINDOWS.map((w) => ({
        value: w,
        label: t(`travelWindows.${w}`),
      })),
    ],
    [t]
  );

  const partnerOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.createModal.directNoPartner') },
      ...partners
        .filter((p) => p.isActive !== false)
        .map((p) => ({
          value: p.id,
          label: `${p.name} (${p.code})`,
          description: p.country,
        })),
    ],
    [partners, t]
  );

  const coordinatorOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.createModal.autoRouteOption') },
      ...coordinators.map((c) => ({
        value: c.id,
        label: c.fullName,
        description: c.email,
      })),
    ],
    [coordinators, t]
  );

  const checklistItems = [
    {
      id: 'identity',
      label: t('pipeline.createPage.checkIdentity'),
      done: Boolean(form.fullName.trim().length >= 2 && form.nationality.trim().length >= 2),
      required: true,
    },
    {
      id: 'contact',
      label: t('pipeline.createPage.checkContact'),
      done: Boolean(form.email.trim() || combinedPhone || combinedWhatsapp),
      required: true,
    },
    {
      id: 'condition',
      label: t('pipeline.createPage.checkCondition'),
      done: Boolean(form.medicalCondition.trim().length >= 3),
      required: true,
    },
    {
      id: 'routing',
      label: t('pipeline.createPage.checkRouting'),
      done: Boolean(form.specialtyInterest && form.source),
      required: false,
    },
  ];

  const handleResetForAnother = () => {
    setCreatedDuplicateState(null);
    setSubmittedSuccessfully(false);
    setFormError(null);
    setForm(INITIAL_LEAD_STATE);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createdDuplicateState) return;
    setFormError(null);

    if (!form.email.trim() && !combinedPhone && !combinedWhatsapp) {
      const msg = t('pipeline.contactRequiredError');
      setFormError(msg);
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: form.fullName.trim(),
        nationality: form.nationality.trim(),
        countryOfResidence: form.countryOfResidence.trim() || null,
        preferredLanguage: form.preferredLanguage || null,
        phone: combinedPhone,
        whatsappNumber: combinedWhatsapp,
        email: form.email.trim() || null,
        medicalCondition: form.medicalCondition.trim(),
        specialtyInterest: form.specialtyInterest || null,
        urgencyLevel: form.urgencyLevel,
        source: form.source,
        preferredTravelWindow: form.preferredTravelWindow || null,
        estimatedBudgetUsd: form.estimatedBudgetUsd.trim()
          ? Number(form.estimatedBudgetUsd)
          : null,
        referralPartnerId: form.referralPartnerId || null,
        hasDiagnosticReports: form.hasDiagnosticReports,
        passportReady: form.passportReady,
      };
      if (role === 'ADMIN' && form.assignedManagerId) {
        payload.assignedManagerId = form.assignedManagerId;
      }

      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        const msg = translateApiError(json?.error ?? json, tErrors, t('pipeline.createFailedFallback'));
        setFormError(msg);
        toast.error(msg);
        return;
      }

      const createdLead = json.data?.lead as LeadRecord;
      const duplicates = (json.data?.potentialDuplicates || []) as DuplicateMatchItem[];

      toast.success(
        t('pipeline.createSuccessToast', {
          ref: createdLead.referenceNo,
          score: createdLead.leadScore,
        })
      );

      setSubmittedSuccessfully(true);

      if (duplicates.length > 0) {
        setCreatedDuplicateState({ lead: createdLead, duplicates });
        return;
      }

      router.push(`${basePath}/${createdLead.id}`);
    } catch (err) {
      const msg = translateApiError(err, tErrors, t('pipeline.createNetError'));
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pipeline.createPage.title')}
        subtitle={t('pipeline.createPage.subtitle')}
        breadcrumbs={[
          {
            label:
              role === 'ADMIN'
                ? t('pipeline.createPage.adminCrumb')
                : t('pipeline.createPage.managerCrumb'),
            href: homeHref,
          },
          { label: t('pipeline.createPage.directoryCrumb'), href: basePath },
          { label: t('pipeline.createPage.title') },
        ]}
        actions={
          <Link
            href={basePath}
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('pipeline.createPage.backBtn')}</span>
          </Link>
        }
      />

      {createdDuplicateState ? (
        <Card className="border-warning-300 bg-warning-50/40 space-y-5">
          <div className="flex items-start gap-3 pb-4 border-b border-warning-200">
            <div className="p-2 rounded-md bg-warning-100 text-warning-700 shrink-0" aria-hidden="true">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-warning-900">
                {t('pipeline.createPage.dupSectionTitle', {
                  ref: createdDuplicateState.lead.referenceNo,
                })}
              </h2>
              <p className="text-[13px] text-warning-800 leading-relaxed">
                {t('pipeline.createPage.dupSectionDesc')}
              </p>
            </div>
          </div>

          <ul className="space-y-2.5">
            {createdDuplicateState.duplicates.map((dup) => (
              <li
                key={`${dup.kind}-${dup.id}`}
                className="p-3.5 rounded-md bg-white border border-warning-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={dup.kind === 'PATIENT' ? 'danger' : 'warning'} size="sm">
                      {dup.kind === 'LEAD'
                        ? t('pipeline.createModal.dupKindLead')
                        : t('pipeline.createModal.dupKindPatient')}
                    </Badge>
                    {dup.referenceNo && (
                      <span className="font-mono text-xs text-surface-500">{dup.referenceNo}</span>
                    )}
                    <span className="text-sm font-semibold text-surface-900 truncate">
                      {dup.fullName}
                    </span>
                    <Badge variant="default" size="sm">
                      {dup.kind === 'LEAD'
                        ? getStatusLabel(dup.status)
                        : localizeEnumLabel(dup.status, tEnums, 'status')}
                    </Badge>
                  </div>
                  <p className="text-xs text-surface-600">
                    {[dup.maskedEmail, dup.maskedPhone].filter(Boolean).join(' · ') || '—'} ·{' '}
                    {t('dossier.matchedByLabel', { fields: formatMatchedBy(dup.matchedBy) })}
                  </p>
                </div>

                {dup.kind === 'LEAD' && (
                  <Link
                    href={`${basePath}/${dup.id}`}
                    className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-xs font-medium transition-colors shrink-0"
                  >
                    <span>{t('dossier.openLead')}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-warning-200">
            <Button type="button" variant="secondary" onClick={handleResetForAnother}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t('pipeline.createPage.logAnotherBtn')}</span>
            </Button>
            <Link
              href={`${basePath}/${createdDuplicateState.lead.id}`}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors"
            >
              <span>{t('pipeline.createModal.openDossierBtn')}</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Main Form Column */}
          <div className="lg:col-span-8 space-y-6">
            {/* 1. Patient Identity & Preferred Language */}
            <FormSectionCard
              icon={<User className="w-4 h-4" />}
              title={t('pipeline.createPage.identitySection')}
              description={t('pipeline.createPage.identityDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label={t('pipeline.createModal.fullNameLabel')}
                  required
                  value={form.fullName}
                  onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
                  placeholder={t('pipeline.createModal.fullNamePlaceholder')}
                />
                <Input
                  label={t('pipeline.createModal.nationalityLabel')}
                  required
                  value={form.nationality}
                  onChange={(e) => setForm((prev) => ({ ...prev, nationality: e.target.value }))}
                  placeholder={t('pipeline.createModal.nationalityPlaceholder')}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label={t('pipeline.createModal.residenceLabel')}
                  value={form.countryOfResidence}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, countryOfResidence: e.target.value }))
                  }
                  placeholder={t('pipeline.createModal.residencePlaceholder')}
                />
                <Select
                  label={t('pipeline.createModal.languageLabel')}
                  value={form.preferredLanguage}
                  onChange={(val) => setForm((prev) => ({ ...prev, preferredLanguage: val }))}
                  options={languageOptions}
                  searchable
                />
              </div>
            </FormSectionCard>

            {/* 2. Direct Communication Channels */}
            <FormSectionCard
              icon={<Phone className="w-4 h-4" />}
              title={t('pipeline.createPage.channelsSection')}
              description={t('pipeline.createPage.channelsDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <PhoneInput
                  label={t('pipeline.createModal.phoneLabel')}
                  countryCode={form.phoneCountryCode}
                  onCountryCodeChange={(code) =>
                    setForm((prev) => ({ ...prev, phoneCountryCode: code }))
                  }
                  phoneNumber={form.phoneNumber}
                  onPhoneNumberChange={(num) =>
                    setForm((prev) => ({ ...prev, phoneNumber: num }))
                  }
                  placeholder={t('pipeline.createPage.phonePlaceholder')}
                />
                <PhoneInput
                  label={t('pipeline.createModal.whatsappLabel')}
                  countryCode={form.whatsappCountryCode}
                  onCountryCodeChange={(code) =>
                    setForm((prev) => ({ ...prev, whatsappCountryCode: code }))
                  }
                  phoneNumber={form.whatsappNumber}
                  onPhoneNumberChange={(num) =>
                    setForm((prev) => ({ ...prev, whatsappNumber: num }))
                  }
                  placeholder={t('pipeline.createPage.phonePlaceholder')}
                />
              </div>

              <Input
                label={t('pipeline.createModal.emailLabel')}
                type="email"
                value={form.email}
                onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                placeholder={t('pipeline.createModal.emailPlaceholder')}
              />
            </FormSectionCard>

            {/* 3. Clinical Need, Specialty & Readiness */}
            <FormSectionCard
              icon={<Stethoscope className="w-4 h-4" />}
              title={t('pipeline.createPage.clinicalSection')}
              description={t('pipeline.createPage.clinicalDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label={t('pipeline.createModal.specialtyLabel')}
                  value={form.specialtyInterest}
                  onChange={(val) => setForm((prev) => ({ ...prev, specialtyInterest: val }))}
                  options={specialtyOptions}
                />
                <Select
                  label={t('pipeline.createModal.urgencyLabel')}
                  value={form.urgencyLevel}
                  onChange={(val) => setForm((prev) => ({ ...prev, urgencyLevel: val }))}
                  options={urgencyOptions}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={conditionId}
                  className="block text-xs font-semibold text-surface-600"
                >
                  {t('pipeline.createModal.conditionLabel')}{' '}
                  <span className="text-danger-600">*</span>
                </label>
                <textarea
                  id={conditionId}
                  required
                  rows={4}
                  value={form.medicalCondition}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, medicalCondition: e.target.value }))
                  }
                  placeholder={t('pipeline.createModal.conditionPlaceholder')}
                  className="w-full px-3 py-2.5 rounded-md border border-surface-400 hover:border-surface-600 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.hasDiagnosticReports}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        hasDiagnosticReports: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded accent-primary-600"
                  />
                  <span>{t('pipeline.createModal.reportsAvail')}</span>
                </label>
                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.passportReady}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, passportReady: e.target.checked }))
                    }
                    className="w-4 h-4 rounded accent-primary-600"
                  />
                  <span>{t('pipeline.createModal.passportReady')}</span>
                </label>
              </div>
            </FormSectionCard>

            {/* 4. Source Attribution, Budget & Assignment */}
            <FormSectionCard
              icon={<Briefcase className="w-4 h-4" />}
              title={t('pipeline.createPage.routingSection')}
              description={t('pipeline.createPage.routingDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Select
                  label={t('pipeline.createModal.sourceLabel')}
                  value={form.source}
                  onChange={(val) => setForm((prev) => ({ ...prev, source: val }))}
                  options={sourceOptions}
                />
                <Select
                  label={t('pipeline.createModal.travelWindowLabel')}
                  value={form.preferredTravelWindow}
                  onChange={(val) =>
                    setForm((prev) => ({ ...prev, preferredTravelWindow: val }))
                  }
                  options={travelWindowOptions}
                />
                <Input
                  label={t('pipeline.createModal.budgetLabel')}
                  type="number"
                  min="0"
                  value={form.estimatedBudgetUsd}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, estimatedBudgetUsd: e.target.value }))
                  }
                  placeholder="15000"
                  className="tabular-nums"
                />
              </div>

              <div
                className={`grid grid-cols-1 ${
                  role === 'ADMIN' ? 'sm:grid-cols-2' : ''
                } gap-4`}
              >
                <Select
                  label={t('pipeline.createModal.partnerLabel')}
                  value={form.referralPartnerId}
                  onChange={(val) =>
                    setForm((prev) => ({ ...prev, referralPartnerId: val }))
                  }
                  options={partnerOptions}
                  searchable
                />
                {role === 'ADMIN' && (
                  <Select
                    label={t('pipeline.createModal.assignCoordinatorLabel')}
                    value={form.assignedManagerId}
                    onChange={(val) =>
                      setForm((prev) => ({ ...prev, assignedManagerId: val }))
                    }
                    options={coordinatorOptions}
                    searchable
                  />
                )}
              </div>
            </FormSectionCard>
          </div>

          {/* Right Sticky Sidebar */}
          <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-surface-900">
                  {t('pipeline.createPage.summaryTitle')}
                </h2>
                <LeadTemperatureBadge
                  temperature={liveScorePreview.temperature}
                  score={liveScorePreview.score}
                />
              </div>
              <p className="text-xs text-surface-600 leading-relaxed">
                {t('pipeline.createPage.summaryNote')}
              </p>
            </Card>

            <ReadinessChecklistCard
              title={t('pipeline.createPage.checklistTitle')}
              items={checklistItems}
              requiredTag={t('pipeline.createPage.requiredTag')}
              recommendedTag={t('pipeline.createPage.recommendedTag')}
            />

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-md bg-danger-50 border border-danger-200 text-xs font-medium text-danger-800"
              >
                {formError}
              </div>
            )}

            <Card className="space-y-3">
              <Button
                type="submit"
                fullWidth
                size="lg"
                isLoading={submitting}
                disabled={submitting}
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{t('pipeline.createModal.submitBtn')}</span>
              </Button>
              <Link
                href={basePath}
                className="w-full min-h-11 inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
              >
                {t('pipeline.createModal.cancelBtn')}
              </Link>
            </Card>
          </div>
        </form>
      )}
    </div>
  );
}
