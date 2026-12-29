'use client';

/**
 * Afzal Healthcare — Admin Compose & Dispatch Email Campaign Workspace
 * Select an approved localized template, target role or active leads audience,
 * and broadcast immediately (with confirmation gate) or schedule dispatch.
 */

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Clock,
  Eye,
  Mail,
  Megaphone,
  Plus,
  Send,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageLoader } from '@/components/ui/PageLoader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';

interface EmailTemplate {
  id: string;
  name: string;
  locale?: string;
  subject: string;
  body: string;
  category: string;
}

const AUDIENCE_KEYS = [
  'ALL',
  'PATIENT',
  'MANAGER',
  'DOCTOR',
  'HOSPITAL',
  'HOTEL',
  'ADMIN',
  'LEADS_ACTIVE',
] as const;

const AUDIENCE_FALLBACKS: Record<string, string> = {
  HOSPITAL: 'All Hospitals',
  HOTEL: 'All Hotels',
};

function parseIstDateTimeInputToIso(istDateTime: string): string | null {
  const trimmed = istDateTime.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}:00+05:30`)
    : new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

type DeliveryMode = 'IMMEDIATE' | 'SCHEDULED';

export default function CreateEmailCampaignPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('admin.createPages.emailCampaigns');
  const tCommon = useTranslations('admin.createPages.common');
  const tLayout = useTranslations('admin.layout');
  const tCampaigns = useTranslations('admin.emailCampaigns');
  const tErrors = useTranslations('errors');

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);

  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [targetRole, setTargetRole] = useState<string>('ALL');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('IMMEDIATE');
  const [scheduledAt, setScheduledAt] = useState('');

  const [sending, setSending] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);

  useEffect(() => {
    let active = true;
    const loadTemplates = async () => {
      try {
        const res = await fetch('/api/v1/admin/email-templates?limit=100');
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.data?.templates)) {
          setTemplates(data.data.templates);
        }
      } catch {
        if (active) {
          toast.error(tCampaigns('loadTemplatesFailed'));
        }
      } finally {
        if (active) {
          setLoadingTemplates(false);
        }
      }
    };

    void loadTemplates();
    return () => {
      active = false;
    };
  }, [tCampaigns]);

  const selectedTemplate = useMemo(
    () => templates.find((item) => item.id === templateId) || null,
    [templates, templateId]
  );

  const sanitizedPreviewHtml = useMemo(
    () => (selectedTemplate ? sanitizeEmailHtml(selectedTemplate.body) : ''),
    [selectedTemplate]
  );

  const isDirty = useMemo(
    () =>
      !sending &&
      !submittedSuccessfully &&
      (name !== '' ||
        templateId !== '' ||
        targetRole !== 'ALL' ||
        deliveryMode !== 'IMMEDIATE' ||
        scheduledAt !== ''),
    [name, templateId, targetRole, deliveryMode, scheduledAt, sending, submittedSuccessfully]
  );

  useUnsavedChangesGuard(isDirty, tCommon('unsavedWarning'));

  const getAudienceLabel = (role: string) =>
    tCampaigns.has(`audiences.${role}`)
      ? tCampaigns(`audiences.${role}`)
      : AUDIENCE_FALLBACKS[role] || role;

  const scheduledAtIso = useMemo(
    () => (deliveryMode === 'SCHEDULED' && scheduledAt ? parseIstDateTimeInputToIso(scheduledAt) : null),
    [deliveryMode, scheduledAt]
  );

  const executeSend = async () => {
    setSending(true);
    try {
      const payload = {
        name: name.trim(),
        templateId,
        targetRole,
        scheduledAt: deliveryMode === 'SCHEDULED' ? scheduledAtIso : null,
      };
      const res = await fetch('/api/v1/admin/email-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(translateApiError(data.error ?? data, tErrors, tCampaigns('campaignFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      setConfirmSendOpen(false);
      if (data.data?.campaign?.scheduledAt) {
        toast.success(tCampaigns('scheduledSuccess'));
      } else {
        toast.success(tCampaigns('sentSuccess', { count: data.data?.campaign?.sentCount ?? 0 }));
      }
      router.push('/admin/email-campaigns');
    } catch {
      toast.error(tCampaigns('sendError'));
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(tCampaigns('enterNameError'));
      return;
    }
    if (!templateId) {
      toast.error(tCampaigns('selectTemplateError'));
      return;
    }
    if (deliveryMode === 'SCHEDULED' && !scheduledAtIso) {
      toast.error(tCampaigns('scheduledPlaceholder'));
      return;
    }
    setConfirmSendOpen(true);
  };

  const checklistItems = [
    {
      id: 'setup',
      label: t('checkSetup'),
      done: Boolean(name.trim() && targetRole),
      required: true,
    },
    {
      id: 'template',
      label: t('checkTemplate'),
      done: Boolean(templateId && selectedTemplate),
      required: true,
    },
    {
      id: 'delivery',
      label: t('checkDelivery'),
      done: deliveryMode === 'IMMEDIATE' || Boolean(scheduledAt),
      required: true,
    },
  ];

  if (loadingTemplates) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: tCommon('adminCrumb'), href: '/admin/dashboard' },
          { label: t('directoryCrumb'), href: '/admin/email-campaigns' },
          { label: tLayout('breadcrumbs.createEmailCampaign') },
        ]}
        actions={
          <Link
            href="/admin/email-campaigns"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{tCommon('backToList')}</span>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          <FormSectionCard
            icon={<Megaphone className="w-4 h-4" />}
            title={t('setupSection')}
            description={t('setupDesc')}
          >
            <Input
              label={tCampaigns('labelCampaignName').replace(/\s*\*+$/, '')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tCampaigns('placeholderCampaignName')}
              maxLength={200}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Select
                label={tCampaigns('labelTemplate').replace(/\s*\*+$/, '')}
                value={templateId}
                onChange={setTemplateId}
                searchable
                placeholder={tCampaigns('selectTemplatePlaceholder')}
                options={templates.map((tpl) => ({
                  value: tpl.id,
                  label: `${tpl.name} (${tpl.locale ? LOCALE_META[normalizeLocale(tpl.locale)].shortLabel : 'EN'} · ${tpl.category})`,
                  description: tpl.subject,
                }))}
                helperText={templates.length === 0 ? tCampaigns('noTemplatesHelper') : undefined}
                required
              />

              <Select
                label={tCampaigns('labelAudience').replace(/\s*\*+$/, '')}
                value={targetRole}
                onChange={setTargetRole}
                options={AUDIENCE_KEYS.map((key) => ({
                  value: key,
                  label: getAudienceLabel(key),
                }))}
                required
              />
            </div>
          </FormSectionCard>

          <FormSectionCard
            icon={<Clock className="w-4 h-4" />}
            title={t('deliverySection')}
            description={t('deliveryDesc')}
          >
            <div
              role="radiogroup"
              aria-label={t('deliverySection')}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <button
                type="button"
                role="radio"
                aria-checked={deliveryMode === 'IMMEDIATE'}
                onClick={() => {
                  setDeliveryMode('IMMEDIATE');
                  setScheduledAt('');
                }}
                className={`min-h-11 p-4 rounded-md border text-start transition-colors flex items-start gap-3 ${
                  deliveryMode === 'IMMEDIATE'
                    ? 'bg-primary-50/70 border-primary-500 ring-1 ring-primary-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <Send
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    deliveryMode === 'IMMEDIATE' ? 'text-primary-700' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {t('sendNowTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {t('sendNowDesc')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={deliveryMode === 'SCHEDULED'}
                onClick={() => setDeliveryMode('SCHEDULED')}
                className={`min-h-11 p-4 rounded-md border text-start transition-colors flex items-start gap-3 ${
                  deliveryMode === 'SCHEDULED'
                    ? 'bg-primary-50/70 border-primary-500 ring-1 ring-primary-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <CalendarClock
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    deliveryMode === 'SCHEDULED' ? 'text-primary-700' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {t('scheduleLaterTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {t('scheduleLaterDesc')}
                  </span>
                </div>
              </button>
            </div>

            {deliveryMode === 'SCHEDULED' && (
              <DatePicker
                label={tCampaigns('labelScheduledAt')}
                value={scheduledAt}
                onChange={setScheduledAt}
                showTimePicker={true}
                placeholder={tCampaigns('scheduledPlaceholder')}
                helperText={tCampaigns('scheduledHelper')}
                required
              />
            )}

            <div className="bg-warning-50 border border-warning-200 rounded-md px-4 py-3 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-warning-800">
                  {deliveryMode === 'SCHEDULED'
                    ? tCampaigns('warnScheduledTitle')
                    : tCampaigns('warnImmediateTitle')}
                </p>
                <p className="text-xs text-warning-700 mt-0.5 leading-relaxed tabular-nums">
                  {deliveryMode === 'SCHEDULED'
                    ? scheduledAtIso
                      ? tCampaigns('warnScheduledBody', {
                          date: formatLocalizedDate(scheduledAtIso, locale, 'dateTime'),
                        })
                      : t('scheduleLaterDesc')
                    : targetRole === 'LEADS_ACTIVE'
                      ? tCampaigns('warnLeadsBody')
                      : tCampaigns('warnUsersBody')}
                </p>
              </div>
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          {templates.length === 0 && (
            <Card className="border-warning-200 bg-warning-50/70 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-warning-900 leading-relaxed font-medium">
                  {t('noTemplatesNotice')}
                </p>
              </div>
              <Link
                href="/admin/email-templates/create"
                className="w-full min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t('createTemplateBtn')}</span>
              </Link>
            </Card>
          )}

          {/* Selected Template Live Preview */}
          <Card className="space-y-3.5">
            <div className="flex items-start gap-2.5 pb-3 border-b border-surface-200">
              <div className="p-1.5 rounded-md bg-primary-50 text-primary-700 shrink-0" aria-hidden="true">
                <Eye className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-surface-900">{t('previewTitle')}</h2>
                <p className="text-[13px] text-surface-500 mt-0.5">{t('previewSubtitle')}</p>
              </div>
            </div>

            {selectedTemplate ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedTemplate.locale && (
                    <Badge variant="default" size="sm">
                      {LOCALE_META[normalizeLocale(selectedTemplate.locale)].shortLabel}
                    </Badge>
                  )}
                  <Badge variant="primary" size="sm">
                    {selectedTemplate.category}
                  </Badge>
                </div>

                <div className="p-3 rounded-md bg-surface-50 border border-surface-200">
                  <p className="text-xs text-surface-500">{tCampaigns('subjectLabel')}</p>
                  <p className="text-sm font-semibold text-surface-900 mt-0.5 break-words">
                    {selectedTemplate.subject}
                  </p>
                </div>

                <div className="bg-white border border-surface-200 rounded-md overflow-hidden">
                  <iframe
                    sandbox=""
                    srcDoc={sanitizedPreviewHtml}
                    title={t('previewTitle')}
                    className="w-full h-[280px] border-0 bg-white"
                  />
                </div>
              </div>
            ) : (
              <div className="p-5 bg-surface-50 border border-dashed border-surface-300 rounded-md text-center space-y-2">
                <Mail className="w-5 h-5 text-surface-400 mx-auto" aria-hidden="true" />
                <p className="text-xs text-surface-500 leading-relaxed">
                  {t('noTemplateSelected')}
                </p>
              </div>
            )}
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
              isLoading={sending}
              disabled={sending || templates.length === 0}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>
                {deliveryMode === 'SCHEDULED'
                  ? tCampaigns('scheduleSubmitBtn')
                  : tCampaigns('reviewSendSubmitBtn')}
              </span>
            </Button>

            <Link
              href="/admin/email-campaigns"
              className="w-full min-h-11 inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {tCommon('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmSendOpen}
        title={
          deliveryMode === 'SCHEDULED'
            ? tCampaigns('warnScheduledTitle')
            : tCampaigns('confirmSendTitle')
        }
        message={
          deliveryMode === 'SCHEDULED'
            ? tCampaigns('warnScheduledBody', {
                date: scheduledAtIso
                  ? formatLocalizedDate(scheduledAtIso, locale, 'dateTime')
                  : '',
              })
            : tCampaigns('confirmSendMsg', {
                name: name.trim(),
                templateName: selectedTemplate?.name || tCampaigns('selectedTemplateFallback'),
                subject: selectedTemplate?.subject || '',
                audience: getAudienceLabel(targetRole),
              })
        }
        details={[
          { label: tCampaigns('detailName'), value: name.trim() },
          {
            label: tCampaigns('detailTemplate'),
            value: selectedTemplate?.name || tCampaigns('selectedTemplateFallback'),
          },
          { label: tCampaigns('detailAudience'), value: getAudienceLabel(targetRole) },
          ...(deliveryMode === 'SCHEDULED' && scheduledAtIso
            ? [
                {
                  label: tCampaigns('labelScheduledAt'),
                  value: formatLocalizedDate(scheduledAtIso, locale, 'dateTime'),
                },
              ]
            : []),
        ]}
        confirmLabel={
          deliveryMode === 'SCHEDULED'
            ? tCampaigns('scheduleSubmitBtn')
            : tCampaigns('confirmSendBtn')
        }
        variant={deliveryMode === 'SCHEDULED' ? 'warning' : 'primary'}
        loading={sending}
        onConfirm={() => void executeSend()}
        onCancel={() => setConfirmSendOpen(false)}
      />
    </div>
  );
}
