'use client';

/**
 * Afzal Healthcare — Partner Hotel Reservations & Front-Desk Check-In Queue
 * Scannable stays table with accurate 24h Form 'C' SLA status, coordinator visibility,
 * stay modification dialog, and direct deep links into Form 'C' registration.
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  FileCheck2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [pendingBookingConfirm, setPendingBookingConfirm] = useState<{
    booking: HotelStayRecord;
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED';
  } | null>(null);

  const searchInputId = useId();

  useEffect(() => {
    const paramStatus = new URLSearchParams(window.location.search).get('status')?.trim();
    if (paramStatus && VALID_STATUS_SET.has(paramStatus)) {
      queueMicrotask(() => setStatusFilter(paramStatus));
    }
  }, []);

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const res = await fetch(`/api/v1/hotel/bookings?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setReferenceNowMs(Date.now());
        setPayload(json.data as HotelMetricsPayload);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadErrorToast'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('networkLoadError');
      setErrorMessage(msg);
      toast.error(msg);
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
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED'
  ) => {
    setMutatingId(bookingId);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('transitionFailedToast')));
        return;
      }
      if (nextStatus === 'CHECKED_IN') {
        if (json.data?.needsManualFormC) {
          toast.warning(
            "Guest checked in, but Form 'C' could not be auto-created (missing passport or linked case). Please register FRRO Form 'C' manually within 24 hours."
          );
        } else if (json.data?.formCSeeded) {
          toast.success(
            "Guest checked in. Draft FRRO Form 'C' created — verify visa number and submit within 24 hours."
          );
        } else {
          toast.success(t('checkInToast'));
        }
      } else {
        toast.success(
          t('movedToToast', { status: localizeEnumLabel(nextStatus, tEnums, 'status') })
        );
      }
      setPendingBookingConfirm(null);
      await fetchBookings();
    } catch {
      toast.error(t('transitionNetworkError'));
    } finally {
      setMutatingId(null);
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

  const confirmDialogKey =
    pendingBookingConfirm?.nextStatus === 'CONFIRMED'
      ? 'confirmed'
      : pendingBookingConfirm?.nextStatus === 'CHECKED_IN'
        ? 'checkedIn'
        : 'completed';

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
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('shownStays')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {metrics.totalBookings}
          </p>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('grossTariff')}</p>
          <div className="mt-1">
            <PriceTag
              amountInINR={metrics.grossRevenueUsd}
              sourceCurrency="USD"
              currency="USD"
              showCode
              size="lg"
            />
          </div>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('afzalCommission')}</p>
          <div className="mt-1">
            <PriceTag
              amountInINR={metrics.commissionAmountUsd}
              sourceCurrency="USD"
              currency="USD"
              showCode
              size="lg"
            />
          </div>
        </div>
        <div className="bg-white px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('netHotelPayout')}</p>
          <div className="mt-1">
            <PriceTag
              amountInINR={metrics.netPayoutUsd}
              sourceCurrency="USD"
              currency="USD"
              showCode
              size="lg"
              className="text-success-700"
            />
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
          <div role="status" aria-busy="true" aria-label={t('title')} className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : errorMessage ? (
          <div role="alert" className="p-6 flex flex-wrap items-center justify-between gap-4 bg-danger-50/50 border-t border-danger-200">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchBookings()}>
              {t('retry')}
            </Button>
          </div>
        ) : bookings.length === 0 ? (
          <div className="p-6">
            <EmptyState title={t('emptyTitle')} description={t('emptyDesc')} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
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
                          {t('nightsCount', { count: b.numNights ?? b.nights ?? 0 })}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colAmounts')} align="end" className="py-4">
                      <div>
                        <div className="font-semibold text-surface-900 tabular-nums">
                          <PriceTag
                            amountInINR={Number(b.totalAmountUsd)}
                            sourceCurrency="USD"
                            currency="USD"
                            showCode
                            size="sm"
                          />
                        </div>
                        <div className="text-xs text-success-700 mt-0.5 flex items-center justify-end gap-1">
                          <span>{t('netPrefix')}</span>
                          <PriceTag
                            amountInINR={netAmount}
                            sourceCurrency="USD"
                            currency="USD"
                            showCode
                            size="sm"
                            className="text-success-700"
                          />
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
                        {(b.status === 'CONFIRMED' || b.status === 'CHECKED_IN') && (() => {
                          const stayWithLink = b as HotelStayRecord & {
                            hasLinkedCase?: boolean;
                            caseId?: string | null;
                          };
                          const isLinkedToCase =
                            stayWithLink.hasLinkedCase === true || Boolean(stayWithLink.caseId);
                          const hasOpenFormC = (b.formCRegistrations || []).some(
                            (reg) =>
                              reg.status === 'PENDING_SUBMISSION' || reg.status === 'OVERDUE'
                          );
                          if (hasOpenFormC) {
                            return (
                              <Link
                                href="/hotel/form-c"
                                aria-label={`View Form 'C' ${b.bookingNo}`}
                                className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-md border border-primary-200 bg-primary-50/70 hover:bg-primary-100 text-xs font-medium text-primary-800 whitespace-nowrap transition-colors"
                              >
                                <FileCheck2 className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                                <span>View Form &apos;C&apos;</span>
                              </Link>
                            );
                          }
                          if (!isLinkedToCase) {
                            return (
                              <span
                                title="Link this reservation to a medical travel case before registering Form 'C'."
                                className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-md border border-surface-200 bg-surface-50 text-xs font-medium text-surface-500 whitespace-nowrap cursor-not-allowed"
                              >
                                No linked case
                              </span>
                            );
                          }
                          return (
                            <Link
                              href={`/hotel/form-c/create?bookingId=${b.id}`}
                              aria-label={`${t('registerFormCAction')} ${b.bookingNo}`}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-800 whitespace-nowrap transition-colors"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                              <span>{t('registerFormCAction')}</span>
                            </Link>
                          );
                        })()}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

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
          pendingBookingConfirm ? t(`confirmDialog.${confirmDialogKey}Msg`) : ''
        }
        confirmLabel={pendingBookingConfirm ? t(`confirmDialog.${confirmDialogKey}Btn`) : ''}
        variant={
          pendingBookingConfirm?.nextStatus === 'CHECKED_IN'
            ? 'warning'
            : 'primary'
        }
        loading={Boolean(mutatingId)}
        details={bookingConfirmDetails}
      />
    </div>
  );
}
