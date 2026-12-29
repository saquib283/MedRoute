'use client';

/**
 * Afzal Healthcare — Public 60-Second Medical Opinion & Cost Estimate Portal
 * Low-friction international patient intake without requiring passport or portal registration upfront.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { localeToLanguageName, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import {
  COMMON_LANGUAGES,
  MVT_SPECIALTY_OPTIONS,
  URGENCY_LEVEL_LABELS,
} from '@/lib/constants';
import {
  LEAD_URGENCY_LEVELS,
  PREFERRED_TRAVEL_WINDOWS,
  publicInquirySchema,
  type LeadTemperatureValue,
  type LeadUrgencyLevelValue,
} from '@/lib/validation/leads-crm-schemas';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  DollarSign,
  Globe,
  Languages,
  Mail,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';

function formatSlaLabel(
  slaMinutes: number,
  tInquiry: (key: string, values?: Record<string, string | number>) => string
): string {
  if (slaMinutes === 15) return tInquiry('slaMinutes', { count: 15 });
  if (slaMinutes === 60) return tInquiry('slaMinutes', { count: 60 });
  if (slaMinutes >= 60 && slaMinutes % 60 === 0) {
    return tInquiry('slaHours', { count: slaMinutes / 60 });
  }
  return tInquiry('slaMinutes', { count: slaMinutes });
}

interface InquiryReceipt {
  referenceNo: string;
  slaMinutes: number;
  temperature: LeadTemperatureValue;
}

interface InquiryFormState {
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  email: string;
  nationality: string;
  preferredLanguage: string;
  specialtyInterest: string;
  urgencyLevel: LeadUrgencyLevelValue;
  preferredTravelWindow: string;
  estimatedBudgetUsd: string;
  hasDiagnosticReports: boolean;
  passportReady: boolean;
  medicalCondition: string;
  websiteUrl: string;
}

const INITIAL_FORM_STATE: InquiryFormState = {
  fullName: '',
  countryCode: '+971',
  phoneNumber: '',
  email: '',
  nationality: '',
  preferredLanguage: 'English',
  specialtyInterest: '',
  urgencyLevel: 'ROUTINE',
  preferredTravelWindow: '',
  estimatedBudgetUsd: '',
  hasDiagnosticReports: false,
  passportReady: false,
  medicalCondition: '',
  websiteUrl: '',
};

export default function PublicInquiryPage() {
  const locale = normalizeLocale(useLocale());
  const t = useTranslations('auth.inquiry');
  const tLogin = useTranslations('auth.login');
  const tStates = useTranslations('common.states');
  const tDossier = useTranslations('clinical.crm.dossier');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [formData, setFormData] = useState<InquiryFormState>(() => ({
    ...INITIAL_FORM_STATE,
    preferredLanguage: localeToLanguageName(locale),
  }));
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const urgencyRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const languageOptions = useMemo(
    () => COMMON_LANGUAGES.map((lang) => ({ value: lang, label: lang })),
    []
  );
  const specialtyOptions = useMemo(
    () =>
      MVT_SPECIALTY_OPTIONS.map((item) => ({
        value: item.value,
        label: item.label,
      })),
    []
  );
  const travelWindowOptions = useMemo(
    () =>
      PREFERRED_TRAVEL_WINDOWS.map((win) => ({
        value: win,
        label: t(`travelWindows.${win}`),
      })),
    [t]
  );
  const [attribution, setAttribution] = useState({
    referralCode: '',
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<InquiryReceipt | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const referralCode = params.get('ref')?.trim() ?? '';
      const utmSource = params.get('utm_source')?.trim() ?? '';
      const utmMedium = params.get('utm_medium')?.trim() ?? '';
      const utmCampaign = params.get('utm_campaign')?.trim() ?? '';

      if (referralCode || utmSource || utmMedium || utmCampaign) {
        setAttribution({
          referralCode,
          utmSource,
          utmMedium,
          utmCampaign,
        });
      }
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  const clearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFieldErrors({});

    const cleanedPhone = formData.phoneNumber.replace(/[^\d]/g, '');
    const combinedPhone = cleanedPhone.length > 0 ? `${formData.countryCode}${cleanedPhone}` : '';

    const rawPayload = {
      fullName: formData.fullName,
      phone: combinedPhone,
      whatsappNumber: combinedPhone,
      email: formData.email,
      nationality: formData.nationality,
      preferredLanguage: formData.preferredLanguage,
      specialtyInterest: formData.specialtyInterest,
      urgencyLevel: formData.urgencyLevel,
      preferredTravelWindow: formData.preferredTravelWindow,
      estimatedBudgetUsd: formData.estimatedBudgetUsd,
      hasDiagnosticReports: formData.hasDiagnosticReports,
      passportReady: formData.passportReady,
      medicalCondition: formData.medicalCondition,
      referralCode: attribution.referralCode,
      utmSource: attribution.utmSource,
      utmMedium: attribution.utmMedium,
      utmCampaign: attribution.utmCampaign,
      websiteUrl: formData.websiteUrl,
    };

    const parsed = publicInquirySchema.safeParse(rawPayload);
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      const nextErrors: Record<string, string> = {};
      for (const [key, messages] of Object.entries(flattened)) {
        if (messages && messages.length > 0) {
          nextErrors[key] = messages[0];
        }
      }
      setFieldErrors(nextErrors);
      if (
        nextErrors.preferredLanguage ||
        nextErrors.preferredTravelWindow ||
        nextErrors.estimatedBudgetUsd ||
        nextErrors.urgencyLevel
      ) {
        setShowOptionalDetails(true);
      }
      setFormError(parsed.error.issues[0]?.message || t('reviewHighlighted'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/public/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (res.status === 422 && data.error?.details && typeof data.error.details === 'object') {
          const rawDetails = data.error.details as Record<string, unknown>;
          const serverFieldErrors =
            rawDetails.fieldErrors && typeof rawDetails.fieldErrors === 'object'
              ? (rawDetails.fieldErrors as Record<string, unknown>)
              : rawDetails;
          const nextErrors: Record<string, string> = {};
          for (const [key, value] of Object.entries(serverFieldErrors)) {
            if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
              nextErrors[key] = value[0];
            } else if (typeof value === 'string' && value.trim()) {
              nextErrors[key] = value;
            }
          }
          if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
          }
        }
        const errMsg = translateApiError(
          data.error,
          tErrors,
          t('failedFallback')
        );
        setFormError(errMsg);
        toast.error(errMsg);
        return;
      }

      setReceipt({
        referenceNo: data.data.referenceNo,
        slaMinutes: data.data.slaMinutes,
        temperature: data.data.temperature,
      });
      toast.success(t('successToast'));
    } catch {
      const msg = t('networkError');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (receipt) {
    const tempClassMap: Record<LeadTemperatureValue, string> = {
      HOT: 'bg-danger-50 text-danger-700 border-danger-200',
      WARM: 'bg-warning-50 text-warning-800 border-warning-200',
      COLD: 'bg-surface-100 text-surface-700 border-surface-200',
    };
    const tempClass = tempClassMap[receipt.temperature] ?? tempClassMap.WARM;
    const tempLabel = t(`temperatures.${receipt.temperature ?? 'WARM'}`);
    const formattedSla = formatSlaLabel(receipt.slaMinutes, t);

    return (
      <div className="space-y-6 animate-fade-in">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 bg-success-50 border border-success-200 rounded-md flex items-center justify-center text-success-700 shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">
              {t('receiptHeading')}
            </h1>
            <p className="text-sm text-surface-600">
              {t('receiptSubtitle')}
            </p>
          </div>
        </div>

        <div className="border border-surface-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-surface-50 border-b border-surface-200">
            <span className="text-xs font-medium text-surface-600">{t('receiptCardTitle')}</span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-medium ${tempClass}`}
            >
              {tempLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-surface-200">
            <div className="bg-white px-4 py-3">
              <span className="block text-xs font-medium text-surface-500">
                {t('referenceNumberLabel')}
              </span>
              <span className="mt-1 block text-base font-semibold font-mono text-surface-900 tabular-nums select-all">
                {receipt.referenceNo}
              </span>
            </div>

            <div className="bg-white px-4 py-3">
              <span className="block text-xs font-medium text-surface-500">
                {t('responseSlaLabel')}
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 text-base font-semibold text-primary-700 tabular-nums">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                {formattedSla}
              </span>
            </div>
          </div>

          <p className="px-4 py-3 text-[13px] text-surface-600 leading-relaxed bg-white border-t border-surface-200">
            {t('receiptInstruction', { ref: receipt.referenceNo, sla: formattedSla })}
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-surface-900">
              {t('portalBannerTitle')}
            </h2>
            <p className="text-[13px] text-surface-600 leading-relaxed">
              {t('portalBannerDesc')}
            </p>
          </div>
          <Link
            href={(() => {
              const qp = new URLSearchParams({
                ref: receipt.referenceNo,
                name: formData.fullName.trim(),
                email: formData.email.trim(),
              });
              const fullPhone = `${formData.countryCode}${formData.phoneNumber}`.replace(/\s+/g, '');
              if (formData.phoneNumber.trim()) qp.set('phone', fullPhone);
              if (formData.nationality.trim()) qp.set('nationality', formData.nationality.trim());
              if (formData.medicalCondition.trim()) {
                qp.set('condition', formData.medicalCondition.trim());
              }
              if (formData.preferredLanguage.trim()) {
                qp.set('lang', formData.preferredLanguage.trim());
              }
              return `/register?${qp.toString()}`;
            })()}
            className="w-full min-h-[48px] px-6 py-2.5 text-base font-semibold rounded-md inline-flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 shadow-2xs transition-colors active:scale-[0.97]"
          >
            <span>{t('createPortalAccount')}</span>
            <ArrowRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-surface-200">
          <button
            type="button"
            onClick={() => {
              setReceipt(null);
              setFormData({
                ...INITIAL_FORM_STATE,
                preferredLanguage: localeToLanguageName(locale),
              });
              setFieldErrors({});
              setFormError('');
            }}
            className="min-h-[44px] inline-flex items-center text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors"
          >
            {t('submitAnother')}
          </button>

          <Link
            href="/login"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
            <span>{t('backToLogin')}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">
          {t('headingShort')}
        </h1>
        <p className="text-sm text-surface-600">
          {t('subheadingShort')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 relative" noValidate>
        {/* Accessible offscreen honeypot field for silent spam mitigation */}
        <div
          className="absolute -start-[9999px] w-px h-px overflow-hidden"
          aria-hidden="true"
        >
          <label htmlFor="inquiry-website-url">Website</label>
          <input
            id="inquiry-website-url"
            name="websiteUrl"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={formData.websiteUrl}
            onChange={(e) => setFormData((prev) => ({ ...prev, websiteUrl: e.target.value }))}
          />
        </div>

        {formError && (
          <div
            role="alert"
            className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
          >
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <Input
          label={t('fullNameLabel')}
          type="text"
          placeholder={t('fullNamePlaceholder')}
          value={formData.fullName}
          onChange={(e) => {
            setFormData((prev) => ({ ...prev, fullName: e.target.value }));
            clearFieldError('fullName');
          }}
          error={fieldErrors.fullName}
          required
          autoComplete="name"
          icon={<User className="w-4 h-4" />}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <PhoneInput
            label={t('phoneLabel')}
            countryCode={formData.countryCode}
            onCountryCodeChange={(code) => {
              setFormData((prev) => ({ ...prev, countryCode: code }));
              clearFieldError('phone');
            }}
            phoneNumber={formData.phoneNumber}
            onPhoneNumberChange={(num) => {
              setFormData((prev) => ({ ...prev, phoneNumber: num }));
              clearFieldError('phone');
            }}
            placeholder={t('phonePlaceholder')}
            error={fieldErrors.phone}
          />

          <Input
            label={t('emailLabel')}
            type="email"
            placeholder={t('emailPlaceholder')}
            value={formData.email}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, email: e.target.value }));
              clearFieldError('email');
            }}
            error={fieldErrors.email}
            autoComplete="email"
            icon={<Mail className="w-4 h-4" />}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <Input
            label={t('countryLabel')}
            type="text"
            placeholder={t('countryPlaceholder')}
            value={formData.nationality}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, nationality: e.target.value }));
              clearFieldError('nationality');
            }}
            error={fieldErrors.nationality}
            required
            icon={<Globe className="w-4 h-4" />}
          />

          <Select
            label={t('specialtyLabel')}
            options={specialtyOptions}
            value={formData.specialtyInterest}
            onChange={(val) => {
              setFormData((prev) => ({ ...prev, specialtyInterest: val }));
              clearFieldError('specialtyInterest');
            }}
            placeholder={t('specialtyPlaceholder')}
            error={fieldErrors.specialtyInterest}
            icon={<Stethoscope className="w-4 h-4" />}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inquiry-medical-condition"
            className="block text-xs font-semibold text-surface-600"
          >
            {t('notesLabel')}
            <span className="text-danger-600 ms-0.5" aria-hidden="true">*</span>
          </label>
          <textarea
            id="inquiry-medical-condition"
            rows={3}
            placeholder={t('conditionPlaceholder')}
            value={formData.medicalCondition}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, medicalCondition: e.target.value }));
              clearFieldError('medicalCondition');
            }}
            required
            aria-invalid={fieldErrors.medicalCondition ? 'true' : 'false'}
            className={`w-full px-3 py-2 bg-white border rounded-md text-sm text-surface-900 placeholder:text-surface-500 transition-colors ${
              fieldErrors.medicalCondition
                ? 'border-danger-500 focus:border-danger-600'
                : 'border-surface-400 hover:border-surface-600 focus:border-primary-600'
            }`}
          />
          {fieldErrors.medicalCondition && (
            <p className="text-[13px] text-danger-600 flex items-center gap-1" role="alert">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{fieldErrors.medicalCondition}</span>
            </p>
          )}
        </div>

        {/* Hairline progressive disclosure — no nested boxes */}
        <div className="border-t border-surface-200 pt-1">
          <button
            type="button"
            aria-expanded={showOptionalDetails}
            aria-controls={showOptionalDetails ? 'inquiry-optional-details' : undefined}
            onClick={() => setShowOptionalDetails((prev) => !prev)}
            className="w-full min-h-[44px] flex items-center justify-between gap-2 text-start text-[13px] font-medium text-surface-700 hover:text-surface-900 transition-colors"
          >
            <span>{t('optionalDetailsHeading')}</span>
            <span className="inline-flex items-center gap-1.5 shrink-0 text-xs font-normal text-surface-500">
              <span>{tStates('optional')}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-150 ${
                  showOptionalDetails ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </span>
          </button>

          {showOptionalDetails && (
            <div id="inquiry-optional-details" className="pt-3 pb-1 space-y-4 animate-fade-in">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <Select
                  label={t('preferredLanguageLabel')}
                  options={languageOptions}
                  value={formData.preferredLanguage}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, preferredLanguage: val }));
                    clearFieldError('preferredLanguage');
                  }}
                  placeholder={t('languagePlaceholder')}
                  searchable
                  error={fieldErrors.preferredLanguage}
                  icon={<Languages className="w-4 h-4" />}
                />

                <Select
                  label={t('travelWindowLabel')}
                  options={travelWindowOptions}
                  value={formData.preferredTravelWindow}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, preferredTravelWindow: val }));
                    clearFieldError('preferredTravelWindow');
                  }}
                  placeholder={t('travelWindowPlaceholder')}
                  error={fieldErrors.preferredTravelWindow}
                  icon={<Calendar className="w-4 h-4" />}
                />
              </div>

              <Input
                label={`${tDossier('declaredBudgetLabel')} (USD)`}
                type="number"
                min={0}
                step="100"
                placeholder="5000"
                value={formData.estimatedBudgetUsd}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, estimatedBudgetUsd: e.target.value }));
                  clearFieldError('estimatedBudgetUsd');
                }}
                error={fieldErrors.estimatedBudgetUsd}
                icon={<DollarSign className="w-4 h-4" />}
                className="tabular-nums"
              />

              <div className="space-y-1.5">
                <span className="block text-[13px] font-medium text-surface-700">
                  {t('urgencyLabel')}
                </span>
                <div
                  className="grid grid-cols-3 gap-2"
                  role="radiogroup"
                  aria-label={t('urgencyLabel')}
                  onKeyDown={(e) => {
                    const count = LEAD_URGENCY_LEVELS.length;
                    const idx = LEAD_URGENCY_LEVELS.indexOf(formData.urgencyLevel);
                    const isRtl =
                      typeof window !== 'undefined' &&
                      getComputedStyle(e.currentTarget).direction === 'rtl';
                    let nextIdx = -1;
                    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                      nextIdx = isRtl && e.key === 'ArrowRight'
                        ? (idx - 1 + count) % count
                        : (idx + 1) % count;
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                      nextIdx = isRtl && e.key === 'ArrowLeft'
                        ? (idx + 1) % count
                        : (idx - 1 + count) % count;
                    } else if (e.key === 'Home') {
                      nextIdx = 0;
                    } else if (e.key === 'End') {
                      nextIdx = count - 1;
                    }
                    if (nextIdx >= 0) {
                      e.preventDefault();
                      setFormData((prev) => ({ ...prev, urgencyLevel: LEAD_URGENCY_LEVELS[nextIdx] }));
                      urgencyRefs.current[nextIdx]?.focus();
                    }
                  }}
                >
                  {LEAD_URGENCY_LEVELS.map((level, idx) => {
                    const isSelected = formData.urgencyLevel === level;
                    return (
                      <button
                        key={level}
                        ref={(el) => {
                          urgencyRefs.current[idx] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        tabIndex={isSelected ? 0 : -1}
                        onClick={() => setFormData((prev) => ({ ...prev, urgencyLevel: level }))}
                        className={`min-h-[44px] px-2.5 py-2 rounded-md border text-[13px] font-medium transition-colors ${
                          isSelected
                            ? 'bg-primary-600 text-white border-primary-600'
                            : 'bg-white text-surface-700 border-surface-400 hover:bg-surface-50 hover:border-surface-600'
                        }`}
                      >
                        {localizeEnumLabel(level, tEnums, 'label') || URGENCY_LEVEL_LABELS[level]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-0.5 pt-1">
                <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer text-[13px] font-medium text-surface-700">
                  <input
                    type="checkbox"
                    checked={formData.hasDiagnosticReports}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, hasDiagnosticReports: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-surface-400 bg-white text-primary-600 focus:ring-primary-500 focus:ring-offset-0 shrink-0"
                  />
                  <span>{t('hasReportsLabel')}</span>
                </label>

                <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer text-[13px] font-medium text-surface-700">
                  <input
                    type="checkbox"
                    checked={formData.passportReady}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, passportReady: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-surface-400 bg-white text-primary-600 focus:ring-primary-500 focus:ring-offset-0 shrink-0"
                  />
                  <span>{t('passportReadyLabel')}</span>
                </label>
              </div>
            </div>
          )}
        </div>

        <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
          <span>{t('submitButton')}</span>
          <ArrowRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
        </Button>

        <div className="flex items-center justify-center gap-1.5 text-xs text-surface-500">
          <ShieldCheck className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
          <span>{t('confidentialNote')}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-surface-200 text-[13px]">
          <Link
            href="/login"
            className="min-h-[44px] inline-flex items-center gap-1 font-medium text-surface-600 hover:text-surface-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
            <span>{tLogin('signInButton')}</span>
          </Link>
          <Link
            href="/register"
            className="min-h-[44px] inline-flex items-center font-medium text-primary-700 hover:text-primary-800 transition-colors"
          >
            {t('havePassportLink')}
          </Link>
        </div>
      </form>
    </div>
  );
}
