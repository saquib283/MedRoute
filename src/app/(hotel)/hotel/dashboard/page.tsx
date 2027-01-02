'use client';

/**
 * Afzal Healthcare — Partner Hotel Concierge & Front Desk Workspace
 * Priority Gate Board ordered by 24-hour BoI Form 'C' deadlines & arrivals,
 * paired with a live Guest Stay Pass panel for rapid reception coordination.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { GuestStayPassCard } from '@/components/hotel/GuestStayPassCard';
import {
  buildDispatchQueue,
  type DispatchQueueEntry,
  type FormCAlertItem,
  type HotelStayRecord,
  type HotelSummaryInfo,
} from '@/components/hotel/hotel-types';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';

interface DashboardPayload {
  hotel: HotelSummaryInfo;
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
  upcomingArrivals: HotelStayRecord[];
  inHouseGuests: HotelStayRecord[];
  urgentFormCAlerts: FormCAlertItem[];
}

export default function HotelDashboardPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.dashboard');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [referenceNowMs, setReferenceNowMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'FORM_C' | 'ARRIVAL' | 'IN_HOUSE'>('ALL');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);
  const [pendingQuickConfirm, setPendingQuickConfirm] = useState<{
    booking: HotelStayRecord;
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED';
  } | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      setErrorMessage(null);
      const res = await fetch('/api/v1/hotel/dashboard');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setReferenceNowMs(Date.now());
        setData(json.data as DashboardPayload);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('networkError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/dashboard')
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success && json.data) {
          setReferenceNowMs(Date.now());
          setData(json.data as DashboardPayload);
        } else {
          const msg = translateApiError(json.error, tErrors, t('loadError'));
          setErrorMessage(msg);
          toast.error(msg);
        }
      })
      .catch(() => {
        if (active) {
          const msg = t('networkError');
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

  const fullQueue = useMemo(() => {
    if (!data) return [];
    return buildDispatchQueue(
      data.urgentFormCAlerts,
      data.upcomingArrivals,
      data.inHouseGuests
    );
  }, [data]);

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'ALL') return fullQueue;
    return fullQueue.filter((item) => item.kind === queueFilter);
  }, [fullQueue, queueFilter]);

  const resolvedSelectedEntry: DispatchQueueEntry | null = useMemo(() => {
    if (filteredQueue.length === 0) return null;
    if (selectedEntryId) {
      const match = filteredQueue.find((item) => item.id === selectedEntryId);
      if (match) return match;
    }
    return filteredQueue[0];
  }, [filteredQueue, selectedEntryId]);

  const handleQuickStatus = async (
    bookingId: string,
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED'
  ) => {
    setUpdatingBookingId(bookingId);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('updateFailed')));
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
          t('statusToast', { status: localizeEnumLabel(nextStatus, tEnums, 'status') })
        );
      }
      setPendingQuickConfirm(null);
      await loadDashboard();
    } catch {
      toast.error(t('updateNetworkError'));
    } finally {
      setUpdatingBookingId(null);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label={t('dispatchQueueTitle')} className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-20 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 bg-surface-150 rounded-lg animate-pulse" />
          <div className="lg:col-span-5 h-96 bg-surface-150 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (errorMessage && !data) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
          <Button size="sm" variant="secondary" onClick={() => { setLoading(true); void loadDashboard(); }}>
            {t('retry')}
          </Button>
        </div>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card>
        <EmptyState title={t('unavailableTitle')} description={t('unavailableDesc')} />
      </Card>
    );
  }

  const { hotel, stats } = data;
  const headerSubtitle = hotel.nearHospital
    ? t('propertyInfoLine', {
        city: hotel.city,
        distance: hotel.distanceKm ?? 0,
        hospital: hotel.nearHospital.name,
        rate: hotel.nightlyRateUsd,
      })
    : t('propertyCityRateLine', {
        city: hotel.city,
        rate: hotel.nightlyRateUsd,
      });

  const renderGateBadge = (entry: DispatchQueueEntry) => {
    if (entry.kind === 'FORM_C') {
      return (
        <Badge variant={entry.isOverdue ? 'danger' : 'warning'} dot>
          {entry.isOverdue ? t('gateTagOverdueFormC') : t('gateTagFormC24h')}
        </Badge>
      );
    }
    if (entry.kind === 'ARRIVAL') {
      const isPending = entry.booking?.status === 'PENDING';
      const arrivalTransfer = entry.booking?.arrivalTransfer;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={isPending ? 'warning' : 'primary'} dot>
            {isPending ? t('gateTagConfirm') : t('gateTagArrival')}
          </Badge>
          {arrivalTransfer?.redirectedToHospital && (
            <Badge variant="warning">
              {t('gateTagHospitalFirst')}
            </Badge>
          )}
          {!arrivalTransfer?.redirectedToHospital &&
            arrivalTransfer?.status === 'IN_PROGRESS' && (
              <Badge variant="success" dot>
                {t('gateTagEnRoute')}
              </Badge>
            )}
        </div>
      );
    }
    return (
      <Badge variant="success" dot>
        {t('gateTagInHouse')}
      </Badge>
    );
  };

  const renderQueueAction = (entry: DispatchQueueEntry) => {
    if (entry.kind === 'FORM_C') {
      return (
        <Link
          href={entry.isOverdue ? '/hotel/form-c?status=OVERDUE' : '/hotel/form-c?status=PENDING_SUBMISSION'}
          className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-800 whitespace-nowrap transition-colors"
        >
          <FileCheck2 className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
          <span>{t('fileBoiRef')}</span>
        </Link>
      );
    }

    const booking = entry.booking;
    if (!booking) return null;

    if (booking.status === 'PENDING') {
      return (
        <Button
          size="sm"
          isLoading={updatingBookingId === booking.id}
          onClick={() => setPendingQuickConfirm({ booking, nextStatus: 'CONFIRMED' })}
          className="whitespace-nowrap"
        >
          {t('confirmStay')}
        </Button>
      );
    }

    if (booking.status === 'CONFIRMED') {
      return (
        <Button
          size="sm"
          isLoading={updatingBookingId === booking.id}
          onClick={() => setPendingQuickConfirm({ booking, nextStatus: 'CHECKED_IN' })}
          className="whitespace-nowrap"
        >
          {t('checkIn')}
        </Button>
      );
    }

    if (booking.status === 'CHECKED_IN') {
      return (
        <Button
          size="sm"
          variant="secondary"
          isLoading={updatingBookingId === booking.id}
          onClick={() => setPendingQuickConfirm({ booking, nextStatus: 'COMPLETED' })}
          className="whitespace-nowrap"
        >
          {t('checkOut')}
        </Button>
      );
    }

    return null;
  };

  const quickConfirmActionKey =
    pendingQuickConfirm?.nextStatus === 'CONFIRMED'
      ? 'confirmed'
      : pendingQuickConfirm?.nextStatus === 'CHECKED_IN'
        ? 'checkedIn'
        : 'completed';

  const quickConfirmDetails: ConfirmDialogDetail[] = pendingQuickConfirm
    ? [
        {
          label: t('confirmModal.guestCaseLabel'),
          value: `${pendingQuickConfirm.booking.patient.user.fullName} · ${pendingQuickConfirm.booking.bookingNo}`,
        },
        {
          label: t('confirmModal.datesLabel'),
          value: `${formatLocalizedDate(pendingQuickConfirm.booking.checkInDate, locale)} – ${formatLocalizedDate(pendingQuickConfirm.booking.checkOutDate, locale)}`,
        },
        {
          label: t('confirmModal.actionLabel'),
          value: t(`confirmModal.${quickConfirmActionKey}Action`),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={hotel.name}
        subtitle={headerSubtitle}
        breadcrumbs={[
          { label: t('breadcrumbDesk'), href: '/hotel/dashboard' },
          { label: t('breadcrumbOverview') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/hotel/bookings"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-white border border-surface-300 rounded-md text-sm font-medium text-surface-700 hover:bg-surface-50 transition-colors"
            >
              <CalendarCheck className="w-4 h-4 text-primary-600" aria-hidden="true" />
              <span>{t('manageReservations')}</span>
            </Link>
            <Link
              href="/hotel/form-c/create"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white rounded-md text-sm font-medium transition-colors"
            >
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              <span>{t('registerFormCBtn')}</span>
            </Link>
          </div>
        }
      />

      {/* Compact Shift Strip (3 operational counts separated by hairlines) */}
      <div className="bg-surface-200 border border-surface-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-px overflow-hidden">
        <Link
          href={stats.overdueFormCCount > 0 ? '/hotel/form-c?status=OVERDUE' : '/hotel/form-c?status=PENDING_SUBMISSION'}
          className="bg-white px-5 py-3.5 min-h-[44px] flex items-center justify-between gap-3 hover:bg-surface-50 transition-colors"
        >
          <div className="min-w-0">
            <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
              {t('shiftFormCOpen')}
            </span>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-bold text-surface-900 tabular-nums">
                {stats.pendingFormCCount}
              </span>
              {stats.overdueFormCCount > 0 ? (
                <Badge variant="danger" size="sm">
                  {t('shiftOverdueTag', { count: stats.overdueFormCCount })}
                </Badge>
              ) : (
                <span className="text-xs text-success-700 font-medium">
                  {t('withinWindow')}
                </span>
              )}
            </div>
          </div>
          <ShieldAlert
            className={`w-5 h-5 shrink-0 ${
              stats.overdueFormCCount > 0 ? 'text-danger-600' : 'text-warning-600'
            }`}
            aria-hidden="true"
          />
        </Link>

        <Link
          href={stats.pendingCount > 0 ? '/hotel/bookings?status=PENDING' : '/hotel/bookings?status=CONFIRMED'}
          className="bg-white px-5 py-3.5 min-h-[44px] flex items-center justify-between gap-3 hover:bg-surface-50 transition-colors"
        >
          <div className="min-w-0">
            <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
              {t('shiftArrivals')}
            </span>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-bold text-surface-900 tabular-nums">
                {stats.pendingCount + stats.confirmedCount}
              </span>
              <span className="text-xs text-surface-500 truncate">
                {t('scheduledToday', { count: stats.arrivingTodayCount })}
              </span>
            </div>
          </div>
          <Clock className="w-5 h-5 text-primary-600 shrink-0" aria-hidden="true" />
        </Link>

        <Link
          href="/hotel/bookings?status=CHECKED_IN"
          className="bg-white px-5 py-3.5 min-h-[44px] flex items-center justify-between gap-3 hover:bg-surface-50 transition-colors"
        >
          <div className="min-w-0">
            <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
              {t('shiftInHouse')}
            </span>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-bold text-surface-900 tabular-nums">
                {stats.checkedInCount}
              </span>
              <span className="text-xs text-surface-500 truncate">
                {t('confirmedUpcoming', { count: stats.confirmedCount })}
              </span>
            </div>
          </div>
          <Users className="w-5 h-5 text-success-600 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {/* Priority Gate Board + Guest Stay Pass Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <Card padding="none" className="border-surface-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                    {t('dispatchQueueTitle')}
                  </h2>
                  <p className="text-[13px] text-surface-500 mt-0.5">
                    {t('dispatchQueueSubtitle')}
                  </p>
                </div>
                <Link
                  href={
                    queueFilter === 'FORM_C'
                      ? '/hotel/form-c?status=PENDING_SUBMISSION'
                      : queueFilter === 'ARRIVAL'
                        ? '/hotel/bookings?status=CONFIRMED'
                        : queueFilter === 'IN_HOUSE'
                          ? '/hotel/bookings?status=CHECKED_IN'
                          : '/hotel/bookings'
                  }
                  className="text-xs font-medium text-primary-700 hover:underline inline-flex items-center min-h-[44px] px-1"
                >
                  {t('viewAll')}
                </Link>
              </div>

              <Tabs
                variant="pills"
                activeTab={queueFilter}
                onChange={(id) =>
                  setQueueFilter(id as 'ALL' | 'FORM_C' | 'ARRIVAL' | 'IN_HOUSE')
                }
                tabs={[
                  {
                    id: 'ALL',
                    label: t('filterAll'),
                    badge:
                      stats.pendingFormCCount +
                      stats.pendingCount +
                      stats.confirmedCount +
                      stats.checkedInCount,
                  },
                  {
                    id: 'FORM_C',
                    label: t('filterFormC'),
                    badge: stats.pendingFormCCount,
                  },
                  {
                    id: 'ARRIVAL',
                    label: t('filterArrivals'),
                    badge: stats.pendingCount + stats.confirmedCount,
                  },
                  {
                    id: 'IN_HOUSE',
                    label: t('filterInHouse'),
                    badge: stats.checkedInCount,
                  },
                ]}
              />
            </div>

            {filteredQueue.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CheckCircle2 className="w-7 h-7 text-success-600" />}
                  title={t('queueAllDoneTitle')}
                  description={t('queueAllDoneDesc')}
                />
              </div>
            ) : (
              <div className="divide-y divide-surface-200">
                {filteredQueue.map((entry) => {
                  const isSelected = resolvedSelectedEntry?.id === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'bg-primary-50/70 ring-1 ring-inset ring-primary-500'
                          : 'bg-white hover:bg-surface-50'
                      }`}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedEntryId(entry.id)}
                        className="flex-1 min-w-0 text-start focus:outline-none min-h-[44px] flex flex-col justify-center"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {renderGateBadge(entry)}
                          {entry.bookingNo && (
                            <span className="font-mono text-xs font-medium text-surface-600 tabular-nums">
                              {entry.bookingNo}
                            </span>
                          )}
                          <span className="text-xs text-surface-500">{entry.nationality}</span>
                        </div>
                        <p className="font-semibold text-sm text-surface-900 mt-1 truncate">
                          {entry.guestName}
                        </p>
                        <p className="text-xs text-surface-600 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2">
                          <span>
                            {entry.alert && !entry.booking
                              ? localizeEnumLabel(entry.alert.visaType, tEnums, 'label')
                              : entry.roomLabel}
                          </span>
                          {entry.deadlineHours !== null ? (
                            <span
                              className={
                                entry.isOverdue
                                  ? 'font-semibold text-danger-700'
                                  : 'font-semibold text-warning-700'
                              }
                            >
                              {entry.isOverdue
                                ? t('overdueHours', { hours: Math.abs(entry.deadlineHours) })
                                : t('hoursLeft', { hours: entry.deadlineHours })}
                            </span>
                          ) : entry.checkInDate ? (
                            <span>
                              {formatLocalizedDate(entry.checkInDate, locale)}
                              {entry.checkOutDate
                                ? ` → ${formatLocalizedDate(entry.checkOutDate, locale)}`
                                : ''}
                            </span>
                          ) : null}
                        </p>
                      </button>

                      <div className="shrink-0 flex items-center gap-2">
                        {renderQueueAction(entry)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="lg:col-span-5 lg:sticky lg:top-6">
          <GuestStayPassCard
            entry={resolvedSelectedEntry}
            referenceNowMs={referenceNowMs}
            updatingBookingId={updatingBookingId}
            onRequestAction={(booking, nextStatus) =>
              setPendingQuickConfirm({ booking, nextStatus })
            }
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingQuickConfirm)}
        onCancel={() => {
          if (!updatingBookingId) setPendingQuickConfirm(null);
        }}
        onConfirm={() => {
          if (pendingQuickConfirm) {
            void handleQuickStatus(
              pendingQuickConfirm.booking.id,
              pendingQuickConfirm.nextStatus
            );
          }
        }}
        title={pendingQuickConfirm ? t(`confirmModal.${quickConfirmActionKey}Title`) : ''}
        message={pendingQuickConfirm ? t(`confirmModal.${quickConfirmActionKey}Msg`) : ''}
        confirmLabel={pendingQuickConfirm ? t(`confirmModal.${quickConfirmActionKey}Btn`) : ''}
        variant={
          pendingQuickConfirm?.nextStatus === 'CHECKED_IN' ? 'warning' : 'primary'
        }
        loading={Boolean(updatingBookingId)}
        details={quickConfirmDetails}
      />
    </div>
  );
}
