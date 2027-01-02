'use client';

/**
 * Afzal Healthcare — Admin Email Campaigns
 * Create & send campaigns using templates, target specific audiences,
 * view campaign history with status tracking.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { Eye, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';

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

export default function EmailCampaignsPage() {
  const t = useTranslations('admin.emailCampaigns');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const getStatusLabel = (status: string) =>
    t.has(`statuses.${status}`) ? t(`statuses.${status}`) : status;
  const getAudienceLabel = (role: string) =>
    t.has(`audiences.${role}`) ? t(`audiences.${role}`) : role;
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [processingQueued, setProcessingQueued] = useState(false);

  // Detail view
  const [viewingCampaign, setViewingCampaign] = useState<Campaign | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });
  const [cancelling, setCancelling] = useState(false);
  const [confirmProcessQueuedOpen, setConfirmProcessQueuedOpen] = useState(false);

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

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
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
          <Link
            href="/admin/email-campaigns/create"
            className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 shadow-2xs text-sm font-medium transition-colors"
          >
            {t('newCampaignBtn')}
          </Link>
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
        <Button
          variant="secondary"
          size="sm"
          isLoading={processingQueued}
          onClick={() => setConfirmProcessQueuedOpen(true)}
        >
          {t('processDueBtn')}
        </Button>
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thCampaign')}</TableHead>
                <TableHead className="px-5">{t('thAudience')}</TableHead>
                <TableHead className="px-5">{t('thStatus')}</TableHead>
                <TableHead align="end" className="px-5">{t('thSent')}</TableHead>
                <TableHead align="end" className="px-5">{t('detailFailedCount')}</TableHead>
                <TableHead className="px-5">{t('thDate')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={7} align="center" className="px-5 py-12 text-surface-500">{t('empty')}</TableCell>
                </TableRow>
              ) : (
                campaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell dataLabel={t('thCampaign')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-900">{c.name}</p>
                        <p className="text-xs text-surface-500">{c.template.name}</p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thAudience')} className="px-5 py-3.5"><Badge variant={c.targetRole === 'LEADS_ACTIVE' ? 'primary' : 'default'}>{getAudienceLabel(c.targetRole)}</Badge></TableCell>
                    <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5"><Badge variant={STATUS_VARIANTS[c.status] || 'default'} dot>{getStatusLabel(c.status)}</Badge></TableCell>
                    <TableCell dataLabel={t('thSent')} align="end" numeric className="px-5 py-3.5 text-surface-700 font-medium">{c.sentCount}</TableCell>
                    <TableCell dataLabel={t('detailFailedCount')} align="end" numeric className={`px-5 py-3.5 font-medium ${c.failedCount > 0 ? 'text-danger-600' : 'text-surface-500'}`}>{c.failedCount}</TableCell>
                    <TableCell dataLabel={t('thDate')} numeric className="px-5 py-3.5 text-surface-500 text-xs">
                      {c.sentAt
                        ? formatLocalizedDate(c.sentAt, locale, 'dateTime')
                        : c.scheduledAt
                          ? t('scheduledPrefix', { date: formatLocalizedDate(c.scheduledAt, locale, 'dateTime') })
                          : formatLocalizedDate(c.createdAt, locale, 'short')}
                    </TableCell>
                    <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                      <RowActionsMenu
                        ariaLabel={`${t('thActions')} — ${c.name}`}
                        items={[
                          {
                            key: 'view',
                            label: t('viewBtn'),
                            icon: <Eye className="w-4 h-4 text-surface-600" />,
                            onClick: () => setViewingCampaign(c),
                          },
                          ...(c.status === 'QUEUED'
                            ? [
                                {
                                  key: 'cancel',
                                  label: t('cancelBtn'),
                                  icon: <XCircle className="w-4 h-4 text-danger-600" />,
                                  variant: 'danger' as const,
                                  dividerBefore: true,
                                  onClick: () => handleCancel(c.id, c.name),
                                } satisfies RowActionItem,
                              ]
                            : []),
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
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
            value:
              queuedCampaigns.length > 0
                ? t('queuedCountValue', {
                    count: queuedCampaigns.length,
                    preview: `${queuedCampaigns.slice(0, 2).map((c) => c.name).join(', ')}${queuedCampaigns.length > 2 ? ', …' : ''}`,
                  })
                : t('scopeAll'),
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
