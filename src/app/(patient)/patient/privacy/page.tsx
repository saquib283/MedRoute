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
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { GlossaryTerm } from '@/components/ui/GlossaryTerm';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';
import {
  ShieldCheck,
  Lock,
  Download,
  ExternalLink,
  Eye,
  Database,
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
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [confirmExportOpen, setConfirmExportOpen] = useState(false);

  const fetchConsents = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/legal/consents');
      const d = await res.json();
      if (d.success && d.data?.consents) {
        setConsents(d.data.consents);
      }
    } catch {
      toast.error(t('fetchError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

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

      <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-primary-50 border-primary-200">
        <div className="space-y-1 max-w-prose">
          <div className="inline-flex items-center gap-1.5 text-primary-900 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {t('bannerTitlePrefix')}
              <GlossaryTerm glossaryKey="DSAR" label={t('dsarGlossaryLabel')} />
            </span>
          </div>
          <p className="text-xs text-primary-900 leading-relaxed">
            {t('bannerDesc')}
          </p>
        </div>
      </Card>

      {/* Privacy Safeguards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Lock className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">{t('card1Title')}</h3>
          <p className="text-surface-600 leading-relaxed">
            {t('card1Desc')}
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Eye className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">{t('card2Title')}</h3>
          <p className="text-surface-600 leading-relaxed">
            {t('card2Desc')}
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Database className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">{t('card3Title')}</h3>
          <p className="text-surface-600 leading-relaxed">
            {t('card3Desc')}
          </p>
        </Card>
      </div>

      {/* Signed Consent History */}
      <Card className="space-y-4">
        <div className="pb-3 border-b border-surface-200">
          <h2 className="text-base font-semibold text-surface-900">{t('consentsTitle')}</h2>
          <p className="text-xs text-surface-500">
            {t('consentsSubtitle')}
          </p>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : consents.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            className="py-8"
          />
        ) : (
          <div className="divide-y divide-surface-200">
            {consents.map((c) => (
              <div key={c.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1 max-w-prose">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold text-primary-700 tabular-nums">{c.verificationCode}</span>
                    <span className="font-semibold text-xs px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200">
                      {localizeEnumLabel(c.consentType, tEnums, 'label')}
                    </span>
                  </div>
                  <p className="text-surface-700 font-serif">&ldquo;{c.statement}&rdquo;</p>
                  <p className="text-xs text-surface-500 font-mono tabular-nums">
                    {t('signedMeta', {
                      date: formatLocalizedDate(c.signedAt, locale, 'short'),
                      hash: c.documentHash.slice(0, 16),
                    })}
                  </p>
                </div>

                <Link
                  href={`/verify/${c.verificationCode}`}
                  target="_blank"
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> {t('verifyProof')}
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* DPO Contact Card */}
      <Card className="bg-surface-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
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
