'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
} from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import { localeToLanguageName, type AppLocale } from '@/marketing/i18n/config';
import { readStoredAttribution } from '@/marketing/lib/attribution';
import { buildWhatsAppUrl } from '@/marketing/lib/config';
import {
  COMMON_LANGUAGES,
  DIAL_CODE_OPTIONS,
  LEAD_URGENCY_LEVELS,
  MVT_SPECIALTY_CODES,
  PREFERRED_TRAVEL_WINDOWS,
  type LeadUrgencyLevel,
  type SpecialtyCode,
} from '@/marketing/lib/constants';
import { publicInquirySchema } from '@/marketing/lib/schemas/inquiry';

interface InquiryFormProps {
  mode?: 'compact' | 'full';
  variant?: 'patient' | 'partner';
  defaultSpecialty?: SpecialtyCode;
  contextPrefix?: string;
}

interface ReceiptData {
  referenceNo: string;
  slaMinutes: number;
  temperature: string;
}

interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  placeholder?: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  buttonClassName: string;
  menuClassName?: string;
}

function CustomSelect({
  id,
  ariaLabel,
  value,
  placeholder,
  options,
  onChange,
  buttonClassName,
  menuClassName = 'w-full min-w-[200px]',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selected = options.find((opt) => opt.value === value);
  const displayLabel = selected?.label || placeholder || '';
  const isPlaceholder = !selected && Boolean(placeholder);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((opt) => opt.value === value);
        setActiveIndex(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        const idx = options.findIndex((opt) => opt.value === value);
        setActiveIndex(idx >= 0 ? idx : 0);
        setOpen(true);
      } else {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        const idx = options.findIndex((opt) => opt.value === value);
        setActiveIndex(idx >= 0 ? idx : options.length - 1);
        setOpen(true);
      } else {
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      }
    } else if ((e.key === 'Enter' || e.key === ' ') && open) {
      e.preventDefault();
      const target = options[activeIndex];
      if (target) {
        onChange(target.value);
      }
      setOpen(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
        className={`${buttonClassName} flex items-center justify-between gap-2 text-start cursor-pointer`}
      >
        <span className={`truncate ${isPlaceholder ? 'text-ink-muted' : 'text-ink'}`}>
          {displayLabel}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-ink-muted shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-lapis' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute start-0 z-50 mt-1.5 max-h-60 overflow-y-auto rounded-[3px] border border-rule bg-paper py-1 shadow-sm ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIndex;
            return (
              <li
                key={opt.value === '' ? '__empty__' : opt.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`min-h-[40px] px-3 py-2 text-sm flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-lapis text-paper font-medium'
                    : isHighlighted
                    ? 'bg-lapis-wash text-lapis-deep'
                    : 'text-ink hover:bg-lapis-wash hover:text-lapis-deep'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-paper shrink-0" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';

export function InquiryForm({
  mode = 'full',
  variant = 'patient',
  defaultSpecialty,
  contextPrefix,
}: InquiryFormProps) {
  const isPartner = variant === 'partner';
  const locale = useLocale() as AppLocale;
  const t = useTranslations('inquiryForm');
  const tSpec = useTranslations('specialties.items');

  const [fullName, setFullName] = useState('');
  const [dialCode, setDialCode] = useState(
    locale === 'uz' ? '+998' : locale === 'ru' ? '+7' : '+971'
  );
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [nationality, setNationality] = useState('');
  const [specialtyInterest, setSpecialtyInterest] = useState<string>(
    defaultSpecialty || ''
  );
  const [preferredLanguage, setPreferredLanguage] = useState(
    localeToLanguageName(locale)
  );
  const [preferredTravelWindow, setPreferredTravelWindow] = useState('');
  const [estimatedBudgetUsd, setEstimatedBudgetUsd] = useState('');
  const [urgencyLevel, setUrgencyLevel] = useState<LeadUrgencyLevel>('ROUTINE');
  const [hasDiagnosticReports, setHasDiagnosticReports] = useState(false);
  const [passportReady, setPassportReady] = useState(false);
  const [medicalCondition, setMedicalCondition] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [showOptional, setShowOptional] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !turnstileRef.current) return;

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return;
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
      return () => {
        cancelled = true;
      };
    }

    const scriptId = 'cf-turnstile-script';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', renderWidget);

    return () => {
      cancelled = true;
      script?.removeEventListener('load', renderWidget);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore unmount race
        }
        widgetIdRef.current = undefined;
      }
    };
  }, [receipt]);

  const clearError = (key: string) => {
    if (!fieldErrors[key]) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFieldErrors({});

    if (TURNSTILE_SITE_KEY && !turnstileToken && !websiteUrl.trim()) {
      setFormError(t('turnstileError'));
      return;
    }

    const digits = phoneNumber.replace(/[^\d]/g, '');
    const combinedPhone = digits ? `${dialCode}${digits}` : '';
    const conditionText = contextPrefix
      ? `[${contextPrefix}] ${medicalCondition.trim()}`
      : medicalCondition.trim();

    const attribution = readStoredAttribution();
    const candidate = {
      fullName,
      phone: combinedPhone,
      whatsappNumber: combinedPhone,
      email,
      nationality,
      preferredLanguage: preferredLanguage || localeToLanguageName(locale),
      specialtyInterest,
      urgencyLevel,
      hasDiagnosticReports,
      passportReady,
      preferredTravelWindow,
      estimatedBudgetUsd,
      medicalCondition: conditionText,
      referralCode: attribution.referralCode,
      utmSource: attribution.utmSource,
      utmMedium: attribution.utmMedium,
      utmCampaign: attribution.utmCampaign,
      inquiryType: variant === 'partner' ? ('B2B_PARTNER' as const) : ('PATIENT' as const),
      websiteUrl,
    };

    const parsed = publicInquirySchema.safeParse(candidate);
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      const next: Record<string, string> = {};
      for (const [k, msgs] of Object.entries(flattened)) {
        if (msgs && msgs[0]) next[k] = msgs[0];
      }
      setFieldErrors(next);
      setFormError(parsed.error.issues[0]?.message || t('errorFallback'));
      if (
        next.preferredLanguage ||
        next.preferredTravelWindow ||
        next.estimatedBudgetUsd
      ) {
        setShowOptional(true);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public-portal/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...parsed.data,
          locale,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: ReceiptData;
        error?: { message?: string; details?: Record<string, string[]> };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        if (json?.error?.details && typeof json.error.details === 'object') {
          const next: Record<string, string> = {};
          for (const [k, v] of Object.entries(json.error.details)) {
            if (Array.isArray(v) && v[0]) next[k] = v[0];
          }
          setFieldErrors(next);
        }
        setFormError(json?.error?.message || t('errorFallback'));
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken('');
        }
        return;
      }

      setReceipt(json.data);
    } catch {
      setFormError(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  };

  if (receipt) {
    const slaText =
      receipt.slaMinutes >= 60 && receipt.slaMinutes % 60 === 0
        ? t('slaHours', { count: receipt.slaMinutes / 60 })
        : t('slaMinutes', { count: receipt.slaMinutes });

    const whatsappUrl = buildWhatsAppUrl({
      referenceNo: receipt.referenceNo,
      locale,
    });

    return (
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[3px] bg-success-50 border border-success-200 flex items-center justify-center text-success-700 shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3 className="text-xl font-semibold text-ink tracking-tight">
              {t('receiptTitle')}
            </h3>
            <p className="text-sm text-ink-body">{t('receiptSubtitle')}</p>
          </div>
        </div>

        <div className="border border-rule-strong bg-cotton">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-rule">
            <div className="bg-cotton px-4 py-3.5">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                {t('refLabel')}
              </span>
              <span className="mt-1 block text-lg font-semibold font-mono text-ink tabular-nums select-all">
                {receipt.referenceNo}
              </span>
            </div>
            <div className="bg-cotton px-4 py-3.5">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                {t('slaLabel')}
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 text-lg font-semibold text-lapis tabular-nums">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                {slaText}
              </span>
            </div>
          </div>
          <p className="px-4 py-3 border-t border-rule text-sm text-ink-body leading-relaxed">
            {t('receiptBody', { ref: receipt.referenceNo, sla: slaText })}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-between gap-2 min-h-[50px] px-5 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
            >
              <span>{t('whatsappCta')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <Link
              href="/contact"
              className="flex-1 inline-flex items-center justify-between gap-2 min-h-[50px] px-5 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
            >
              <span>{t('contactDeskCta')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setReceipt(null);
            setMedicalCondition('');
            setFormError('');
            setFieldErrors({});
            setTurnstileToken('');
          }}
          className="min-h-[44px] text-sm font-medium text-ink-body hover:text-lapis underline cursor-pointer"
        >
          {t('submitAnother')}
        </button>
      </div>
    );
  }

  const labelBase =
    'block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-body';
  const inputBase =
    'w-full min-h-[46px] px-3.5 py-2 bg-cotton border rounded-[3px] text-sm text-ink placeholder:text-ink-muted transition-colors focus:outline-none focus:bg-paper focus:border-lapis focus:ring-2 focus:ring-lapis/15';

  const dialOptions: SelectOption[] = DIAL_CODE_OPTIONS.map((opt) => ({
    value: opt.code,
    label: opt.label,
  }));

  const specialtyOptions: SelectOption[] = [
    { value: '', label: t('specialtyPlaceholder') },
    ...MVT_SPECIALTY_CODES.map((code) => ({
      value: code,
      label: tSpec(`${code.toLowerCase()}.name`),
    })),
  ];

  const languageOptions: SelectOption[] = COMMON_LANGUAGES.map((lang) => ({
    value: lang,
    label: lang,
  }));

  const windowOptions: SelectOption[] = [
    { value: '', label: t('travelWindowPlaceholder') },
    ...PREFERRED_TRAVEL_WINDOWS.map((win) => ({
      value: win,
      label: t(`travelWindows.${win}`),
    })),
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5 relative" noValidate>
      {/* Offscreen honeypot */}
      <div className="absolute -start-[9999px] w-px h-px overflow-hidden" aria-hidden="true">
        <label htmlFor="marketing-website-url">Website</label>
        <input
          id="marketing-website-url"
          name="websiteUrl"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={websiteUrl}
          onChange={(e) => setWebsiteUrl(e.target.value)}
        />
      </div>

      {formError && (
        <div
          role="alert"
          className="bg-danger-50 border border-danger-200 text-danger-800 px-3.5 py-2.5 rounded-[3px] text-sm flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="inq-fullname" className={labelBase}>
          {isPartner ? t('partnerFullNameLabel') : t('fullNameLabel')}
          <span className="text-danger-600 ms-0.5">*</span>
        </label>
        <input
          id="inq-fullname"
          type="text"
          required
          autoComplete="name"
          placeholder={
            isPartner ? t('partnerFullNamePlaceholder') : t('fullNamePlaceholder')
          }
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            clearError('fullName');
          }}
          className={`${inputBase} ${fieldErrors.fullName ? 'border-danger-500 focus:border-danger-500 focus:ring-danger-500/15' : 'border-rule-strong hover:border-ink-muted'}`}
        />
        {fieldErrors.fullName && (
          <p className="text-xs text-danger-600" role="alert">{fieldErrors.fullName}</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
        <div className="space-y-1.5">
          <label htmlFor="inq-phone" className={labelBase}>
            {t('phoneLabel')}
          </label>
          <div
            className={`flex rounded-[3px] border bg-cotton transition-colors focus-within:bg-paper focus-within:ring-2 ${
              fieldErrors.phone
                ? 'border-danger-500 focus-within:border-danger-500 focus-within:ring-danger-500/15'
                : 'border-rule-strong hover:border-ink-muted focus-within:border-lapis focus-within:ring-lapis/15'
            }`}
          >
            <div className="shrink-0 border-e border-rule-strong">
              <CustomSelect
                ariaLabel={t('dialCodeLabel')}
                value={dialCode}
                options={dialOptions}
                onChange={(next) => {
                  setDialCode(next);
                  clearError('phone');
                }}
                buttonClassName="min-h-[44px] min-w-[96px] px-2.5 bg-sand-deep rounded-s-[2px] text-xs font-medium tabular-nums focus:outline-none hover:bg-rule/60 transition-colors"
                menuClassName="w-40"
              />
            </div>
            <input
              id="inq-phone"
              type="tel"
              autoComplete="tel-national"
              placeholder={t('phonePlaceholder')}
              value={phoneNumber}
              onChange={(e) => {
                setPhoneNumber(e.target.value);
                clearError('phone');
              }}
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 bg-transparent rounded-e-[2px] text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none"
            />
          </div>
          {fieldErrors.phone && (
            <p className="text-xs text-danger-600" role="alert">{fieldErrors.phone}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="inq-email" className={labelBase}>
            {t('emailLabel')}
          </label>
          <input
            id="inq-email"
            type="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearError('email');
            }}
            className={`${inputBase} ${fieldErrors.email ? 'border-danger-500 focus:border-danger-500 focus:ring-danger-500/15' : 'border-rule-strong hover:border-ink-muted'}`}
          />
          {fieldErrors.email && (
            <p className="text-xs text-danger-600" role="alert">{fieldErrors.email}</p>
          )}
        </div>
      </div>

      <div
        className={`grid grid-cols-1 gap-3 items-start ${
          isPartner ? '' : 'sm:grid-cols-2'
        }`}
      >
        <div className="space-y-1.5">
          <label htmlFor="inq-country" className={labelBase}>
            {isPartner ? t('partnerCountryLabel') : t('countryLabel')}
            <span className="text-danger-600 ms-0.5">*</span>
          </label>
          <input
            id="inq-country"
            type="text"
            required
            autoComplete="country-name"
            placeholder={
              isPartner ? t('partnerCountryPlaceholder') : t('countryPlaceholder')
            }
            value={nationality}
            onChange={(e) => {
              setNationality(e.target.value);
              clearError('nationality');
            }}
            className={`${inputBase} ${fieldErrors.nationality ? 'border-danger-500 focus:border-danger-500 focus:ring-danger-500/15' : 'border-rule-strong hover:border-ink-muted'}`}
          />
          {fieldErrors.nationality && (
            <p className="text-xs text-danger-600" role="alert">{fieldErrors.nationality}</p>
          )}
        </div>

        {!isPartner && (
          <div className="space-y-1.5">
            <label htmlFor="inq-specialty" className={labelBase}>
              {t('specialtyLabel')}
            </label>
            <CustomSelect
              id="inq-specialty"
              ariaLabel={t('specialtyLabel')}
              value={specialtyInterest}
              placeholder={t('specialtyPlaceholder')}
              options={specialtyOptions}
              onChange={(next) => setSpecialtyInterest(next)}
              buttonClassName={`${inputBase} border-rule-strong hover:border-ink-muted`}
              menuClassName="w-full"
            />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="inq-condition" className={labelBase}>
          {isPartner ? t('partnerNotesLabel') : t('notesLabel')}
          <span className="text-danger-600 ms-0.5">*</span>
        </label>
        <textarea
          id="inq-condition"
          rows={mode === 'compact' ? 2 : 3}
          required
          placeholder={
            isPartner ? t('partnerNotesPlaceholder') : t('notesPlaceholder')
          }
          value={medicalCondition}
          onChange={(e) => {
            setMedicalCondition(e.target.value);
            clearError('medicalCondition');
          }}
          className={`w-full px-3.5 py-2.5 bg-cotton border rounded-[3px] text-sm text-ink placeholder:text-ink-muted transition-colors focus:outline-none focus:bg-paper focus:ring-2 ${
            mode === 'compact' ? 'resize-none' : 'resize-y'
          } ${
            fieldErrors.medicalCondition
              ? 'border-danger-500 focus:border-danger-500 focus:ring-danger-500/15'
              : 'border-rule-strong hover:border-ink-muted focus:border-lapis focus:ring-lapis/15'
          }`}
        />
        {fieldErrors.medicalCondition && (
          <p className="text-xs text-danger-600" role="alert">{fieldErrors.medicalCondition}</p>
        )}
      </div>

      {mode === 'full' && (
        <div className="border-t border-rule pt-1">
          <button
            type="button"
            aria-expanded={showOptional}
            onClick={() => setShowOptional((prev) => !prev)}
            className="w-full min-h-[44px] flex items-center justify-between gap-2 text-start text-xs font-semibold uppercase tracking-[0.04em] text-ink-body hover:text-ink transition-colors cursor-pointer"
          >
            <span>{t('optionalHeading')}</span>
            <span className="inline-flex items-center gap-1.5 font-normal normal-case tracking-normal text-ink-muted">
              <span>{t('optionalTag')}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showOptional ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </span>
          </button>

          {showOptional && (
            <div className="pt-3 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div className="space-y-1.5">
                  <label htmlFor="inq-lang" className={labelBase}>
                    {t('languageLabel')}
                  </label>
                  <CustomSelect
                    id="inq-lang"
                    ariaLabel={t('languageLabel')}
                    value={preferredLanguage}
                    options={languageOptions}
                    onChange={(next) => setPreferredLanguage(next)}
                    buttonClassName={`${inputBase} border-rule-strong hover:border-ink-muted`}
                    menuClassName="w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="inq-window" className={labelBase}>
                    {t('travelWindowLabel')}
                  </label>
                  <CustomSelect
                    id="inq-window"
                    ariaLabel={t('travelWindowLabel')}
                    value={preferredTravelWindow}
                    placeholder={t('travelWindowPlaceholder')}
                    options={windowOptions}
                    onChange={(next) => setPreferredTravelWindow(next)}
                    buttonClassName={`${inputBase} border-rule-strong hover:border-ink-muted`}
                    menuClassName="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div className="space-y-1.5">
                  <label htmlFor="inq-budget" className={labelBase}>
                    {t('budgetLabel')}
                  </label>
                  <input
                    id="inq-budget"
                    type="number"
                    min={0}
                    step="100"
                    placeholder={t('budgetPlaceholder')}
                    value={estimatedBudgetUsd}
                    onChange={(e) => setEstimatedBudgetUsd(e.target.value)}
                    className={`${inputBase} border-rule-strong hover:border-ink-muted tabular-nums`}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className={labelBase}>{t('urgencyLabel')}</span>
                  <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label={t('urgencyLabel')}>
                    {LEAD_URGENCY_LEVELS.map((lvl) => {
                      const active = urgencyLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setUrgencyLevel(lvl)}
                          className={`min-h-[46px] px-2 rounded-[3px] border text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-lapis text-paper border-lapis'
                              : 'bg-cotton text-ink border-rule-strong hover:bg-sand'
                          }`}
                        >
                          {t(`urgency.${lvl}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-0.5">
                <label className="min-h-[44px] flex items-center gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasDiagnosticReports}
                    onChange={(e) => setHasDiagnosticReports(e.target.checked)}
                    className="w-4 h-4 rounded-[2px] border-rule-strong"
                  />
                  <span>{t('hasReportsLabel')}</span>
                </label>
                <label className="min-h-[44px] flex items-center gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={passportReady}
                    onChange={(e) => setPassportReady(e.target.checked)}
                    className="w-4 h-4 rounded-[2px] border-rule-strong"
                  />
                  <span>{t('passportReadyLabel')}</span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {TURNSTILE_SITE_KEY && <div ref={turnstileRef} className="min-h-[65px]" />}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[52px] px-5 rounded-[3px] bg-lapis hover:bg-lapis-deep disabled:opacity-60 text-paper text-[15px] font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
      >
        {submitting ? (
          <>
            <span>{t('submitting')}</span>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
          </>
        ) : (
          <>
            <span>{isPartner ? t('partnerSubmitButton') : t('submitButton')}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </>
        )}
      </button>
    </form>
  );
}
