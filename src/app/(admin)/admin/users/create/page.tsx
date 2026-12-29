'use client';

/**
 * Afzal Healthcare — Dedicated Portal User Provisioning Workspace
 * Visual role selector cards with conditional hospital/hotel facility binding or patient passport fields,
 * international phone input, strong password generator, and readiness checklist.
 */

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  Globe,
  Hotel,
  Info,
  KeyRound,
  Mail,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Stethoscope,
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
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import { combineInternationalPhone } from '@/lib/validation/hotel-form';

interface FacilityOption {
  id: string;
  name: string;
  city?: string;
  isActive?: boolean;
}

type RoleOptionValue = 'MANAGER' | 'DOCTOR' | 'HOSPITAL' | 'HOTEL' | 'PATIENT' | 'ADMIN';

const BASE_ROLES: readonly RoleOptionValue[] = [
  'MANAGER',
  'DOCTOR',
  'HOSPITAL',
  'HOTEL',
  'PATIENT',
] as const;

const ROLE_COLORS: Record<
  RoleOptionValue,
  'primary' | 'success' | 'warning' | 'danger' | 'info' | 'default'
> = {
  PATIENT: 'primary',
  MANAGER: 'warning',
  DOCTOR: 'success',
  HOSPITAL: 'info',
  HOTEL: 'info',
  ADMIN: 'danger',
};

const ROLE_ICONS: Record<RoleOptionValue, React.ComponentType<{ className?: string }>> = {
  MANAGER: UserCheck,
  DOCTOR: Stethoscope,
  HOSPITAL: Building2,
  HOTEL: Hotel,
  PATIENT: User,
  ADMIN: Shield,
};

type UserFieldErrorKey =
  | 'fullName'
  | 'email'
  | 'password'
  | 'hospitalId'
  | 'hotelId'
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

export default function AdminCreateUserPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('admin.users');
  const tCreate = useTranslations('admin.createPages');
  const tLayout = useTranslations('admin.layout');
  const tEnums = useTranslations('enums');
  const tAuth = useTranslations('auth.login');
  const tReg = useTranslations('auth.register');
  const tErrors = useTranslations('errors');

  const defaultDialCode = COUNTRY_CODES[0]?.code || '+91';

  const [currentUserRole, setCurrentUserRole] = useState('');
  const [hospitals, setHospitals] = useState<FacilityOption[]>([]);
  const [hotels, setHotels] = useState<FacilityOption[]>([]);
  const [loadingFacilities, setLoadingFacilities] = useState(true);

  const [role, setRole] = useState<RoleOptionValue>('MANAGER');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phoneCountryCode, setPhoneCountryCode] = useState(defaultDialCode);
  const [phoneNumber, setPhoneNumber] = useState('');

  const [hospitalId, setHospitalId] = useState('');
  const [hotelId, setHotelId] = useState('');
  const [nationality, setNationality] = useState('');
  const [passportNo, setPassportNo] = useState('');
  const [dob, setDob] = useState('');

  const [errors, setErrors] = useState<Partial<Record<UserFieldErrorKey, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadReferenceData = async () => {
      const [meRes, hospRes, hotelRes] = await Promise.allSettled([
        fetch('/api/v1/auth/me').then((r) => r.json()),
        fetch('/api/v1/admin/hospitals').then((r) => r.json()),
        fetch('/api/v1/accommodations?includeInactive=true').then((r) => r.json()),
      ]);

      if (!active) return;

      if (meRes.status === 'fulfilled' && meRes.value?.success) {
        setCurrentUserRole(meRes.value.data?.user?.role || '');
      }

      if (
        hospRes.status === 'fulfilled' &&
        hospRes.value?.success &&
        Array.isArray(hospRes.value.data?.hospitals)
      ) {
        setHospitals(
          (hospRes.value.data.hospitals as FacilityOption[]).filter(
            (h) => h.isActive !== false
          )
        );
      }

      if (
        hotelRes.status === 'fulfilled' &&
        hotelRes.value?.success &&
        Array.isArray(hotelRes.value.data?.hotels)
      ) {
        setHotels(
          (hotelRes.value.data.hotels as FacilityOption[]).filter(
            (ht) => ht.isActive !== false
          )
        );
      }

      setLoadingFacilities(false);
    };

    void loadReferenceData();
    return () => {
      active = false;
    };
  }, []);

  const isSuperAdmin = currentUserRole === 'ADMIN';
  const availableRoles: RoleOptionValue[] = isSuperAdmin
    ? [...BASE_ROLES, 'ADMIN']
    : [...BASE_ROLES];

  const hasChanges = useMemo(
    () =>
      Boolean(
        role !== 'MANAGER' ||
          fullName.trim() ||
          email.trim() ||
          password ||
          phoneCountryCode !== defaultDialCode ||
          phoneNumber.trim() ||
          hospitalId ||
          hotelId ||
          nationality.trim() ||
          passportNo.trim() ||
          dob
      ),
    [
      role,
      fullName,
      email,
      password,
      phoneCountryCode,
      defaultDialCode,
      phoneNumber,
      hospitalId,
      hotelId,
      nationality,
      passportNo,
      dob,
    ]
  );

  const isDirty = !submitting && !submittedSuccessfully && hasChanges;
  useUnsavedChangesGuard(isDirty, tCreate('common.unsavedWarning'));

  const clearFieldError = (field: UserFieldErrorKey) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleRoleChange = (nextRole: RoleOptionValue) => {
    setRole(nextRole);
    if (nextRole !== 'HOSPITAL') setHospitalId('');
    if (nextRole !== 'HOTEL') setHotelId('');
    setErrors({});
  };

  const handleGeneratePassword = () => {
    const nextPassword = generateStrongPassword(14);
    setPassword(nextPassword);
    setShowPassword(true);
    clearFieldError('password');
  };

  const executeReset = () => {
    setRole('MANAGER');
    setFullName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setPhoneCountryCode(defaultDialCode);
    setPhoneNumber('');
    setHospitalId('');
    setHotelId('');
    setNationality('');
    setPassportNo('');
    setDob('');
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

  const selectedHospital = useMemo(
    () => hospitals.find((h) => h.id === hospitalId) ?? null,
    [hospitals, hospitalId]
  );

  const selectedHotel = useMemo(
    () => hotels.find((h) => h.id === hotelId) ?? null,
    [hotels, hotelId]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: Partial<Record<UserFieldErrorKey, string>> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = tErrors('MISSING_REQUIRED_FIELD');
    if (!email.trim()) {
      nextErrors.email = tErrors('MISSING_REQUIRED_FIELD');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = tErrors('VALIDATION_ERROR');
    }
    if (password.length < 8) {
      nextErrors.password = t('placeholderPassword');
    }
    if (role === 'HOSPITAL' && !hospitalId) {
      nextErrors.hospitalId = t('selectHospitalError');
    }
    if (role === 'HOTEL' && !hotelId) {
      nextErrors.hotelId = t('selectHotelError');
    }
    if (role === 'PATIENT') {
      if (nationality.trim().length < 2) {
        nextErrors.nationality = tReg('nationalityError');
      }
      if (passportNo.trim().length < 5) {
        nextErrors.passportNo = tReg('passportError');
      }
      if (!dob || Number.isNaN(Date.parse(dob))) {
        nextErrors.dob = tReg('dobError');
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.hospitalId) toast.error(t('selectHospitalError'));
      else if (nextErrors.hotelId) toast.error(t('selectHotelError'));
      else toast.error(tErrors('VALIDATION_ERROR'));
      return;
    }

    setConfirmCreateOpen(true);
  };

  const executeCreateUser = async () => {
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        email: email.trim(),
        fullName: fullName.trim(),
        password,
        role,
        phone: combinedPhone || undefined,
      };
      if (role === 'HOSPITAL') payload.hospitalId = hospitalId;
      if (role === 'HOTEL') payload.hotelId = hotelId;
      if (role === 'PATIENT') {
        payload.nationality = nationality.trim();
        payload.passportNo = passportNo.trim();
        payload.dob = dob;
      }

      const res = await fetch('/api/v1/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(translateApiError(data.error ?? data, tErrors, t('createFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      toast.success(role === 'PATIENT' ? t('patientOnboarded') : t('userCreated'));
      router.push('/admin/users');
    } catch (err) {
      console.error(err);
      toast.error(t('saveError'));
    } finally {
      setSubmitting(false);
      setConfirmCreateOpen(false);
    }
  };

  const affiliationRequired = role === 'HOSPITAL' || role === 'HOTEL' || role === 'PATIENT';
  const affiliationReady =
    role === 'HOSPITAL'
      ? Boolean(hospitalId)
      : role === 'HOTEL'
        ? Boolean(hotelId)
        : role === 'PATIENT'
          ? Boolean(nationality.trim().length >= 2 && passportNo.trim().length >= 5 && dob)
          : true;

  const checklistItems = [
    {
      id: 'role',
      label: tCreate('users.checkRole'),
      done: Boolean(role),
      required: true,
    },
    {
      id: 'credentials',
      label: tCreate('users.checkCredentials'),
      done: Boolean(fullName.trim() && email.trim() && password.length >= 8),
      required: true,
    },
    {
      id: 'affiliation',
      label: tCreate('users.checkAffiliation'),
      done: affiliationReady,
      required: affiliationRequired,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('users.title')}
        subtitle={tCreate('users.subtitle')}
        breadcrumbs={[
          { label: tCreate('common.adminCrumb'), href: '/admin/dashboard' },
          { label: tCreate('users.directoryCrumb'), href: '/admin/users' },
          { label: tLayout('breadcrumbs.createUser') },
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
              href="/admin/users"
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
          {/* 1. Portal Role & Access Level */}
          <FormSectionCard
            icon={<Shield className="w-4 h-4" />}
            title={tCreate('users.roleSection')}
            description={tCreate('users.roleDesc')}
          >
            <div
              role="radiogroup"
              aria-label={t('roleLabel')}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              {availableRoles.map((r) => {
                const selected = role === r;
                const Icon = ROLE_ICONS[r];
                return (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleRoleChange(r)}
                    className={`min-h-[44px] p-3.5 rounded-md border text-start transition-colors flex items-center justify-between gap-2.5 ${
                      selected
                        ? 'bg-primary-50/70 border-primary-500 ring-1 ring-primary-500'
                        : 'bg-white border-surface-300 hover:bg-surface-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-2 rounded-md shrink-0 ${
                          selected
                            ? 'bg-primary-100 text-primary-700'
                            : 'bg-surface-100 text-surface-600'
                        }`}
                        aria-hidden="true"
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-sm font-semibold text-surface-900 truncate">
                        {localizeEnumLabel(r, tEnums, 'role')}
                      </span>
                    </div>
                    <Badge variant={ROLE_COLORS[r]} size="sm">
                      {r}
                    </Badge>
                  </button>
                );
              })}
            </div>

            {role === 'DOCTOR' && (
              <div className="p-3 bg-info-50 border border-info-200 rounded-md flex items-center gap-2.5 text-xs text-info-900">
                <Info className="w-4 h-4 text-info-700 shrink-0" aria-hidden="true" />
                <span>{tCreate('users.doctorNotice')}</span>
              </div>
            )}
          </FormSectionCard>

          {/* 2. Identity & Authentication Credentials */}
          <FormSectionCard
            icon={<KeyRound className="w-4 h-4" />}
            title={tCreate('users.identitySection')}
            description={tCreate('users.identityDesc')}
            headerActions={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleGeneratePassword}
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{tCreate('users.generatePassBtn')}</span>
              </Button>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelFullName')}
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
                label={t('labelEmail')}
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
                label={t('labelPassword')}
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
                placeholder={tCreate('users.phonePlaceholder')}
              />
            </div>
          </FormSectionCard>

          {/* 3a. Conditional Partner Facility Assignment */}
          {(role === 'HOSPITAL' || role === 'HOTEL') && (
            <FormSectionCard
              icon={
                role === 'HOSPITAL' ? (
                  <Building2 className="w-4 h-4" />
                ) : (
                  <Hotel className="w-4 h-4" />
                )
              }
              title={tCreate('users.affiliationSection')}
              description={tCreate('users.affiliationDesc')}
            >
              {role === 'HOSPITAL' ? (
                <Select
                  label={t('labelLinkedHospitalReq').replace(/\s*\*$/, '')}
                  value={hospitalId}
                  onChange={(val) => {
                    setHospitalId(val);
                    clearFieldError('hospitalId');
                  }}
                  searchable
                  disabled={loadingFacilities}
                  icon={<Building2 className="w-4 h-4" />}
                  options={[
                    { value: '', label: t('selectHospitalOption') },
                    ...hospitals.map((h) => ({
                      value: h.id,
                      label: h.name,
                      description: h.city,
                    })),
                  ]}
                  error={errors.hospitalId}
                  required
                />
              ) : (
                <Select
                  label={t('labelLinkedHotelReq').replace(/\s*\*$/, '')}
                  value={hotelId}
                  onChange={(val) => {
                    setHotelId(val);
                    clearFieldError('hotelId');
                  }}
                  searchable
                  disabled={loadingFacilities}
                  icon={<Hotel className="w-4 h-4" />}
                  options={[
                    { value: '', label: t('selectHotelOption') },
                    ...hotels.map((ht) => ({
                      value: ht.id,
                      label: ht.name,
                      description: ht.city,
                    })),
                  ]}
                  error={errors.hotelId}
                  required
                />
              )}
            </FormSectionCard>
          )}

          {/* 3b. Conditional Patient Identity Profile */}
          {role === 'PATIENT' && (
            <FormSectionCard
              icon={<Globe className="w-4 h-4" />}
              title={tCreate('users.patientSection')}
              description={tCreate('users.patientDesc')}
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
                  label={t('labelPassportReq').replace(/\s*\*$/, '')}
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
            </FormSectionCard>
          )}
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card padding="md" className="space-y-3">
            <h2 className="text-[15px] font-semibold text-surface-900">
              {tCreate('users.summaryTitle')}
            </h2>

            <div className="p-4 rounded-md border border-surface-200 bg-surface-50/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-surface-900 text-sm sm:text-base truncate">
                    {fullName.trim() || t('labelFullName')}
                  </p>
                  <p className="text-xs text-surface-500 truncate mt-0.5">
                    {email.trim() || t('labelEmail')}
                  </p>
                </div>
                <Badge variant={ROLE_COLORS[role] || 'default'}>
                  {localizeEnumLabel(role, tEnums, 'role')}
                </Badge>
              </div>

              <div className="text-xs text-surface-600 bg-white p-3 rounded-md border border-surface-200 space-y-1.5">
                <p>
                  <span className="font-medium text-surface-700">{t('labelPhone')}:</span>{' '}
                  <span className="tabular-nums">{combinedPhone || '—'}</span>
                </p>

                {role === 'HOSPITAL' && (
                  <p>
                    <span className="font-medium text-surface-700">
                      {t('linkedHospital')}:
                    </span>{' '}
                    {selectedHospital
                      ? `${selectedHospital.name}${selectedHospital.city ? ` (${selectedHospital.city})` : ''}`
                      : '—'}
                  </p>
                )}

                {role === 'HOTEL' && (
                  <p>
                    <span className="font-medium text-surface-700">
                      {t('linkedHotel')}:
                    </span>{' '}
                    {selectedHotel
                      ? `${selectedHotel.name}${selectedHotel.city ? ` (${selectedHotel.city})` : ''}`
                      : '—'}
                  </p>
                )}

                {role === 'PATIENT' && (
                  <>
                    <p>
                      <span className="font-medium text-surface-700">
                        {t('labelNationalityReq').replace(/\s*\*$/, '')}:
                      </span>{' '}
                      {nationality.trim() || '—'}
                    </p>
                    <p>
                      <span className="font-medium text-surface-700">
                        {t('labelDobReq').replace(/\s*\*$/, '')}:
                      </span>{' '}
                      <span className="tabular-nums">
                        {dob ? formatLocalizedDate(dob, locale, 'short') : '—'}
                      </span>
                    </p>
                  </>
                )}

                {role === 'DOCTOR' && (
                  <p className="text-info-800">{tCreate('users.doctorNotice')}</p>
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
              <span>{t('createSubmitBtn')}</span>
            </Button>

            <Link
              href="/admin/users"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs text-sm font-medium transition-colors"
            >
              {tCreate('common.cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmCreateOpen}
        title={t('createSubmitBtn')}
        message={tCreate('users.subtitle')}
        details={[
          { label: t('detailUserName'), value: fullName.trim() },
          { label: t('detailEmail'), value: email.trim() },
          { label: t('detailRole'), value: localizeEnumLabel(role, tEnums, 'role') },
          ...(role === 'HOSPITAL' && selectedHospital
            ? [{ label: t('linkedHospital'), value: selectedHospital.name }]
            : []),
          ...(role === 'HOTEL' && selectedHotel
            ? [{ label: t('linkedHotel'), value: selectedHotel.name }]
            : []),
        ]}
        confirmLabel={t('createSubmitBtn')}
        variant={role === 'ADMIN' ? 'danger' : 'primary'}
        loading={submitting}
        onConfirm={() => void executeCreateUser()}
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
