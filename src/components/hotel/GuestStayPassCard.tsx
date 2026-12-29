'use client';

/**
 * Afzal Healthcare — Sticky Guest Stay Pass Desk Panel
 * Displays front-desk reservation facts, hospitality & mobility notes,
 * 24-hour Form 'C' status, and assigned Care Coordinator contacts
 * for the selected priority-queue item.
 */

import React from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  BedDouble,
  Calendar,
  FileCheck2,
  Globe,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import {
  computeBookingFormCSla,
  type DispatchQueueEntry,
  type HotelStayRecord,
} from '@/components/hotel/hotel-types';

interface GuestStayPassCardProps {
  entry: DispatchQueueEntry | null;
  referenceNowMs: number;
  updatingBookingId: string | null;
  onRequestAction: (
    booking: HotelStayRecord,
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED'
  ) => void;
}

export function GuestStayPassCard({
  entry,
  referenceNowMs,
  updatingBookingId,
  onRequestAction,
}: GuestStayPassCardProps) {
  const locale = useLocale();
  const t = useTranslations('portals.hotel.dashboard');
  const tEnums = useTranslations('enums');

  if (!entry) {
    return (
      <Card className="border-surface-200">
        <EmptyState
          icon={<UserCheck className="w-7 h-7" />}
          title={t('stayPassEmptyTitle')}
          description={t('stayPassEmptyDesc')}
        />
      </Card>
    );
  }

  const booking = entry.booking;
  const alert = entry.alert;
  const coordinator = booking?.case?.manager;
  const sla = booking
    ? computeBookingFormCSla(booking.formCRegistrations, referenceNowMs)
    : null;
  const netPayout = booking
    ? Math.max(0, Number(booking.totalAmountUsd) - Number(booking.commissionAmountUsd))
    : 0;
  const notesText = [booking?.specialRequests, booking?.notes]
    .filter((item): item is string => Boolean(item && item.trim()))
    .join(' · ');

  const isBookingUpdating = Boolean(booking && updatingBookingId === booking.id);

  return (
    <Card padding="none" className="border-surface-200 overflow-hidden">
      {/* Header Strip */}
      <div className="px-5 py-4 bg-surface-50 border-b border-surface-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {entry.bookingNo && (
              <span className="font-mono text-xs font-semibold text-surface-600 tabular-nums">
                {entry.bookingNo}
              </span>
            )}
            {alert && (
              <Badge variant={alert.isOverdue ? 'danger' : 'warning'} dot>
                {alert.isOverdue
                  ? t('overdueHours', { hours: Math.abs(alert.hoursRemaining) })
                  : t('hoursLeft', { hours: alert.hoursRemaining })}
              </Badge>
            )}
            {booking && <StatusBadge status={booking.status} size="sm" />}
          </div>
          <h2 className="text-lg font-semibold text-surface-900 mt-1.5 leading-snug">
            {entry.guestName}
          </h2>
          <p className="text-sm text-surface-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{entry.nationality}</span>
            {booking?.patient?.primaryLanguage && (
              <>
                <span className="text-surface-300" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-surface-400" aria-hidden="true" />
                  {t('preferredLanguage')}: {booking.patient.primaryLanguage}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* Stay Details & Room */}
      <div className="divide-y divide-surface-200">
        <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5">
              <BedDouble className="w-3.5 h-3.5 text-surface-400" aria-hidden="true" />
              {t('roomSuiteLabel')}
            </p>
            <p className="font-semibold text-surface-900 mt-1">
              {entry.alert && !entry.booking
                ? localizeEnumLabel(entry.alert.visaType, tEnums, 'label')
                : entry.roomLabel}
            </p>
            {booking?.roomNumber && (
              <p className="text-xs text-surface-600 mt-0.5 font-mono tabular-nums">
                {t('roomNoPrefix', { no: booking.roomNumber })}
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-surface-400" aria-hidden="true" />
              {t('confirmModal.datesLabel')}
            </p>
            {booking ? (
              <>
                <p className="font-semibold text-surface-900 mt-1 tabular-nums">
                  {formatLocalizedDate(booking.checkInDate, locale)} →{' '}
                  {formatLocalizedDate(booking.checkOutDate, locale)}
                </p>
                <p className="text-xs text-surface-600 mt-0.5 tabular-nums">
                  {t('nightsLabel', { nights: booking.numNights ?? booking.nights ?? 0 })} ·{' '}
                  {t('guestsAndCheckout', {
                    guests: booking.numGuests,
                    date: formatLocalizedDate(booking.checkOutDate, locale),
                  })}
                </p>
              </>
            ) : alert ? (
              <>
                <p className="font-semibold text-surface-900 mt-1 tabular-nums">
                  {formatLocalizedDate(alert.arrivalDate, locale)}
                </p>
                <p className="text-xs text-surface-600 mt-0.5 font-mono">
                  {t('passportPrefix', { no: alert.passportNumber })} ·{' '}
                  {localizeEnumLabel(alert.visaType, tEnums, 'label')}
                </p>
              </>
            ) : null}
          </div>

          {booking && (
            <div className="sm:col-span-2 pt-2 border-t border-surface-100 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-surface-500">
                {t('estimatedTariffLabel')}
              </span>
              <PriceTag amountInINR={netPayout} sourceCurrency="USD" size="md" />
            </div>
          )}
        </div>

        {/* Hospitality & Mobility Notes */}
        <div className="px-5 py-4 space-y-1.5">
          <p className="text-xs font-medium text-surface-500">{t('specialRequestsLabel')}</p>
          <p className="text-sm text-surface-800 leading-relaxed">
            {notesText || <span className="text-surface-500">{t('noSpecialRequests')}</span>}
          </p>
        </div>

        {/* Assigned Afzal Care Coordinator */}
        <div className="px-5 py-4 space-y-2">
          <p className="text-xs font-medium text-surface-500">{t('coordinatorLabel')}</p>
          {coordinator?.fullName ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-surface-900">{coordinator.fullName}</p>
              <div className="flex flex-wrap items-center gap-2">
                {coordinator.phone && (
                  <a
                    href={`tel:${coordinator.phone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-md border border-surface-200 bg-white text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-primary-700 transition-colors tabular-nums"
                  >
                    <Phone className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                    <span>{coordinator.phone}</span>
                  </a>
                )}
                {coordinator.email && (
                  <a
                    href={`mailto:${coordinator.email}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-md border border-surface-200 bg-white text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-primary-700 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                    <span className="truncate max-w-[180px]">{coordinator.email}</span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-surface-500">{t('coordinatorUnassigned')}</p>
          )}
        </div>

        {/* FRRO Form 'C' Status & Actions */}
        <div className="px-5 py-4 space-y-3 bg-surface-50/70">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-surface-600">{t('frroStatusLabel')}</span>
            {alert ? (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  alert.isOverdue ? 'text-danger-700' : 'text-warning-700'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                {alert.isOverdue
                  ? t('overdueHours', { hours: Math.abs(alert.hoursRemaining) })
                  : t('hoursLeft', { hours: alert.hoursRemaining })}
              </span>
            ) : sla?.state === 'FILED' ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-success-700">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {t('formCFiledBadge', { count: sla.filedCount })}
              </span>
            ) : sla?.state === 'OVERDUE' || sla?.state === 'PENDING_WINDOW' ? (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  sla.state === 'OVERDUE' ? 'text-danger-700' : 'text-warning-700'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                {t('formCPendingBadge', { count: sla.pendingCount })}
              </span>
            ) : (
              <span className="text-xs font-medium text-surface-600">
                {t('formCNotStartedBadge')}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {booking?.status === 'PENDING' && (
              <Button
                className="flex-1 justify-center"
                isLoading={isBookingUpdating}
                onClick={() => onRequestAction(booking, 'CONFIRMED')}
              >
                {t('confirmStay')}
              </Button>
            )}
            {booking?.status === 'CONFIRMED' && (
              <Button
                className="flex-1 justify-center"
                isLoading={isBookingUpdating}
                onClick={() => onRequestAction(booking, 'CHECKED_IN')}
              >
                {t('checkIn')}
              </Button>
            )}
            {booking?.status === 'CHECKED_IN' && (
              <Button
                variant="secondary"
                className="flex-1 justify-center"
                isLoading={isBookingUpdating}
                onClick={() => onRequestAction(booking, 'COMPLETED')}
              >
                {t('checkOut')}
              </Button>
            )}

            {alert ? (
              <Link
                href="/hotel/form-c"
                className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors flex-1"
              >
                <FileCheck2 className="w-4 h-4" aria-hidden="true" />
                <span>{t('openBoiPortalBtn')}</span>
              </Link>
            ) : booking && (booking.status === 'CONFIRMED' || booking.status === 'CHECKED_IN') ? (() => {
              const stayWithLink = booking as HotelStayRecord & {
                hasLinkedCase?: boolean;
                caseId?: string | null;
              };
              const isLinkedToCase =
                stayWithLink.hasLinkedCase === true || Boolean(stayWithLink.caseId);
              const hasOpenFormC = (booking.formCRegistrations || []).some(
                (reg) => reg.status === 'PENDING_SUBMISSION' || reg.status === 'OVERDUE'
              );
              if (hasOpenFormC) {
                return (
                  <Link
                    href="/hotel/form-c"
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-md border border-primary-200 bg-primary-50/70 hover:bg-primary-100 text-primary-800 text-sm font-medium transition-colors flex-1"
                  >
                    <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
                    <span>View Form &apos;C&apos;</span>
                  </Link>
                );
              }
              if (!isLinkedToCase) {
                return (
                  <span
                    title="Link this reservation to a medical travel case before registering Form 'C'."
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-md border border-surface-200 bg-surface-50 text-surface-500 text-xs font-medium flex-1 cursor-not-allowed"
                  >
                    No linked case
                  </span>
                );
              }
              return (
                <Link
                  href={`/hotel/form-c/create?bookingId=${booking.id}`}
                  className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-sm font-medium transition-colors flex-1"
                >
                  <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
                  <span>{t('registerFormCBtn')}</span>
                </Link>
              );
            })() : null}
          </div>
        </div>
      </div>
    </Card>
  );
}
