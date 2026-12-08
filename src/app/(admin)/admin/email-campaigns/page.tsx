'use client';

/**
 * Afzal Healthcare — Admin Email Campaigns
 * Create & send campaigns using templates, target specific audiences,
 * view campaign history with status tracking.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';
import { AlertTriangle } from 'lucide-react';

interface EmailTemplate {
  id: string;
  name: string;
  locale?: string;
  subject: string;
  body: string;
  category: string;
}

interface Campaign {
  id: string;
  name: string;
  templateId: string;
  targetRole: string;
  status: string;
  sentCount: number;
  failedCount: number;
  sentAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  template: { name: string; subject: string; category: string };
}

const STATUS_VARIANTS: Record<string, 'primary' | 'success' | 'warning' | 'danger' | 'default'> = {
  DRAFT: 'default',
  QUEUED: 'warning',
  SENT: 'success',
  FAILED: 'danger',
};

const AUDIENCE_KEYS = ['ALL', 'PATIENT', 'MANAGER', 'DOCTOR', 'ADMIN', 'LEADS_ACTIVE'] as const;

export default function EmailCampaignsPage() {
  const t = useTranslations('admin.emailCampaigns');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const getStatusLabel = (status: string) =>
    t.has(`statuses.${status}`) ? t(`statuses.${status}`) : status;
  const getAudienceLabel = (role: string) =>
    t.has(`audiences.${role}`) ? t(`audiences.${role}`) : role;
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // New Campaign modal
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: '', templateId: '', targetRole: 'ALL', scheduledAt: '' });
  const [sending, setSending] = useState(false);
  const [processingQueued, setProcessingQueued] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplate | null>(null);

  // Detail view
  const [viewingCampaign, setViewingCampaign] = useState<Campaign | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });
  const [cancelling, setCancelling] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [confirmProcessQueuedOpen, setConfirmProcessQueuedOpen] = useState(false);
  const campaignNameId = useId();

  const fetchCampaigns = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/v1/admin/email-campaigns?${params}`);
      const data = await res.json();
      if (data.success) {
        setCampaigns(data.data.campaigns);
        setPagination(data.data.pagination);
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, t]);

  useEffect(() => {
    queueMicrotask(() => {
      void fetchCampaigns();
    });
  }, [fetchCampaigns]);

  const fetchTemplates = async () => {
    try {
      const res = await fetch('/api/v1/admin/email-templates?limit=100');
      const data = await res.json();
      if (data.success) setTemplates(data.data.templates);
    } catch {
      toast.error(t('loadTemplatesFailed'));
    }
  };

  const openNewCampaign = () => {
    setForm({ name: '', templateId: '', targetRole: 'ALL', scheduledAt: '' });
    setSelectedTemplate(null);
    fetchTemplates();
    setShowModal(true);
  };

  const handleTemplateSelect = (templateId: string) => {
    setForm({ ...form, templateId });
    const tpl = templates.find((item) => item.id === templateId) || null;
    setSelectedTemplate(tpl);
  };

  const executeSend = async () => {
    setSending(true);
    try {
      const payload = {
        ...form,
        scheduledAt: form.scheduledAt || null,
      };
      const res = await fetch('/api/v1/admin/email-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('campaignFailed')));
        return;
      }

      if (data.data.campaign.scheduledAt) {
        toast.success(t('scheduledSuccess'));
      } else {
        toast.success(t('sentSuccess', { count: data.data.campaign.sentCount }));
      }

      setConfirmSendOpen(false);
      setShowModal(false);
      fetchCampaigns(pagination.page);
    } catch {
      toast.error(t('sendError'));
    } finally {
      setSending(false);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.templateId) {
      toast.error(t('selectTemplateError'));
      return;
    }
    if (!form.name.trim()) {
      toast.error(t('enterNameError'));
      return;
    }
    if (!form.scheduledAt) {
      setConfirmSendOpen(true);
      return;
    }
    void executeSend();
  };

  const handleCancel = (id: string, name: string) => {
    setCancelConfirm({ open: true, id, name });
  };

  const executeCancel = async () => {
    if (!cancelConfirm.id) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/v1/admin/email-campaigns?id=${cancelConfirm.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast.success(t('cancelSuccess'));
        setCancelConfirm({ open: false, id: '', name: '' });
        fetchCampaigns(pagination.page);
      } else {
        toast.error(translateApiError(data.error, tErrors, t('cancelFailed')));
      }
    } catch {
      toast.error(t('cancelError'));
    } finally {
      setCancelling(false);
    }
  };

  const handleProcessQueued = async () => {
    setProcessingQueued(true);
    try {
      const res = await fetch('/api/v1/admin/email-campaigns', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PROCESS_QUEUED' }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('processFailed')));
        return;
      }
      const { processedCampaigns, notificationsCreated } = data.data;
      if (processedCampaigns > 0) {
        toast.success(
          t('processSuccess', { campaigns: processedCampaigns, notifications: notificationsCreated })
        );
      } else {
        toast.info(t('noDueQueued'));
      }
      fetchCampaigns(pagination.page);
    } catch {
      toast.error(t('processFailed'));
    } finally {
      setProcessingQueued(false);
      setConfirmProcessQueuedOpen(false);
    }
  };

  const queuedCampaigns = campaigns.filter((c) => c.status === 'QUEUED');
  const hasQueuedCampaigns = queuedCampaigns.length > 0;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/email-templates"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('templatesLink')}
          </Link>
          <Link
            href="/admin/notifications"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('notificationsLink')}
          </Link>
          <Button onClick={openNewCampaign}>{t('newCampaignBtn')}</Button>
        </div>
      </div>

      <Card padding="sm" className="flex flex-col sm:flex-row sm:items-center gap-3">
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: t('allStatuses') },
            { value: 'DRAFT', label: getStatusLabel('DRAFT') },
            { value: 'QUEUED', label: getStatusLabel('QUEUED') },
            { value: 'SENT', label: getStatusLabel('SENT') },
            { value: 'FAILED', label: getStatusLabel('FAILED') }
          ]}
          placeholder={t('allStatuses')}
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchCampaigns()}>{t('refreshBtn')}</Button>
        {hasQueuedCampaigns && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={processingQueued}
            onClick={() => setConfirmProcessQueuedOpen(true)}
          >
            {t('processDueBtn')}
          </Button>
        )}
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-200 bg-surface-100">
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thCampaign')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thTemplate')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thAudience')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thStatus')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thSent')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thDate')}</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {campaigns.length === 0 ? (
                  <tr><td colSpan={7} className="px-5 py-12 text-center text-surface-500">{t('empty')}</td></tr>
                ) : (
                  campaigns.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-100/60 transition-colors">
                      <td className="px-5 py-3.5 font-medium text-surface-900">{c.name}</td>
                      <td className="px-5 py-3.5 text-surface-600">{c.template.name}</td>
                      <td className="px-5 py-3.5"><Badge variant={c.targetRole === 'LEADS_ACTIVE' ? 'primary' : 'default'}>{getAudienceLabel(c.targetRole)}</Badge></td>
                      <td className="px-5 py-3.5"><Badge variant={STATUS_VARIANTS[c.status] || 'default'} dot>{getStatusLabel(c.status)}</Badge></td>
                      <td className="px-5 py-3.5 text-surface-600 font-medium tabular-nums">{c.sentCount}</td>
                      <td className="px-5 py-3.5 text-surface-500 text-xs tabular-nums">
                        {c.sentAt
                          ? formatLocalizedDate(c.sentAt, locale, 'dateTime')
                          : c.scheduledAt
                            ? t('scheduledPrefix', { date: formatLocalizedDate(c.scheduledAt, locale, 'dateTime') })
                            : formatLocalizedDate(c.createdAt, locale, 'short')}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setViewingCampaign(c)}>{t('viewBtn')}</Button>
                          {c.status === 'QUEUED' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-danger-600 hover:text-danger-700"
                              onClick={() => handleCancel(c.id, c.name)}
                            >
                              {t('cancelBtn')}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">{t('pageOf', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchCampaigns(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchCampaigns(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>

      {/* New Campaign Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        preventClose={sending || confirmSendOpen}
        title={t('modalTitle')}
        subtitle={t('modalSubtitle')}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSend} className="space-y-5">
          <div className="space-y-1.5">
            <label htmlFor={campaignNameId} className="block text-xs font-medium text-surface-700">
              {t('labelCampaignName')}
            </label>
            <input
              id={campaignNameId}
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              placeholder={t('placeholderCampaignName')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label={t('labelTemplate')}
              value={form.templateId}
              onChange={handleTemplateSelect}
              options={[
                { value: '', label: t('selectTemplatePlaceholder') },
                ...templates.map((tpl) => ({
                  value: tpl.id,
                  label: `${tpl.name} (${tpl.locale ? LOCALE_META[normalizeLocale(tpl.locale)].shortLabel : 'EN'} · ${tpl.category})`,
                }))
              ]}
              required
              helperText={templates.length === 0 ? t('noTemplatesHelper') : undefined}
            />

            <Select
              label={t('labelAudience')}
              value={form.targetRole}
              onChange={(val) => setForm({ ...form, targetRole: val })}
              options={AUDIENCE_KEYS.map((key) => ({ value: key, label: getAudienceLabel(key) }))}
              required
            />
          </div>

          <DatePicker
            label={t('labelScheduledAt')}
            value={form.scheduledAt}
            onChange={(scheduledAt) => setForm({ ...form, scheduledAt })}
            showTimePicker={true}
            placeholder={t('scheduledPlaceholder')}
            helperText={t('scheduledHelper')}
          />

          {/* Template Preview */}
          {selectedTemplate && (
            <div className="border border-surface-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-surface-100 border-b border-surface-200 flex items-center justify-between">
                <span className="text-xs font-medium text-surface-700">{t('templatePreviewLabel')}</span>
                <div className="flex items-center gap-1.5">
                  {selectedTemplate.locale && (
                    <Badge variant="default" size="sm">{LOCALE_META[normalizeLocale(selectedTemplate.locale)].shortLabel}</Badge>
                  )}
                  <Badge variant="primary" size="sm">{selectedTemplate.category}</Badge>
                </div>
              </div>
              <div className="px-4 py-2 border-b border-surface-200 bg-white">
                <p className="text-xs text-surface-500">{t('subjectLabel')} <span className="font-medium text-surface-800">{selectedTemplate.subject}</span></p>
              </div>
              <div className="p-4 bg-white max-h-[200px] overflow-y-auto text-sm">
                <div dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(selectedTemplate.body) }} />
              </div>
            </div>
          )}

          <div className="bg-warning-50 border border-warning-200 rounded-md px-4 py-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-warning-800">
                {form.scheduledAt ? t('warnScheduledTitle') : t('warnImmediateTitle')}
              </p>
              <p className="text-xs text-warning-700 mt-0.5">
                {form.scheduledAt
                  ? t('warnScheduledBody', { date: formatLocalizedDate(form.scheduledAt, locale, 'dateTime') })
                  : form.targetRole === 'LEADS_ACTIVE'
                    ? t('warnLeadsBody')
                    : t('warnUsersBody')}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>{t('cancelBtn')}</Button>
            <Button type="submit" className="flex-1" isLoading={sending}>
              {form.scheduledAt ? t('scheduleSubmitBtn') : t('reviewSendSubmitBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Campaign Detail View */}
      <Modal
        open={Boolean(viewingCampaign)}
        onClose={() => setViewingCampaign(null)}
        title={t('detailTitle')}
        maxWidthClass="max-w-md"
      >
        {viewingCampaign && (
          <div className="space-y-4">
            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-surface-500">{t('detailName')}</p>
                <p className="text-sm font-medium text-surface-900 mt-0.5">{viewingCampaign.name}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-medium text-surface-500">{t('detailTemplate')}</p>
                  <p className="text-sm text-surface-700 mt-0.5">{viewingCampaign.template.name}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-surface-500">{t('detailAudience')}</p>
                  <p className="text-sm text-surface-700 mt-0.5">{getAudienceLabel(viewingCampaign.targetRole)}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md text-center">
                  <p className="text-lg font-semibold tabular-nums text-surface-900">{viewingCampaign.sentCount}</p>
                  <p className="text-xs text-surface-500 font-medium">{t('detailSentCount')}</p>
                </div>
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md text-center">
                  <p className="text-lg font-semibold tabular-nums text-surface-900">{viewingCampaign.failedCount}</p>
                  <p className="text-xs text-surface-500 font-medium">{t('detailFailedCount')}</p>
                </div>
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md flex items-center justify-center">
                  <Badge variant={STATUS_VARIANTS[viewingCampaign.status] || 'default'} dot>
                    {getStatusLabel(viewingCampaign.status)}
                  </Badge>
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-surface-500">{t('detailSentAt')}</p>
                <p className="text-sm text-surface-700 tabular-nums mt-0.5">
                  {viewingCampaign.sentAt ? formatLocalizedDate(viewingCampaign.sentAt, locale, 'dateTime') : t('notYetSent')}
                </p>
              </div>
            </div>
            <Button variant="secondary" fullWidth onClick={() => setViewingCampaign(null)}>{t('closeBtn')}</Button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmSendOpen}
        title={t('confirmSendTitle')}
        message={t('confirmSendMsg', {
          name: form.name.trim(),
          templateName: selectedTemplate?.name || t('selectedTemplateFallback'),
          subject: selectedTemplate?.subject || '',
          audience: getAudienceLabel(form.targetRole),
        })}
        confirmLabel={t('confirmSendBtn')}
        variant="primary"
        loading={sending}
        onConfirm={() => void executeSend()}
        onCancel={() => setConfirmSendOpen(false)}
      />

      <ConfirmDialog
        open={cancelConfirm.open}
        title={t('confirmCancelTitle')}
        message={t('confirmCancelMsg', { name: cancelConfirm.name })}
        confirmLabel={t('confirmCancelBtn')}
        variant="danger"
        loading={cancelling}
        onConfirm={executeCancel}
        onCancel={() => setCancelConfirm({ open: false, id: '', name: '' })}
      />

      <ConfirmDialog
        open={confirmProcessQueuedOpen}
        title={t('confirmProcessTitle')}
        message={t('confirmProcessMsg')}
        details={[
          {
            label: t('queuedCountLabel'),
            value: t('queuedCountValue', {
              count: queuedCampaigns.length,
              preview: `${queuedCampaigns.slice(0, 2).map((c) => c.name).join(', ')}${queuedCampaigns.length > 2 ? ', …' : ''}`,
            }),
          },
          {
            label: t('processingScopeLabel'),
            value: statusFilter
              ? t('scopeFiltered', { status: getStatusLabel(statusFilter) })
              : t('scopeAll'),
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('processDueBtn')}
        variant="warning"
        loading={processingQueued}
        onConfirm={() => void handleProcessQueued()}
        onCancel={() => setConfirmProcessQueuedOpen(false)}
      />
    </div>
  );
}
