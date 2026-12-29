'use client';

/**
 * Afzal Healthcare — Admin Notification Management
 * Draft and send broadcast notifications (email/SMS/in-app) to platform roles, view history logs.
 */

import { useState, useEffect, useCallback, useId, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';

interface NotificationLog {
  id: string;
  title: string;
  body: string;
  channel: string;
  isRead: boolean;
  sentAt: string;
  triggerEvent: string | null;
  user: { fullName: string; role: string; email: string };
}

const KNOWN_CHANNELS = new Set(['IN_APP', 'EMAIL', 'SMS']);

export default function AdminNotificationsPage() {
  const locale = useLocale();
  const t = useTranslations('admin.notifications');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const roleOptions = useMemo(
    () => [
      { value: 'ALL', label: t('roles.ALL') },
      { value: 'PATIENT', label: t('roles.PATIENT') },
      { value: 'MANAGER', label: t('roles.MANAGER') },
      { value: 'DOCTOR', label: t('roles.DOCTOR') },
      {
        value: 'HOSPITAL',
        label: t.has('roles.HOSPITAL')
          ? t('roles.HOSPITAL')
          : localizeEnumLabel('HOSPITAL', tEnums, 'role'),
      },
      {
        value: 'HOTEL',
        label: t.has('roles.HOTEL')
          ? t('roles.HOTEL')
          : localizeEnumLabel('HOTEL', tEnums, 'role'),
      },
      { value: 'ADMIN', label: t('roles.ADMIN') },
    ],
    [t, tEnums]
  );

  const channelOptions = useMemo(
    () => [
      { value: 'IN_APP', label: t('channels.IN_APP') },
      { value: 'EMAIL', label: t('channels.EMAIL') },
      { value: 'SMS', label: t('channels.SMS') },
    ],
    [t]
  );

  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // Form State
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState('ALL');
  const [channel, setChannel] = useState('IN_APP');
  const [sending, setSending] = useState(false);
  const [confirmBroadcastOpen, setConfirmBroadcastOpen] = useState(false);
  const titleInputId = useId();
  const messageInputId = useId();

  const fetchLogs = useCallback(async (page = 1) => {
    setLoadingLogs(true);
    try {
      const res = await fetch(`/api/v1/admin/notifications?page=${page}&limit=15`);
      const data = await res.json();
      if (data.success) {
        setLogs(data.data.notifications);
        setPagination(data.data.pagination);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoadingLogs(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  const handleBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error(t('requiredError'));
      return;
    }
    setConfirmBroadcastOpen(true);
  };

  const executeBroadcast = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/v1/admin/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          body: message,
          channel,
          targetRole,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data, tErrors, t('sendFailed')));
        return;
      }
      if (data.data.deliveryMode === 'QUEUED_NO_PROVIDER') {
        toast.info(
          t.has('queuedSuccess')
            ? t('queuedSuccess', { count: data.data.sentCount })
            : `Queued ${data.data.sentCount} ${selectedChannelLabel} record(s) — no external delivery provider is configured.`
        );
      } else {
        toast.success(t('sendSuccess', { count: data.data.sentCount }));
      }
      setTitle('');
      setMessage('');
      fetchLogs(1);
    } catch {
      toast.error(t('sendError'));
    } finally {
      setSending(false);
      setConfirmBroadcastOpen(false);
    }
  };

  const selectedAudienceLabel =
    roleOptions.find((r) => r.value === targetRole)?.label || targetRole;
  const selectedChannelLabel =
    channelOptions.find((c) => c.value === channel)?.label || channel;
  const isGlobalBroadcast = targetRole === 'ALL';

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-[13px] sm:text-sm text-surface-500 mt-1 leading-relaxed">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/email-campaigns"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('campaignsLink')}
          </Link>
          <Link
            href="/admin/settings"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('settingsLink')}
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Broadcast Form */}
        <Card padding="lg" className="lg:col-span-1">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 mb-4">{t('formTitle')}</h2>
          <form onSubmit={handleBroadcast} className="space-y-4">
            <Select
              label={t('audienceLabel')}
              value={targetRole}
              onChange={setTargetRole}
              options={roleOptions}
              required
            />

            <Select
              label={t('channelLabel')}
              value={channel}
              onChange={setChannel}
              options={channelOptions}
              required
            />

            <div className="space-y-1.5">
              <label htmlFor={titleInputId} className="block text-xs font-semibold text-surface-600">{t('alertTitleLabel')}</label>
              <input
                id={titleInputId}
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('alertTitlePlaceholder')}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={messageInputId} className="block text-xs font-semibold text-surface-600">{t('messageLabel')}</label>
              <textarea
                id={messageInputId}
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t('messagePlaceholder')}
                className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <Button type="submit" className="w-full" isLoading={sending}>
              {t('sendBtn')}
            </Button>
          </form>
        </Card>

        {/* Broadcast History Logs */}
        <Card padding="none" className="overflow-hidden lg:col-span-2">
          <div className="px-5 py-4 border-b border-surface-200">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('logsTitle')}</h2>
            <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('logsSubtitle')}</p>
          </div>

          {loadingLogs ? (
            <div className="flex items-center justify-center py-16">
              <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : logs.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-surface-500">
              {t('emptyLogs')}
            </div>
          ) : (
            <div className="divide-y divide-surface-200">
              {logs.map((log) => (
                <div key={log.id} className="p-5 flex items-start gap-3.5 hover:bg-surface-100/60 transition-colors">
                  <div className="w-8 h-8 rounded-full bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 font-semibold text-xs shrink-0 mt-0.5">
                    {log.user.fullName.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-surface-900">{log.title}</p>
                      <Badge variant="default" size="sm">
                        {KNOWN_CHANNELS.has(log.channel)
                          ? t(`channels.${log.channel}`)
                          : localizeEnumLabel(log.channel, tEnums, 'label')}
                      </Badge>
                      {log.triggerEvent && (
                        <Badge variant="primary" size="sm">
                          {localizeEnumLabel(log.triggerEvent, tEnums, 'label')}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-surface-600 mt-1 line-clamp-2" title={log.body}>
                      {log.body}
                    </p>
                    <p className="text-xs text-surface-500 tabular-nums mt-2">
                      {t('toPrefix')} <span className="font-medium text-surface-700">{log.user.fullName}</span> (
                      {localizeEnumLabel(log.user.role, tEnums, 'role')}) ·{' '}
                      {formatLocalizedDate(log.sentAt, locale, 'dateTime')}
                    </p>
                  </div>
                  {log.channel !== 'IN_APP' ? (
                    <Badge variant="warning" size="sm" className="shrink-0">
                      {t.has('queuedNoProviderBadge')
                        ? t('queuedNoProviderBadge')
                        : 'Queued (No Provider)'}
                    </Badge>
                  ) : (
                    <Badge variant={log.isRead ? 'success' : 'default'} size="sm" className="shrink-0">
                      {log.isRead ? t('readBadge') : t('deliveredBadge')}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          )}
          {pagination.totalPages > 1 && (
            <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm bg-surface-100">
              <span className="text-surface-500 tabular-nums">
                {t('paginationSummary', {
                  page: pagination.page,
                  totalPages: pagination.totalPages,
                  total: pagination.total,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchLogs(pagination.page - 1)}
                >
                  {t('previousBtn')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => fetchLogs(pagination.page + 1)}
                >
                  {t('nextBtn')}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmBroadcastOpen}
        title={isGlobalBroadcast ? t('confirmGlobalTitle') : t('confirmRoleTitle')}
        message={
          isGlobalBroadcast ? t('confirmGlobalMsg') : t('confirmRoleMsg')
        }
        details={[
          { label: t('detailAudience'), value: selectedAudienceLabel },
          {
            label: t('detailPriorityChannel'),
            value: `${isGlobalBroadcast ? t('scopeGlobal') : t('scopeRole')} · ${selectedChannelLabel}`,
          },
          { label: t('detailAlertTitle'), value: title.trim() },
          {
            label: t('detailPreview'),
            value:
              message.trim().length > 140
                ? `${message.trim().slice(0, 140)}…`
                : message.trim(),
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmBtn')}
        variant={isGlobalBroadcast ? 'danger' : 'warning'}
        loading={sending}
        onConfirm={() => void executeBroadcast()}
        onCancel={() => setConfirmBroadcastOpen(false)}
      />
    </div>
  );
}
