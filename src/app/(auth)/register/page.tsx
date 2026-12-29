'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { localeToLanguageName, normalizeLocale } from '@/i18n/config';
import { translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { toast } from '@/components/ui/Toast';
import { COMMON_LANGUAGES } from '@/lib/constants';
import { COUNTRIES } from '@/lib/currency/currencies';
import {
  validatePassportSixMonthValidity,
  validateRegistrationStepOne,
  type RegistrationStepOneField,
} from '@/lib/validation/lifecycle-schemas';
import {
  User,
  Mail,
  Lock,
  Phone,
  Globe,
  FileText,
  Languages,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';

export default function RegisterPage() {
  const router = useRouter();
  const locale = normalizeLocale(useLocale());
  const t = useTranslations('auth.register');
  const tLogin = useTranslations('auth.login');
  const tErrors = useTranslations('errors');
  const [step, setStep] = useState<1 | 2>(1);
  const [showPassword, setShowPassword] = useState(false);
  const [deferPassport, setDeferPassport] = useState(false);
  const [inquiryRef, setInquiryRef] = useState('');
  const [formData, setFormData] = useState(() => ({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    nationality: '',
    passportNo: '',
    passportExpiry: '',
    dob: '',
    primaryLanguage: localeToLanguageName(locale),
    medicalCondition: '',
  }));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref')?.trim() || '';
    const name = params.get('name')?.trim() || '';
    const email = params.get('email')?.trim() || '';
    const phone = params.get('phone')?.trim() || '';
    const nationality = params.get('nationality')?.trim() || '';
    const condition = params.get('condition')?.trim() || '';
    const lang = params.get('lang')?.trim() || '';
    if (ref || name || email || phone || nationality || condition || lang) {
      queueMicrotask(() => {
        if (ref) setInquiryRef(ref);
        setFormData((prev) => ({
          ...prev,
          fullName: prev.fullName || name,
          email: prev.email || email,
          phone: prev.phone || phone,
          nationality: prev.nationality || nationality,
          medicalCondition: prev.medicalCondition || condition,
          primaryLanguage: lang || prev.primaryLanguage,
        }));
      });
    }
  }, []);

  const countryOptions: SelectOption[] = useMemo(() => {
    const base = Object.values(COUNTRIES)
      .filter((c) => c.code !== 'IN')
      .map((c) => ({
        value: c.name,
        label: `${c.flag} ${c.name}`,
      }));
    if (formData.nationality && !base.some((o) => o.value === formData.nationality)) {
      return [{ value: formData.nationality, label: formData.nationality }, ...base];
    }
    return base;
  }, [formData.nationality]);

  const languageOptions: SelectOption[] = useMemo(
    () => COMMON_LANGUAGES.map((lang) => ({ value: lang, label: lang })),
    []
  );
  const [stepOneErrors, setStepOneErrors] = useState<
    Partial<Record<RegistrationStepOneField, string>>
  >({});
  const [stepTwoErrors, setStepTwoErrors] = useState<{
    nationality?: string;
    passportNo?: string;
    passportExpiry?: string;
    dob?: string;
  }>({});
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleAdvanceToStepTwo = () => {
    setError('');
    const result = validateRegistrationStepOne({
      fullName: formData.fullName,
      email: formData.email,
      password: formData.password,
      phone: formData.phone,
    });

    if (!result.ok) {
      setStepOneErrors(result.fieldErrors);
      setError(result.message);
      return;
    }

    setStepOneErrors({});
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      handleAdvanceToStepTwo();
      return;
    }

    setError('');
    const nextStepTwoErrors: typeof stepTwoErrors = {};
    if (formData.nationality.trim().length < 2) {
      nextStepTwoErrors.nationality = t('nationalityError');
    }
    if (!deferPassport) {
      if (formData.passportNo.trim().length < 5) {
        nextStepTwoErrors.passportNo = t('passportError');
      }
      if (formData.passportExpiry.trim()) {
        const expiryCheck = validatePassportSixMonthValidity(formData.passportExpiry);
        if (!expiryCheck.ok) {
          nextStepTwoErrors.passportExpiry = expiryCheck.message;
        }
      }
    }
    if (!formData.dob || Number.isNaN(Date.parse(formData.dob))) {
      nextStepTwoErrors.dob = t('dobError');
    }

    if (Object.keys(nextStepTwoErrors).length > 0) {
      setStepTwoErrors(nextStepTwoErrors);
      setError(
        Object.values(nextStepTwoErrors)[0] || t('validationFallback')
      );
      return;
    }

    setStepTwoErrors({});
    setIsLoading(true);

    try {
      const payload = {
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        password: formData.password,
        phone: formData.phone.trim() || undefined,
        nationality: formData.nationality.trim(),
        passportNo: deferPassport ? undefined : formData.passportNo.trim() || undefined,
        passportExpiry: deferPassport ? undefined : formData.passportExpiry.trim() || undefined,
        dob: formData.dob,
        primaryLanguage: formData.primaryLanguage.trim() || undefined,
        medicalCondition: formData.medicalCondition.trim() || undefined,
        inquiryRef: inquiryRef.trim() || undefined,
      };

      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!data.success) {
        const fieldErrors = data.error?.details
          ? Object.values(data.error.details as Record<string, string[]>)
              .flat()
              .filter(Boolean)
          : [];
        const errMsg =
          fieldErrors[0] ||
          translateApiError(data.error, tErrors, t('failedFallback'));
        setError(errMsg);
        toast.error(errMsg);
        return;
      }

      toast.success(t('successToast'));
      router.push('/patient/dashboard');
    } catch {
      const msg = t('networkError');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">
            {t('title')}
          </h1>
          <span className="text-xs font-medium text-surface-500 tabular-nums">
            {t('stepCounter', { step })}
          </span>
        </div>
        <p className="text-sm font-normal text-surface-500">
          {t('subtitle')}
        </p>
      </div>

      {inquiryRef && (
        <div className="p-3 rounded-md bg-info-50 border border-info-200 text-xs text-info-900">
          {t('linkingInquiry', { ref: inquiryRef })}
        </div>
      )}

      {/* ─── Clean 2-Step Institutional Progress Indicator ──────────────── */}
      <nav aria-label={t('stepsAria')} className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-current={step === 1 ? 'step' : undefined}
          onClick={() => {
            if (step !== 1) {
              setError('');
              setStep(1);
            }
          }}
          className={`min-h-11 px-3 py-2 rounded-md border text-start flex items-center gap-2 transition-colors ${
            step === 1
              ? 'bg-primary-50 border-primary-600 text-primary-900'
              : 'bg-surface-50 border-surface-300 text-surface-800 hover:bg-primary-50/40 hover:border-primary-400 cursor-pointer'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-md text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 ${
              step === 2
                ? 'bg-success-600 text-white'
                : 'bg-primary-600 text-white'
            }`}
          >
            {step === 2 ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : '1'}
          </span>
          <span className="text-xs font-medium truncate">{t('step1Heading')}</span>
        </button>

        <button
          type="button"
          aria-current={step === 2 ? 'step' : undefined}
          onClick={() => {
            if (step === 1) {
              handleAdvanceToStepTwo();
            }
          }}
          className={`min-h-11 px-3 py-2 rounded-md border text-start flex items-center gap-2 transition-colors ${
            step === 2
              ? 'bg-primary-50 border-primary-600 text-primary-900'
              : 'bg-white border-surface-200 text-surface-600 hover:bg-surface-50 cursor-pointer'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-md text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 ${
              step === 2
                ? 'bg-primary-600 text-white'
                : 'bg-surface-100 text-surface-500 border border-surface-200'
            }`}
          >
            2
          </span>
          <span className="text-xs font-medium truncate">{t('step2Heading')}</span>
        </button>
      </nav>

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        {error && (
          <div
            role="alert"
            className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-xs flex items-start gap-2 animate-slide-down"
          >
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {step === 1 ? (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label={t('fullNameLabel')}
                type="text"
                placeholder={t('fullNamePlaceholder')}
                value={formData.fullName}
                onChange={(e) => {
                  setFormData({ ...formData, fullName: e.target.value });
                  if (stepOneErrors.fullName) {
                    setStepOneErrors((prev) => ({ ...prev, fullName: undefined }));
                  }
                }}
                error={stepOneErrors.fullName}
                required
                autoComplete="name"
                icon={<User className="w-4 h-4" />}
              />

              <Input
                label={t('emailLabel')}
                type="email"
                placeholder={t('emailPlaceholder')}
                value={formData.email}
                onChange={(e) => {
                  setFormData({ ...formData, email: e.target.value });
                  if (stepOneErrors.email) {
                    setStepOneErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                error={stepOneErrors.email}
                required
                autoComplete="email"
                icon={<Mail className="w-4 h-4" />}
              />
            </div>

            <Input
              label={t('phoneLabel')}
              type="tel"
              placeholder={t('phonePlaceholder')}
              value={formData.phone}
              onChange={(e) => {
                setFormData({ ...formData, phone: e.target.value });
                if (stepOneErrors.phone) {
                  setStepOneErrors((prev) => ({ ...prev, phone: undefined }));
                }
              }}
              error={stepOneErrors.phone}
              helperText={t('phoneHelper')}
              autoComplete="tel"
              icon={<Phone className="w-4 h-4" />}
            />

            <Input
              label={t('passwordLabel')}
              type={showPassword ? 'text' : 'password'}
              placeholder={t('passwordPlaceholder')}
              value={formData.password}
              onChange={(e) => {
                setFormData({ ...formData, password: e.target.value });
                if (stepOneErrors.password) {
                  setStepOneErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              error={stepOneErrors.password}
              required
              autoComplete="new-password"
              icon={<Lock className="w-4 h-4" />}
              endAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="w-11 h-11 flex items-center justify-center text-surface-500 hover:text-surface-800 transition-colors rounded-md"
                  aria-label={showPassword ? tLogin('hidePassword') : tLogin('showPassword')}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              }
            />

            <Button
              type="button"
              fullWidth
              size="lg"
              onClick={handleAdvanceToStepTwo}
            >
              <span>{t('continueButton')}</span>
              <ArrowRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <div className="space-y-3.5">
            <label className="min-h-11 flex items-start gap-2.5 p-3 rounded-md bg-surface-50 border border-surface-200 cursor-pointer text-xs font-medium text-surface-800">
              <input
                type="checkbox"
                checked={deferPassport}
                onChange={(e) => {
                  const next = e.target.checked;
                  setDeferPassport(next);
                  if (next) {
                    setStepTwoErrors((prev) => ({
                      ...prev,
                      passportNo: undefined,
                      passportExpiry: undefined,
                    }));
                  }
                }}
                className="mt-0.5 w-4 h-4 rounded border-surface-400 bg-white text-primary-600 focus:ring-primary-500 shrink-0"
              />
              <span>
                {t('deferPassportLabel')}
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Select
                label={t('nationalityLabel')}
                options={countryOptions}
                value={formData.nationality}
                onChange={(val) => {
                  setFormData({ ...formData, nationality: val });
                  if (stepTwoErrors.nationality) {
                    setStepTwoErrors((prev) => ({ ...prev, nationality: undefined }));
                  }
                }}
                placeholder={t('nationalityPlaceholder')}
                searchable
                error={stepTwoErrors.nationality}
                required
                icon={<Globe className="w-4 h-4" />}
              />

              <DatePicker
                label={t('dobLabel')}
                value={formData.dob}
                onChange={(val) => {
                  setFormData({ ...formData, dob: val });
                  if (stepTwoErrors.dob) {
                    setStepTwoErrors((prev) => ({ ...prev, dob: undefined }));
                  }
                }}
                error={stepTwoErrors.dob}
                required
              />
            </div>

            {!deferPassport && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  label={t('passportLabel')}
                  type="text"
                  placeholder={t('passportPlaceholder')}
                  value={formData.passportNo}
                  onChange={(e) => {
                    setFormData({ ...formData, passportNo: e.target.value });
                    if (stepTwoErrors.passportNo) {
                      setStepTwoErrors((prev) => ({ ...prev, passportNo: undefined }));
                    }
                  }}
                  error={stepTwoErrors.passportNo}
                  required
                  icon={<FileText className="w-4 h-4" />}
                />

                <DatePicker
                  label={t('passportExpiryLabel')}
                  value={formData.passportExpiry}
                  onChange={(val) => {
                    setFormData({ ...formData, passportExpiry: val });
                    if (stepTwoErrors.passportExpiry) {
                      setStepTwoErrors((prev) => ({ ...prev, passportExpiry: undefined }));
                    }
                  }}
                  error={stepTwoErrors.passportExpiry}
                  helperText={t('passportExpiryHelper')}
                />
              </div>
            )}

            <Select
              label={t('languageLabel')}
              options={languageOptions}
              value={formData.primaryLanguage}
              onChange={(val) => setFormData({ ...formData, primaryLanguage: val })}
              placeholder={t('languagePlaceholder')}
              searchable
              icon={<Languages className="w-4 h-4" />}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="medical-condition"
                className="block text-xs font-semibold text-surface-600"
              >
                {t('conditionLabel')}
              </label>
              <textarea
                id="medical-condition"
                rows={3}
                placeholder={t('conditionPlaceholder')}
                value={formData.medicalCondition}
                onChange={(e) => setFormData({ ...formData, medicalCondition: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-white border border-surface-400 hover:border-surface-500 rounded-md text-sm font-normal text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 transition-colors"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => {
                  setError('');
                  setStep(1);
                }}
                className="sm:w-1/3"
              >
                <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                <span>{t('back')}</span>
              </Button>
              <Button type="submit" isLoading={isLoading} size="lg" className="sm:flex-1">
                {t('createAccountButton')}
              </Button>
            </div>
          </div>
        )}

        <p className="text-xs text-center text-surface-500 pt-1">
          {t('alreadyHaveAccount')}{' '}
          <Link
            href="/login"
            className="inline-flex items-center min-h-11 px-1 font-medium text-primary-600 hover:text-primary-700 transition-colors"
          >
            {t('signInLink')}
          </Link>
        </p>

        <div className="bg-surface-50 border border-surface-200 rounded-md p-3">
          <Link
            href="/inquiry"
            className="min-h-11 flex items-center justify-between gap-2 text-xs font-medium text-surface-700 hover:text-primary-700 transition-colors"
          >
            <span className="leading-relaxed">
              {t('inquiryPrompt')}{' '}
              <span className="text-primary-600 font-semibold">
                {t('inquiryCta')}
              </span>
            </span>
          </Link>
        </div>
      </form>
    </div>
  );
}
