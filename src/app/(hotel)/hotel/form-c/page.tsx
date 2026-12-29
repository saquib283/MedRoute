'use client';

/**
 * Afzal Healthcare — Partner Hotel e-FRRO Form 'C' Compliance Desk
 * Foreigner arrival registration ledger within 24h under Foreigners Act (1946) & BoI e-FRRO rules.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';

interface FormCRecord {
  id: string;
  bookingId: string | null;
  hotelName: string;
  guestFullName: string;
  nationality: string;
  passportNumber: string;
  visaNumber: string;
  visaType: string;
  arrivalDate: string;
  departureDate: string | null;
  deadline: string;
  status: string;
  formCApplicationNumber: string | null;
  acknowledgementDocUrl?: string | null;
  submittedAt: string | null;
  notes: string | null;
  hoursRemaining: number;
  booking?: {
    id: string;
    bookingNo: string;
    roomType: string;
    status: string;
  } | null;
}

const FILTER_KEYS = [
  'ALL',
  'PENDING_SUBMISSION',
  'OVERDUE',
  'SUBMITTED_TO_BOI',
  'ACKNOWLEDGED',
] as const;

export default function HotelFormCPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.formC');
  const tDash = useTranslations('portals.hotel.dashboard');
  const tNav = useTranslations('portals.hotel.nav');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [hotelName, setHotelName] = useState('');
  const [records, setRecords] = useState<FormCRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [submittingRecord, setSubmittingRecord] = useState<FormCRecord | null>(null);
  const [boiAppNo, setBoiAppNo] = useState('');
  const [boiAckUrl, setBoiAckUrl] = useState('');
  const [boiNextStatus, setBoiNextStatus] = useState('SUBMITTED_TO_BOI');
  const [boiNotes, setBoiNotes] = useState('');
  const [editPassportNumber, setEditPassportNumber] = useState('');
  const [editVisaNumber, setEditVisaNumber] = useState('');
  const [updatingBoi, setUpdatingBoi] = useState(false);
  const [confirmUpdateOpen, setConfirmUpdateOpen] = useState(false);

  const boiInputId = useId();
  const boiAckUrlId = useId();
  const boiNotesId = useId();
  const editPassportId = useId();
  const editVisaId = useId();

  const fetchFormC = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/v1/hotel/form-c');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        if (json.data.hotel) {
          setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
        }
        setRecords(json.data.records || []);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadErrorToast'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('networkErrorToast');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const paramStatus = new URLSearchParams(window.location.search).get('status')?.trim();
    if (paramStatus && (FILTER_KEYS as readonly string[]).includes(paramStatus)) {
      queueMicrotask(() => setStatusFilter(paramStatus));
    }
    let active = true;
    fetch('/api/v1/hotel/form-c')
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success && json.data) {
          if (json.data.hotel) {
            setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
          }
          setRecords(json.data.records || []);
        } else {
          const msg = translateApiError(json.error, tErrors, t('loadErrorToast'));
          setErrorMessage(msg);
          toast.error(msg);
        }
      })
      .catch(() => {
        if (active) {
          const msg = t('networkErrorToast');
          setErrorMessage(msg);
          toast.error(msg);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, tErrors]);

  const openSubmitModal = (record: FormCRecord) => {
    setSubmittingRecord(record);
    setBoiAppNo(record.formCApplicationNumber || '');
    setBoiAckUrl(record.acknowledgementDocUrl || '');
    setBoiNextStatus(
      record.status === 'PENDING_SUBMISSION' || record.status === 'OVERDUE'
        ? 'SUBMITTED_TO_BOI'
        : 'ACKNOWLEDGED'
    );
    setBoiNotes(record.notes || '');
    setEditPassportNumber('');
    setEditVisaNumber('');
  };

  const handleConfirmUpdateBoi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submittingRecord) return;
    const isSubmittingStage =
      boiNextStatus === 'SUBMITTED_TO_BOI' || boiNextStatus === 'ACKNOWLEDGED';
    if (isSubmittingStage && !boiAppNo.trim()) {
      toast.error(t('boiRefRequiredError'));
      return;
    }
    const trimmedPassport = editPassportNumber.trim();
    if (trimmedPassport && (trimmedPassport.length < 3 || /^\*+/.test(trimmedPassport))) {
      toast.error('Enter a valid unmasked passport number (at least 3 characters).');
      return;
    }
    const trimmedVisa = editVisaNumber.trim();
    if (trimmedVisa && (trimmedVisa.length < 3 || /^\*+/.test(trimmedVisa))) {
      toast.error('Enter a valid unmasked visa number (at least 3 characters).');
      return;
    }
    const trimmedAckUrl = boiAckUrl.trim();
    if (
      boiNextStatus === 'ACKNOWLEDGED' &&
      !submittingRecord.acknowledgementDocUrl &&
      !trimmedAckUrl
    ) {
      toast.error(t('ackDocUrlRequiredError'));
      return;
    }
    if (trimmedAckUrl && !isSafeHttpUrl(trimmedAckUrl)) {
      toast.error(t('ackDocUrlInvalidError'));
      return;
    }
    setConfirmUpdateOpen(true);
  };

  const executeUpdateBoi = async () => {
    if (!submittingRecord) return;

    setUpdatingBoi(true);
    try {
      const trimmedAckUrl = boiAckUrl.trim();
      const trimmedPassport = editPassportNumber.trim();
      const trimmedVisa = editVisaNumber.trim();
      const res = await fetch('/api/v1/hotel/form-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: submittingRecord.id,
          status: boiNextStatus,
          ...(boiAppNo.trim() ? { formCApplicationNumber: boiAppNo.trim() } : {}),
          ...(trimmedAckUrl ? { acknowledgementDocUrl: trimmedAckUrl } : {}),
          ...(trimmedPassport ? { passportNumber: trimmedPassport } : {}),
          ...(trimmedVisa ? { visaNumber: trimmedVisa } : {}),
          notes: boiNotes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('updateFailedToast')));
        return;
      }
      toast.success(t('updateSuccessToast'));
      setConfirmUpdateOpen(false);
      setSubmittingRecord(null);
      await fetchFormC();
    } catch {
      toast.error(t('updateNetworkToast'));
    } finally {
      setUpdatingBoi(false);
    }
  };

  const summary = useMemo(() => {
    const pending = records.filter(
      (r) => r.status === 'PENDING_SUBMISSION' || r.status === 'OVERDUE'
    );
    const overdue = pending.filter((r) => r.status === 'OVERDUE' || r.hoursRemaining < 0);
    const compliant = records.filter(
      (r) => r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED'
    );
    return {
      total: records.length,
      pendingCount: pending.length,
      overdueCount: overdue.length,
      compliantCount: compliant.length,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    if (statusFilter === 'ALL') return records;
    if (statusFilter === 'OVERDUE') {
      return records.filter(
        (r) => r.status === 'OVERDUE' || (r.status === 'PENDING_SUBMISSION' && r.hoursRemaining < 0)
      );
    }
    return records.filter((r) => r.status === statusFilter);
  }, [records, statusFilter]);

  const boiUpdateConfirmDetails: ConfirmDialogDetail[] = submittingRecord
    ? [
        {
          label: t('detailGuestCase'),
          value: `${submittingRecord.guestFullName} (${submittingRecord.nationality})`,
        },
        ...(boiAppNo.trim()
          ? [
              {
                label: t('boiRefDetailLabel'),
                value: boiAppNo.trim(),
              },
            ]
          : []),
        {
          label: t('filingStageLabel'),
          value:
            boiNextStatus === 'ACKNOWLEDGED'
              ? t('stageAcknowledged')
              : boiNextStatus === 'SUBMITTED_TO_BOI'
                ? t('stageSubmitted')
                : localizeEnumLabel(boiNextStatus, tEnums, 'status'),
        },
        ...(editPassportNumber.trim()
          ? [
              {
                label: t('passportNoLabel').replace(/\s*\*$/, ''),
                value: 'Updated (will be encrypted)',
              },
            ]
          : []),
        ...(editVisaNumber.trim()
          ? [
              {
                label: 'Visa Number',
                value: 'Updated',
              },
            ]
          : []),
        ...(boiAckUrl.trim()
          ? [
              {
                label: t('ackDocUrlDetailLabel'),
                value: boiAckUrl.trim(),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { hotel: hotelName || tNav('portalName') })}
        breadcrumbs={[
          { label: tNav('portalHomeLabel'), href: '/hotel/dashboard' },
          { label: t('breadcrumbFormC') },
        ]}
        actions={
          <Link
            href="/hotel/form-c/create"
            className="inline-flex items-center gap-1.5 px-4 min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white rounded-md text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('registerButton')}</span>
          </Link>
        }
      />

      {/* Unified Compliance Metric Strip */}
      <div className="bg-surface-200 border border-surface-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden">
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('totalFilings')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {summary.total}
          </p>
          <p className="text-xs text-surface-500 mt-0.5">{t('totalFilingsSub')}</p>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('pendingSubmission')}</p>
          <p className="text-2xl font-bold text-warning-700 mt-1 tabular-nums">
            {summary.pendingCount}
          </p>
          <p className="text-xs text-surface-500 mt-0.5">{t('pendingSubmissionSub')}</p>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('overdue')}</p>
          <p
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.overdueCount > 0 ? 'text-danger-700' : 'text-surface-900'
            }`}
          >
            {summary.overdueCount}
          </p>
          <p className="text-xs text-surface-500 mt-0.5">{t('overdueSub')}</p>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('compliant')}</p>
          <p className="text-2xl font-bold text-success-700 mt-1 tabular-nums">
            {summary.compliantCount}
          </p>
          <p className="text-xs text-surface-500 mt-0.5">{t('compliantSub')}</p>
        </div>
      </div>

      {/* Separated Statutory Encryption & MED/MED-X Callout */}
      <div className="px-4 py-3 rounded-lg bg-surface-50 border border-surface-200 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary-600 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs text-surface-700 leading-relaxed">
          {t('encryptionNoticeBefore')}
          <strong className="text-surface-900">{t('medLabel')}</strong>
          {t('encryptionNoticeMiddle')}
          <strong className="text-surface-900">{t('medXLabel')}</strong>
          {t('encryptionNoticeAfter')}
        </p>
      </div>

      {/* Filter Tabs & Ledger Table */}
      <Card padding="none" className="border-surface-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200 flex flex-wrap items-center justify-between gap-3">
          <Tabs
            variant="pills"
            activeTab={statusFilter}
            onChange={setStatusFilter}
            tabs={FILTER_KEYS.map((key) => ({
              id: key,
              label:
                key === 'OVERDUE'
                  ? localizeEnumLabel('OVERDUE', tEnums, 'status')
                  : t(`filterOptions.${key}`),
            }))}
          />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {summary.overdueCount > 0 && (
              <Badge variant="danger" dot>
                {t('queueOverduePill', { count: summary.overdueCount })}
              </Badge>
            )}
            <Badge variant="success" dot>
              {t('queueCompliantPill', { count: summary.compliantCount })}
            </Badge>
          </div>
        </div>

        {loading ? (
          <div role="status" aria-busy="true" aria-label={t('title')} className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : errorMessage ? (
          <div role="alert" className="p-6 flex flex-wrap items-center justify-between gap-4 bg-danger-50/50 border-t border-danger-200">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchFormC()}>
              {t('retry')}
            </Button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileCheck2 className="w-7 h-7" />}
              title={t('emptyTitle')}
              description={t('emptyDesc')}
              action={
                <Link
                  href="/hotel/form-c/create"
                  className="inline-flex items-center gap-1.5 px-4 min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white rounded-md text-sm font-medium transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('registerButton')}</span>
                </Link>
              }
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('colGuestVisa')}</TableHead>
                <TableHead>{t('colReservation')}</TableHead>
                <TableHead>{t('colPassportVisa')}</TableHead>
                <TableHead>{t('colWindow')}</TableHead>
                <TableHead>{t('colBoiApp')}</TableHead>
                <TableHead>{t('colStatus')}</TableHead>
                <TableHead align="end">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRecords.map((rec) => {
                const isPending =
                  rec.status === 'PENDING_SUBMISSION' || rec.status === 'OVERDUE';
                const isOverdue =
                  rec.status === 'OVERDUE' ||
                  (rec.status === 'PENDING_SUBMISSION' && rec.hoursRemaining < 0);
                const submittedLate = Boolean(
                  !isPending &&
                    rec.submittedAt &&
                    new Date(rec.submittedAt).getTime() > new Date(rec.deadline).getTime()
                );

                return (
                  <TableRow key={rec.id}>
                    <TableCell dataLabel={t('colGuestVisa')} className="py-4">
                      <div>
                        <p className="font-semibold text-surface-900">{rec.guestFullName}</p>
                        <p className="text-xs text-surface-500 mt-0.5">
                          {rec.nationality} · {localizeEnumLabel(rec.visaType, tEnums, 'label')}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colReservation')} className="py-4">
                      <div>
                        {rec.booking ? (
                          <>
                            <p className="font-mono text-xs font-semibold text-surface-900 tabular-nums">
                              {rec.booking.bookingNo}
                            </p>
                            <p className="text-xs text-surface-500 mt-0.5">{rec.booking.roomType}</p>
                          </>
                        ) : (
                          <span className="text-xs text-surface-500">{t('linkedCase')}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colPassportVisa')} className="py-4 font-mono text-xs tabular-nums">
                      <div>
                        <p className="text-surface-900">{rec.passportNumber}</p>
                        <p className="text-surface-500 mt-0.5">{rec.visaNumber}</p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colWindow')} className="py-4">
                      <div>
                        {isPending ? (
                          <div className="space-y-1">
                            <Badge variant={isOverdue ? 'danger' : 'warning'} dot>
                              {isOverdue
                                ? t('hoursOverdueBadge', {
                                    hours: Math.abs(rec.hoursRemaining),
                                  })
                                : tDash('hoursLeft', { hours: rec.hoursRemaining })}
                            </Badge>
                            <p className="text-xs text-surface-500 tabular-nums">
                              {t('deadlinePrefix', {
                                date: formatLocalizedDate(rec.deadline, locale, 'dateTime'),
                              })}
                            </p>
                          </div>
                        ) : submittedLate ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-xs text-danger-700 font-medium tabular-nums">
                              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                {rec.submittedAt
                                  ? t('filedPrefix', {
                                      date: formatLocalizedDate(rec.submittedAt, locale),
                                    })
                                  : t('overdue')}
                              </span>
                            </div>
                            <Badge variant="danger" dot>
                              {localizeEnumLabel('OVERDUE', tEnums, 'status')}
                            </Badge>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs text-success-700 font-medium tabular-nums">
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {rec.submittedAt
                                ? t('filedPrefix', {
                                    date: formatLocalizedDate(rec.submittedAt, locale),
                                  })
                                : t('slaWithinWindow')}
                            </span>
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colBoiApp')} className="py-4">
                      <div className="space-y-1">
                        <p className="font-mono text-xs font-medium text-surface-900">
                          {rec.formCApplicationNumber || (
                            <span className="text-surface-500 font-sans">
                              {t('pendingBoiRef')}
                            </span>
                          )}
                        </p>
                        {rec.acknowledgementDocUrl && isSafeHttpUrl(rec.acknowledgementDocUrl) && (
                          <a
                            href={rec.acknowledgementDocUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline min-h-[28px]"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Acknowledgement Doc</span>
                          </a>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colStatus')} className="py-4">
                      <StatusBadge status={rec.status} size="sm" />
                    </TableCell>
                    <TableCell dataLabel={t('colActions')} align="end" className="py-4">
                      {(rec.status === 'PENDING_SUBMISSION' || rec.status === 'OVERDUE') && (
                        <Button
                          size="sm"
                          onClick={() => openSubmitModal(rec)}
                          className="whitespace-nowrap"
                        >
                          {t('recordBoiBtn')}
                        </Button>
                      )}
                      {rec.status === 'SUBMITTED_TO_BOI' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openSubmitModal(rec)}
                          className="whitespace-nowrap"
                        >
                          {t('markAcknowledgedBtn')}
                        </Button>
                      )}
                      {rec.status === 'ACKNOWLEDGED' && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-success-700">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {t('archivedLabel')}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <Modal
        open={Boolean(submittingRecord)}
        onClose={() => {
          setConfirmUpdateOpen(false);
          setSubmittingRecord(null);
        }}
        title={t('updateModalTitle')}
        maxWidth="sm"
      >
        {submittingRecord && (() => {
          const isOpenFiling =
            submittingRecord.status === 'PENDING_SUBMISSION' ||
            submittingRecord.status === 'OVERDUE';
          const isSubmittingStage =
            boiNextStatus === 'SUBMITTED_TO_BOI' || boiNextStatus === 'ACKNOWLEDGED';
          const stageOptions = isOpenFiling
            ? [
                {
                  value: submittingRecord.status,
                  label: localizeEnumLabel(submittingRecord.status, tEnums, 'status'),
                },
                { value: 'SUBMITTED_TO_BOI', label: t('stageSubmitted') },
                { value: 'ACKNOWLEDGED', label: t('stageAcknowledged') },
              ]
            : [
                { value: 'SUBMITTED_TO_BOI', label: t('stageSubmitted') },
                { value: 'ACKNOWLEDGED', label: t('stageAcknowledged') },
              ];

          return (
          <form onSubmit={handleConfirmUpdateBoi} className="space-y-4">
            <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 text-xs space-y-1">
              <p className="font-semibold text-surface-900">{submittingRecord.guestFullName}</p>
              <p className="text-surface-600 font-mono">
                {submittingRecord.nationality} · {t('detailPassport')} {submittingRecord.passportNumber} · Visa {submittingRecord.visaNumber}
              </p>
            </div>

            {isOpenFiling && (
              <div className="space-y-3 p-3.5 rounded-md border border-surface-200 bg-white">
                <p className="text-xs font-medium text-surface-700">
                  Update guest identity numbers if needed (leave blank to keep existing values).
                </p>
                {submittingRecord.visaNumber === 'PENDING' && (
                  <p className="text-xs font-medium text-warning-700">
                    Visa number is currently PENDING — enter the verified visa number before filing.
                  </p>
                )}
                <Input
                  id={editPassportId}
                  label="Update Passport Number (optional)"
                  placeholder={submittingRecord.passportNumber}
                  value={editPassportNumber}
                  onChange={(e) => setEditPassportNumber(e.target.value)}
                  className="font-mono"
                />
                <Input
                  id={editVisaId}
                  label="Update Visa Number (optional)"
                  placeholder={submittingRecord.visaNumber}
                  value={editVisaNumber}
                  onChange={(e) => setEditVisaNumber(e.target.value)}
                  className="font-mono"
                />
              </div>
            )}

            <Input
              id={boiInputId}
              label={t('boiRefLabel')}
              placeholder={t('boiRefPlaceholder')}
              value={boiAppNo}
              onChange={(e) => setBoiAppNo(e.target.value)}
              className="font-mono"
              required={isSubmittingStage}
            />

            <Select
              label={t('filingStageLabel')}
              value={boiNextStatus}
              onChange={setBoiNextStatus}
              options={stageOptions}
            />

            {(boiNextStatus === 'ACKNOWLEDGED' || boiAckUrl) && (
              <Input
                id={boiAckUrlId}
                type="url"
                label={t('ackDocUrlLabel')}
                placeholder={t('ackDocUrlPlaceholder')}
                value={boiAckUrl}
                onChange={(e) => setBoiAckUrl(e.target.value)}
                required={
                  boiNextStatus === 'ACKNOWLEDGED' && !submittingRecord.acknowledgementDocUrl
                }
              />
            )}

            <div>
              <label
                htmlFor={boiNotesId}
                className="block text-xs font-semibold text-surface-600 mb-1.5"
              >
                {t('auditNoteLabel')}
              </label>
              <textarea
                id={boiNotesId}
                rows={2}
                value={boiNotes}
                onChange={(e) => setBoiNotes(e.target.value)}
                className="w-full p-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSubmittingRecord(null)}
              >
                {t('cancelBtn')}
              </Button>
              <Button type="submit" isLoading={updatingBoi}>
                {t('confirmFilingBtn')}
              </Button>
            </div>
          </form>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={confirmUpdateOpen}
        onCancel={() => {
          if (!updatingBoi) setConfirmUpdateOpen(false);
        }}
        onConfirm={executeUpdateBoi}
        title={t('confirmUpdateTitle')}
        message={t('confirmUpdateMsg')}
        confirmLabel={t('confirmUpdateBtn')}
        variant="warning"
        loading={updatingBoi}
        details={boiUpdateConfirmDetails}
      />
    </div>
  );
}
