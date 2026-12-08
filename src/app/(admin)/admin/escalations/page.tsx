'use client';

/**
 * Afzal Healthcare — Escalation Queue
 * Cases with escalation notes that need admin attention.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';

interface Escalation {
  id: string;
  status: string;
  isUrgent: boolean;
  escalationNote: string | null;
  createdAt: string;
  patient: { user: { fullName: string; email: string } };
  manager: { fullName: string } | null;
}

export default function AdminEscalationsPage() {
  const locale = useLocale();
  const t = useTranslations('admin.escalations');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  const [resolveConfirm, setResolveConfirm] = useState<{ open: boolean; id: string; name: string }>({ open: false, id: '', name: '' });
  const [resolving, setResolving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);

  const filteredEscalations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return escalations.filter((item) => {
      if (urgentOnly && !item.isUrgent) return false;
      if (!q) return true;
      return (
        item.patient.user.fullName.toLowerCase().includes(q) ||
        item.patient.user.email.toLowerCase().includes(q) ||
        (item.manager?.fullName || '').toLowerCase().includes(q) ||
        (item.escalationNote || '').toLowerCase().includes(q)
      );
    });
  }, [escalations, searchQuery, urgentOnly]);

  const fetchEscalations = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/escalations?page=${page}&limit=15`);
      const data = await res.json();
      if (data.success) { setEscalations(data.data.escalations); setPagination(data.data.pagination); }
    } catch (err) { console.error(err); } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchEscalations();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchEscalations]);

  const handleResolve = async () => {
    setResolving(true);
    try {
      const res = await fetch('/api/v1/admin/escalations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: resolveConfirm.id, clearEscalation: true }),
      });
      const data = await res.json();
      if (!data.success) { toast.error(translateApiError(data, tErrors, t('resolveFailed'))); return; }
      toast.success(t('resolveSuccess'));
      setResolveConfirm({ open: false, id: '', name: '' });
      fetchEscalations(pagination.page);
    } catch { toast.error(t('resolveFailed')); } finally { setResolving(false); }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
      </div>

      <Card padding="sm" className="flex flex-col sm:flex-row sm:items-center gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
        />
        <label className="inline-flex items-center gap-2 min-h-11 px-3 rounded-md border border-surface-300 bg-white text-xs font-medium text-surface-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={urgentOnly}
            onChange={(e) => setUrgentOnly(e.target.checked)}
            className="w-4 h-4 rounded accent-primary-600"
          />
          <span>{t('urgentOnly')}</span>
        </label>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16"><div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : filteredEscalations.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <div className="w-10 h-10 rounded-md bg-success-50 border border-success-200 flex items-center justify-center mx-auto mb-3">
              <svg className="w-5 h-5 text-success-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            </div>
            <p className="text-sm font-semibold text-surface-900">
              {escalations.length === 0 ? t('emptyTitle') : t('emptyFilteredTitle')}
            </p>
            <p className="text-xs text-surface-500 mt-1">
              {escalations.length === 0
                ? t('emptyDesc')
                : t('emptyFilteredDesc')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-surface-200">
            {filteredEscalations.map((e) => (
              <div key={e.id} className="px-5 py-4 hover:bg-surface-100/60 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="text-sm font-semibold text-surface-900">{e.patient.user.fullName}</p>
                      {e.isUrgent && <Badge variant="danger" dot>{t('urgentBadge')}</Badge>}
                      <Badge variant="default">{localizeEnumLabel(e.status, tEnums, 'status')}</Badge>
                    </div>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {t('coordinatorMeta', {
                        name: e.manager?.fullName || t('unassigned'),
                        date: formatLocalizedDate(e.createdAt, locale, 'short'),
                      })}
                    </p>
                    {e.escalationNote && (
                      <div className="mt-2.5 p-3 bg-warning-50 border border-warning-200 rounded-md">
                        <p className="text-xs font-medium text-warning-700 mb-0.5">{t('escalationNoteLabel')}</p>
                        <p className="text-sm text-warning-800">{e.escalationNote}</p>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/admin/cases/${e.id}`}
                      className="inline-flex items-center justify-center min-h-11 px-3 rounded-md bg-white border border-surface-400 hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                    >
                      {t('openCaseBtn')}
                    </Link>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setResolveConfirm({ open: true, id: e.id, name: e.patient.user.fullName })}
                    >
                      {t('resolveBtn')}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">
              {t('pageOf', { page: pagination.page, totalPages: pagination.totalPages })}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchEscalations(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchEscalations(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={resolveConfirm.open}
        title={t('confirmTitle')}
        message={t('confirmMessage', { name: resolveConfirm.name })}
        confirmLabel={t('confirmLabel')}
        variant="warning"
        loading={resolving}
        onConfirm={handleResolve}
        onCancel={() => setResolveConfirm({ open: false, id: '', name: '' })}
      />
    </div>
  );
}
