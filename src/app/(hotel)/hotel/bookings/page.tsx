'use client';

/**
 * Afzal Healthcare — Partner Hotel Reservations & Front-Desk Check-In Queue
 * Scannable stays table with accurate 24h Form 'C' SLA status, coordinator visibility,
 * stay modification dialog, and direct deep links into Form 'C' registration.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  FileCheck2,
  Pencil,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Tabs } from '@/components/ui/Tabs';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { DatePicker } from '@/components/ui/DatePicker';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { FormCSlaPill } from '@/components/hotel/FormCSlaPill';
import type { HotelStayRecord } from '@/components/hotel/hotel-types';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

interface HotelMetricsPayload {
  hotel: {
    id: string;
    name: string;
    city: string;
    nightlyRateUsd: number;
    commissionPercent: number;
  };
  bookings: HotelStayRecord[];
  metrics: {
    totalBookings: number;
    grossRevenueUsd: number;
    commissionAmountUsd: number;
    netPayoutUsd: number;
  };
}

const BOOKING_STATUS_KEYS = [
  'ALL',
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
] as const;

const VALID_STATUS_SET = new Set<string>(BOOKING_STATUS_KEYS);

export default function HotelBookingsPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.bookings');
  const tNav = useTranslations('portals.hotel.nav');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [payload, setPayload] = useState<HotelMetricsPayload | null>(null);
  const [referenceNowMs, setReferenceNowMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [pendingBookingConfirm, setPendingBookingConfirm] = useState<{
    booking: HotelStayRecord;
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';
  } | null>(null);

  const [editingBooking, setEditingBooking] = useState<HotelStayRecord | null>(null);
  const [editRoomType, setEditRoomType] = useState('');
  const [editGuests, setEditGuests] = useState('1');
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const searchInputId = useId();
  const editRoomId = useId();
  const editGuestsId = useId();
  const editNotesId = useId();

  useEffect(() => {
    const paramStatus = new URLSearchParams(window.location.search).get('status')?.trim();
    if (paramStatus && VALID_STATUS_SET.has(paramStatus)) {
      queueMicrotask(() => setStatusFilter(paramStatus));
    }
  }, []);

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const res = await fetch(`/api/v1/hotel/bookings?${params.toString()}`);
      const json = await res.json();
      if (json.success && json.data) {
        setReferenceNowMs(Date.now());
        setPayload(json.data as HotelMetricsPayload);
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadErrorToast')));
      }
    } catch {
      toast.error(t('networkLoadError'));
    } finally {
      setLoading(false);
    }
  }, [searchQuery, statusFilter, t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchBookings();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchBookings]);

  const handleStatusUpdate = async (
    bookingId: string,
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED'
  ) => {
    setMutatingId(bookingId);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, status: nextStatus }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('transitionFailedToast')));
        return;
      }
      if (nextStatus === 'CHECKED_IN') {
        toast.success(t('checkInToast'));
      } else if (nextStatus === 'CANCELLED') {
        toast.success(t('cancelledToast'));
      } else {
        toast.success(
          t('movedToToast', { status: localizeEnumLabel(nextStatus, tEnums, 'status') })
        );
      }
      await fetchBookings();
    } catch {
      toast.error(t('transitionNetworkError'));
    } finally {
      setMutatingId(null);
      setPendingBookingConfirm(null);
    }
  };

  const openEditModal = (booking: HotelStayRecord) => {
    setEditingBooking(booking);
    setEditRoomType(booking.roomType);
    setEditGuests(String(booking.numGuests));
    setEditCheckIn(new Date(booking.checkInDate).toISOString().slice(0, 10));
    setEditCheckOut(new Date(booking.checkOutDate).toISOString().slice(0, 10));
    setEditNotes(booking.notes || booking.specialRequests || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBooking) return;

    const start = new Date(`${editCheckIn}T14:00:00.000Z`);
    const end = new Date(`${editCheckOut}T11:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      toast.error(t('invalidDatesError'));
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: editingBooking.id,
          roomType: editRoomType,
          numGuests: Number(editGuests) || 1,
          checkInDate: start.toISOString(),
          checkOutDate: end.toISOString(),
          notes: editNotes,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('saveFailedToast')));
        return;
      }
      toast.success(t('saveSuccessToast'));
      setEditingBooking(null);
      await fetchBookings();
    } catch {
      toast.error(t('saveErrorToast'));
    } finally {
      setSavingEdit(false);
    }
  };

  const bookings = payload?.bookings || [];
  const metrics = payload?.metrics || {
    totalBookings: 0,
    grossRevenueUsd: 0,
    commissionAmountUsd: 0,
    netPayoutUsd: 0,
  };
  const hotel = payload?.hotel;

  const estimatedEditNights = useMemo(() => {
    if (!editCheckIn || !editCheckOut) return 0;
    const ms = new Date(editCheckOut).getTime() - new Date(editCheckIn).getTime();
    return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
  }, [editCheckIn, editCheckOut]);

  const confirmDialogKey =
    pendingBookingConfirm?.nextStatus === 'CONFIRMED'
      ? 'confirmed'
      : pendingBookingConfirm?.nextStatus === 'CHECKED_IN'
        ? 'checkedIn'
        : pendingBookingConfirm?.nextStatus === 'COMPLETED'
          ? 'completed'
          : 'cancelled';

  const bookingConfirmDetails: ConfirmDialogDetail[] = pendingBookingConfirm
    ? [
        {
          label: t('confirmDialog.guestLabel'),
          value: `${pendingBookingConfirm.booking.patient.user.fullName} (${pendingBookingConfirm.booking.patient.nationality})`,
        },
        {
          label: t('confirmDialog.roomDatesLabel'),
          value: `${pendingBookingConfirm.booking.roomType} · ${formatLocalizedDate(pendingBookingConfirm.booking.checkInDate, locale)} – ${formatLocalizedDate(pendingBookingConfirm.booking.checkOutDate, locale)}`,
        },
        {
          label: t('confirmDialog.targetStatusLabel'),
          value: t(`confirmDialog.${confirmDialogKey}Target`),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={
          hotel
            ? t('subtitle', {
                hotel: hotel.name,
                rate: hotel.nightlyRateUsd,
                commission: hotel.commissionPercent,
              })
            : t('fallbackSubtitle')
        }
        breadcrumbs={[
          { label: tNav('portalHomeLabel'), href: '/hotel/dashboard' },
          { label: t('breadcrumbReservations') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/hotel/form-c"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-white border border-surface-300 rounded-md text-sm font-medium text-surface-700 hover:bg-surface-50 transition-colors"
            >
              <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
              <span>{t('formCDeskBtn')}</span>
            </Link>
            <Link
              href="/hotel/form-c/create"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white rounded-md text-sm font-medium transition-colors"
            >
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              <span>{t('registerFormCAction')}</span>
            </Link>
          </div>
        }
      />

      {/* Unified Filterable USD Metric Strip */}
      <div className="bg-surface-200 border border-surface-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden">
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-medium text-surface-500">{t('shownStays')}</p>
          <p className="text-2xl font-semibold text-surface-900 mt-1 tabular-nums">
            {metrics.totalBookings}
          </p>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-medium text-surface-500">{t('grossTariff')}</p>
          <div className="mt-1">
            <PriceTag amountInINR={metrics.grossRevenueUsd} sourceCurrency="USD" size="lg" />
          </div>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-medium text-surface-500">{t('afzalCommission')}</p>
          <div className="mt-1">
            <PriceTag amountInINR={metrics.commissionAmountUsd} sourceCurrency="USD" size="lg" />
          </div>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-medium text-surface-500">{t('netHotelPayout')}</p>
          <div className="mt-1">
            <PriceTag amountInINR={metrics.netPayoutUsd} sourceCurrency="USD" size="lg" />
          </div>
        </div>
      </div>

      {/* Filters & Reservations Table */}
      <Card padding="none" className="border-surface-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200 space-y-4">
          <Tabs
            variant="pills"
            activeTab={statusFilter}
            onChange={(val) => setStatusFilter(val)}
            tabs={BOOKING_STATUS_KEYS.map((key) => ({
              id: key,
              label: key === 'ALL' ? t('quickStatusTabsAll') : t(`statuses.${key}`),
            }))}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <label htmlFor={searchInputId} className="sr-only">
                {t('searchLabel')}
              </label>
              <Search
                className="w-4 h-4 text-surface-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-[44px] ps-9 pe-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
              />
            </div>

            <Button
              variant="secondary"
              onClick={() => void fetchBookings()}
              aria-label={t('refreshAria')}
              className="shrink-0"
            >
              <RefreshCw className="w-4 h-4 me-1.5" aria-hidden="true" />
              {t('refreshBtn')}
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : bookings.length === 0 ? (
          <div className="p-6">
            <EmptyState title={t('emptyTitle')} description={t('emptyDesc')} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('colReservation')}</TableHead>
                <TableHead>{t('colGuest')}</TableHead>
                <TableHead>{t('colDates')}</TableHead>
                <TableHead align="end">{t('colAmounts')}</TableHead>
                <TableHead>{t('colFormC')}</TableHead>
                <TableHead>{t('colStatus')}</TableHead>
                <TableHead align="end">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bookings.map((b) => {
                const netAmount = Number(b.totalAmountUsd) - Number(b.commissionAmountUsd);
                const requestText = b.specialRequests || b.notes || '';
                const managerName = b.case?.manager?.fullName;
                return (
                  <TableRow key={b.id}>
                    <TableCell dataLabel={t('colReservation')} className="py-4">
                      <div>
                        <p className="font-mono text-xs font-semibold text-surface-900 tabular-nums">
                          {b.bookingNo}
                        </p>
                        <p className="text-sm font-medium text-surface-800 mt-0.5">{b.roomType}</p>
                        <p className="text-xs text-surface-500 mt-0.5 tabular-nums">
                          {t('guestsCount', { count: b.numGuests })}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colGuest')} className="py-4">
                      <div>
                        <p className="font-semibold text-surface-900">{b.patient.user.fullName}</p>
                        <p className="text-xs text-surface-500 mt-0.5">
                          {b.patient.nationality}
                          {b.patient.primaryLanguage ? ` · ${b.patient.primaryLanguage}` : ''}
                        </p>
                        {managerName && (
                          <p className="text-xs text-surface-600 mt-0.5">
                            {t('coordinatorPrefix', { name: managerName })}
                          </p>
                        )}
                        {requestText && (
                          <p className="text-xs text-primary-700 mt-1 max-w-[260px] leading-snug">
                            {requestText}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colDates')} className="py-4 tabular-nums">
                      <div>
                        <p className="text-sm font-medium text-surface-900">
                          {formatLocalizedDate(b.checkInDate, locale)} →{' '}
                          {formatLocalizedDate(b.checkOutDate, locale)}
                        </p>
                        <p className="text-xs text-surface-500 mt-0.5">
                          {t('nightsCount', { count: b.nights })}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colAmounts')} align="end" className="py-4">
                      <div>
                        <div className="font-semibold text-surface-900 tabular-nums">
                          <PriceTag amountInINR={Number(b.totalAmountUsd)} sourceCurrency="USD" size="sm" />
                        </div>
                        <div className="text-xs text-success-700 mt-0.5 flex items-center justify-end gap-1">
                          <span>{t('netPrefix')}</span>
                          <PriceTag amountInINR={netAmount} sourceCurrency="USD" size="sm" />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colFormC')} className="py-4">
                      <FormCSlaPill
                        bookingStatus={b.status}
                        registrations={b.formCRegistrations}
                        referenceNowMs={referenceNowMs}
                      />
                    </TableCell>
                    <TableCell dataLabel={t('colStatus')} className="py-4">
                      <StatusBadge status={b.status} size="sm" />
                    </TableCell>
                    <TableCell dataLabel={t('colActions')} align="end" className="py-4">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {b.status === 'PENDING' && (
                          <Button
                            size="sm"
                            isLoading={mutatingId === b.id}
                            onClick={() =>
                              setPendingBookingConfirm({ booking: b, nextStatus: 'CONFIRMED' })
                            }
                          >
                            {t('confirmAction')}
                          </Button>
                        )}
                        {b.status === 'CONFIRMED' && (
                          <Button
                            size="sm"
                            isLoading={mutatingId === b.id}
                            onClick={() =>
                              setPendingBookingConfirm({ booking: b, nextStatus: 'CHECKED_IN' })
                            }
                          >
                            {t('checkInAction')}
                          </Button>
                        )}
                        {b.status === 'CHECKED_IN' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            isLoading={mutatingId === b.id}
                            onClick={() =>
                              setPendingBookingConfirm({ booking: b, nextStatus: 'COMPLETED' })
                            }
                          >
                            {t('checkOutAction')}
                          </Button>
                        )}
                        {(b.status === 'CONFIRMED' || b.status === 'CHECKED_IN') && (
                          <Link
                            href={`/hotel/form-c/create?bookingId=${b.id}`}
                            aria-label={`${t('registerFormCAction')} ${b.bookingNo}`}
                            className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-800 whitespace-nowrap transition-colors"
                          >
                            <FileCheck2 className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                            <span>{t('registerFormCAction')}</span>
                          </Link>
                        )}
                        {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditModal(b)}
                              aria-label={t('modifyAria', { no: b.bookingNo })}
                            >
                              <Pencil className="w-3.5 h-3.5 me-1" aria-hidden="true" />
                              {t('editAction')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-danger-600 hover:bg-danger-50"
                              isLoading={mutatingId === b.id}
                              onClick={() =>
                                setPendingBookingConfirm({ booking: b, nextStatus: 'CANCELLED' })
                              }
                              aria-label={t('cancelAria', { no: b.bookingNo })}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <Modal
        open={Boolean(editingBooking)}
        onClose={() => setEditingBooking(null)}
        title={
          editingBooking
            ? t('modifyTitle', { bookingNo: editingBooking.bookingNo })
            : t('modifyFallbackTitle')
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <DatePicker
              label={t('checkInDateLabel')}
              value={editCheckIn}
              onChange={setEditCheckIn}
              placeholder={t('checkInDatePlaceholder')}
              required
            />
            <DatePicker
              label={t('checkOutDateLabel')}
              value={editCheckOut}
              onChange={setEditCheckOut}
              placeholder={t('checkOutDatePlaceholder')}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id={editRoomId}
              label={t('roomCategoryLabel')}
              value={editRoomType}
              onChange={(e) => setEditRoomType(e.target.value)}
              required
            />
            <Input
              id={editGuestsId}
              type="number"
              min={1}
              max={6}
              label={t('guestsLabel')}
              value={editGuests}
              onChange={(e) => setEditGuests(e.target.value)}
              required
            />
          </div>

          <div>
            <label
              htmlFor={editNotesId}
              className="block text-[13px] font-medium text-surface-700 mb-1.5"
            >
              {t('notesLabel')}
            </label>
            <textarea
              id={editNotesId}
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full p-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors"
            />
          </div>

          {hotel && estimatedEditNights > 0 && (
            <div className="px-4 py-3 rounded-md bg-surface-50 border border-surface-200 flex items-center justify-between text-xs">
              <span className="text-surface-600">
                {t('recalculatedEstimate', {
                  nights: estimatedEditNights,
                  rate: hotel.nightlyRateUsd,
                })}
              </span>
              <PriceTag
                amountInINR={estimatedEditNights * hotel.nightlyRateUsd}
                sourceCurrency="USD"
                size="md"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingBooking(null)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={savingEdit}>
              {t('saveChanges')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingBookingConfirm)}
        onCancel={() => {
          if (!mutatingId) setPendingBookingConfirm(null);
        }}
        onConfirm={() => {
          if (pendingBookingConfirm) {
            void handleStatusUpdate(
              pendingBookingConfirm.booking.id,
              pendingBookingConfirm.nextStatus
            );
          }
        }}
        title={pendingBookingConfirm ? t(`confirmDialog.${confirmDialogKey}Title`) : ''}
        message={
          pendingBookingConfirm
            ? pendingBookingConfirm.nextStatus === 'CANCELLED'
              ? t('confirmDialog.cancelledMsg', {
                  bookingNo: pendingBookingConfirm.booking.bookingNo,
                  guest: pendingBookingConfirm.booking.patient.user.fullName,
                })
              : t(`confirmDialog.${confirmDialogKey}Msg`)
            : ''
        }
        confirmLabel={pendingBookingConfirm ? t(`confirmDialog.${confirmDialogKey}Btn`) : ''}
        variant={
          pendingBookingConfirm?.nextStatus === 'CANCELLED'
            ? 'danger'
            : pendingBookingConfirm?.nextStatus === 'CHECKED_IN'
              ? 'warning'
              : 'primary'
        }
        loading={Boolean(mutatingId)}
        details={bookingConfirmDetails}
      />
    </div>
  );
}
