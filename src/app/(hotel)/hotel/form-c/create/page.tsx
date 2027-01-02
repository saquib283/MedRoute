'use client';

/**
 * Afzal Healthcare — Dedicated FRRO Form 'C' Registration Page
 * Replaces inline modal entry with a structured compliance workspace, live 24h BoI SLA
 * deadline calculation, submission readiness checklist, and encrypted passport submission.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  CalendarClock,
  FileCheck2,
  IdCard,
  Plane,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { parseIstDateTimeInputToIso } from '@/lib/validation/booking-helpers';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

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

function toLocalDateInput(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const dateOnlyMatch = dateInput.match(/^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/);
    if (dateOnlyMatch) return dateOnlyMatch[1];
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toLocalDateTimeInput(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const dateOnlyMatch = dateInput.match(/^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/);
    if (dateOnlyMatch) return `${dateOnlyMatch[1]}T14:00`;
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return `${toLocalDateInput(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function HotelFormCCreatePage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('portals.hotel.formC');
  const tNav = useTranslations('portals.hotel.nav');
  const tCreate = useTranslations('portals.createPages.hotelFormC');
  const tCommon = useTranslations('portals.createPages.common');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [hotelLabel, setHotelLabel] = useState('');
  const [eligibleBookings, setEligibleBookings] = useState<EligibleBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  const prefilledRef = useRef(false);

  const guestNameId = useId();
  const nationalityId = useId();
  const passportId = useId();
  const visaNoId = useId();
  const appNoId = useId();
  const notesId = useId();

  const applyBookingPreset = useCallback(
    (booking: EligibleBooking | undefined, opts?: { captureInitial?: boolean }) => {
      if (!booking) return;
      const derivedArrival =
        toLocalDateTimeInput(booking.checkInDate) || toLocalDateTimeInput(new Date());
      const derivedDeparture = toLocalDateInput(booking.checkOutDate);
      const nextGuestName = booking.patient?.user?.fullName || '';
      const nextNationality = booking.patient?.nationality || '';
      setSelectedBookingId(booking.id);
      setGuestFullName(nextGuestName);
      setNationality(nextNationality);
      setArrivalDate(derivedArrival);
      setDepartureDate(derivedDeparture);
      if (opts?.captureInitial) {
        setInitialSnapshot(
          JSON.stringify({
            selectedBookingId: booking.id,
            guestFullName: nextGuestName,
            nationality: nextNationality,
            passportNumber: '',
            visaNumber: '',
            visaType: 'MEDICAL',
            arrivalDate: derivedArrival,
            departureDate: derivedDeparture,
            formCApplicationNumber: '',
            notes: '',
          })
        );
      }
    },
    []
  );

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const requestedBookingId =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('bookingId')?.trim() || ''
        : '';
    try {
      const res = await fetch('/api/v1/hotel/form-c');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        if (json.data.hotel) {
          setHotelLabel(`${json.data.hotel.name}, ${json.data.hotel.city}`);
        }
        const bookings = (json.data.eligibleBookings || []) as EligibleBooking[];
        setEligibleBookings(bookings);
        if (!prefilledRef.current && bookings.length > 0) {
          prefilledRef.current = true;
          const match = requestedBookingId
            ? bookings.find((b) => b.id === requestedBookingId)
            : undefined;
          if (match || bookings.length === 1) {
            applyBookingPreset(match || bookings[0], { captureInitial: true });
          } else {
            setInitialSnapshot(
              JSON.stringify({
                selectedBookingId: '',
                guestFullName: '',
                nationality: '',
                passportNumber: '',
                visaNumber: '',
                visaType: 'MEDICAL',
                arrivalDate: '',
                departureDate: '',
                formCApplicationNumber: '',
                notes: '',
              })
            );
          }
        }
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
  }, [applyBookingPreset, t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadBookings();
    });
  }, [loadBookings]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        selectedBookingId,
        guestFullName,
        nationality,
        passportNumber,
        visaNumber,
        visaType,
        arrivalDate,
        departureDate,
        formCApplicationNumber,
        notes,
      }),
    [
      selectedBookingId,
      guestFullName,
      nationality,
      passportNumber,
      visaNumber,
      visaType,
      arrivalDate,
      departureDate,
      formCApplicationNumber,
      notes,
    ]
  );

  const isDirty =
    !loading &&
    !creating &&
    !submittedSuccessfully &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;
  useUnsavedChangesGuard(isDirty, tCommon('unsavedWarning'));

  const selectedBooking = useMemo(
    () => eligibleBookings.find((b) => b.id === selectedBookingId) || null,
    [eligibleBookings, selectedBookingId]
  );

  const computedSlaDeadlineIso = useMemo(() => {
    if (!arrivalDate) return null;
    const iso = parseIstDateTimeInputToIso(arrivalDate);
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return new Date(d.getTime() + 24 * 60 * 60 * 1000).toISOString();
  }, [arrivalDate]);

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookingId) {
      toast.error(t('selectBookingError'));
      return;
    }
    setConfirmOpen(true);
  };

  const executeCreate = async () => {
    setCreating(true);
    try {
      const arrivalIso = parseIstDateTimeInputToIso(arrivalDate);
      if (!arrivalIso) {
        toast.error(t('createFailedToast'));
        return;
      }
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
          arrivalDate: arrivalIso,
          departureDate: departureDate ? new Date(departureDate).toISOString() : undefined,
          formCApplicationNumber: formCApplicationNumber.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('createFailedToast')));
        return;
      }
      setSubmittedSuccessfully(true);
      toast.success(t('createSuccessToast'));
      setConfirmOpen(false);
      router.push('/hotel/form-c');
    } catch {
      toast.error(t('createErrorToast'));
    } finally {
      setCreating(false);
    }
  };

  const readinessItems = [
    {
      id: 'booking',
      label: tCreate('checkBooking'),
      done: Boolean(selectedBookingId),
      required: true,
    },
    {
      id: 'guest',
      label: tCreate('checkGuestPassport'),
      done: Boolean(guestFullName.trim() && nationality.trim() && passportNumber.trim()),
      required: true,
    },
    {
      id: 'visa',
      label: tCreate('checkVisa'),
      done: Boolean(visaNumber.trim() && visaType),
      required: true,
    },
    {
      id: 'arrival',
      label: tCreate('checkArrival'),
      done: Boolean(arrivalDate),
      required: true,
    },
  ];

  const canSubmit = readinessItems.every((item) => item.done);

  const confirmDetails: ConfirmDialogDetail[] = [
    {
      label: t('detailGuestCase'),
      value: `${guestFullName.trim()} (${nationality.trim()})`,
    },
    {
      label: t('detailPassport'),
      value: `${passportNumber.trim()} · ${t('detailVisaPrefix', { no: visaNumber.trim() })}`,
    },
    {
      label: t('detailRef'),
      value: formCApplicationNumber.trim() || t('pendingBoiRef'),
    },
  ];

  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label={tCreate('title')} className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-96 bg-surface-150 rounded-lg animate-pulse" />
          <div className="lg:col-span-4 h-72 bg-surface-150 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadBookings()}>
            {t('retry')}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={tCreate('title')}
        subtitle={hotelLabel ? `${hotelLabel} · ${tCreate('subtitle')}` : tCreate('subtitle')}
        breadcrumbs={[
          { label: tCreate('portalCrumb'), href: '/hotel/dashboard' },
          { label: tCreate('formCCrumb'), href: '/hotel/form-c' },
          { label: tCreate('title') },
        ]}
        actions={
          <Link
            href="/hotel/form-c"
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-white border border-surface-300 rounded-md text-sm font-medium text-surface-700 hover:bg-surface-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{tCommon('backBtn')}</span>
          </Link>
        }
      />

      {eligibleBookings.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileCheck2 className="w-7 h-7" />}
            title={tCreate('noEligibleTitle')}
            description={tCreate('noEligibleDesc')}
            action={
              <Link
                href="/hotel/bookings"
                className="inline-flex items-center justify-center px-4 min-h-[44px] rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors"
              >
                {tNav('bookings')}
              </Link>
            }
          />
        </Card>
      ) : (
        <form onSubmit={handleOpenConfirm} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            <FormSectionCard
              icon={<UserCheck className="w-5 h-5" />}
              title={tCreate('bookingSection')}
              description={tCreate('bookingDesc')}
            >
              <Select
                label={t('selectBookingLabel')}
                value={selectedBookingId}
                onChange={(val) => {
                  const found = eligibleBookings.find((item) => item.id === val);
                  applyBookingPreset(found);
                }}
                searchable
                options={eligibleBookings.map((b) => ({
                  value: b.id,
                  label: `${b.bookingNo} — ${b.patient.user.fullName} (${b.patient.nationality})`,
                  description: `${b.roomType} · ${formatLocalizedDate(b.checkInDate, locale)}`,
                }))}
                required
              />

              {selectedBooking && (
                <div className="px-4 py-3 rounded-md bg-surface-50 border border-surface-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="font-mono font-semibold text-surface-900 tabular-nums">
                    {selectedBooking.bookingNo} · {selectedBooking.roomType}
                  </span>
                  <span className="text-surface-600 tabular-nums">
                    {formatLocalizedDate(selectedBooking.checkInDate, locale)} →{' '}
                    {formatLocalizedDate(selectedBooking.checkOutDate, locale)}
                  </span>
                </div>
              )}
            </FormSectionCard>

            <FormSectionCard
              icon={<IdCard className="w-5 h-5" />}
              title={tCreate('guestSection')}
              description={tCreate('guestDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  id={guestNameId}
                  label={t('guestNameLabel')}
                  value={guestFullName}
                  onChange={(e) => setGuestFullName(e.target.value)}
                  required
                />
                <Input
                  id={nationalityId}
                  label={t('nationalityLabel')}
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  required
                />
              </div>
              <Input
                id={passportId}
                label={t('passportNoLabel')}
                placeholder={t('passportPlaceholder')}
                value={passportNumber}
                onChange={(e) => setPassportNumber(e.target.value.toUpperCase())}
                className="font-mono"
                required
              />
            </FormSectionCard>

            <FormSectionCard
              icon={<Plane className="w-5 h-5" />}
              title={tCreate('visaSection')}
              description={tCreate('visaDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label={t('visaCategoryLabel')}
                  value={visaType}
                  onChange={setVisaType}
                  options={[
                    { value: 'MEDICAL', label: localizeEnumLabel('MEDICAL', tEnums, 'label') },
                    {
                      value: 'MEDICAL_ATTENDANT',
                      label: localizeEnumLabel('MEDICAL_ATTENDANT', tEnums, 'label'),
                    },
                    { value: 'E_MEDICAL', label: localizeEnumLabel('E_MEDICAL', tEnums, 'label') },
                  ]}
                  required
                />
                <Input
                  id={visaNoId}
                  label={t('visaNoLabel')}
                  placeholder={t('visaNoPlaceholder')}
                  value={visaNumber}
                  onChange={(e) => setVisaNumber(e.target.value.toUpperCase())}
                  className="font-mono"
                  required
                />
              </div>
            </FormSectionCard>

            <FormSectionCard
              icon={<CalendarClock className="w-5 h-5" />}
              title={tCreate('filingSection')}
              description={tCreate('filingDesc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <DatePicker
                  label={t('checkInTimestampLabel')}
                  value={arrivalDate}
                  onChange={setArrivalDate}
                  includeTime
                  required
                />
                <DatePicker
                  label={t('departureDateLabel')}
                  value={departureDate}
                  onChange={setDepartureDate}
                />
              </div>

              <Input
                id={appNoId}
                label={t('appNumberLabel')}
                placeholder={t('appNumberPlaceholder')}
                value={formCApplicationNumber}
                onChange={(e) => setFormCApplicationNumber(e.target.value.toUpperCase())}
                className="font-mono"
              />

              <div>
                <label
                  htmlFor={notesId}
                  className="block text-xs font-semibold text-surface-600 mb-1.5"
                >
                  {t('frontDeskRemarksLabel')}
                </label>
                <textarea
                  id={notesId}
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>
            </FormSectionCard>
          </div>

          {/* Sticky Compliance & Readiness Rail */}
          <div className="lg:col-span-4 lg:sticky lg:top-6 space-y-4">
            <Card className="space-y-3 border-surface-200">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-primary-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-[15px] font-semibold text-surface-900">
                    {tCreate('slaTitle')}
                  </h2>
                  <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                    {tCreate('slaDesc')}
                  </p>
                </div>
              </div>

              {computedSlaDeadlineIso && (
                <div className="px-3.5 py-2.5 rounded-md bg-surface-50 text-xs">
                  <span className="text-surface-500 block">{t('colWindow')}</span>
                  <span className="font-semibold text-surface-900 tabular-nums mt-0.5 block">
                    {t('deadlinePrefix', {
                      date: formatLocalizedDate(computedSlaDeadlineIso, locale, 'dateTime'),
                    })}
                  </span>
                </div>
              )}
            </Card>

            <ReadinessChecklistCard
              title={tCommon('checklistTitle')}
              items={readinessItems}
              requiredTag={tCommon('requiredTag')}
              recommendedTag={tCommon('recommendedTag')}
            />

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5">
              <Button
                type="submit"
                disabled={!canSubmit}
                isLoading={creating}
                className="w-full justify-center"
              >
                {t('saveRecordBtn')}
              </Button>
              <Link
                href="/hotel/form-c"
                className="inline-flex items-center justify-center w-full px-4 min-h-[44px] rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-sm font-medium text-surface-700 transition-colors"
              >
                {tCommon('cancelBtn')}
              </Link>
            </div>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onCancel={() => {
          if (!creating) setConfirmOpen(false);
        }}
        onConfirm={executeCreate}
        title={t('confirmCreateTitle')}
        message={t('confirmCreateMsg')}
        confirmLabel={t('confirmCreateBtn')}
        variant="warning"
        loading={creating}
        details={confirmDetails}
      />
    </div>
  );
}
