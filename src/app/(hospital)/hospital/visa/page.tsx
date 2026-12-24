'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Visa Invitation Letter (VIL) Issuance Desk
 * Generates official embassy-ready medical visa invitation letters with FRRO hospital codes.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PageLoader } from '@/components/ui/PageLoader';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import {
  Plane,
  PlusCircle,
  Printer,
  ShieldCheck,
} from 'lucide-react';

interface VisaLetterItem {
  id: string;
  embassyLocation: string | null;
  attendantName: string | null;
  attendantPassportNo: string | null;
  letterStatus: string;
  expiryDate: string | null;
  letterDocumentUrl: string | null;
  createdAt: string;
  case: {
    id: string;
    patient: {
      nationality: string;
      user: { fullName: string };
    };
  };
  hospital: {
    name: string;
    city: string;
    accreditation: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  };
}

export default function HospitalVisaDeskPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hospital.visa');
  const tErrors = useTranslations('errors');

  const [visaLetters, setVisaLetters] = useState<VisaLetterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewLetter, setPreviewLetter] = useState<VisaLetterItem | null>(null);

  const fetchVisaLetters = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const visaRes = await fetch('/api/v1/hospital/visa');
      const visaJson = await visaRes.json().catch(() => ({}));
      if (visaRes.ok && visaJson.success && Array.isArray(visaJson.data?.visaLetters)) {
        setVisaLetters(visaJson.data.visaLetters);
      } else {
        const msg = translateApiError(visaJson.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('loadError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => fetchVisaLetters());
  }, [fetchVisaLetters]);

  const handlePrintPreview = () => {
    if (typeof window === 'undefined') return;
    document.body.classList.add('printing-dialog');
    const cleanup = () => {
      document.body.classList.remove('printing-dialog');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1000);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbRoot'), href: '/hospital/dashboard' },
          { label: t('breadcrumbVisa') },
        ]}
        actions={
          <Link
            href="/hospital/visa/create"
            className="inline-flex items-center justify-center gap-2 min-h-11 px-3.5 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>{t('issueNewBtn')}</span>
          </Link>
        }
      />

      <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h2 className="text-[15px] font-semibold text-primary-950">{t('bannerTitle')}</h2>
          <p className="text-sm text-primary-800 mt-0.5 leading-normal">
            {t('bannerDesc')}
          </p>
        </div>
      </div>

      {/* Issued Visa Letters Table inside flush Card padding="none" */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('issuedHeading')}</h2>
          <p className="text-[13px] text-surface-500 mt-0.5">
            {t('issuedSubtitle')}
          </p>
        </div>

        {loading ? (
          <div className="p-6">
            <PageLoader compact />
          </div>
        ) : errorMessage ? (
          <div role="alert" className="p-6 flex flex-wrap items-center justify-between gap-4 bg-danger-50/50 border-t border-danger-200">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchVisaLetters()}>
              {t('retry')}
            </Button>
          </div>
        ) : visaLetters.length === 0 ? (
          <EmptyState
            icon={<Plane className="w-6 h-6" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            action={
              <Link
                href="/hospital/visa/create"
                className="inline-flex items-center justify-center gap-2 min-h-11 px-3.5 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-[13px] font-medium shadow-2xs transition-colors"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>{t('issueNewBtn')}</span>
              </Link>
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('colPatient')}</TableHead>
                <TableHead>{t('colAttendant')}</TableHead>
                <TableHead>{t('colEmbassy')}</TableHead>
                <TableHead>{t('colStatus')}</TableHead>
                <TableHead align="end">{t('colDocument')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visaLetters.map((v) => (
                <TableRow key={v.id}>
                  <TableCell dataLabel={t('colPatient')} className="font-semibold text-surface-900">
                    <div>
                      <span className="block">{v.case?.patient?.user?.fullName || t('patientFallback')}</span>
                      <span className="block text-xs font-normal text-surface-500 mt-0.5">
                        {v.case?.patient?.nationality}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell dataLabel={t('colAttendant')}>
                    {v.attendantName ? (
                      <div>
                        <span className="font-medium text-surface-800 block">{v.attendantName}</span>
                        <span className="block text-xs text-surface-500 font-mono mt-0.5">
                          {t('passportPrefix', { no: v.attendantPassportNo || t('onFile') })}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-surface-500">{t('noneRegistered')}</span>
                    )}
                  </TableCell>
                  <TableCell dataLabel={t('colEmbassy')} className="text-surface-700 font-medium max-w-[240px]">
                    {v.embassyLocation || t('defaultEmbassy')}
                  </TableCell>
                  <TableCell dataLabel={t('colStatus')}>
                    <div className="space-y-1">
                      <StatusBadge status={v.letterStatus} />
                      <span className="block text-xs text-surface-500 tabular-nums">
                        {t('colValidUntil')}:{' '}
                        {v.expiryDate
                          ? formatLocalizedDate(v.expiryDate, locale, 'short')
                          : t('defaultValidity')}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell dataLabel={t('colDocument')} align="end">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setPreviewLetter(v)}
                      className="whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('viewPrintBtn')}</span>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Printable VIL Letterhead Modal */}
      <Modal
        open={Boolean(previewLetter)}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter?.hospital?.name || t('previewFallbackTitle')}
        subtitle={
          previewLetter
            ? `${previewLetter.hospital?.city || ''} ${previewLetter.hospital?.accreditation ? `· ${previewLetter.hospital.accreditation}` : ''}`
            : undefined
        }
        maxWidth="3xl"
        printSurface
      >
        {previewLetter && (
          <div className="space-y-6 text-sm py-1">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2 border-primary-900">
              <div>
                <h3 className="text-xl font-semibold font-serif text-primary-950 tracking-tight">
                  {previewLetter.hospital?.name || t('printLetter.defaultHospital')}
                </h3>
                <p className="text-sm text-surface-600 mt-1">
                  {previewLetter.hospital?.city}
                  {previewLetter.hospital?.accreditation ? ` · ${previewLetter.hospital.accreditation}` : ''} ·{' '}
                  {t('printLetter.ipsDept')}
                </p>
              </div>
              <div className="sm:text-end shrink-0">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] px-2.5 py-1 rounded-md bg-primary-900 text-white inline-block">
                  {t('printLetter.badgeTitle')}
                </span>
                <span className="text-xs font-mono text-surface-600 block mt-1.5 tabular-nums">
                  {t('printLetter.refPrefix', { id: previewLetter.id })}
                </span>
              </div>
            </div>

            <div className="text-base text-surface-900 space-y-4 leading-relaxed font-serif max-w-prose">
              <p className="tabular-nums">
                <strong>{t('printLetter.dateLabel')}</strong>{' '}
                {formatLocalizedDate(previewLetter.createdAt, locale, 'short')}
              </p>
              <p>
                <strong>{t('printLetter.toLabel')}</strong><br />
                {t('printLetter.consularOfficer')}<br />
                {previewLetter.embassyLocation || t('defaultEmbassy')}
              </p>
              <p>
                <strong>{t('printLetter.subjectLabel')}</strong>{' '}
                {t('printLetter.subjectLine', {
                  name: previewLetter.case?.patient?.user?.fullName || t('patientFallback'),
                  nationality: previewLetter.case?.patient?.nationality || '',
                })}
              </p>
              <p>{t('printLetter.salutation')}</p>
              <p>
                {t('printLetter.bodyPatient', {
                  name: previewLetter.case?.patient?.user?.fullName || t('patientFallback'),
                })}
              </p>
              {previewLetter.attendantName && (
                <p>
                  {t('printLetter.bodyAttendant', {
                    name: previewLetter.attendantName,
                    passport: previewLetter.attendantPassportNo || t('onFile'),
                  })}
                </p>
              )}
              <p>{t('printLetter.bodyRequest')}</p>
              <p>{t('printLetter.closing')}</p>
            </div>

            <div className="pt-5 border-t border-surface-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-sm">
              <div className="space-y-0.5">
                <span className="font-semibold font-serif text-base text-surface-900 block">
                  {t('printLetter.signatory')}
                </span>
                <span className="text-sm text-surface-600 block">
                  {t('printLetter.signatoryDept')}
                </span>
                <span className="text-sm font-medium text-surface-700 block">
                  {previewLetter.hospital?.name}
                </span>
              </div>
              <div className="flex items-center gap-2 print:hidden no-print">
                <Button size="sm" variant="secondary" onClick={handlePrintPreview}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" /> {t('printBtn')}
                </Button>
                <Button size="sm" onClick={() => setPreviewLetter(null)}>
                  {t('closeBtn')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
