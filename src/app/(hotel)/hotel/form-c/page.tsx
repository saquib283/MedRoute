'use client';

/**
 * Afzal Healthcare — Partner Hotel e-FRRO Form 'C' Compliance Desk
 * Foreigner arrival registration within 24h under Foreigners Act (1946) & BoI e-FRRO rules.
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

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
  submittedAt: string | null;
  submittedBy: string | null;
  notes: string | null;
  hoursRemaining: number;
  booking?: {
    id: string;
    bookingNo: string;
    roomType: string;
    status: string;
  } | null;
}

interface EligibleBooking {
  id: string;
  bookingNo: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  roomType: string;
  numGuests: number;
  patient: {
    nationality: string;
    user: { fullName: string };
  };
  _count: { formCRegistrations: number };
}

export default function HotelFormCPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.formC');
  const tDash = useTranslations('portals.hotel.dashboard');
  const tNav = useTranslations('portals.hotel.nav');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [hotelName, setHotelName] = useState('');
  const [records, setRecords] = useState<FormCRecord[]>([]);
  const [eligibleBookings, setEligibleBookings] = useState<EligibleBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // New Form C Filing Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [guestFullName, setGuestFullName] = useState('');
  const [nationality, setNationality] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [visaNumber, setVisaNumber] = useState('');
  const [visaType, setVisaType] = useState('MEDICAL');
  const [arrivalDate, setArrivalDate] = useState('');
  const [departureDate, setDepartureDate] = useState('');
  const [formCApplicationNumber, setFormCApplicationNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);

  // Submit / Update BoI App Number Modal
  const [submittingRecord, setSubmittingRecord] = useState<FormCRecord | null>(null);
  const [boiAppNo, setBoiAppNo] = useState('');
  const [boiNextStatus, setBoiNextStatus] = useState('SUBMITTED_TO_BOI');
  const [boiNotes, setBoiNotes] = useState('');
  const [updatingBoi, setUpdatingBoi] = useState(false);
  const [pendingFormCConfirm, setPendingFormCConfirm] = useState<'CREATE' | 'UPDATE_BOI' | null>(null);

  const guestNameId = useId();
  const nationalityId = useId();
  const passportId = useId();
  const visaNoId = useId();
  const arrivalId = useId();
  const departureId = useId();
  const appNoId = useId();
  const notesId = useId();
  const boiInputId = useId();
  const boiNotesId = useId();

  const fetchFormC = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c');
      const json = await res.json();
      if (json.success && json.data) {
        if (json.data.hotel) {
          setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
        }
        setRecords(json.data.records || []);
        setEligibleBookings(json.data.eligibleBookings || []);
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadErrorToast')));
      }
    } catch {
      toast.error(t('networkErrorToast'));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/form-c')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          if (json.data.hotel) {
            setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
          }
          setRecords(json.data.records || []);
          setEligibleBookings(json.data.eligibleBookings || []);
        } else {
          toast.error(translateApiError(json.error, tErrors, t('loadErrorToast')));
        }
      })
      .catch(() => {
        if (active) toast.error(t('networkErrorToast'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, tErrors]);

  const applyBookingPreset = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    const match = eligibleBookings.find((b) => b.id === bookingId);
    if (!match) return;
    setGuestFullName(match.patient.user.fullName);
    setNationality(match.patient.nationality);
    setArrivalDate(match.checkInDate.slice(0, 16));
    setDepartureDate(match.checkOutDate.slice(0, 10));
    setVisaType(match._count.formCRegistrations > 0 ? 'MEDICAL_ATTENDANT' : 'MEDICAL');
  };

  const openCreateModal = () => {
    const defaultBooking =
      eligibleBookings.find((b) => b.status === 'CHECKED_IN' && b._count.formCRegistrations === 0) ||
      eligibleBookings[0];

    setPassportNumber('');
    setVisaNumber('');
    setFormCApplicationNumber('');
    setNotes('');
    if (defaultBooking) {
      applyBookingPreset(defaultBooking.id);
    } else {
      setSelectedBookingId('');
      setGuestFullName('');
      setNationality('');
      setVisaType('MEDICAL');
      setArrivalDate(new Date().toISOString().slice(0, 16));
      setDepartureDate('');
    }
    setShowCreateModal(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookingId) {
      toast.error(t('selectBookingError'));
      return;
    }
    setPendingFormCConfirm('CREATE');
  };

  const executeCreateSubmit = async () => {
    if (!selectedBookingId) return;
    setCreating(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: selectedBookingId,
          guestFullName,
          nationality,
          passportNumber,
          visaNumber,
          visaType,
          arrivalDate: new Date(arrivalDate).toISOString(),
          departureDate: departureDate ? new Date(departureDate).toISOString() : undefined,
          formCApplicationNumber: formCApplicationNumber.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('createFailedToast')));
        return;
      }
      toast.success(t('createSuccessToast'));
      setShowCreateModal(false);
      await fetchFormC();
    } catch {
      toast.error(t('createErrorToast'));
    } finally {
      setCreating(false);
      setPendingFormCConfirm(null);
    }
  };

  const openSubmitModal = (record: FormCRecord) => {
    setSubmittingRecord(record);
    setBoiAppNo(record.formCApplicationNumber || '');
    setBoiNextStatus(
      record.status === 'SUBMITTED_TO_BOI' ? 'ACKNOWLEDGED' : 'SUBMITTED_TO_BOI'
    );
    setBoiNotes(record.notes || '');
  };

  const handleUpdateBoi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submittingRecord || !boiAppNo.trim()) {
      toast.error(t('boiRefRequiredError'));
      return;
    }
    setPendingFormCConfirm('UPDATE_BOI');
  };

  const executeUpdateBoi = async () => {
    if (!submittingRecord) return;
    setUpdatingBoi(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: submittingRecord.id,
          status: boiNextStatus,
          formCApplicationNumber: boiAppNo.trim(),
          notes: boiNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('updateFailedToast')));
        return;
      }
      toast.success(t('updateSuccessToast'));
      setSubmittingRecord(null);
      await fetchFormC();
    } catch {
      toast.error(t('updateNetworkToast'));
    } finally {
      setUpdatingBoi(false);
      setPendingFormCConfirm(null);
    }
  };

  const filteredRecords = records.filter(
    (r) => statusFilter === 'ALL' || r.status === statusFilter
  );
  const pendingCount = records.filter((r) => r.status === 'PENDING_SUBMISSION').length;
  const overdueCount = records.filter(
    (r) => r.status === 'PENDING_SUBMISSION' && r.hoursRemaining < 0
  ).length;
  const compliantCount = records.filter(
    (r) => r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED'
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { hotel: hotelName || tNav('roleBadge') })}
        breadcrumbs={[
          { label: tDash('breadcrumbDesk'), href: '/hotel/dashboard' },
          { label: t('breadcrumbFormC') },
        ]}
        actions={
          <Button onClick={openCreateModal} disabled={eligibleBookings.length === 0}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('registerButton')}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('totalFilings')}
          value={records.length}
          subtitle={t('totalFilingsSub')}
          icon={<FileCheck2 className="w-5 h-5" aria-hidden="true" />}
        />
        <StatCard
          title={t('pendingSubmission')}
          value={pendingCount}
          subtitle={t('pendingSubmissionSub')}
          icon={<Clock className="w-5 h-5" aria-hidden="true" />}
          variant={pendingCount > 0 ? 'warning' : 'default'}
        />
        <StatCard
          title={t('overdue')}
          value={overdueCount}
          subtitle={t('overdueSub')}
          icon={<AlertTriangle className="w-5 h-5" aria-hidden="true" />}
          variant={overdueCount > 0 ? 'danger' : 'default'}
        />
        <StatCard
          title={t('compliant')}
          value={compliantCount}
          subtitle={t('compliantSub')}
          icon={<ShieldCheck className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <Card padding="sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-surface-600 leading-relaxed max-w-2xl">
            {t('encryptionNoticeBefore')}
            <span className="font-semibold text-surface-800">{t('medLabel')}</span>
            {t('encryptionNoticeMiddle')}
            <span className="font-semibold text-surface-800">{t('medXLabel')}</span>
            {t('encryptionNoticeAfter')}
          </p>
          <Select
            label={t('filterLabel')}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ALL', label: t('filterOptions.ALL') },
              { value: 'PENDING_SUBMISSION', label: t('filterOptions.PENDING_SUBMISSION') },
              { value: 'SUBMITTED_TO_BOI', label: t('filterOptions.SUBMITTED_TO_BOI') },
              { value: 'ACKNOWLEDGED', label: t('filterOptions.ACKNOWLEDGED') },
            ]}
            className="sm:w-56 shrink-0"
          />
        </div>
      </Card>

      <Card padding="none">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-6 h-6" aria-hidden="true" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('colGuestVisa')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colReservation')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colPassportVisa')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colWindow')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colBoiApp')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colStatus')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {filteredRecords.map((rec) => {
                  const isPending = rec.status === 'PENDING_SUBMISSION';
                  const isOverdue = isPending && rec.hoursRemaining < 0;

                  return (
                    <tr key={rec.id} className="hover:bg-surface-50/70 transition-colors align-top">
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-semibold text-surface-900">{rec.guestFullName}</p>
                        <p className="text-xs text-surface-600">
                          {rec.nationality} · {localizeEnumLabel(rec.visaType, tEnums, 'label')}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-surface-900">
                          {rec.booking?.bookingNo || t('linkedCase')}
                        </p>
                        {rec.booking?.roomType && (
                          <p className="text-xs text-surface-500">{rec.booking.roomType}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-surface-900">{rec.passportNumber}</p>
                        <p className="font-mono text-xs text-surface-500">{rec.visaNumber}</p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-1 whitespace-nowrap">
                        <p className="text-xs text-surface-700">
                          {t('deadlinePrefix', { date: formatLocalizedDate(rec.deadline, locale, 'dateTime') })}
                        </p>
                        {isPending ? (
                          <Badge variant={isOverdue ? 'danger' : 'warning'} dot>
                            {isOverdue
                              ? t('overdueBy', { hours: Math.abs(rec.hoursRemaining) })
                              : t('hoursRemaining', { hours: rec.hoursRemaining })}
                          </Badge>
                        ) : (
                          <span className="text-xs text-surface-500">
                            {t('filedPrefix', {
                              date: rec.submittedAt ? formatLocalizedDate(rec.submittedAt, locale, 'dateTime') : '—',
                            })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-mono text-xs font-semibold text-surface-900">
                          {rec.formCApplicationNumber || '—'}
                        </p>
                        {rec.submittedBy && (
                          <p className="text-xs text-surface-500 truncate max-w-44">{rec.submittedBy}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={rec.status} size="sm" />
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {rec.status === 'PENDING_SUBMISSION' && (
                          <Button size="sm" onClick={() => openSubmitModal(rec)}>
                            {t('recordBoiBtn')}
                          </Button>
                        )}
                        {rec.status === 'SUBMITTED_TO_BOI' && (
                          <Button size="sm" variant="secondary" onClick={() => openSubmitModal(rec)}>
                            {t('markAcknowledgedBtn')}
                          </Button>
                        )}
                        {rec.status === 'ACKNOWLEDGED' && (
                          <span className="text-xs font-medium text-success-700">{t('archivedLabel')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={showCreateModal}
        onClose={() => {
          setPendingFormCConfirm(null);
          setShowCreateModal(false);
        }}
        preventClose={creating || pendingFormCConfirm === 'CREATE'}
        title={t('createModalTitle')}
        subtitle={t('createModalSubtitle')}
        maxWidth="lg"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Select
            label={t('selectBookingLabel')}
            value={selectedBookingId}
            onChange={applyBookingPreset}
            options={eligibleBookings.map((b) => ({
              value: b.id,
              label: `${b.bookingNo} — ${b.patient.user.fullName} (${b.patient.nationality})`,
            }))}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={guestNameId} className="block text-xs font-medium text-surface-700">
                {t('guestNameLabel')}
              </label>
              <input
                id={guestNameId}
                type="text"
                required
                value={guestFullName}
                onChange={(e) => setGuestFullName(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={nationalityId} className="block text-xs font-medium text-surface-700">
                {t('nationalityLabel')}
              </label>
              <input
                id={nationalityId}
                type="text"
                required
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={passportId} className="block text-xs font-medium text-surface-700">
                {t('passportNoLabel')}
              </label>
              <input
                id={passportId}
                type="text"
                required
                placeholder={t('passportPlaceholder')}
                value={passportNumber}
                onChange={(e) => setPassportNumber(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={visaNoId} className="block text-xs font-medium text-surface-700">
                {t('visaNoLabel')}
              </label>
              <input
                id={visaNoId}
                type="text"
                required
                placeholder={t('visaNoPlaceholder')}
                value={visaNumber}
                onChange={(e) => setVisaNumber(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <Select
              label={t('visaCategoryLabel')}
              value={visaType}
              onChange={setVisaType}
              options={[
                { value: 'MEDICAL', label: localizeEnumLabel('MEDICAL', tEnums, 'label') },
                { value: 'MEDICAL_ATTENDANT', label: localizeEnumLabel('MEDICAL_ATTENDANT', tEnums, 'label') },
                { value: 'E_MEDICAL', label: localizeEnumLabel('E_MEDICAL', tEnums, 'label') },
              ]}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={arrivalId} className="block text-xs font-medium text-surface-700">
                {t('checkInTimestampLabel')}
              </label>
              <input
                id={arrivalId}
                type="datetime-local"
                required
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={departureId} className="block text-xs font-medium text-surface-700">
                {t('departureDateLabel')}
              </label>
              <input
                id={departureId}
                type="date"
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={appNoId} className="block text-xs font-medium text-surface-700">
              {t('appNumberLabel')}
            </label>
            <input
              id={appNoId}
              type="text"
              placeholder={t('appNumberPlaceholder')}
              value={formCApplicationNumber}
              onChange={(e) => setFormCApplicationNumber(e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={notesId} className="block text-xs font-medium text-surface-700">
              {t('frontDeskRemarksLabel')}
            </label>
            <textarea
              id={notesId}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreateModal(false)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={creating}>
              {t('saveRecordBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(submittingRecord)}
        onClose={() => {
          setPendingFormCConfirm(null);
          setSubmittingRecord(null);
        }}
        preventClose={updatingBoi || pendingFormCConfirm === 'UPDATE_BOI'}
        title={t('updateModalTitle')}
        subtitle={
          submittingRecord
            ? `${submittingRecord.guestFullName} · ${submittingRecord.nationality}`
            : undefined
        }
      >
        <form onSubmit={handleUpdateBoi} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={boiInputId} className="block text-xs font-medium text-surface-700">
              {t('boiRefLabel')}
            </label>
            <input
              id={boiInputId}
              type="text"
              required
              placeholder={t('boiRefPlaceholder')}
              value={boiAppNo}
              onChange={(e) => setBoiAppNo(e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <Select
            label={t('filingStageLabel')}
            value={boiNextStatus}
            onChange={setBoiNextStatus}
            options={[
              { value: 'SUBMITTED_TO_BOI', label: t('stageSubmitted') },
              { value: 'ACKNOWLEDGED', label: t('stageAcknowledged') },
            ]}
          />
          <div className="space-y-1.5">
            <label htmlFor={boiNotesId} className="block text-xs font-medium text-surface-700">
              {t('auditNoteLabel')}
            </label>
            <textarea
              id={boiNotesId}
              rows={2}
              value={boiNotes}
              onChange={(e) => setBoiNotes(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSubmittingRecord(null)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={updatingBoi}>
              {t('confirmFilingBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {(() => {
        if (!pendingFormCConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingFormCConfirm(null)}
            />
          );
        }

        if (pendingFormCConfirm === 'CREATE') {
          const matchedBooking = eligibleBookings.find(
            (b) => b.id === selectedBookingId
          );
          return (
            <ConfirmDialog
              open
              title={t('confirmCreateTitle')}
              message={t('confirmCreateMsg')}
              details={[
                {
                  label: t('detailGuestCase'),
                  value: matchedBooking
                    ? `${guestFullName.trim()} (${nationality.trim()}) · ${matchedBooking.bookingNo}`
                    : `${guestFullName.trim()} (${nationality.trim()})`,
                },
                {
                  label: t('detailPassport'),
                  value: `${passportNumber.trim()} · ${t('detailVisaPrefix', { no: visaNumber.trim() })}`,
                },
                {
                  label: t('detailRef'),
                  value: formCApplicationNumber.trim()
                    ? t('boiAppPrefix', { no: formCApplicationNumber.trim() })
                    : t('pendingBoiRef'),
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel={t('confirmCreateBtn')}
              variant="warning"
              loading={creating}
              onConfirm={() => void executeCreateSubmit()}
              onCancel={() => setPendingFormCConfirm(null)}
            />
          );
        }

        if (!submittingRecord) return null;

        return (
          <ConfirmDialog
            open
            title={t('confirmUpdateTitle')}
            message={t('confirmUpdateMsg')}
            details={[
              {
                label: t('detailGuestCase'),
                value: `${submittingRecord.guestFullName} · ${
                  submittingRecord.booking?.bookingNo ||
                  submittingRecord.id.slice(-8)
                }`,
              },
              {
                label: t('detailPassport'),
                value: submittingRecord.passportNumber,
              },
              {
                label: t('detailRef'),
                value: `${boiAppNo.trim()} · ${
                  localizeEnumLabel(boiNextStatus, tEnums, 'status')
                }`,
              },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel={t('confirmUpdateBtn')}
            variant="warning"
            loading={updatingBoi}
            onConfirm={() => void executeUpdateBoi()}
            onCancel={() => setPendingFormCConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
