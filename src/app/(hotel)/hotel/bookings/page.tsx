'use client';

/**
 * Afzal Healthcare — Partner Hotel Reservations & Check-In Console
 * Filter bookings, confirm requests, process check-in/out, and edit stay dates/rooms.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  CalendarCheck,
  CheckCircle2,
  FileCheck2,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

interface HotelBookingRecord {
  id: string;
  bookingNo: string;
  roomType: string;
  numGuests: number;
  numNights: number;
  checkInDate: string;
  checkOutDate: string;
  totalAmountUsd: number;
  commissionAmountUsd: number;
  status: string;
  specialRequests: string | null;
  patient: {
    nationality: string;
    primaryLanguage: string;
    user: { fullName: string };
  };
  case?: {
    manager?: { fullName: string; email: string; phone: string | null } | null;
  } | null;
  formCRegistrations?: Array<{
    id: string;
    status: string;
    guestFullName: string;
    formCApplicationNumber?: string | null;
  }>;
}

interface HotelMeta {
  id: string;
  name: string;
  city: string;
  nightlyRateUsd: number;
  commissionPercent: number;
}

const STATUS_KEYS = ['ALL', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'] as const;

export default function HotelBookingsPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.bookings');
  const tDash = useTranslations('portals.hotel.dashboard');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const statusOptions = useMemo(
    () => STATUS_KEYS.map((value) => ({ value, label: t(`statuses.${value}`) })),
    [t]
  );

  const [hotel, setHotel] = useState<HotelMeta | null>(null);
  const [bookings, setBookings] = useState<HotelBookingRecord[]>([]);
  const [metrics, setMetrics] = useState({ totalBookings: 0, grossRevenueUsd: 0, commissionAmountUsd: 0, netPayoutUsd: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

  // Status confirmation state
  const [pendingStatusConfirm, setPendingStatusConfirm] = useState<{
    booking: HotelBookingRecord;
    targetStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED';
  } | null>(null);

  const searchInputId = useId();

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/v1/hotel/bookings?${params}`);
      const json = await res.json();
      if (json.success && json.data) {
        setHotel(json.data.hotel);
        setBookings(json.data.bookings || []);
        setMetrics(json.data.metrics || { totalBookings: 0, grossRevenueUsd: 0, commissionAmountUsd: 0, netPayoutUsd: 0 });
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadErrorToast')));
      }
    } catch {
      toast.error(t('networkLoadError'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, t, tErrors]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());

    fetch(`/api/v1/hotel/bookings?${params}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          setHotel(json.data.hotel);
          setBookings(json.data.bookings || []);
          setMetrics(json.data.metrics || { totalBookings: 0, grossRevenueUsd: 0, commissionAmountUsd: 0, netPayoutUsd: 0 });
        } else {
          toast.error(translateApiError(json.error, tErrors, t('loadErrorToast')));
        }
      })
      .catch(() => {
        if (active) toast.error(t('networkLoadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [statusFilter, search, t, tErrors]);

  const handleStatusTransition = async (
    bookingId: string,
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED'
  ) => {
    setBusyBookingId(bookingId);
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
      toast.success(
        nextStatus === 'CHECKED_IN'
          ? t('checkInToast')
          : t('movedToToast', { status: localizeEnumLabel(nextStatus, tEnums, 'status') })
      );
      await fetchBookings();
    } catch {
      toast.error(t('transitionNetworkError'));
    } finally {
      setBusyBookingId(null);
      setPendingStatusConfirm(null);
    }
  };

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
          { label: tDash('breadcrumbDesk'), href: '/hotel/dashboard' },
          { label: t('breadcrumbReservations') },
        ]}
        actions={
          <Link
            href="/hotel/form-c"
            className="inline-flex items-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-white border border-surface-400 text-surface-700 hover:bg-surface-100"
          >
            <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
            <span>{t('formCDeskBtn')}</span>
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">{t('shownStays')}</p>
          <p className="text-xl font-bold text-surface-900 tabular-nums">{metrics.totalBookings}</p>
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">{t('grossTariff')}</p>
          <PriceTag amountInINR={metrics.grossRevenueUsd} sourceCurrency="USD" size="lg" />
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">{t('afzalCommission')}</p>
          <PriceTag amountInINR={metrics.commissionAmountUsd} sourceCurrency="USD" size="lg" />
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">{t('netHotelPayout')}</p>
          <PriceTag amountInINR={metrics.netPayoutUsd} sourceCurrency="USD" size="lg" className="text-primary-700" />
        </Card>
      </div>

      <Card padding="sm">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1 space-y-1">
            <label htmlFor={searchInputId} className="block text-[13px] font-medium text-surface-700">
              {t('searchLabel')}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                id={searchInputId}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-11 pl-9 pr-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>
          <Select
            label={t('statusFilter')}
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions}
            className="sm:w-56"
          />
          <Button variant="secondary" onClick={fetchBookings} aria-label={t('refreshAria')}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>{t('refreshBtn')}</span>
          </Button>
        </div>
      </Card>

      <Card padding="none">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : bookings.length === 0 ? (
          <EmptyState
            icon={<CalendarCheck className="w-6 h-6" aria-hidden="true" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('colReservation')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colGuest')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colDates')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colAmounts')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colFormC')}</th>
                  <th className="px-4 py-3 font-semibold">{t('colStatus')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {bookings.map((b) => {
                  const netUsd = Math.round((Number(b.totalAmountUsd) - Number(b.commissionAmountUsd)) * 100) / 100;
                  const regs = b.formCRegistrations ?? [];
                  const hasPendingFormC = regs.some((r) => r.status === 'PENDING_SUBMISSION');
                  const hasFiledFormC = regs.some(
                    (r) => r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED'
                  );

                  return (
                    <tr key={b.id} className="hover:bg-surface-50/70 transition-colors align-top">
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-mono text-sm font-bold text-surface-900 tabular-nums">{b.bookingNo}</p>
                        <p className="text-sm font-medium text-surface-700">{b.roomType}</p>
                        <p className="text-xs text-surface-500 tabular-nums">{t('guestsCount', { count: b.numGuests })}</p>
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-semibold text-surface-900">{b.patient.user.fullName}</p>
                        <p className="text-xs text-surface-600">
                          {b.patient.nationality} · {b.patient.primaryLanguage}
                        </p>
                        {b.specialRequests && (
                          <p className="text-sm text-surface-600 max-w-xs line-clamp-2">{b.specialRequests}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <p className="text-sm font-semibold text-surface-900 tabular-nums">
                          {formatLocalizedDate(b.checkInDate, locale, 'short')} – {formatLocalizedDate(b.checkOutDate, locale, 'short')}
                        </p>
                        <p className="text-xs text-surface-500 tabular-nums">{t('nightsCount', { count: b.numNights })}</p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <PriceTag amountInINR={b.totalAmountUsd} sourceCurrency="USD" size="sm" />
                        <p className="text-sm text-primary-700 tabular-nums">
                          {t('netPrefix')} <PriceTag amountInINR={netUsd} sourceCurrency="USD" size="sm" />
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {hasPendingFormC ? (
                          <Badge variant="danger" dot>{t('formCDueOverdue')}</Badge>
                        ) : hasFiledFormC ? (
                          <Badge variant="success" dot>{t('formCFiledCount', { count: regs.length })}</Badge>
                        ) : b.status === 'CHECKED_IN' ? (
                          <Badge variant="warning">{t('formCRequired24h')}</Badge>
                        ) : (
                          <span className="text-sm text-surface-500">{t('formCOnArrival')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={b.status} size="sm" />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {b.status === 'PENDING' && (
                            <Button
                              size="sm"
                              isLoading={busyBookingId === b.id}
                              onClick={() =>
                                setPendingStatusConfirm({
                                  booking: b,
                                  targetStatus: 'CONFIRMED',
                                })
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('confirmAction')}</span>
                            </Button>
                          )}
                          {b.status === 'CONFIRMED' && (
                            <Button
                              size="sm"
                              isLoading={busyBookingId === b.id}
                              onClick={() =>
                                setPendingStatusConfirm({
                                  booking: b,
                                  targetStatus: 'CHECKED_IN',
                                })
                              }
                            >
                              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('checkInAction')}</span>
                            </Button>
                          )}
                          {b.status === 'CHECKED_IN' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyBookingId === b.id}
                              onClick={() =>
                                setPendingStatusConfirm({
                                  booking: b,
                                  targetStatus: 'COMPLETED',
                                })
                              }
                            >
                              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('checkOutAction')}</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(() => {
        if (!pendingStatusConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingStatusConfirm(null)}
            />
          );
        }

        const { booking, targetStatus } = pendingStatusConfirm;
        const roomDatesLabel = `${booking.roomType} · ${formatLocalizedDate(
          booking.checkInDate,
          locale,
          'short'
        )} – ${formatLocalizedDate(
          booking.checkOutDate,
          locale,
          'short'
        )} (${t('nightsCount', { count: booking.numNights })})`;

        const config = {
          CONFIRMED: {
            title: t('confirmDialog.confirmedTitle'),
            message: t('confirmDialog.confirmedMsg'),
            confirmLabel: t('confirmDialog.confirmedBtn'),
            variant: 'primary' as const,
            targetLabel: t('confirmDialog.confirmedTarget'),
          },
          CHECKED_IN: {
            title: t('confirmDialog.checkedInTitle'),
            message: t('confirmDialog.checkedInMsg'),
            confirmLabel: t('confirmDialog.checkedInBtn'),
            variant: 'warning' as const,
            targetLabel: t('confirmDialog.checkedInTarget'),
          },
          COMPLETED: {
            title: t('confirmDialog.completedTitle'),
            message: t('confirmDialog.completedMsg'),
            confirmLabel: t('confirmDialog.completedBtn'),
            variant: 'primary' as const,
            targetLabel: t('confirmDialog.completedTarget'),
          },
        }[targetStatus];

        return (
          <ConfirmDialog
            open
            title={config.title}
            message={config.message}
            details={[
              {
                label: t('confirmDialog.guestLabel'),
                value: `${booking.patient.user.fullName} · ${booking.bookingNo}`,
              },
              { label: t('confirmDialog.roomDatesLabel'), value: roomDatesLabel },
              { label: t('confirmDialog.targetStatusLabel'), value: config.targetLabel },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel={config.confirmLabel}
            variant={config.variant}
            loading={busyBookingId === booking.id}
            onConfirm={() => void handleStatusTransition(booking.id, targetStatus)}
            onCancel={() => setPendingStatusConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
