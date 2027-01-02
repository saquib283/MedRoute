'use client';

/**
 * Afzal Healthcare — Discharge Testimonials Review Workspace
 * Shared by Admin (approve/reject publication) and Manager (cohort read-only view).
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { CheckCircle2, Globe, MessageSquareQuote, Star, XCircle } from 'lucide-react';

type TestimonialStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

interface TestimonialRow {
  id: string;
  caseId: string;
  rating: number;
  headline: string;
  story: string;
  displayName: string;
  country: string;
  locale: string;
  consentToPublish: boolean;
  status: TestimonialStatus;
  specialisationName: string | null;
  reviewNotes: string | null;
  createdAt: string;
  hospital: { id: string; name: string; city: string } | null;
  patient: { id: string; nationality: string; user: { fullName: string } };
}

interface Counts {
  pending: number;
  approved: number;
  rejected: number;
  consented: number;
}

export function TestimonialsReviewWorkspace({ role }: { role: 'ADMIN' | 'MANAGER' }) {
  const locale = useLocale();
  const t = useTranslations('clinical.testimonials');
  const tErrors = useTranslations('errors');
  const [rows, setRows] = useState<TestimonialRow[]>([]);
  const [counts, setCounts] = useState<Counts>({ pending: 0, approved: 0, rejected: 0, consented: 0 });
  const [filter, setFilter] = useState<'ALL' | TestimonialStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<{
    row: TestimonialRow;
    nextStatus: TestimonialStatus;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTestimonials = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filter === 'ALL' ? '' : `?status=${filter}`;
      const res = await fetch(`/api/v1/testimonials${qs}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(t('loadError'), translateApiError(json, tErrors, t('loadError')));
        return;
      }
      setRows(Array.isArray(json.data?.testimonials) ? json.data.testimonials : []);
      if (json.data?.counts) setCounts(json.data.counts);
    } catch {
      toast.error(t('loadError'), t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [filter, t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTestimonials();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTestimonials]);

  const handleConfirmReview = async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/testimonials', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: pendingAction.row.id,
          status: pendingAction.nextStatus,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(t('reviewError'), translateApiError(json, tErrors, t('reviewError')));
        return;
      }
      toast.success(
        t('reviewSuccess'),
        pendingAction.nextStatus === 'APPROVED' ? t('approvedMsg') : t('rejectedMsg')
      );
      setPendingAction(null);
      await loadTestimonials();
    } catch {
      toast.error(t('reviewError'), t('reviewError'));
    } finally {
      setSubmitting(false);
    }
  };

  const caseBaseHref = role === 'ADMIN' ? '/admin/cases' : '/manager/cases';

  return (
    <div className="space-y-6">
      <PageHeader title={t('staffTitle')} subtitle={t('staffSubtitle')} />

      {/* KPI hairline strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
        <div className="bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">{t('kpiPending')}</p>
          <p className="text-2xl font-bold text-warning-700 tabular-nums mt-1">{counts.pending}</p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">{t('kpiApproved')}</p>
          <p className="text-2xl font-bold text-success-700 tabular-nums mt-1">{counts.approved}</p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">{t('kpiConsented')}</p>
          <p className="text-2xl font-bold text-primary-700 tabular-nums mt-1">{counts.consented}</p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">{t('kpiRejected')}</p>
          <p className="text-2xl font-bold text-surface-700 tabular-nums mt-1">{counts.rejected}</p>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-2">
        {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((tab) => {
          const active = filter === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-[44px] px-4 rounded-md text-sm font-medium border transition-colors ${
                active
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-surface-700 border-surface-200 hover:bg-surface-50'
              }`}
            >
              {t(`filters.${tab}`)}
            </button>
          );
        })}
      </div>

      {loading ? (
        <PageLoader label={t('loading')} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessageSquareQuote className="w-6 h-6" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {rows.map((row) => {
            const statusVariant =
              row.status === 'APPROVED'
                ? 'success'
                : row.status === 'REJECTED'
                ? 'danger'
                : 'warning';
            return (
              <Card key={row.id} className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-surface-900">{row.headline}</h3>
                      <Badge variant={statusVariant} size="sm" dot>
                        {t(`statuses.${row.status}`)}
                      </Badge>
                      {row.consentToPublish ? (
                        <Badge variant="info" size="sm">
                          <Globe className="w-3 h-3 mr-1" aria-hidden="true" />
                          {t('consentYes')}
                        </Badge>
                      ) : (
                        <Badge variant="default" size="sm">
                          {t('consentNo')}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-surface-500">
                      <span className="inline-flex items-center gap-0.5 text-warning-700" aria-label={`${row.rating}/5`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${i < row.rating ? 'fill-warning-500 text-warning-500' : 'text-surface-300'}`}
                            aria-hidden="true"
                          />
                        ))}
                      </span>
                      <span>·</span>
                      <span className="font-medium text-surface-700">{row.displayName}</span>
                      <span>({row.country})</span>
                      <span>·</span>
                      <span>{row.hospital?.name || t('generalCare')}</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatLocalizedDate(row.createdAt, locale)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      href={`${caseBaseHref}/${row.caseId}`}
                      className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-md text-xs font-semibold border border-surface-300 bg-white text-surface-700 hover:bg-surface-50"
                    >
                      {t('openCase')}
                    </Link>
                    {role === 'ADMIN' && row.status !== 'APPROVED' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() => setPendingAction({ row, nextStatus: 'APPROVED' })}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('approveBtn')}
                      </Button>
                    )}
                    {role === 'ADMIN' && row.status !== 'REJECTED' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => setPendingAction({ row, nextStatus: 'REJECTED' })}
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('rejectBtn')}
                      </Button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-surface-700 leading-relaxed whitespace-pre-line">
                  {row.story}
                </p>
                <p className="text-xs text-surface-500">
                  {t('internalPatientLabel')}: <span className="font-medium text-surface-700">{row.patient.user.fullName}</span>
                  {row.specialisationName ? ` · ${row.specialisationName}` : ''}
                </p>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirmReview()}
        loading={submitting}
        variant={pendingAction?.nextStatus === 'REJECTED' ? 'danger' : 'primary'}
        title={pendingAction?.nextStatus === 'APPROVED' ? t('confirmApproveTitle') : t('confirmRejectTitle')}
        message={
          pendingAction?.nextStatus === 'APPROVED'
            ? pendingAction.row.consentToPublish
              ? t('confirmApprovePublicDesc')
              : t('confirmApprovePrivateDesc')
            : t('confirmRejectDesc')
        }
        confirmLabel={pendingAction?.nextStatus === 'APPROVED' ? t('approveBtn') : t('rejectBtn')}
      />
    </div>
  );
}
