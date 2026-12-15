'use client';

/**
 * Afzal Healthcare — Accurate FRRO Form 'C' 24-Hour SLA Indicator Pill
 * Distinguishes overdue (>24h) danger from open within-window filings (<24h),
 * submitted/acknowledged compliance, and pre-arrival bookings.
 */

import React from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { computeBookingFormCSla, type HotelFormCSummary } from '@/components/hotel/hotel-types';

interface FormCSlaPillProps {
  bookingStatus: string;
  registrations?: HotelFormCSummary[];
  referenceNowMs: number;
}

export function FormCSlaPill({
  bookingStatus,
  registrations,
  referenceNowMs,
}: FormCSlaPillProps) {
  const t = useTranslations('portals.hotel.bookings');
  const sla = computeBookingFormCSla(registrations, referenceNowMs);

  if (sla.state === 'OVERDUE') {
    return (
      <Badge variant="danger" dot>
        {t('formCOverdue')}
      </Badge>
    );
  }

  if (sla.state === 'PENDING_WINDOW') {
    const roundedHours =
      sla.soonestHoursRemaining !== null ? Math.max(0, Math.ceil(sla.soonestHoursRemaining)) : null;
    return (
      <Badge variant="warning" dot>
        {roundedHours !== null
          ? t('formCPendingWindow', { hours: roundedHours })
          : t('formCWithin24h')}
      </Badge>
    );
  }

  if (sla.state === 'FILED') {
    return (
      <Badge variant="success" dot>
        {t('formCFiledCount', { count: sla.filedCount })}
      </Badge>
    );
  }

  if (bookingStatus === 'CHECKED_IN') {
    return (
      <Badge variant="warning" dot>
        {t('formCRequired24h')}
      </Badge>
    );
  }

  return <Badge variant="default">{t('formCOnArrival')}</Badge>;
}
