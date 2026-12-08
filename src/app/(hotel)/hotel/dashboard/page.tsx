'use client';

/**
 * Afzal Healthcare — Partner Hotel Concierge Dashboard
 * Live arrivals, in-house guests, 24h e-FRRO Form 'C' alerts, and stay earnings.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

interface GuestBooking {
  id: string;
  bookingNo: string;
  roomType: string;
  numGuests: number;
  numNights: number;
  checkInDate: string;
  checkOutDate: string;
  totalAmountUsd: number | string;
  commissionAmountUsd: number | string;
  status: string;
  specialRequests?: string | null;
  patient: {
    nationality: string;
    primaryLanguage: string;
    user: { fullName: string };
  };
  case?: {
    manager?: { fullName: string; email?: string | null; phone?: string | null } | null;
  } | null;
  formCRegistrations?: Array<{
    id: string;
    status: string;
    guestFullName: string;
    formCApplicationNumber?: string | null;
  }>;
}

interface FormCAlert {
  id: string;
  bookingNo: string | null;
  guestFullName: string;
  nationality: string;
  passportNumber: string;
  visaType: string;
  arrivalDate: string;
  deadline: string;
  hoursRemaining: number;
  isOverdue: boolean;
}

interface DashboardPayload {
  hotel: {
    id: string;
    name: string;
    city: string;
    address: string;
    distanceKm: number;
    starRating: number;
    nightlyRateUsd: number;
    commissionPercent: number;
    nearHospital?: { id: string; name: string; city: string } | null;
  };
  stats: {
    totalBookings: number;
    pendingCount: number;
    confirmedCount: number;
    checkedInCount: number;
    completedCount: number;
    arrivingTodayCount: number;
    pendingFormCCount: number;
    overdueFormCCount: number;
    grossRevenueUsd: number;
    commissionAmountUsd: number;
    netPayoutUsd: number;
  };
  upcomingArrivals: GuestBooking[];
  inHouseGuests: GuestBooking[];
  urgentFormCAlerts: FormCAlert[];
}

export default function HotelDashboardPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.dashboard');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);
  const [pendingQuickConfirm, setPendingQuickConfirm] = useState<{
    booking: GuestBooking;
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED';
  } | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/hotel/dashboard');
      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data as DashboardPayload);
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadError')));
      }
    } catch {
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/dashboard')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          setData(json.data as DashboardPayload);
        } else {
          toast.error(translateApiError(json.error, tErrors, t('loadError')));
        }
      })
      .catch(() => {
        if (active) toast.error(t('networkError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, tErrors]);

  const handleQuickStatus = async (bookingId: string, nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED') => {
    setUpdatingBookingId(bookingId);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, status: nextStatus }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('updateFailed')));
        return;
      }
      if (nextStatus === 'CHECKED_IN') {
        toast.success(t('checkInToast'));
      } else {
        toast.success(
          t('statusToast', { status: localizeEnumLabel(nextStatus, tEnums, 'status') })
        );
      }
      await loadDashboard();
    } catch {
      toast.error(t('updateNetworkError'));
    } finally {
      setUpdatingBookingId(null);
      setPendingQuickConfirm(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((item) => (
            <div key={item} className="h-28 bg-surface-150 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 bg-surface-150 rounded-lg animate-pulse" />
          <div className="h-72 bg-surface-150 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <EmptyState
          title={t('unavailableTitle')}
          description={t('unavailableDesc')}
        />
      </Card>
    );
  }

  const { hotel, stats, upcomingArrivals, inHouseGuests, urgentFormCAlerts } = data;
  const proximityLine = hotel.nearHospital
    ? `${hotel.city} · ${hotel.distanceKm} km — ${hotel.nearHospital.name}`
    : `${hotel.city} · ${hotel.address}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={hotel.name}
        subtitle={proximityLine}
        breadcrumbs={[
          { label: t('breadcrumbDesk') },
          { label: t('breadcrumbOverview') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/hotel/form-c"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-white border border-surface-400 text-surface-700 hover:bg-surface-100 hover:border-surface-600 transition-colors"
            >
              <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
              <span>{t('formCDesk')}</span>
            </Link>
            <Link
              href="/hotel/bookings"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-primary-600 text-white hover:bg-primary-700 transition-colors"
            >
              <BedDouble className="w-4 h-4" aria-hidden="true" />
              <span>{t('manageReservations')}</span>
            </Link>
          </div>
        }
      />

      {(stats.overdueFormCCount > 0 || stats.pendingFormCCount > 0) && (
        <div
          role="alert"
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border px-4 py-3.5 ${
            stats.overdueFormCCount > 0
              ? 'bg-danger-50 border-danger-200 text-danger-900'
              : 'bg-warning-50 border-warning-200 text-warning-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                stats.overdueFormCCount > 0 ? 'text-danger-600' : 'text-warning-600'
              }`}
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold">
                {stats.overdueFormCCount > 0
                  ? t('overdueBannerTitle', { count: stats.overdueFormCCount })
                  : t('pendingBannerTitle', { count: stats.pendingFormCCount })}
              </p>
              <p className="text-xs opacity-90">
                {t('bannerSubtitle')}
              </p>
            </div>
          </div>
          <Link
            href="/hotel/form-c"
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md text-xs font-semibold bg-white border border-surface-300 text-surface-900 hover:bg-surface-100 shrink-0"
          >
            <span>{t('openFormCQueue')}</span>
            <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('inHouseGuests')}
          value={stats.checkedInCount}
          subtitle={t('scheduledToday', { count: stats.arrivingTodayCount })}
          icon={<BedDouble className="w-5 h-5" aria-hidden="true" />}
          variant="primary"
        />
        <StatCard
          title={t('pendingConfirmation')}
          value={stats.pendingCount}
          subtitle={t('confirmedUpcoming', { count: stats.confirmedCount })}
          icon={<CalendarClock className="w-5 h-5" aria-hidden="true" />}
          variant={stats.pendingCount > 0 ? 'warning' : 'default'}
        />
        <StatCard
          title={t('formCQueue')}
          value={stats.pendingFormCCount}
          subtitle={
            stats.overdueFormCCount > 0
              ? t('overdueSla', { count: stats.overdueFormCCount })
              : t('withinWindow')
          }
          icon={<AlertTriangle className="w-5 h-5" aria-hidden="true" />}
          variant={stats.overdueFormCCount > 0 ? 'danger' : 'warning'}
        />
        <StatCard
          title={t('netEarnings')}
          value={<PriceTag amountInINR={stats.netPayoutUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={t('afterCommission', { rate: hotel.commissionPercent })}
          icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-surface-900">{t('upcomingTitle')}</h2>
              <p className="text-xs text-surface-500">{t('upcomingSubtitle')}</p>
            </div>
            <Link href="/hotel/bookings" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
              {t('viewAll')}
            </Link>
          </div>

          {upcomingArrivals.length === 0 ? (
            <EmptyState
              title={t('noPendingArrivals')}
              description={t('noPendingArrivalsDesc')}
            />
          ) : (
            <div className="divide-y divide-surface-200">
              {upcomingArrivals.map((b) => (
                <div key={b.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-semibold text-surface-600">{b.bookingNo}</span>
                      <StatusBadge status={b.status} size="sm" />
                      <span className="text-xs text-surface-500">{b.patient.nationality}</span>
                    </div>
                    <p className="text-sm font-semibold text-surface-900 truncate">{b.patient.user.fullName}</p>
                    <p className="text-xs text-surface-500">
                      {b.roomType} · {t('nightsLabel', { nights: b.numNights })} ({formatLocalizedDate(b.checkInDate, locale, 'short')} – {formatLocalizedDate(b.checkOutDate, locale, 'short')})
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {b.status === 'PENDING' && (
                      <Button
                        size="sm"
                        isLoading={updatingBookingId === b.id}
                        onClick={() =>
                          setPendingQuickConfirm({ booking: b, nextStatus: 'CONFIRMED' })
                        }
                      >
                        {t('confirmStay')}
                      </Button>
                    )}
                    {b.status === 'CONFIRMED' && (
                      <Button
                        size="sm"
                        isLoading={updatingBookingId === b.id}
                        onClick={() =>
                          setPendingQuickConfirm({ booking: b, nextStatus: 'CHECKED_IN' })
                        }
                      >
                        {t('checkIn')}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-surface-900">{t('alertsTitle')}</h2>
              <p className="text-xs text-surface-500">{t('alertsSubtitle')}</p>
            </div>
            <Link href="/hotel/form-c" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
              {t('fileOnline')}
            </Link>
          </div>

          {urgentFormCAlerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-success-600" aria-hidden="true" />}
              title={t('compliantTitle')}
              description={t('compliantDesc')}
            />
          ) : (
            <div className="divide-y divide-surface-200">
              {urgentFormCAlerts.map((alert) => (
                <div key={alert.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-surface-900 truncate">{alert.guestFullName}</span>
                      <Badge variant={alert.isOverdue ? 'danger' : 'warning'} dot>
                        {alert.isOverdue
                          ? t('overdueHours', { hours: Math.abs(alert.hoursRemaining) })
                          : t('hoursLeft', { hours: alert.hoursRemaining })}
                      </Badge>
                    </div>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {alert.nationality} · {t('passportPrefix', { no: alert.passportNumber })} · {localizeEnumLabel(alert.visaType, tEnums, 'label')}
                    </p>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {t('arrivalPrefix', { date: formatLocalizedDate(alert.arrivalDate, locale, 'dateTime') })}
                      {alert.bookingNo ? ` · ${t('refPrefix', { no: alert.bookingNo })}` : ''}
                    </p>
                  </div>
                  <Link
                    href="/hotel/form-c"
                    className="inline-flex items-center justify-center min-h-11 px-3 rounded-md text-xs font-semibold bg-white border border-surface-400 text-surface-800 hover:bg-surface-100 shrink-0"
                  >
                    {t('fileBoiRef')}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-surface-900">{t('inHouseTitle')}</h2>
            <p className="text-xs text-surface-500">{t('inHouseSubtitle', { hotel: hotel.name })}</p>
          </div>
          <Link href="/hotel/bookings?status=CHECKED_IN" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
            {t('fullRoster')}
          </Link>
        </div>

        {inHouseGuests.length === 0 ? (
          <EmptyState
            title={t('noCheckedIn')}
            description={t('noCheckedInDesc')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inHouseGuests.map((guest) => {
              const filedCount = (guest.formCRegistrations ?? []).filter(
                (r) => r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED'
              ).length;
              const pendingCount = (guest.formCRegistrations ?? []).filter(
                (r) => r.status === 'PENDING_SUBMISSION'
              ).length;

              return (
                <div
                  key={guest.id}
                  className="rounded-lg border border-surface-200 p-4 flex flex-col justify-between gap-3 bg-surface-50/50"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-surface-600">{guest.bookingNo}</span>
                      {pendingCount > 0 ? (
                        <Badge variant="danger" dot>{t('formCPendingBadge', { count: pendingCount })}</Badge>
                      ) : filedCount > 0 ? (
                        <Badge variant="success" dot>{t('formCFiledBadge', { count: filedCount })}</Badge>
                      ) : (
                        <Badge variant="warning">{t('formCNotStartedBadge')}</Badge>
                      )}
                    </div>
                    <p className="text-sm font-bold text-surface-900">{guest.patient.user.fullName}</p>
                    <p className="text-xs text-surface-600">
                      {guest.roomType} ·{' '}
                      {t('guestsAndCheckout', {
                        guests: guest.numGuests,
                        date: formatLocalizedDate(guest.checkOutDate, locale, 'short'),
                      })}
                    </p>
                    {guest.specialRequests && (
                      <p className="text-xs text-surface-500 line-clamp-2">{guest.specialRequests}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-surface-200">
                    <PriceTag amountInINR={guest.totalAmountUsd} sourceCurrency="USD" size="sm" />
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={updatingBookingId === guest.id}
                      onClick={() =>
                        setPendingQuickConfirm({
                          booking: guest,
                          nextStatus: 'COMPLETED',
                        })
                      }
                    >
                      {t('checkOut')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {(() => {
        if (!pendingQuickConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingQuickConfirm(null)}
            />
          );
        }

        const { booking, nextStatus } = pendingQuickConfirm;
        const guestCaseLabel = `${booking.patient.user.fullName} · ${booking.bookingNo}`;
        const datesLabel = `${formatLocalizedDate(booking.checkInDate, locale, 'short')} – ${formatLocalizedDate(
          booking.checkOutDate,
          locale,
          'short'
        )} (${t('nightsLabel', { nights: booking.numNights })})`;

        const dialogCopy = {
          CONFIRMED: {
            title: t('confirmModal.confirmedTitle'),
            message: t('confirmModal.confirmedMsg'),
            actionLabel: t('confirmModal.confirmedAction'),
            confirmLabel: t('confirmModal.confirmedBtn'),
            variant: 'primary' as const,
          },
          CHECKED_IN: {
            title: t('confirmModal.checkedInTitle'),
            message: t('confirmModal.checkedInMsg'),
            actionLabel: t('confirmModal.checkedInAction'),
            confirmLabel: t('confirmModal.checkedInBtn'),
            variant: 'warning' as const,
          },
          COMPLETED: {
            title: t('confirmModal.completedTitle'),
            message: t('confirmModal.completedMsg'),
            actionLabel: t('confirmModal.completedAction'),
            confirmLabel: t('confirmModal.completedBtn'),
            variant: 'primary' as const,
          },
        }[nextStatus];

        return (
          <ConfirmDialog
            open
            title={dialogCopy.title}
            message={dialogCopy.message}
            details={[
              { label: t('confirmModal.guestCaseLabel'), value: guestCaseLabel },
              { label: t('confirmModal.datesLabel'), value: datesLabel },
              { label: t('confirmModal.actionLabel'), value: dialogCopy.actionLabel },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel={dialogCopy.confirmLabel}
            variant={dialogCopy.variant}
            loading={updatingBookingId === booking.id}
            onConfirm={() => void handleQuickStatus(booking.id, nextStatus)}
            onCancel={() => setPendingQuickConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
