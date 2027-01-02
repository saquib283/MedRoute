'use client';

/**
 * Afzal Healthcare — Follow-Up Due-Date Reminders Panel
 * Surfaces overdue, due-today, and upcoming post-return follow-ups on
 * Manager & Admin dashboards with 1-click localized WhatsApp deep-links
 * and (for Admin) an idempotent in-app reminder sweep trigger.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate } from '@/lib/i18n/format';
import { BellRing, CalendarClock, ExternalLink, MessageCircle, RefreshCw } from 'lucide-react';

interface ReminderItem {
  id: string;
  source: 'FOLLOW_UP_RECORD' | 'MILESTONE';
  caseId: string;
  patientName: string;
  title: string;
  dueAt: string;
  bucket: 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING';
  daysDelta: number;
  status: string;
  reminderSentAt: string | null;
  reminderCount: number;
  whatsappUrl: string | null;
}

interface RemindersSummary {
  overdue: number;
  dueToday: number;
  upcoming: number;
  total: number;
}

export function FollowUpRemindersPanel({ role }: { role: 'ADMIN' | 'MANAGER' }) {
  const locale = useLocale();
  const t = useTranslations('clinical.reminders');
  const [items, setItems] = useState<ReminderItem[]>([]);
  const [summary, setSummary] = useState<RemindersSummary>({
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [dispatching, setDispatching] = useState(false);

  const loadReminders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/reminders/follow-ups?windowDays=14');
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.success && json.data) {
        setItems(Array.isArray(json.data.reminders) ? json.data.reminders : []);
        if (json.data.summary) setSummary(json.data.summary);
      }
    } catch (err) {
      console.error('Failed to load follow-up reminders:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadReminders();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadReminders]);

  const handleDispatch = async () => {
    setDispatching(true);
    try {
      const res = await fetch('/api/v1/reminders/follow-ups/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ windowDays: 2 }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(t('dispatchErrorTitle'), json?.error?.message || t('dispatchErrorBody'));
        return;
      }
      const { dispatchedCount = 0, skippedRecentlySent = 0 } = json.data ?? {};
      toast.success(
        t('dispatchSuccessTitle'),
        t('dispatchSuccessBody', { sent: dispatchedCount, skipped: skippedRecentlySent })
      );
      await loadReminders();
    } catch {
      toast.error(t('dispatchErrorTitle'), t('dispatchErrorBody'));
    } finally {
      setDispatching(false);
    }
  };

  const caseBaseHref = role === 'ADMIN' ? '/admin/cases' : '/manager/cases';
  const visibleItems = items.slice(0, 6);

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="p-5 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-primary-50 border border-primary-200 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-primary-600" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-surface-900">{t('title')}</h2>
            <p className="text-xs text-surface-500 mt-0.5">{t('subtitle')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadReminders()}
            isLoading={loading}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('refresh')}
          </Button>
          {role === 'ADMIN' && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleDispatch()}
              isLoading={dispatching}
            >
              {t('sendSweep')}
            </Button>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-3 gap-px bg-surface-200 border-b border-surface-200">
        <div className="bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">
            {t('overdue')}
          </p>
          <p className={`text-xl font-bold tabular-nums mt-0.5 ${summary.overdue > 0 ? 'text-danger-700' : 'text-surface-900'}`}>
            {summary.overdue}
          </p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">
            {t('dueToday')}
          </p>
          <p className={`text-xl font-bold tabular-nums mt-0.5 ${summary.dueToday > 0 ? 'text-warning-700' : 'text-surface-900'}`}>
            {summary.dueToday}
          </p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">
            {t('upcoming')}
          </p>
          <p className="text-xl font-bold tabular-nums text-primary-700 mt-0.5">
            {summary.upcoming}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-sm text-surface-500">{t('loading')}</div>
      ) : visibleItems.length === 0 ? (
        <div className="p-6 flex items-center gap-3 text-sm text-surface-500">
          <CalendarClock className="w-4 h-4 text-surface-400 shrink-0" aria-hidden="true" />
          <span>{t('empty')}</span>
        </div>
      ) : (
        <div className="divide-y divide-surface-200">
          {visibleItems.map((item) => {
            const badgeVariant =
              item.bucket === 'OVERDUE'
                ? 'danger'
                : item.bucket === 'DUE_TODAY'
                ? 'warning'
                : 'info';
            const badgeText =
              item.bucket === 'OVERDUE'
                ? t('overdue')
                : item.bucket === 'DUE_TODAY'
                ? t('dueToday')
                : t('upcoming');

            return (
              <div
                key={`${item.source}-${item.id}`}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-surface-900 truncate">
                      {item.patientName}
                    </span>
                    <Badge variant={badgeVariant} size="sm" dot>
                      {badgeText}
                    </Badge>
                    {item.reminderCount > 0 && (
                      <span className="text-xs text-surface-500 tabular-nums">
                        {t('remindedCount', { count: item.reminderCount })}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-surface-600 mt-0.5 truncate">
                    {item.title} ·{' '}
                    <span className="tabular-nums">
                      {formatLocalizedDate(item.dueAt, locale)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.whatsappUrl && (
                    <a
                      href={item.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-md text-xs font-semibold border border-surface-300 bg-white text-surface-700 hover:bg-surface-50 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-success-700" aria-hidden="true" />
                      {t('whatsappRemind')}
                    </a>
                  )}
                  <Link
                    href={`${caseBaseHref}/${item.caseId}`}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-md text-xs font-semibold border border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-100 transition-colors"
                  >
                    {t('openCase')}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="px-5 py-2.5 bg-surface-50 border-t border-surface-200 text-xs text-surface-500">
        {t('channelNotice')}
      </div>
    </Card>
  );
}
