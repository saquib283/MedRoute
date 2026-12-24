'use client';

/**
 * Afzal Healthcare — Dedicated International Patient Onboarding Workspace
 * Multi-section patient onboarding with strong password generator, international phone input,
 * encrypted passport notice, DOB picker, clinical triage urgency, coordinator assignment, and readiness checklist.
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  FileHeart,
  Globe,
  KeyRound,
  Mail,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PhoneInput, COUNTRY_CODES } from '@/components/ui/PhoneInput';
import { DatePicker } from '@/components/ui/DatePicker';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { combineInternationalPhone } from '@/lib/validation/hotel-form';

interface ManagerOption {
  id: string;
  fullName: string;
  email?: string;
}

const URGENCY_OPTIONS = ['ROUTINE', 'SEMI_URGENT', 'URGENT'] as const;
const URGENCY_BADGE: Record<string, 'default' | 'warning' | 'danger'> = {
  ROUTINE: 'default',
  SEMI_URGENT: 'warning',
  URGENT: 'danger',
};

type PatientFieldErrorKey =
  | 'fullName'
  | 'email'
  | 'password'
  | 'nationality'
  | 'passportNo'
  | 'dob';

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*';
  const all = upper + lower + digits + special;

  const pickChar = (pool: string): string => {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return pool[buf[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };

  const chars = [pickChar(upper), pickChar(lower), pickChar(digits), pickChar(special)];
  while (chars.length < length) {
    chars.push(pickChar(all));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j =
      typeof window !== 'undefined' && window.crypto?.getRandomValues
        ? (() => {
            const buf = new Uint32Array(1);
            window.crypto.getRandomValues(buf);
            return buf[0] % (i + 1);
          })()
        : Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

export default function AdminCreatePatientPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('admin.patients');
  const tCreate = useTranslations('admin.createPages');
  const tLayout = useTranslations('admin.layout');
  const tAuth = useTranslations('auth.login');
  const tReg = useTranslations('auth.register');
  const tConvert = useTranslations('clinical.crm.convertModal');
  const tErrors = useTranslations('errors');

  const conditionId = useId();
  const defaultDialCode = COUNTRY_CODES[0]?.code || '+91';

  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [loadingManagers, setLoadingManagers] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phoneCountryCode, setPhoneCountryCode] = useState(defaultDialCode);
  const [phoneNumber, setPhoneNumber] = useState('');

  const [nationality, setNationality] = useState('');
  const [passportNo, setPassportNo] = useState('');
  const [dob, setDob] = useState('');

  const [urgencyLevel, setUrgencyLevel] = useState<string>('ROUTINE');
  const [assignedManagerId, setAssignedManagerId] = useState('');
  const [medicalCondition, setMedicalCondition] = useState('');

  const [errors, setErrors] = useState<Partial<Record<PatientFieldErrorKey, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/admin/users?role=MANAGER&limit=100')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && Array.isArray(json.data?.users)) {
          setManagers(
            (json.data.users as Array<{ id: string; fullName: string; email?: string }>).map(
              (u) => ({
                id: u.id,
                fullName: u.fullName,
                email: u.email,
              })
            )
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingManagers(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const hasChanges = useMemo(
    () =>
      Boolean(
        fullName.trim() ||
          email.trim() ||
          password ||
          phoneCountryCode !== defaultDialCode ||
          phoneNumber.trim() ||
          nationality.trim() ||
          passportNo.trim() ||
          dob ||
          urgencyLevel !== 'ROUTINE' ||
          assignedManagerId ||
          medicalCondition.trim()
      ),
    [
      fullName,
      email,
      password,
      phoneCountryCode,
      defaultDialCode,
      phoneNumber,
      nationality,
      passportNo,
      dob,
      urgencyLevel,
      assignedManagerId,
      medicalCondition,
    ]
  );

  const isDirty = !submitting && !submittedSuccessfully && hasChanges;
  useUnsavedChangesGuard(isDirty, tCreate('common.unsavedWarning'));

  const clearFieldError = (field: PatientFieldErrorKey) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const getUrgencyLabel = (lvl: string) =>
    t.has(`urgencyLabels.${lvl}`) ? t(`urgencyLabels.${lvl}`) : lvl;

  const handleGeneratePassword = () => {
    const nextPassword = generateStrongPassword(14);
    setPassword(nextPassword);
    setShowPassword(true);
    clearFieldError('password');
  };

  const executeReset = () => {
    setFullName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setPhoneCountryCode(defaultDialCode);
    setPhoneNumber('');
    setNationality('');
    setPassportNo('');
    setDob('');
    setUrgencyLevel('ROUTINE');
    setAssignedManagerId('');
    setMedicalCondition('');
    setErrors({});
    setConfirmResetOpen(false);
  };

  const handleReset = () => {
    if (isDirty) {
      setConfirmResetOpen(true);
      return;
    }
    executeReset();
  };

  const combinedPhone = useMemo(
    () => combineInternationalPhone(phoneCountryCode, phoneNumber),
    [phoneCountryCode, phoneNumber]
  );

  const selectedManager = useMemo(
    () => managers.find((m) => m.id === assignedManagerId) ?? null,
    [managers, assignedManagerId]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: Partial<Record<PatientFieldErrorKey, string>> = {};
    if (fullName.trim().length < 2) {
      nextErrors.fullName = tErrors('MISSING_REQUIRED_FIELD');
    }
    if (!email.trim()) {
      nextErrors.email = tConvert('emailRequiredError');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = tErrors('VALIDATION_ERROR');
    }
    if (password.length < 8) {
      nextErrors.password = t('placeholderPassword');
    }
    if (nationality.trim().length < 2) {
      nextErrors.nationality = tReg('nationalityError');
    }
    if (passportNo.trim().length < 5) {
      nextErrors.passportNo = tReg('passportError');
    }
    if (!dob || Number.isNaN(Date.parse(dob))) {
      nextErrors.dob = tReg('dobError');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast.error(tErrors('VALIDATION_ERROR'));
      return;
    }

    setConfirmCreateOpen(true);
  };

  const executeOnboardPatient = async () => {
    setSubmitting(true);
    try {
      const payload = {
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        phone: combinedPhone || undefined,
        nationality: nationality.trim(),
        passportNo: passportNo.trim(),
        dob,
        urgencyLevel,
        assignedManagerId: assignedManagerId || undefined,
        medicalCondition: medicalCondition.trim() || undefined,
      };

      const res = await fetch('/api/v1/admin/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(translateApiError(data.error ?? data, tErrors, t('onboardFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      toast.success(t('onboardSuccess'));
      router.push('/admin/patients');
    } catch {
      toast.error(t('onboardFailed'));
    } finally {
      setSubmitting(false);
      setConfirmCreateOpen(false);
    }
  };

  const checklistItems = [
    {
      id: 'account',
      label: tCreate('patients.checkAccount'),
      done: Boolean(fullName.trim().length >= 2 && email.trim() && password.length >= 8),
      required: true,
    },
    {
      id: 'passport',
      label: tCreate('patients.checkPassport'),
      done: Boolean(nationality.trim().length >= 2 && passportNo.trim().length >= 5 && dob),
      required: true,
    },
    {
      id: 'clinical',
      label: tCreate('patients.checkClinical'),
      done: Boolean(urgencyLevel && medicalCondition.trim()),
      required: false,
    },
    {
      id: 'manager',
      label: tCreate('patients.checkManager'),
      done: Boolean(assignedManagerId),
      required: false,
    },
  ];

  const maskedPassportDisplay =
    passportNo.trim().length >= 5
      ? `${'•'.repeat(Math.max(4, passportNo.trim().length - 4))}${passportNo.trim().slice(-4)}`
      : passportNo.trim()
        ? '••••'
        : '—';

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('patients.title')}
        subtitle={tCreate('patients.subtitle')}
        breadcrumbs={[
          { label: tCreate('common.adminCrumb'), href: '/admin/dashboard' },
          { label: tCreate('patients.directoryCrumb'), href: '/admin/patients' },
          { label: tLayout('breadcrumbs.createPatient') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isDirty && (
              <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{tCreate('common.resetBtn')}</span>
              </Button>
            )}
            <Link
              href="/admin/patients"
              className="bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs min-h-[44px] px-4 py-2 rounded-md text-sm font-medium transition-colors inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              <span>{tCreate('common.backToList')}</span>
            </Link>
          </div>
        }
      />

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Patient Account & Direct Contact */}
          <FormSectionCard
            icon={<User className="w-4 h-4" />}
            title={tCreate('patients.accountSection')}
            description={tCreate('patients.accountDesc')}
            headerActions={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleGeneratePassword}
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{tCreate('patients.generatePassBtn')}</span>
              </Button>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelFullName').replace(/\s*\*$/, '')}
                icon={<User className="w-4 h-4" />}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  clearFieldError('fullName');
                }}
                error={errors.fullName}
                required
              />

              <Input
                label={t('labelEmailReq').replace(/\s*\*$/, '')}
                type="email"
                icon={<Mail className="w-4 h-4" />}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                error={errors.email}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Input
                label={t('labelPasswordReq').replace(/\s*\*$/, '')}
                type={showPassword ? 'text' : 'password'}
                minLength={8}
                icon={<KeyRound className="w-4 h-4" />}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError('password');
                }}
                placeholder={t('placeholderPassword')}
                error={errors.password}
                endAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? tAuth('hidePassword') : tAuth('showPassword')}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-surface-500 hover:text-surface-800 rounded-md transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                }
                required
              />

              <PhoneInput
                label={t('labelPhone')}
                countryCode={phoneCountryCode}
                onCountryCodeChange={setPhoneCountryCode}
                phoneNumber={phoneNumber}
                onPhoneNumberChange={setPhoneNumber}
                placeholder={tCreate('patients.phonePlaceholder')}
              />
            </div>
          </FormSectionCard>

          {/* 2. Passport & Demographic Identity */}
          <FormSectionCard
            icon={<Globe className="w-4 h-4" />}
            title={tCreate('patients.passportSection')}
            description={tCreate('patients.passportDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
              <Input
                label={t('labelNationalityReq').replace(/\s*\*$/, '')}
                icon={<Globe className="w-4 h-4" />}
                value={nationality}
                onChange={(e) => {
                  setNationality(e.target.value);
                  clearFieldError('nationality');
                }}
                error={errors.nationality}
                required
              />

              <Input
                label={t('labelPassportNoReq').replace(/\s*\*$/, '')}
                minLength={5}
                value={passportNo}
                onChange={(e) => {
                  setPassportNo(e.target.value.toUpperCase());
                  clearFieldError('passportNo');
                }}
                error={errors.passportNo}
                className="font-mono uppercase"
                required
              />

              <DatePicker
                label={t('labelDobReq').replace(/\s*\*$/, '')}
                required
                value={dob}
                onChange={(val) => {
                  setDob(val);
                  clearFieldError('dob');
                }}
                error={errors.dob}
              />
            </div>

            <div className="p-3 bg-info-50 border border-info-200 rounded-md flex items-center gap-2.5 text-xs text-info-900">
              <ShieldCheck className="w-4 h-4 text-info-700 shrink-0" aria-hidden="true" />
              <span>{tCreate('patients.encryptionNotice')}</span>
            </div>
          </FormSectionCard>

          {/* 3. Clinical Triage & Coordinator Assignment */}
          <FormSectionCard
            icon={<FileHeart className="w-4 h-4" />}
            title={tCreate('patients.clinicalSection')}
            description={tCreate('patients.clinicalDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Select
                label={t('labelUrgencySelect')}
                value={urgencyLevel}
                onChange={setUrgencyLevel}
                options={URGENCY_OPTIONS.map((u) => ({
                  value: u,
                  label: getUrgencyLabel(u),
                }))}
                required
              />

              <Select
                label={t('labelAssignedCoordinator')}
                value={assignedManagerId}
                onChange={setAssignedManagerId}
                searchable
                disabled={loadingManagers}
                icon={<UserCheck className="w-4 h-4" />}
                options={[
                  { value: '', label: t('autoAssignCoordinator') },
                  ...managers.map((m) => ({
                    value: m.id,
                    label: m.fullName,
                    description: m.email,
                  })),
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={conditionId}
                className="block text-xs font-semibold text-surface-600"
              >
                {t('labelCondition')}
              </label>
              <textarea
                id={conditionId}
                rows={4}
                value={medicalCondition}
                onChange={(e) => setMedicalCondition(e.target.value)}
                placeholder={t('placeholderCondition')}
                className="w-full px-3 py-2.5 bg-white border border-surface-400 hover:border-surface-600 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
              />
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card padding="md" className="space-y-3">
            <h2 className="text-[15px] font-semibold text-surface-900">
              {tCreate('patients.summaryTitle')}
            </h2>

            <div className="p-4 rounded-md border border-surface-200 bg-surface-50/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-surface-900 text-sm sm:text-base truncate">
                    {fullName.trim() || t('labelName')}
                  </p>
                  <p className="text-xs text-surface-500 truncate mt-0.5">
                    {email.trim() || t('labelEmail')}
                  </p>
                </div>
                <Badge variant={URGENCY_BADGE[urgencyLevel] || 'default'}>
                  {getUrgencyLabel(urgencyLevel)}
                </Badge>
              </div>

              <div className="text-xs text-surface-600 bg-white p-3 rounded-md border border-surface-200 space-y-1.5">
                <p>
                  <span className="font-medium text-surface-700">{t('labelPhone')}:</span>{' '}
                  <span className="tabular-nums">{combinedPhone || '—'}</span>
                </p>
                <p>
                  <span className="font-medium text-surface-700">
                    {t('labelNationality')}:
                  </span>{' '}
                  {nationality.trim() || '—'}
                </p>
                <p>
                  <span className="font-medium text-surface-700">
                    {t('labelPassportNoReq').replace(/\s*\*$/, '')}:
                  </span>{' '}
                  <span className="font-mono">{maskedPassportDisplay}</span>
                </p>
                <p>
                  <span className="font-medium text-surface-700">
                    {t('labelDobReq').replace(/\s*\*$/, '')}:
                  </span>{' '}
                  <span className="tabular-nums">
                    {dob ? formatLocalizedDate(dob, locale, 'short') : '—'}
                  </span>
                </p>
                <p>
                  <span className="font-medium text-surface-700">
                    {t('thCoordinator')}:
                  </span>{' '}
                  {selectedManager?.fullName || t('autoAssignCoordinator')}
                </p>
                {medicalCondition.trim() && (
                  <p className="pt-1 border-t border-surface-100 text-surface-600 line-clamp-3">
                    {medicalCondition.trim()}
                  </p>
                )}
              </div>
            </div>
          </Card>

          <ReadinessChecklistCard
            title={tCreate('common.checklistTitle')}
            items={checklistItems}
            requiredTag={tCreate('common.requiredTag')}
            recommendedTag={tCreate('common.recommendedTag')}
          />

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={submitting}
              disabled={submitting}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{t('submitOnboardBtn')}</span>
            </Button>

            <Link
              href="/admin/patients"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs text-sm font-medium transition-colors"
            >
              {tCreate('common.cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmCreateOpen}
        title={t('submitOnboardBtn')}
        message={t('onboardSubtitle')}
        details={[
          { label: t('labelName'), value: fullName.trim() },
          { label: t('labelEmail'), value: email.trim() },
          { label: t('labelNationality'), value: nationality.trim() },
          {
            label: t('thCoordinator'),
            value: selectedManager?.fullName || t('autoAssignCoordinator'),
          },
        ]}
        confirmLabel={t('submitOnboardBtn')}
        variant="primary"
        loading={submitting}
        onConfirm={() => void executeOnboardPatient()}
        onCancel={() => setConfirmCreateOpen(false)}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title={tCreate('common.resetBtn')}
        message={tCreate('common.unsavedWarning')}
        confirmLabel={tCreate('common.resetBtn')}
        variant="warning"
        onConfirm={executeReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
