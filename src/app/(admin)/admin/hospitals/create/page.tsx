'use client';

/**
 * Afzal Healthcare — Dedicated Partner Hospital Registration Workspace
 * Multi-section onboarding form with accreditation pills, commission split preview,
 * clinical departments chip picker, directory visibility toggle, and readiness checklist.
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Building2,
  Check,
  Eye,
  EyeOff,
  MapPin,
  Percent,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';

const ACCREDITATION_PILLS = ['JCI', 'NABH', 'ISO 9001', 'NABL'] as const;

const CORE_DEPARTMENTS = [
  'Cardiology & Cardiac Surgery',
  'Orthopedics & Joint Replacement',
  'Oncology',
  'Organ Transplant',
  'Neurosurgery',
  'IVF & Fertility',
  'Bariatric Surgery',
  'Urology & Nephrology',
] as const;

const CORE_DEPARTMENT_SET = new Set<string>(CORE_DEPARTMENTS);

type HospitalFieldErrorKey = 'name' | 'city' | 'address' | 'commissionRate';

export default function AdminCreateHospitalPage() {
  const router = useRouter();
  const t = useTranslations('admin.hospitals');
  const tCreate = useTranslations('admin.createPages');
  const tLayout = useTranslations('admin.layout');
  const tErrors = useTranslations('errors');

  const addressId = useId();
  const customDeptId = useId();

  const [defaultCommissionRate, setDefaultCommissionRate] = useState<number>(10);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [accreditation, setAccreditation] = useState('');
  const [commissionRate, setCommissionRate] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [departments, setDepartments] = useState<string[]>([]);
  const [customDeptInput, setCustomDeptInput] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [errors, setErrors] = useState<Partial<Record<HospitalFieldErrorKey, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/admin/settings')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        const rate = json?.data?.settings?.defaultCommissionRate;
        if (typeof rate === 'number' && Number.isFinite(rate)) {
          setDefaultCommissionRate(rate);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const hasChanges = useMemo(
    () =>
      Boolean(
        name.trim() ||
          city.trim() ||
          address.trim() ||
          accreditation.trim() ||
          commissionRate.trim() ||
          contactPerson.trim() ||
          departments.length > 0 ||
          !isActive
      ),
    [name, city, address, accreditation, commissionRate, contactPerson, departments, isActive]
  );

  const isDirty = !submitting && !submittedSuccessfully && hasChanges;
  useUnsavedChangesGuard(isDirty, tCreate('common.unsavedWarning'));

  const clearFieldError = (field: HospitalFieldErrorKey) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const activeAccreditationTokens = useMemo(
    () =>
      accreditation
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [accreditation]
  );

  const toggleAccreditationPill = (pill: string) => {
    const exists = activeAccreditationTokens.some(
      (token) => token.toLowerCase() === pill.toLowerCase()
    );
    const nextTokens = exists
      ? activeAccreditationTokens.filter((token) => token.toLowerCase() !== pill.toLowerCase())
      : [...activeAccreditationTokens, pill];
    setAccreditation(nextTokens.join(', '));
  };

  const toggleDepartment = (dept: string) => {
    setDepartments((prev) =>
      prev.includes(dept) ? prev.filter((item) => item !== dept) : [...prev, dept]
    );
  };

  const handleAddCustomDepartment = () => {
    const trimmed = customDeptInput.trim();
    if (!trimmed) return;
    const exists = departments.some((d) => d.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setDepartments((prev) => [...prev, trimmed]);
    }
    setCustomDeptInput('');
  };

  const customDepartments = useMemo(
    () => departments.filter((d) => !CORE_DEPARTMENT_SET.has(d)),
    [departments]
  );

  const parsedCommission = useMemo(() => {
    if (commissionRate.trim() === '') return null;
    const num = Number(commissionRate);
    return Number.isFinite(num) ? num : NaN;
  }, [commissionRate]);

  const effectiveCommissionPct = useMemo(() => {
    if (parsedCommission !== null && Number.isFinite(parsedCommission)) {
      return Math.min(100, Math.max(0, parsedCommission));
    }
    return defaultCommissionRate;
  }, [parsedCommission, defaultCommissionRate]);

  const settlementPreview = useMemo(() => {
    const gross = 10000;
    const platformFee = Math.round(gross * (effectiveCommissionPct / 100) * 100) / 100;
    const hospitalPayout = Math.round((gross - platformFee) * 100) / 100;
    return { platformFee, hospitalPayout };
  }, [effectiveCommissionPct]);

  const handleReset = () => {
    setName('');
    setCity('');
    setAddress('');
    setAccreditation('');
    setCommissionRate('');
    setContactPerson('');
    setDepartments([]);
    setCustomDeptInput('');
    setIsActive(true);
    setErrors({});
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const nextErrors: Partial<Record<HospitalFieldErrorKey, string>> = {};
    if (!name.trim()) nextErrors.name = t('labelName');
    if (!city.trim()) nextErrors.city = t('labelCity');
    if (!address.trim()) nextErrors.address = t('labelAddress');
    if (
      parsedCommission !== null &&
      (!Number.isFinite(parsedCommission) || parsedCommission < 0 || parsedCommission > 100)
    ) {
      nextErrors.commissionRate = t('labelCommissionPct');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setSubmitError(t('saveFailed'));
      toast.error(t('saveFailed'));
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        city: city.trim(),
        address: address.trim(),
        accreditation: accreditation.trim() || undefined,
        contactPerson: contactPerson.trim() || undefined,
        commissionRate: parsedCommission !== null ? parsedCommission : undefined,
        departments,
        isActive,
      };

      const res = await fetch('/api/v1/admin/hospitals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        const msg = translateApiError(data.error ?? data, tErrors, t('saveFailed'));
        setSubmitError(msg);
        toast.error(msg);
        return;
      }

      if (!isActive && data.data?.hospital?.id && data.data?.hospital?.isActive === true) {
        try {
          await fetch('/api/v1/admin/hospitals', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: data.data.hospital.id, isActive: false }),
          });
        } catch {
          // Best-effort draft flag sync
        }
      }

      setSubmittedSuccessfully(true);
      toast.success(t('createdSuccess'));
      router.push('/admin/hospitals');
    } catch (err) {
      console.error(err);
      setSubmitError(t('saveError'));
      toast.error(t('saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  const checklistItems = [
    {
      id: 'identity',
      label: tCreate('hospitals.checkIdentity'),
      done: Boolean(name.trim() && city.trim() && address.trim()),
      required: true,
    },
    {
      id: 'accreditation',
      label: tCreate('hospitals.checkAccreditation'),
      done: Boolean(accreditation.trim() || contactPerson.trim()),
      required: false,
    },
    {
      id: 'commission',
      label: tCreate('hospitals.checkCommission'),
      done:
        commissionRate.trim() !== '' &&
        parsedCommission !== null &&
        Number.isFinite(parsedCommission) &&
        parsedCommission >= 0 &&
        parsedCommission <= 100,
      required: false,
    },
    {
      id: 'departments',
      label: tCreate('hospitals.checkDepartments'),
      done: departments.length >= 2,
      required: false,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('hospitals.title')}
        subtitle={tCreate('hospitals.subtitle')}
        breadcrumbs={[
          { label: tCreate('common.adminCrumb'), href: '/admin/dashboard' },
          { label: tCreate('hospitals.directoryCrumb'), href: '/admin/hospitals' },
          { label: tLayout('breadcrumbs.createHospital') },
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
              href="/admin/hospitals"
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
        {submitError && (
          <div
            role="alert"
            className="lg:col-span-12 px-4 py-3 rounded-md bg-danger-50 border border-danger-200 text-sm font-medium text-danger-800"
          >
            {submitError}
          </div>
        )}
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Hospital Identity & Accreditation */}
          <FormSectionCard
            icon={<Building2 className="w-4 h-4" />}
            title={tCreate('hospitals.identitySection')}
            description={tCreate('hospitals.identityDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelName')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError('name');
                }}
                placeholder={tCreate('hospitals.placeholderName')}
                error={errors.name}
                required
              />

              <Input
                label={t('labelCity')}
                icon={<MapPin className="w-4 h-4" />}
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  clearFieldError('city');
                }}
                placeholder={tCreate('hospitals.placeholderCity')}
                error={errors.city}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={addressId}
                className="block text-xs font-semibold text-surface-600"
              >
                {t('labelAddress')} <span className="text-danger-600">*</span>
              </label>
              <textarea
                id={addressId}
                rows={3}
                required
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  clearFieldError('address');
                }}
                aria-invalid={errors.address ? 'true' : 'false'}
                className={`w-full px-3 py-2.5 bg-white border rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors ${
                  errors.address
                    ? 'border-danger-500'
                    : 'border-surface-400 hover:border-surface-600'
                }`}
              />
              {errors.address && (
                <p role="alert" className="text-[13px] text-danger-600 font-medium">
                  {errors.address}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <Input
                label={t('labelAccreditation')}
                icon={<ShieldCheck className="w-4 h-4" />}
                value={accreditation}
                onChange={(e) => setAccreditation(e.target.value)}
                placeholder={tCreate('hospitals.placeholderAccreditation')}
              />

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-surface-600">
                  {tCreate('hospitals.accreditationQuickLabel')}
                </span>
                {ACCREDITATION_PILLS.map((pill) => {
                  const selected = activeAccreditationTokens.some(
                    (token) => token.toLowerCase() === pill.toLowerCase()
                  );
                  return (
                    <button
                      key={pill}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleAccreditationPill(pill)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                        selected
                          ? 'bg-primary-50 border-primary-400 text-primary-800'
                          : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50'
                      }`}
                    >
                      {selected && (
                        <Check className="w-3.5 h-3.5 text-primary-700 shrink-0" aria-hidden="true" />
                      )}
                      <span>{pill}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </FormSectionCard>

          {/* 2. Commission & Partnership Terms */}
          <FormSectionCard
            icon={<Percent className="w-4 h-4" />}
            title={tCreate('hospitals.commercialSection')}
            description={tCreate('hospitals.commercialDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelCommissionPct')}
                type="number"
                step="0.01"
                min="0"
                max="100"
                icon={<Percent className="w-4 h-4" />}
                value={commissionRate}
                onChange={(e) => {
                  setCommissionRate(e.target.value);
                  clearFieldError('commissionRate');
                }}
                placeholder={String(defaultCommissionRate)}
                helperText={tCreate('hospitals.feeDefaultHint', {
                  rate: defaultCommissionRate,
                })}
                error={errors.commissionRate}
                className="tabular-nums font-semibold"
              />

              <Input
                label={t('labelContactPerson')}
                icon={<UserCheck className="w-4 h-4" />}
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder={tCreate('hospitals.placeholderContactPerson')}
              />
            </div>

            {/* Live $10,000 Settlement Split Preview */}
            <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold uppercase tracking-wide text-surface-600">
                  {tCreate('hospitals.feePreviewTitle')}
                </span>
                <Badge variant="primary">USD</Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
                <div className="p-3 bg-white border border-surface-200 rounded-md">
                  <span className="text-xs text-surface-500 block">
                    {tCreate('hospitals.feePreviewPlatform', {
                      pct: effectiveCommissionPct,
                    })}
                  </span>
                  <span className="text-base font-semibold text-primary-700 block mt-0.5">
                    $
                    {settlementPreview.platformFee.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                <div className="p-3 bg-white border border-surface-200 rounded-md">
                  <span className="text-xs text-surface-500 block">
                    {tCreate('hospitals.feePreviewHospital')}
                  </span>
                  <span className="text-base font-semibold text-success-700 block mt-0.5">
                    $
                    {settlementPreview.hospitalPayout.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>
            </div>
          </FormSectionCard>

          {/* 3. Clinical Departments & Centers of Excellence */}
          <FormSectionCard
            icon={<Stethoscope className="w-4 h-4" />}
            title={tCreate('hospitals.departmentsSection')}
            description={tCreate('hospitals.departmentsDesc')}
            headerActions={
              <>
                <Badge variant={departments.length > 0 ? 'primary' : 'default'}>
                  {tCreate('hospitals.selectedDeptsCount', {
                    count: departments.length,
                  })}
                </Badge>
                {departments.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setDepartments([])}
                  >
                    {tCreate('hospitals.clearDeptsBtn')}
                  </Button>
                )}
              </>
            }
          >
            <div className="flex flex-wrap gap-2">
              {CORE_DEPARTMENTS.map((dept) => {
                const selected = departments.includes(dept);
                return (
                  <button
                    key={dept}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDepartment(dept)}
                    className={`min-h-[44px] px-3 py-2 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                      selected
                        ? 'bg-primary-50 border-primary-300 text-primary-800'
                        : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50 hover:border-surface-400'
                    }`}
                  >
                    {selected && (
                      <Check
                        className="w-3.5 h-3.5 text-primary-700 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>{dept}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-end gap-2">
              <div className="flex-1">
                <Input
                  id={customDeptId}
                  label={t('departmentsLabel').replace(/:$/, '')}
                  value={customDeptInput}
                  onChange={(e) => setCustomDeptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomDepartment();
                    }
                  }}
                  placeholder={tCreate('hospitals.departmentsAddPlaceholder')}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={handleAddCustomDepartment}
                className="shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{tCreate('hospitals.addDepartmentBtn')}</span>
              </Button>
            </div>

            {customDepartments.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {customDepartments.map((dept) => (
                  <span
                    key={dept}
                    className="inline-flex items-center gap-1.5 ps-3 pe-1.5 py-1 bg-surface-100 border border-surface-300 text-surface-800 rounded-md text-xs font-medium"
                  >
                    <span>{dept}</span>
                    <button
                      type="button"
                      onClick={() => toggleDepartment(dept)}
                      aria-label={tCreate('hospitals.removeDeptAria', { name: dept })}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-surface-500 hover:text-danger-700 rounded transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </FormSectionCard>

          {/* 4. Directory Activation Status */}
          <FormSectionCard
            icon={isActive ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            title={tCreate('hospitals.statusSection')}
          >
            <div
              role="radiogroup"
              aria-label={tCreate('hospitals.statusSection')}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <button
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => setIsActive(true)}
                className={`min-h-[44px] p-4 rounded-lg border text-start transition-colors flex items-start gap-3 ${
                  isActive
                    ? 'bg-primary-50/70 border-primary-500 ring-1 ring-primary-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <Eye
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    isActive ? 'text-primary-700' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {tCreate('hospitals.activeTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {tCreate('hospitals.activeDesc')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={!isActive}
                onClick={() => setIsActive(false)}
                className={`min-h-[44px] p-4 rounded-lg border text-start transition-colors flex items-start gap-3 ${
                  !isActive
                    ? 'bg-surface-100 border-surface-500 ring-1 ring-surface-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <EyeOff
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    !isActive ? 'text-surface-800' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {tCreate('hospitals.draftTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {tCreate('hospitals.draftDesc')}
                  </span>
                </div>
              </button>
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card padding="md" className="space-y-3">
            <h2 className="text-[15px] font-semibold text-surface-900">
              {tCreate('hospitals.previewTitle')}
            </h2>

            <div className="p-4 rounded-lg border border-surface-200 bg-surface-50/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-surface-900 text-sm sm:text-base">
                  {name.trim() || t('labelName')}
                </h3>
                <Badge variant={isActive ? 'success' : 'danger'} dot>
                  {isActive ? t('statusActive') : t('statusInactive')}
                </Badge>
              </div>

              <p className="text-xs text-surface-500">
                {city.trim() || t('labelCity')} •{' '}
                {accreditation.trim() || t('noAccreditation')}
              </p>

              {address.trim() && (
                <p className="text-xs text-surface-600 line-clamp-2">{address.trim()}</p>
              )}

              <div className="text-xs text-surface-600 bg-white p-3 rounded-md border border-surface-200 space-y-1.5">
                <p className="tabular-nums">
                  <span className="font-medium text-surface-700">{t('commissionLabel')}</span>{' '}
                  {effectiveCommissionPct}%
                </p>
                {contactPerson.trim() && (
                  <p>
                    <span className="font-medium text-surface-700">
                      {t('labelContactPerson')}:
                    </span>{' '}
                    {contactPerson.trim()}
                  </p>
                )}
                <p>
                  <span className="font-medium text-surface-700">{t('departmentsLabel')}</span>{' '}
                  {departments.length > 0 ? departments.join(', ') : '—'}
                </p>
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
              href="/admin/hospitals"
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
