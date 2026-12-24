'use client';

/**
 * Afzal Healthcare — Dedicated Attending Specialist Doctor Registration Workspace
 * Multi-section onboarding with searchable hospital & specialisation selectors,
 * INR->display currency PriceTag preview, weekly schedule shortcuts, and 3-mode portal login provisioning.
 */

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Mail,
  RotateCcw,
  Save,
  Stethoscope,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { DAYS_OF_WEEK } from '@/lib/constants';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';

interface HospitalOption {
  id: string;
  name: string;
  city: string;
  isActive?: boolean;
}

interface SpecOption {
  id: string;
  name: string;
  isActive?: boolean;
}

interface DoctorUserOption {
  id: string;
  email: string;
  fullName?: string;
}

type AccountMode = 'none' | 'link' | 'create';
type DoctorFieldErrorKey =
  | 'fullName'
  | 'hospitalId'
  | 'specialisationId'
  | 'consultationFee'
  | 'userId'
  | 'email'
  | 'password';

const WEEKDAYS_PRESET = ['MON', 'TUE', 'WED', 'THU', 'FRI'] as const;
const SIX_DAYS_PRESET = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

export default function AdminCreateDoctorPage() {
  const router = useRouter();
  const t = useTranslations('admin.doctors');
  const tCreate = useTranslations('admin.createPages');
  const tLayout = useTranslations('admin.layout');
  const tAuth = useTranslations('auth.login');
  const tErrors = useTranslations('errors');

  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [specs, setSpecs] = useState<SpecOption[]>([]);
  const [unlinkedUsers, setUnlinkedUsers] = useState<DoctorUserOption[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [fullName, setFullName] = useState('');
  const [hospitalId, setHospitalId] = useState('');
  const [specialisationId, setSpecialisationId] = useState('');
  const [qualification, setQualification] = useState('');
  const [consultationFee, setConsultationFee] = useState('');
  const [availableDays, setAvailableDays] = useState<string[]>([]);
  const [accountMode, setAccountMode] = useState<AccountMode>('none');
  const [userId, setUserId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [errors, setErrors] = useState<Partial<Record<DoctorFieldErrorKey, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);

  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      const [hospRes, specRes, docMetaRes] = await Promise.allSettled([
        fetch('/api/v1/admin/hospitals').then((r) => r.json()),
        fetch('/api/v1/admin/specialisations').then((r) => r.json()),
        fetch('/api/v1/admin/doctors?meta=true').then((r) => r.json()),
      ]);

      if (!active) return;

      if (
        hospRes.status === 'fulfilled' &&
        hospRes.value?.success &&
        Array.isArray(hospRes.value.data?.hospitals)
      ) {
        setHospitals(
          (hospRes.value.data.hospitals as HospitalOption[]).filter(
            (h) => h.isActive !== false
          )
        );
      }

      if (
        specRes.status === 'fulfilled' &&
        specRes.value?.success &&
        Array.isArray(specRes.value.data?.specialisations)
      ) {
        setSpecs(
          (specRes.value.data.specialisations as SpecOption[]).filter(
            (s) => s.isActive !== false
          )
        );
      }

      if (
        docMetaRes.status === 'fulfilled' &&
        docMetaRes.value?.success &&
        Array.isArray(docMetaRes.value.data?.unlinkedDoctorUsers)
      ) {
        setUnlinkedUsers(docMetaRes.value.data.unlinkedDoctorUsers as DoctorUserOption[]);
      }

      setLoadingMeta(false);
    };

    void loadMeta();
    return () => {
      active = false;
    };
  }, []);

  const hasChanges = useMemo(
    () =>
      Boolean(
        fullName.trim() ||
          hospitalId ||
          specialisationId ||
          qualification.trim() ||
          consultationFee.trim() ||
          availableDays.length > 0 ||
          accountMode !== 'none' ||
          userId ||
          email.trim() ||
          password
      ),
    [
      fullName,
      hospitalId,
      specialisationId,
      qualification,
      consultationFee,
      availableDays,
      accountMode,
      userId,
      email,
      password,
    ]
  );

  const isDirty = !submitting && !submittedSuccessfully && hasChanges;
  useUnsavedChangesGuard(isDirty, tCreate('common.unsavedWarning'));

  const clearFieldError = (field: DoctorFieldErrorKey) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const hospitalOptions = useMemo(
    () =>
      hospitals.map((h) => ({
        value: h.id,
        label: h.name,
        description: h.city,
      })),
    [hospitals]
  );

  const specOptions = useMemo(
    () =>
      specs.map((s) => ({
        value: s.id,
        label: s.name,
      })),
    [specs]
  );

  const unlinkedUserOptions = useMemo(
    () => [
      { value: '', label: t('chooseUserOption') },
      ...unlinkedUsers.map((u) => ({
        value: u.id,
        label: u.fullName ? `${u.fullName} (${u.email})` : u.email,
      })),
    ],
    [unlinkedUsers, t]
  );

  const selectedHospital = useMemo(
    () => hospitals.find((h) => h.id === hospitalId) ?? null,
    [hospitals, hospitalId]
  );

  const selectedSpec = useMemo(
    () => specs.find((s) => s.id === specialisationId) ?? null,
    [specs, specialisationId]
  );

  const selectedLinkedUser = useMemo(
    () => unlinkedUsers.find((u) => u.id === userId) ?? null,
    [unlinkedUsers, userId]
  );

  const parsedFee = useMemo(() => {
    if (consultationFee.trim() === '') return null;
    const num = Number(consultationFee);
    return Number.isFinite(num) ? num : NaN;
  }, [consultationFee]);

  const toggleDay = (day: string) => {
    setAvailableDays((prev) =>
      prev.includes(day) ? prev.filter((item) => item !== day) : [...prev, day]
    );
  };

  const getDayLabel = (day: string) =>
    t.has(`days.${day}`) ? t(`days.${day}`) : day;

  const handleReset = () => {
    setFullName('');
    setHospitalId('');
    setSpecialisationId('');
    setQualification('');
    setConsultationFee('');
    setAvailableDays([]);
    setAccountMode('none');
    setUserId('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setErrors({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: Partial<Record<DoctorFieldErrorKey, string>> = {};
    if (!fullName.trim()) nextErrors.fullName = t('labelFullName');
    if (!hospitalId) nextErrors.hospitalId = t('labelHospital');
    if (!specialisationId) nextErrors.specialisationId = t('labelSpec');
    if (parsedFee !== null && (!Number.isFinite(parsedFee) || parsedFee < 0)) {
      nextErrors.consultationFee = t('labelFee');
    }
    if (accountMode === 'link' && !userId) {
      nextErrors.userId = t('labelSelectDoctorUser');
    }
    if (accountMode === 'create') {
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        nextErrors.email = t('labelLoginEmail');
      }
      if (password.length < 8) {
        nextErrors.password = t('placeholderTempPassword');
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast.error(t('saveFailed'));
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: fullName.trim(),
        hospitalId,
        specialisationId,
        qualification: qualification.trim() || undefined,
        consultationFee: parsedFee !== null ? parsedFee : undefined,
        availableDays,
        isActive: true,
      };

      if (accountMode === 'create') {
        payload.createAccount = true;
        payload.email = email.trim();
        payload.password = password;
      } else if (accountMode === 'link') {
        payload.userId = userId || null;
      }

      const res = await fetch('/api/v1/admin/doctors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(translateApiError(data.error ?? data, tErrors, t('saveFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      toast.success(t('createdSuccess'));
      router.push('/admin/doctors');
    } catch (err) {
      console.error(err);
      toast.error(t('errorOccurred'));
    } finally {
      setSubmitting(false);
    }
  };

  const accountReady =
    accountMode === 'none' ||
    (accountMode === 'link' && Boolean(userId)) ||
    (accountMode === 'create' && Boolean(email.trim() && password.length >= 8));

  const checklistItems = [
    {
      id: 'profile',
      label: tCreate('doctors.checkProfile'),
      done: Boolean(fullName.trim()),
      required: true,
    },
    {
      id: 'affiliation',
      label: tCreate('doctors.checkAffiliation'),
      done: Boolean(hospitalId && specialisationId),
      required: true,
    },
    {
      id: 'schedule',
      label: tCreate('doctors.checkSchedule'),
      done: availableDays.length > 0,
      required: false,
    },
    {
      id: 'account',
      label: tCreate('doctors.checkAccount'),
      done: accountReady,
      required: accountMode !== 'none',
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('doctors.title')}
        subtitle={tCreate('doctors.subtitle')}
        breadcrumbs={[
          { label: tCreate('common.adminCrumb'), href: '/admin/dashboard' },
          { label: tCreate('doctors.directoryCrumb'), href: '/admin/doctors' },
          { label: tLayout('breadcrumbs.createDoctor') },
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
              href="/admin/doctors"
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
          {/* 1. Clinical Credentials & Affiliation */}
          <FormSectionCard
            icon={<Stethoscope className="w-4 h-4" />}
            title={tCreate('doctors.identitySection')}
            description={tCreate('doctors.identityDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelFullName')}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  clearFieldError('fullName');
                }}
                placeholder={tCreate('doctors.placeholderFullName')}
                error={errors.fullName}
                required
              />

              <Input
                label={t('labelQualification')}
                icon={<GraduationCap className="w-4 h-4" />}
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
                placeholder={tCreate('doctors.placeholderQualification')}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Select
                label={t('labelHospital')}
                value={hospitalId}
                onChange={(val) => {
                  setHospitalId(val);
                  clearFieldError('hospitalId');
                }}
                options={hospitalOptions}
                searchable
                disabled={loadingMeta}
                icon={<Building2 className="w-4 h-4" />}
                error={errors.hospitalId}
                required
              />

              <Select
                label={t('labelSpec')}
                value={specialisationId}
                onChange={(val) => {
                  setSpecialisationId(val);
                  clearFieldError('specialisationId');
                }}
                options={specOptions}
                searchable
                disabled={loadingMeta}
                icon={<Stethoscope className="w-4 h-4" />}
                error={errors.specialisationId}
                required
              />
            </div>

            <div className="space-y-1.5 max-w-sm">
              <Input
                label={t('labelFee')}
                type="number"
                step="1"
                min="0"
                value={consultationFee}
                onChange={(e) => {
                  setConsultationFee(e.target.value);
                  clearFieldError('consultationFee');
                }}
                placeholder="2500"
                error={errors.consultationFee}
                className="tabular-nums font-medium"
              />
              {parsedFee !== null && Number.isFinite(parsedFee) && parsedFee > 0 && (
                <p className="text-xs text-surface-600 flex items-center gap-1.5 flex-wrap">
                  <span>{tCreate('doctors.feeConvertedLabel')}</span>
                  <PriceTag
                    amountInINR={parsedFee}
                    size="xs"
                    showCode
                    className="font-semibold text-surface-900"
                  />
                </p>
              )}
            </div>
          </FormSectionCard>

          {/* 2. Weekly Consultation & Surgery Schedule */}
          <FormSectionCard
            icon={<Calendar className="w-4 h-4" />}
            title={tCreate('doctors.scheduleSection')}
            description={tCreate('doctors.scheduleDesc')}
            headerActions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setAvailableDays([...WEEKDAYS_PRESET])}
                >
                  {tCreate('doctors.selectWeekdaysBtn')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setAvailableDays([...SIX_DAYS_PRESET])}
                >
                  {tCreate('doctors.selectSixDaysBtn')}
                </Button>
                {availableDays.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAvailableDays([])}
                  >
                    {tCreate('doctors.clearDaysBtn')}
                  </Button>
                )}
              </div>
            }
          >
            <div className="flex flex-wrap gap-2">
              {DAYS_OF_WEEK.map((day) => {
                const selected = availableDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    className={`min-h-[44px] px-4 py-2 rounded-md text-xs font-medium border transition-colors ${
                      selected
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'bg-surface-100 text-surface-700 border-surface-300 hover:bg-surface-200'
                    }`}
                  >
                    {getDayLabel(day)}
                  </button>
                );
              })}
            </div>
          </FormSectionCard>

          {/* 3. Doctor Portal Login Account */}
          <FormSectionCard
            icon={<KeyRound className="w-4 h-4" />}
            title={tCreate('doctors.accountSection')}
            description={tCreate('doctors.accountDesc')}
          >
            <div
              role="radiogroup"
              aria-label={t('labelPortalLoginAccount')}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
            >
              {(
                [
                  { id: 'none', label: t('accountModeNone'), icon: UserCheck },
                  { id: 'link', label: t('accountModeLink'), icon: KeyRound },
                  { id: 'create', label: t('accountModeCreate'), icon: UserPlus },
                ] as const
              ).map((mode) => {
                const Icon = mode.icon;
                const active = accountMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setAccountMode(mode.id);
                      clearFieldError('userId');
                      clearFieldError('email');
                      clearFieldError('password');
                    }}
                    className={`min-h-[44px] px-3 py-2.5 rounded-md text-xs font-medium border inline-flex items-center justify-center gap-2 transition-colors ${
                      active
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'bg-white text-surface-700 border-surface-300 hover:bg-surface-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>

            {accountMode === 'link' && (
              <Select
                label={t('labelSelectDoctorUser')}
                value={userId}
                onChange={(val) => {
                  setUserId(val);
                  clearFieldError('userId');
                }}
                options={unlinkedUserOptions}
                searchable
                placeholder={t('chooseUserPlaceholder')}
                error={errors.userId}
                required
              />
            )}

            {accountMode === 'create' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <Input
                  label={t('labelLoginEmail')}
                  type="email"
                  icon={<Mail className="w-4 h-4" />}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                  placeholder={t('placeholderLoginEmail')}
                  error={errors.email}
                  required
                />

                <div className="relative">
                  <Input
                    label={t('labelTempPassword')}
                    type={showPassword ? 'text' : 'password'}
                    minLength={8}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder={t('placeholderTempPassword')}
                    helperText={tCreate('doctors.passwordHelper')}
                    error={errors.password}
                    className="pe-11"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? tAuth('hidePassword') : tAuth('showPassword')}
                    className="absolute end-1 top-[26px] min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-surface-500 hover:text-surface-800 rounded-md"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card padding="md" className="space-y-3">
            <h2 className="text-[15px] font-semibold text-surface-900">
              {tCreate('doctors.previewTitle')}
            </h2>

            <div className="p-4 rounded-lg border border-surface-200 bg-surface-50/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-surface-900 text-sm sm:text-base truncate">
                    {fullName.trim()
                      ? formatDoctorDisplayName(fullName)
                      : t('labelFullName')}
                  </h3>
                  <p className="text-xs text-surface-500 truncate mt-0.5">
                    {qualification.trim() || '—'}
                  </p>
                </div>
                <Badge variant="success" dot>
                  {t('statusActive')}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Badge variant="default">
                  {selectedSpec ? selectedSpec.name : t('labelSpec')}
                </Badge>
                {accountMode === 'none' ? (
                  <Badge variant="default">{t('notLinked')}</Badge>
                ) : accountMode === 'link' ? (
                  <Badge variant="primary">
                    {selectedLinkedUser?.email || t('accountModeLink')}
                  </Badge>
                ) : (
                  <Badge variant="primary">
                    {email.trim() || t('accountModeCreate')}
                  </Badge>
                )}
              </div>

              <div className="text-xs text-surface-600 bg-white p-3 rounded-md border border-surface-200 space-y-1.5">
                <p>
                  <span className="font-medium text-surface-700">{t('thHospital')}:</span>{' '}
                  {selectedHospital
                    ? `${selectedHospital.name}, ${selectedHospital.city}`
                    : '—'}
                </p>
                <p className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-medium text-surface-700">{t('thFee')}:</span>
                  {parsedFee !== null && Number.isFinite(parsedFee) && parsedFee > 0 ? (
                    <PriceTag amountInINR={parsedFee} size="xs" showCode />
                  ) : (
                    <span>—</span>
                  )}
                </p>
                <div className="pt-1">
                  <span className="font-medium text-surface-700 block mb-1">
                    {t('labelAvailableDays')}:
                  </span>
                  {availableDays.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {availableDays.map((day) => (
                        <span
                          key={day}
                          className="px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200 text-xs font-medium"
                        >
                          {getDayLabel(day)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-surface-500">—</span>
                  )}
                </div>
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
              <span>{t('createBtn')}</span>
            </Button>

            <Link
              href="/admin/doctors"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs text-sm font-medium transition-colors"
            >
              {tCreate('common.cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>
    </div>
  );
}
