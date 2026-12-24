'use client';

/**
 * Afzal Healthcare — Dedicated B2B Referral Partner Registration Workspace
 * Multi-section onboarding with 1-click uppercase attribution code generator,
 * live $10,000 commission payout estimator, international liaison phone input,
 * public /inquiry?ref=CODE link preview, and readiness checklist.
 */

import React, { useId, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  Globe,
  Handshake,
  Link2,
  Mail,
  Percent,
  RotateCcw,
  Save,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PhoneInput, COUNTRY_CODES } from '@/components/ui/PhoneInput';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import { combineInternationalPhone } from '@/lib/validation/hotel-form';
import { REFERRAL_PARTNER_TYPES } from '@/lib/validation/leads-crm-schemas';

const PARTNER_TYPE_BADGE: Record<string, 'primary' | 'info' | 'warning' | 'default'> = {
  FACILITATOR_AGENCY: 'primary',
  REFERRING_PHYSICIAN: 'info',
  EMBASSY_MINISTRY: 'warning',
  CORPORATE_INSURER: 'default',
};

const CODE_PATTERN = /^[A-Z0-9_-]+$/;
const PHONE_PATTERN = /^\+?[0-9\s\-()]{6,20}$/;

type PartnerFieldErrorKey =
  | 'name'
  | 'code'
  | 'country'
  | 'commissionPercent'
  | 'contactEmail'
  | 'contactPhone';

function buildPartnerCodeFromName(rawName: string): string {
  const tokens = rawName
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2);

  const prefix = (tokens.join('-') || 'PARTNER').slice(0, 32);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 3; i++) {
    const idx =
      typeof window !== 'undefined' && window.crypto?.getRandomValues
        ? (() => {
            const buf = new Uint32Array(1);
            window.crypto.getRandomValues(buf);
            return buf[0] % alphabet.length;
          })()
        : Math.floor(Math.random() * alphabet.length);
    suffix += alphabet[idx];
  }
  return `${prefix}-${suffix}`.slice(0, 40);
}

export default function AdminCreateReferralPartnerPage() {
  const router = useRouter();
  const t = useTranslations('admin.referralPartners');
  const tCreate = useTranslations('admin.createPages');
  const tLayout = useTranslations('admin.layout');
  const tErrors = useTranslations('errors');

  const notesId = useId();
  const activeCheckboxId = useId();
  const defaultDialCode = COUNTRY_CODES[0]?.code || '+91';

  const configuredMarketingUrl = (process.env.NEXT_PUBLIC_MARKETING_SITE_URL || '').replace(/\/$/, '');
  const windowOrigin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ''
  );
  const referralBaseUrl = configuredMarketingUrl || windowOrigin;
  const [copiedPreview, setCopiedPreview] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [partnerType, setPartnerType] = useState<string>('FACILITATOR_AGENCY');
  const [country, setCountry] = useState('');
  const [commissionPercent, setCommissionPercent] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState('');

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phoneCountryCode, setPhoneCountryCode] = useState(defaultDialCode);
  const [phoneNumber, setPhoneNumber] = useState('');

  const [errors, setErrors] = useState<Partial<Record<PartnerFieldErrorKey, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const hasChanges = useMemo(
    () =>
      Boolean(
        name.trim() ||
          code.trim() ||
          partnerType !== 'FACILITATOR_AGENCY' ||
          country.trim() ||
          commissionPercent !== '10' ||
          !isActive ||
          notes.trim() ||
          contactName.trim() ||
          contactEmail.trim() ||
          phoneCountryCode !== defaultDialCode ||
          phoneNumber.trim()
      ),
    [
      name,
      code,
      partnerType,
      country,
      commissionPercent,
      isActive,
      notes,
      contactName,
      contactEmail,
      phoneCountryCode,
      defaultDialCode,
      phoneNumber,
    ]
  );

  const isDirty = !submitting && !submittedSuccessfully && hasChanges;
  useUnsavedChangesGuard(isDirty, tCreate('common.unsavedWarning'));

  const clearFieldError = (field: PartnerFieldErrorKey) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const getPartnerTypeLabel = (pt: string) =>
    t.has(`partnerTypes.${pt}`) ? t(`partnerTypes.${pt}`) : pt;

  const parsedCommission = useMemo(() => {
    if (commissionPercent.trim() === '') return NaN;
    const num = Number(commissionPercent);
    return Number.isFinite(num) ? num : NaN;
  }, [commissionPercent]);

  const commissionValid =
    Number.isFinite(parsedCommission) && parsedCommission >= 0 && parsedCommission <= 50;

  const safeCommissionPct = commissionValid ? parsedCommission : 0;

  const examplePayoutUsd = useMemo(
    () => Math.round(10000 * (safeCommissionPct / 100) * 100) / 100,
    [safeCommissionPct]
  );

  const combinedPhone = useMemo(
    () => combineInternationalPhone(phoneCountryCode, phoneNumber),
    [phoneCountryCode, phoneNumber]
  );

  const displayCode = code.trim() || 'PARTNER-CODE';
  const relativeInquiryPath = `/inquiry?ref=${encodeURIComponent(displayCode)}`;
  const fullInquiryPreview = referralBaseUrl
    ? `${referralBaseUrl}${relativeInquiryPath}`
    : relativeInquiryPath;

  const handleGenerateCode = () => {
    const generated = buildPartnerCodeFromName(name);
    setCode(generated);
    clearFieldError('code');
  };

  const handleCopyPreviewLink = async () => {
    try {
      await navigator.clipboard.writeText(fullInquiryPreview);
      setCopiedPreview(true);
      toast.success(t('copiedToast', { code: displayCode }));
      setTimeout(() => {
        setCopiedPreview(false);
      }, 2000);
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  const executeReset = () => {
    setName('');
    setCode('');
    setPartnerType('FACILITATOR_AGENCY');
    setCountry('');
    setCommissionPercent('10');
    setIsActive(true);
    setNotes('');
    setContactName('');
    setContactEmail('');
    setPhoneCountryCode(defaultDialCode);
    setPhoneNumber('');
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = name.trim();
    const trimmedCode = code.trim().toUpperCase();
    const trimmedCountry = country.trim();
    const trimmedEmail = contactEmail.trim();

    const nextErrors: Partial<Record<PartnerFieldErrorKey, string>> = {};
    if (trimmedName.length < 2) nextErrors.name = tErrors('MISSING_REQUIRED_FIELD');
    if (trimmedCode.length < 3 || trimmedCode.length > 40 || !CODE_PATTERN.test(trimmedCode)) {
      nextErrors.code = t('codeHelper');
    }
    if (trimmedCountry.length < 2) nextErrors.country = tErrors('MISSING_REQUIRED_FIELD');
    if (!commissionValid) nextErrors.commissionPercent = tCreate('referralPartners.termsDesc');
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.contactEmail = tErrors('VALIDATION_ERROR');
    }
    if (combinedPhone && !PHONE_PATTERN.test(combinedPhone)) {
      nextErrors.contactPhone = tErrors('VALIDATION_ERROR');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast.error(tErrors('VALIDATION_ERROR'));
      return;
    }

    setConfirmCreateOpen(true);
  };

  const executeCreatePartner = async () => {
    const trimmedName = name.trim();
    const trimmedCode = code.trim().toUpperCase();
    const trimmedCountry = country.trim();
    const trimmedEmail = contactEmail.trim();

    setSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        code: trimmedCode,
        partnerType,
        country: trimmedCountry,
        contactName: contactName.trim() || null,
        contactEmail: trimmedEmail || null,
        contactPhone: combinedPhone || null,
        commissionPercent: safeCommissionPct,
        isActive,
        notes: notes.trim() || null,
      };

      const res = await fetch('/api/v1/referral-partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error ?? json, tErrors, t('saveFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      toast.success(t('createdSuccess', { name: trimmedName }));
      router.push('/admin/referral-partners');
    } catch (err) {
      console.error('Create referral partner error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSubmitting(false);
      setConfirmCreateOpen(false);
    }
  };

  const orgReady = Boolean(
    name.trim().length >= 2 &&
      code.trim().length >= 3 &&
      CODE_PATTERN.test(code.trim().toUpperCase()) &&
      partnerType &&
      country.trim().length >= 2
  );

  const checklistItems = [
    {
      id: 'org',
      label: tCreate('referralPartners.checkOrg'),
      done: orgReady,
      required: true,
    },
    {
      id: 'terms',
      label: tCreate('referralPartners.checkTerms'),
      done: commissionValid,
      required: true,
    },
    {
      id: 'contact',
      label: tCreate('referralPartners.checkContact'),
      done: Boolean(contactName.trim() || contactEmail.trim() || phoneNumber.trim()),
      required: false,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('referralPartners.title')}
        subtitle={tCreate('referralPartners.subtitle')}
        breadcrumbs={[
          { label: tCreate('common.adminCrumb'), href: '/admin/dashboard' },
          {
            label: tCreate('referralPartners.directoryCrumb'),
            href: '/admin/referral-partners',
          },
          { label: tLayout('breadcrumbs.createReferralPartner') },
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
              href="/admin/referral-partners"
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
          {/* 1. Organization Identity & Attribution Code */}
          <FormSectionCard
            icon={<Handshake className="w-4 h-4" />}
            title={tCreate('referralPartners.orgSection')}
            description={tCreate('referralPartners.orgDesc')}
            headerActions={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleGenerateCode}
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{tCreate('referralPartners.generateCodeBtn')}</span>
              </Button>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Input
                label={t('labelOrgName')}
                icon={<Building2 className="w-4 h-4" />}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError('name');
                }}
                placeholder={t('placeholderOrgName')}
                error={errors.name}
                maxLength={160}
                required
              />

              <Input
                label={t('labelCode')}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                  clearFieldError('code');
                }}
                placeholder={t('placeholderCode')}
                helperText={t('codeHelper')}
                error={errors.code}
                minLength={3}
                maxLength={40}
                className="font-mono uppercase"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Select
                label={t('labelType')}
                value={partnerType}
                onChange={setPartnerType}
                options={REFERRAL_PARTNER_TYPES.map((ptype) => ({
                  value: ptype,
                  label: getPartnerTypeLabel(ptype),
                }))}
                required
              />

              <Input
                label={t('labelCountry')}
                icon={<Globe className="w-4 h-4" />}
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value);
                  clearFieldError('country');
                }}
                placeholder={t('placeholderCountry')}
                error={errors.country}
                maxLength={100}
                required
              />
            </div>
          </FormSectionCard>

          {/* 2. Commission & Agreement Status */}
          <FormSectionCard
            icon={<Percent className="w-4 h-4" />}
            title={tCreate('referralPartners.termsSection')}
            description={tCreate('referralPartners.termsDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Input
                label={t('labelCommissionPct')}
                type="number"
                min={0}
                max={50}
                step="0.5"
                icon={<Percent className="w-4 h-4" />}
                value={commissionPercent}
                onChange={(e) => {
                  setCommissionPercent(e.target.value);
                  clearFieldError('commissionPercent');
                }}
                error={errors.commissionPercent}
                className="tabular-nums font-semibold"
                required
              />

              <div className="p-3.5 bg-surface-50 border border-surface-200 rounded-md space-y-1">
                <span className="text-xs font-medium text-surface-600 block">
                  {tCreate('referralPartners.feeExampleTitle')}
                </span>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-lg font-semibold tabular-nums text-primary-700">
                    $
                    {examplePayoutUsd.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <Badge variant="primary">{safeCommissionPct.toFixed(1)}%</Badge>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={notesId}
                className="block text-xs font-semibold text-surface-600"
              >
                {t('labelNotes')}
              </label>
              <textarea
                id={notesId}
                rows={3}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('placeholderNotes')}
                className="w-full px-3 py-2.5 bg-white border border-surface-400 hover:border-surface-600 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
              />
            </div>

            <label
              htmlFor={activeCheckboxId}
              className="flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-md border border-surface-200 bg-surface-50 cursor-pointer"
            >
              <input
                id={activeCheckboxId}
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-primary-600 rounded"
              />
              <span className="text-xs sm:text-sm font-medium text-surface-800">
                {t('activeCheckbox')}
              </span>
            </label>
          </FormSectionCard>

          {/* 3. Primary Liaison Contact */}
          <FormSectionCard
            icon={<UserCheck className="w-4 h-4" />}
            title={tCreate('referralPartners.contactSection')}
            description={tCreate('referralPartners.contactDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('labelContactName')}
                icon={<UserCheck className="w-4 h-4" />}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={t('placeholderContactName')}
                maxLength={120}
              />

              <Input
                label={t('labelContactEmail')}
                type="email"
                icon={<Mail className="w-4 h-4" />}
                value={contactEmail}
                onChange={(e) => {
                  setContactEmail(e.target.value);
                  clearFieldError('contactEmail');
                }}
                placeholder={t('placeholderContactEmail')}
                error={errors.contactEmail}
              />
            </div>

            <div className="max-w-md">
              <PhoneInput
                label={t('labelContactPhone')}
                countryCode={phoneCountryCode}
                onCountryCodeChange={(val) => {
                  setPhoneCountryCode(val);
                  clearFieldError('contactPhone');
                }}
                phoneNumber={phoneNumber}
                onPhoneNumberChange={(val) => {
                  setPhoneNumber(val);
                  clearFieldError('contactPhone');
                }}
                placeholder={tCreate('referralPartners.phonePlaceholder')}
                error={errors.contactPhone}
              />
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-surface-900">
                {tCreate('referralPartners.trackingLinkTitle')}
              </h2>
              <Badge variant={isActive ? 'success' : 'default'} dot>
                {isActive ? t('statusActive') : t('statusInactive')}
              </Badge>
            </div>

            <div className="p-4 rounded-md border border-surface-200 bg-surface-50/70 space-y-3">
              <div className="space-y-1">
                <p className="font-semibold text-surface-900 text-sm truncate">
                  {name.trim() || t('labelOrgName')}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={PARTNER_TYPE_BADGE[partnerType] || 'default'}>
                    {getPartnerTypeLabel(partnerType)}
                  </Badge>
                  {country.trim() && (
                    <span className="text-xs text-surface-600">{country.trim()}</span>
                  )}
                </div>
              </div>

              <div className="p-3 bg-white border border-surface-200 rounded-md space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-surface-600">
                  <Link2 className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{t('thAttributionLink')}</span>
                </div>
                <p className="text-xs font-mono text-primary-800 break-all bg-primary-50/60 border border-primary-200 rounded px-2.5 py-2">
                  {fullInquiryPreview}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  fullWidth
                  onClick={() => void handleCopyPreviewLink()}
                  disabled={code.trim().length < 3}
                >
                  {copiedPreview ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success-600" aria-hidden="true" />
                      <span>{t('copiedLink')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{relativeInquiryPath}</span>
                    </>
                  )}
                </Button>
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
              <span>{t('createPartnerBtn')}</span>
            </Button>

            <Link
              href="/admin/referral-partners"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs text-sm font-medium transition-colors"
            >
              {tCreate('common.cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmCreateOpen}
        title={t('createPartnerBtn')}
        message={t('modalSubtitle')}
        details={[
          { label: t('detailPartnerName'), value: name.trim() },
          {
            label: t('detailOrgCode'),
            value: `${getPartnerTypeLabel(partnerType)} · ${code.trim().toUpperCase()}`,
          },
          { label: t('labelCountry'), value: country.trim() },
          { label: t('labelCommissionPct'), value: `${safeCommissionPct.toFixed(1)}%` },
        ]}
        confirmLabel={t('createPartnerBtn')}
        variant="primary"
        loading={submitting}
        onConfirm={() => void executeCreatePartner()}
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
