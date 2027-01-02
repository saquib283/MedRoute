'use client';

/**
 * Afzal Healthcare — Urgent Cases Triage Queue
 * Clean hairline-ledger queue of cases flagged for admin review, ordered by urgency and age.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu } from '@/components/ui/RowActionsMenu';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';

interface Escalation {
  id: string;
  status: string;
  isUrgent: boolean;
  escalationNote: string | null;
  createdAt: string;
  updatedAt?: string;
  patient: {
    nationality?: string | null;
    user: { fullName: string; email: string };
  };
  manager: { fullName: string } | null;
}

export default function AdminEscalationsPage() {
  const locale = useLocale();
  const t = useTranslations('admin.escalations');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  const [resolveConfirm, setResolveConfirm] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });
  const [resolving, setResolving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);

  const fetchEscalations = useCallback(async (page = 1) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/v1/admin/escalations?page=${page}&limit=15`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setLoadError(translateApiError(data, tErrors, t('loadFailed')));
        return;
      }
      setEscalations(data.data?.escalations || []);
      setPagination(data.data?.pagination || { page: 1, total: 0, totalPages: 1 });
    } catch {
      setLoadError(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchEscalations();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchEscalations]);

  const metrics = useMemo(() => {
    const urgentCount = escalations.filter((item) => item.isUrgent).length;
    const coordinators = new Set(
      escalations.map((item) => item.manager?.fullName).filter(Boolean)
    ).size;
    return {
      openTotal: pagination.total || escalations.length,
      urgentCount,
      coordinators,
    };
  }, [escalations, pagination.total]);

  const filteredEscalations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...escalations]
      .filter((item) => {
        if (urgentOnly && !item.isUrgent) return false;
        if (!q) return true;
        return (
          item.patient.user.fullName.toLowerCase().includes(q) ||
          item.patient.user.email.toLowerCase().includes(q) ||
          (item.patient.nationality || '').toLowerCase().includes(q) ||
          (item.manager?.fullName || '').toLowerCase().includes(q) ||
          (item.escalationNote || '').toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }, [escalations, searchQuery, urgentOnly]);

  const handleResolve = async () => {
    setResolving(true);
    try {
      const res = await fetch('/api/v1/admin/escalations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: resolveConfirm.id, clearEscalation: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(translateApiError(data, tErrors, t('resolveFailed')));
        return;
      }
      toast.success(t('resolveSuccess'));
      setResolveConfirm({ open: false, id: '', name: '' });
      await fetchEscalations(pagination.page);
    } catch {
      toast.error(t('resolveFailed'));
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchEscalations(pagination.page)}
            disabled={loading}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('refreshBtn')}</span>
          </Button>
        }
      />

      {/* Compact 3-cell hairline shift strip (zero nested cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
        <div className="bg-white px-5 py-4 flex items-baseline justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('statOpen')}</span>
          <span className="text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
            {metrics.openTotal}
          </span>
        </div>
        <div className="bg-white px-5 py-4 flex items-baseline justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('statUrgent')}</span>
          <span
            className={`text-3xl font-bold tracking-[-0.025em] tabular-nums ${
              metrics.urgentCount > 0 ? 'text-danger-700' : 'text-surface-900'
            }`}
          >
            {metrics.urgentCount}
          </span>
        </div>
        <div className="bg-white px-5 py-4 flex items-baseline justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('statCoordinators')}</span>
          <span className="text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
            {metrics.coordinators}
          </span>
        </div>
      </div>

      {/* Inline filter bar (no wrapper card) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label={t('searchAria')}
              placeholder={t('searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-11 ps-9 pe-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div
            role="group"
            aria-label={t('filterGroupAria')}
            className="inline-flex items-center gap-1.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={!urgentOnly}
              onClick={() => setUrgentOnly(false)}
              className={`min-h-11 px-3.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                !urgentOnly
                  ? 'bg-surface-900 text-white border-surface-900'
                  : 'bg-white text-surface-700 border-surface-400 hover:bg-surface-50'
              }`}
            >
              {t('filterAll')} ({escalations.length})
            </button>
            <button
              type="button"
              aria-pressed={urgentOnly}
              onClick={() => setUrgentOnly(true)}
              className={`min-h-11 px-3.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                urgentOnly
                  ? 'bg-danger-600 text-white border-danger-700'
                  : 'bg-white text-surface-700 border-surface-400 hover:bg-surface-50'
              }`}
            >
              {t('filterUrgent')} ({metrics.urgentCount})
            </button>
          </div>
        </div>

        <p className="text-xs text-surface-500 tabular-nums shrink-0">
          {t('showingCount', { count: filteredEscalations.length, total: escalations.length })}
        </p>
      </div>

      {/* Triage Queue Table */}
      <Card padding="none" className="overflow-hidden">
        {loadError ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-surface-700">{loadError}</p>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => void fetchEscalations(pagination.page)}>
              {t('retryBtn')}
            </Button>
          </div>
        ) : loading ? (
          <div className="divide-y divide-surface-200">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1 max-w-md">
                  <div className="h-4 w-44 bg-surface-150 rounded animate-pulse" />
                  <div className="h-3.5 w-full bg-surface-100 rounded animate-pulse" />
                </div>
                <div className="h-9 w-28 bg-surface-150 rounded-md animate-pulse shrink-0" />
              </div>
            ))}
          </div>
        ) : filteredEscalations.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-6 h-6 text-success-600" aria-hidden="true" />}
            title={escalations.length === 0 ? t('emptyTitle') : t('emptyFilteredTitle')}
            description={escalations.length === 0 ? t('emptyDesc') : t('emptyFilteredDesc')}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('colPatientCase')}</TableHead>
                <TableHead className="px-4">{t('colStagePriority')}</TableHead>
                <TableHead className="px-4">{t('colNote')}</TableHead>
                <TableHead className="px-4">{t('colOwnerAge')}</TableHead>
                <TableHead align="end" className="px-5">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredEscalations.map((e) => (
                <TableRow key={e.id}>
                  <TableCell dataLabel={t('colPatientCase')} className="px-5 py-4 align-top">
                    <div className="space-y-0.5 min-w-0">
                      <Link
                        href={`/admin/cases/${e.id}`}
                        className="text-[15px] font-semibold text-surface-900 hover:text-primary-700 transition-colors block truncate"
                      >
                        {e.patient.user.fullName}
                      </Link>
                      <p className="text-xs text-surface-500 tabular-nums truncate">
                        {[e.patient.nationality, e.id.slice(-8)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </TableCell>

                  <TableCell dataLabel={t('colStagePriority')} className="px-4 py-4 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {e.isUrgent && (
                        <Badge variant="danger" dot size="sm">
                          {t('urgentBadge')}
                        </Badge>
                      )}
                      <CaseStatusBadge status={e.status} />
                    </div>
                  </TableCell>

                  <TableCell dataLabel={t('colNote')} className="px-4 py-4 align-top">
                    <p className="text-sm text-surface-700 leading-relaxed max-w-[44ch]">
                      {e.escalationNote || localizeEnumLabel(e.status, tEnums, 'status')}
                    </p>
                  </TableCell>

                  <TableCell dataLabel={t('colOwnerAge')} className="px-4 py-4 align-top whitespace-nowrap">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-surface-800">
                        {e.manager?.fullName || t('unassigned')}
                      </p>
                      <p className="text-xs text-surface-500 tabular-nums">
                        {formatLocalizedDate(e.createdAt, locale, 'short')}
                      </p>
                    </div>
                  </TableCell>

                  <TableCell dataLabel={t('colActions')} align="end" className="px-5 py-4 align-top">
                    <RowActionsMenu
                      ariaLabel={`${t('colActions')} — ${e.patient.user.fullName}`}
                      items={[
                        {
                          key: 'open-case',
                          label: t('openCaseBtn'),
                          href: `/admin/cases/${e.id}`,
                          icon: <ExternalLink className="w-4 h-4 text-primary-600" />,
                          variant: 'primary',
                        },
                        {
                          key: 'resolve',
                          label: t('resolveBtn'),
                          icon: <CheckCircle2 className="w-4 h-4 text-success-600" />,
                          dividerBefore: true,
                          onClick: () =>
                            setResolveConfirm({ open: true, id: e.id, name: e.patient.user.fullName }),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">
              {t('pageOf', { page: pagination.page, totalPages: pagination.totalPages })}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => void fetchEscalations(pagination.page - 1)}
              >
                {t('previousBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => void fetchEscalations(pagination.page + 1)}
              >
                {t('nextBtn')}
              </Button>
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
