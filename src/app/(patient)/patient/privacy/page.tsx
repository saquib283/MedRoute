'use client';

/**
 * MediRoute India — Patient Privacy, Consent & DSAR Data Portability Hub
 * Implements DPDP Act 2023, HIPAA § 164.524 Right of Access, and GDPR Article 15 DSAR Export.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { GlossaryTerm } from '@/components/ui/GlossaryTerm';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  ShieldCheck,
  Lock,
  Download,
  ExternalLink,
  Eye,
  Database,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface ConsentRecord {
  id: string;
  verificationCode: string;
  consentType: string;
  statement: string;
  documentHash: string;
  signedAt: string;
  ipAddress: string | null;
}

export default function PatientPrivacyPage() {
  const locale = useLocale();
  const t = useTranslations('patient.privacy');
  const tGrievance = useTranslations('patient.grievance');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [revokedCodes, setRevokedCodes] = useState<Set<string>>(() => new Set());
  const [revokeTarget, setRevokeTarget] = useState<ConsentRecord | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [confirmExportOpen, setConfirmExportOpen] = useState(false);

  const fetchConsents = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [res, grvRes] = await Promise.all([
        fetch('/api/v1/legal/consents'),
        fetch('/api/v1/compliance/grievances?category=PRIVACY_DATA'),
      ]);
      const d = await res.json();
      if (res.ok && d.success && d.data?.consents) {
        setConsents(d.data.consents);
      } else {
        const msg = translateApiError(d?.error, tErrors, t('fetchError'));
        setLoadError(msg);
      }
      if (grvRes.ok) {
        const grvJson = await grvRes.json().catch(() => null);
        const list = Array.isArray(grvJson?.data?.grievances) ? grvJson.data.grievances : [];
        const matched = new Set<string>();
        for (const g of list as Array<{ subject?: string; description?: string; status?: string }>) {
          if (g.status === 'RESOLVED') continue;
          const haystack = `${g.subject || ''} ${g.description || ''}`;
          const codeMatches = haystack.match(/(?:MR-PROOF|MR-RCPT)-[A-Z0-9-]+/g);
          if (codeMatches) {
            codeMatches.forEach((code) => matched.add(code));
          }
        }
        setRevokedCodes(matched);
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
    queueMicrotask(() => fetchConsents());
  }, [fetchConsents]);

  const handleDownloadDsar = async () => {
    try {
      setDownloading(true);
      const res = await fetch('/api/v1/patient/privacy/export');
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        toast.error(translateApiError(errJson?.error, tErrors, t('exportError')));
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `afzal-healthcare-health-records-export-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t('exportSuccessToast'));
    } catch {
      toast.error(t('exportNetworkError'));
    } finally {
      setDownloading(false);
      setConfirmExportOpen(false);
    }
  };

  const handleConfirmRevokeConsent = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const consentLabel = localizeEnumLabel(revokeTarget.consentType, tEnums, 'label');
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'PRIVACY_DATA',
          severity: 'HIGH',
          subject: `${t('dpoTitle')} — ${revokeTarget.verificationCode}`,
          description: `${consentLabel} (${revokeTarget.verificationCode}): ${revokeTarget.statement}`,
        }),
      });
      const d = await res.json();
      if (res.ok && d.success) {
        setRevokedCodes((prev) => {
          const next = new Set(prev);
          next.add(revokeTarget.verificationCode);
          return next;
        });
        toast.success(
          tGrievance('submitSuccessToast', {
            ticket: d.data?.grievance?.ticketNumber || revokeTarget.verificationCode,
          })
        );
        setRevokeTarget(null);
      } else {
        toast.error(translateApiError(d?.error, tErrors, tGrievance('submitErrorFallback')));
      }
    } catch {
      toast.error(tGrievance('networkError'));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button
            onClick={() => setConfirmExportOpen(true)}
            isLoading={downloading}
            disabled={downloading}
            size="sm"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{t('exportBtn')}</span>
          </Button>
        }
      />

      {/* Compact Clinical Data Protection Summary Bar */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold">
                {t.has('loadErrorTitle') ? t('loadErrorTitle') : t('fetchError')}
              </h2>
              <p className="text-xs text-danger-800 mt-0.5">{loadError}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchConsents()}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.has('retryBtn') ? t('retryBtn') : 'Retry'}</span>
          </Button>
        </div>
      )}

      <Card padding="sm" className="bg-surface-50 border-surface-200 space-y-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-surface-900 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4 text-primary-700 shrink-0" aria-hidden="true" />
            <span>
              {t('bannerTitlePrefix')}
              <GlossaryTerm glossaryKey="DSAR" label={t('dsarGlossaryLabel')} />
            </span>
          </div>
          <p className="text-xs text-surface-600 leading-relaxed max-w-prose">
            {t('bannerDesc')}
          </p>
        </div>

        <div className="pt-2.5 border-t border-surface-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-surface-700">
          <span className="inline-flex items-center gap-1.5 font-medium text-surface-800">
            <Lock className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{t('card1Title')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-surface-800">
            <Eye className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{t('card2Title')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-surface-800">
            <Database className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{t('card3Title')}</span>
          </span>
        </div>
      </Card>

      {/* Signed Consent History */}
      <Card className="space-y-4">
        <div className="pb-3 border-b border-surface-200">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('consentsTitle')}</h2>
          <p className="text-[13px] text-surface-500">
            {t('consentsSubtitle')}
          </p>
        </div>

        {loading ? (
          <PageLoader compact />
        ) : consents.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            className="py-8"
          />
        ) : (
          <div className="divide-y divide-surface-200">
            {consents.map((c) => {
              const isRevocationPending = revokedCodes.has(c.verificationCode);
              return (
                <div key={c.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1 max-w-prose">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-primary-700 tabular-nums">{c.verificationCode}</span>
                      <span className="font-semibold text-xs px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200">
                        {localizeEnumLabel(c.consentType, tEnums, 'label')}
                      </span>
                      {isRevocationPending && (
                        <Badge variant="warning" dot>
                          {tEnums('IN_REVIEW')}
                        </Badge>
                      )}
                    </div>
                    <p className="text-surface-700 leading-relaxed">&ldquo;{c.statement}&rdquo;</p>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {t.has('signedDateMeta') ? (
                        <>
                          {t('signedDateMeta', {
                            date: formatLocalizedDate(c.signedAt, locale, 'short'),
                          })}{' '}
                          <span className="font-mono" title={c.documentHash}>
                            {c.documentHash.slice(0, 16)}…
                          </span>
                        </>
                      ) : (
                        <>
                          {t('signedMeta', {
                            date: formatLocalizedDate(c.signedAt, locale, 'short'),
                            hash: c.documentHash.slice(0, 16),
                          })}
                          <span className="sr-only font-mono">{c.documentHash}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <Link
                      href={`/verify/${c.verificationCode}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> {t('verifyProof')}
                    </Link>

                    {!isRevocationPending && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setRevokeTarget(c)}
                        className="text-danger-700 border-danger-200 hover:bg-danger-50"
                      >
                        {tActions('deactivate')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* DPO Contact Card */}
      <Card className="bg-surface-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
        <div className="space-y-1 max-w-prose">
          <h3 className="font-semibold text-surface-900 text-sm">{t('dpoTitle')}</h3>
          <p className="text-surface-600">
            {t('dpoPrefix')}<a href="mailto:privacy@afzalhealthcare.in" className="text-primary-700 underline font-semibold">privacy@afzalhealthcare.in</a>{t('dpoSuffix')}
          </p>
        </div>
        <Link
          href="/privacy"
          className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-md text-surface-700 hover:bg-surface-100 hover:text-surface-900 text-xs font-medium transition-colors shrink-0"
        >
          {t('privacyPolicyLink')}
        </Link>
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={
          t.has('revokeConfirmTitle')
            ? t('revokeConfirmTitle')
            : 'Submit Consent Revocation Request?'
        }
        message={
          t.has('revokeConfirmMessage')
            ? t('revokeConfirmMessage')
            : 'This submits a high-priority Data Protection Officer (DPO) revocation request tracked as a privacy grievance ticket. It does not immediately deactivate your signed consent until the DPO reviews and processes the request.'
        }
        details={
          revokeTarget
            ? ([
                {
                  label: tGrievance('categoryLabel'),
                  value: localizeEnumLabel(revokeTarget.consentType, tEnums, 'label'),
                },
                {
                  label: tGrievance('subjectLabel'),
                  value: revokeTarget.verificationCode,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={
          t.has('revokeConfirmBtn')
            ? t('revokeConfirmBtn')
            : 'Submit Revocation Request'
        }
        variant="danger"
        loading={revoking}
        onConfirm={() => void handleConfirmRevokeConsent()}
        onCancel={() => {
          if (!revoking) setRevokeTarget(null);
        }}
      />

      <ConfirmDialog
        open={confirmExportOpen}
        title={t('confirmTitle')}
        message={t('confirmMessage')}
        details={[
          {
            label: t('confirmDetailTypeLabel'),
            value: t('confirmDetailTypeValue'),
          },
          {
            label: t('confirmDetailFormatLabel'),
            value: t('confirmDetailFormatValue'),
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmButton')}
        variant="warning"
        loading={downloading}
        onConfirm={() => void handleDownloadDsar()}
        onCancel={() => setConfirmExportOpen(false)}
      />
    </div>
  );
}
