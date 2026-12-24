'use client';

/**
 * MediRoute India — Patient Grievance & Quality Feedback Portal
 * Implements NABH Medical Value Travel Facilitator (MVTF) Statutory Grievance Redressal.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';
import {
  Scale,
  Send,
  Clock,
  CheckCircle2,
  FileText,
  ShieldCheck,
  AlertTriangle,
  PhoneCall,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface GrievanceItem {
  id: string;
  ticketNumber: string;
  category: string;
  severity: string;
  subject: string;
  description: string;
  status: string;
  acknowledgedAt: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  ackRemainingHours: number;
  resRemainingHours: number;
}

export default function PatientGrievancePage() {
  const locale = useLocale();
  const t = useTranslations('patient.grievance');
  const tErrors = useTranslations('errors');

  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmHighSeverityOpen, setConfirmHighSeverityOpen] = useState(false);

  // Form State
  const [category, setCategory] = useState('CLINICAL_COORDINATION');
  const [severity, setSeverity] = useState('MEDIUM');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const subjectId = useId();
  const descId = useId();

  const fetchGrievances = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [res, casesRes] = await Promise.all([
        fetch('/api/v1/compliance/grievances'),
        fetch('/api/v1/patient/cases').catch(() => null),
      ]);
      const d = await res.json();
      if (res.ok && d.success && d.data?.grievances) {
        setGrievances(d.data.grievances);
      } else {
        setLoadError(translateApiError(d?.error, tErrors, t('fetchError')));
      }
      if (casesRes && casesRes.ok) {
        const casesJson = await casesRes.json().catch(() => null);
        const list = Array.isArray(casesJson?.data?.cases) ? casesJson.data.cases : [];
        const active =
          (list as Array<{ id: string; status?: string }>).find((c) => c.status !== 'CLOSED') ||
          (list as Array<{ id: string }>)[0] ||
          null;
        setActiveCaseId(active ? active.id : null);
      }
    } catch {
      const msg = t('fetchError');
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => fetchGrievances());
  }, [fetchGrievances]);

  const executeSubmit = async () => {
    try {
      setSubmitting(true);
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(activeCaseId ? { caseId: activeCaseId } : {}),
          category,
          severity,
          subject,
          description,
        }),
      });

      const d = await res.json();
      if (d.success) {
        toast.success(t('submitSuccessToast', { ticket: d.data.grievance.ticketNumber }));
        setSubject('');
        setDescription('');
        fetchGrievances();
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('submitErrorFallback')));
      }
    } catch {
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
      setConfirmHighSeverityOpen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) {
      toast.error(t('missingFieldsError'));
      return;
    }
    if (severity === 'HIGH' || severity === 'CRITICAL') {
      setConfirmHighSeverityOpen(true);
      return;
    }
    void executeSubmit();
  };

  const isEmergencySelected = severity === 'CRITICAL';

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
      />

      {/* Permanent Emergency Guidance Banner */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold leading-[1.4]">
                {t.has('loadErrorTitle') ? t('loadErrorTitle') : t('fetchError')}
              </h2>
              <p className="text-[13px] text-danger-800 mt-0.5 leading-[1.45]">{loadError}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchGrievances()}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.has('retryBtn') ? t('retryBtn') : 'Retry'}</span>
          </Button>
        </div>
      )}
      <div
        role={isEmergencySelected ? 'alert' : 'note'}
        className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isEmergencySelected
            ? 'bg-danger-50 border-2 border-danger-500 text-danger-900'
            : 'bg-primary-50 border-primary-200 text-primary-950'
        }`}
      >
        <div className="flex items-start gap-3">
          {isEmergencySelected ? (
            <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <Scale className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="space-y-1 max-w-prose">
            <h2 className="text-[15px] font-semibold leading-[1.4]">
              {isEmergencySelected
                ? t('emergencyBannerTitle')
                : t('slaBannerTitle')}
            </h2>
            <p className={`text-[13px] leading-[1.45] ${isEmergencySelected ? 'text-danger-800' : 'text-primary-800'}`}>
              {isEmergencySelected
                ? t('emergencyBannerDesc')
                : t('slaBannerDesc')}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-semibold">
              <a
                href="tel:112"
                className={`inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md border ${
                  isEmergencySelected
                    ? 'bg-danger-600 text-white border-danger-700 hover:bg-danger-700'
                    : 'bg-white text-danger-700 border-danger-300 hover:bg-danger-50'
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('emergencyCall112')}</span>
              </a>
              <a
                href="tel:+911140501122"
                className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white border border-surface-300 text-surface-900 hover:bg-surface-50"
              >
                <PhoneCall className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                <span>{t('clinicalDeskCall')}</span>
              </a>
            </div>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md bg-white border border-surface-200 text-surface-700 shrink-0 self-start sm:self-center">
          <ShieldCheck className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
          <span>{t('trackedSla')}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Grievance Submission Form */}
        <Card className="space-y-4 lg:col-span-1">
          <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" /> {t('formTitle')}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <Select
              label={t('categoryLabel')}
              value={category}
              onChange={(val) => setCategory(val)}
              options={[
                { value: 'CLINICAL_COORDINATION', label: t('categories.CLINICAL_COORDINATION') },
                { value: 'BILLING_TRANSPARENCY', label: t('categories.BILLING_TRANSPARENCY') },
                { value: 'ACCOMMODATION_TRANSPORT', label: t('categories.ACCOMMODATION_TRANSPORT') },
                { value: 'VISA_DELAYS', label: t('categories.VISA_DELAYS') },
                { value: 'STAFF_CONDUCT', label: t('categories.STAFF_CONDUCT') },
                { value: 'PRIVACY_DATA', label: t('categories.PRIVACY_DATA') },
              ]}
            />

            <Select
              label={t('severityLabel')}
              value={severity}
              onChange={(val) => setSeverity(val)}
              options={[
                { value: 'LOW', label: t('severities.LOW') },
                { value: 'MEDIUM', label: t('severities.MEDIUM') },
                { value: 'HIGH', label: t('severities.HIGH') },
                { value: 'CRITICAL', label: t('severities.CRITICAL') },
              ]}
            />

            <div className="space-y-1.5">
              <label htmlFor={subjectId} className="block text-xs font-semibold text-surface-600">
                {t('subjectLabel')}
              </label>
              <input
                id={subjectId}
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t('subjectPlaceholder')}
                className="w-full min-h-[44px] px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={descId} className="block text-xs font-semibold text-surface-600">
                {t('descriptionLabel')}
              </label>
              <textarea
                id={descId}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder={t('descriptionPlaceholder')}
                className="w-full px-3 py-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                required
              />
            </div>

            <Button
              type="submit"
              fullWidth
              isLoading={submitting}
              disabled={submitting}
              variant={isEmergencySelected ? 'danger' : 'primary'}
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {isEmergencySelected
                  ? t('submitEmergencyBtn')
                  : t('submitTicketBtn')}
              </span>
            </Button>
          </form>
        </Card>

        {/* Right Column: Active Grievances Table */}
        <Card className="space-y-4 lg:col-span-2">
          <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('listTitle')}</h2>

          {loading ? (
            <PageLoader />
          ) : grievances.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-success-600" />}
              title={t('emptyTitle')}
              description={t('emptyDesc')}
              className="py-10"
            />
          ) : (
            <div className="divide-y divide-surface-200 border-t border-surface-200">
              {grievances.map((g) => (
                <div key={g.id} className="py-4 last:pb-1 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-primary-700 tabular-nums">{g.ticketNumber}</span>
                      <span className="font-semibold text-xs px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200">
                        {t.has(`categories.${g.category}`)
                          ? t(`categories.${g.category}`)
                          : humanizeLabel(g.category)}
                      </span>
                    </div>
                    <StatusBadge status={g.status} />
                  </div>

                  <p className="font-semibold text-surface-900 text-[15px] leading-[1.4]">{g.subject}</p>
                  <p className="text-sm text-surface-600 leading-relaxed max-w-prose">{g.description}</p>

                  {g.resolutionNotes && (
                    <div className="p-3 bg-success-50 rounded-lg border border-success-200 text-success-900 mt-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.05em] text-success-800 block">{t('resolutionSummaryLabel')}</span>
                      <p className="mt-0.5 text-[13px] leading-relaxed">{g.resolutionNotes}</p>
                    </div>
                  )}

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-surface-500">
                    <span className="tabular-nums">
                      {t('filedDate', { date: formatLocalizedDate(g.createdAt, locale, 'short') })}
                    </span>
                    <div className="flex items-center gap-3 flex-wrap">
                      {g.status !== 'RESOLVED' && typeof g.resRemainingHours === 'number' && (
                        <span className="text-surface-600 tabular-nums">
                          {g.resRemainingHours > 0
                            ? t('resLeftHours', { hours: Math.ceil(g.resRemainingHours) })
                            : t('resOverdue')}
                        </span>
                      )}
                      {g.acknowledgedAt ? (
                        <span className="text-success-700 font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> {t('acknowledged')}
                        </span>
                      ) : (
                        <span className="text-warning-700 font-semibold inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {g.ackRemainingHours > 0
                            ? t('ackWithinHours', { hours: Math.ceil(g.ackRemainingHours) })
                            : t('ackOverdue')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmHighSeverityOpen}
        title={
          severity === 'CRITICAL'
            ? t('confirmCriticalTitle')
            : t('confirmHighTitle')
        }
        message={t('confirmMessage')}
        details={[
          {
            label: t('confirmDetailSeverity'),
            value:
              severity === 'CRITICAL'
                ? t('confirmSeverityCritical')
                : t('confirmSeverityHigh'),
          },
          {
            label: t('confirmDetailCategorySubject'),
            value: `${t.has(`categories.${category}`) ? t(`categories.${category}`) : humanizeLabel(category)} · ${subject.trim()}`,
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmBtn')}
        variant="warning"
        loading={submitting}
        onConfirm={() => void executeSubmit()}
        onCancel={() => setConfirmHighSeverityOpen(false)}
      />
    </div>
  );
}
