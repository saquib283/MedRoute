'use client';

/**
 * Afzal Healthcare — Shared Partner Hotel UI Types & Urgency Queue Helpers
 * Matches `/api/v1/hotel/*` sanitized payloads without exposing patient clinical ePHI.
 */

export interface HotelSummaryInfo {
  id: string;
  name: string;
  city: string;
  address?: string;
  distanceKm?: number;
  starRating?: number;
  nightlyRateUsd: number;
  commissionPercent: number;
  nearHospital?: {
    id: string;
    name: string;
    city: string;
  } | null;
}

export interface HotelFormCSummary {
  id: string;
  guestFullName: string;
  status: string;
  deadline: string;
  formCApplicationNumber?: string | null;
  submittedAt?: string | null;
}

export interface HotelStayRecord {
  id: string;
  bookingNo: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  numNights?: number;
  nights?: number;
  roomType: string;
  roomNumber?: string | null;
  numGuests: number;
  totalAmountUsd: number;
  commissionAmountUsd: number;
  specialRequests?: string | null;
  notes?: string | null;
  patient: {
    nationality: string;
    primaryLanguage?: string;
    user: { fullName: string };
  };
  case?: {
    manager?: {
      fullName?: string | null;
      email?: string | null;
      phone?: string | null;
    } | null;
  } | null;
  formCRegistrations?: HotelFormCSummary[];
  arrivalTransfer?: {
    status: string;
    scheduledAt: string;
    flightNumber?: string | null;
    pickedUpAt?: string | null;
    redirectedToHospital: boolean;
  } | null;
}

export interface FormCAlertItem {
  id: string;
  bookingId: string | null;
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

export interface BookingFormCSlaResult {
  state: 'OVERDUE' | 'PENDING_WINDOW' | 'FILED' | 'NOT_STARTED';
  filedCount: number;
  pendingCount: number;
  soonestHoursRemaining: number | null;
}

/**
 * Compute Form 'C' 24-hour statutory compliance state for a hotel stay record
 * against a caller-supplied timestamp so rendering stays pure and hydration-safe.
 */
export function computeBookingFormCSla(
  registrations: HotelFormCSummary[] | undefined,
  referenceNowMs: number
): BookingFormCSlaResult {
  const list = registrations || [];
  let filedCount = 0;
  let pendingCount = 0;
  let hasOverdue = false;
  let soonestHoursRemaining: number | null = null;

  for (const reg of list) {
    if (reg.status === 'SUBMITTED_TO_BOI' || reg.status === 'ACKNOWLEDGED') {
      filedCount += 1;
      continue;
    }

    if (reg.status === 'PENDING_SUBMISSION' || reg.status === 'OVERDUE') {
      pendingCount += 1;
      const deadlineMs = new Date(reg.deadline).getTime();
      if (!Number.isNaN(deadlineMs)) {
        const hours = Math.round(((deadlineMs - referenceNowMs) / (1000 * 60 * 60)) * 10) / 10;
        if (hours < 0 || reg.status === 'OVERDUE') {
          hasOverdue = true;
        }
        if (soonestHoursRemaining === null || hours < soonestHoursRemaining) {
          soonestHoursRemaining = hours;
        }
      } else if (reg.status === 'OVERDUE') {
        hasOverdue = true;
      }
    }
  }

  if (hasOverdue) {
    return { state: 'OVERDUE', filedCount, pendingCount, soonestHoursRemaining };
  }
  if (pendingCount > 0) {
    return { state: 'PENDING_WINDOW', filedCount, pendingCount, soonestHoursRemaining };
  }
  if (filedCount > 0) {
    return { state: 'FILED', filedCount, pendingCount, soonestHoursRemaining: null };
  }
  return { state: 'NOT_STARTED', filedCount: 0, pendingCount: 0, soonestHoursRemaining: null };
}

export interface DispatchQueueEntry {
  id: string;
  kind: 'FORM_C' | 'ARRIVAL' | 'IN_HOUSE';
  urgencyRank: number;
  booking: HotelStayRecord | null;
  alert: FormCAlertItem | null;
  guestName: string;
  nationality: string;
  bookingNo: string | null;
  roomLabel: string;
  deadlineHours: number | null;
  isOverdue: boolean;
  checkInDate: string | null;
  checkOutDate: string | null;
}

/**
 * Merge open 24h Form 'C' alerts, upcoming arrivals, and active in-house guests
 * into one urgency-ordered dispatch queue for the front desk.
 */
export function buildDispatchQueue(
  urgentFormCAlerts: FormCAlertItem[],
  upcomingArrivals: HotelStayRecord[],
  inHouseGuests: HotelStayRecord[]
): DispatchQueueEntry[] {
  const bookingMap = new Map<string, HotelStayRecord>();
  for (const b of [...upcomingArrivals, ...inHouseGuests]) {
    bookingMap.set(b.id, b);
  }

  const queue: DispatchQueueEntry[] = [];

  for (const alert of urgentFormCAlerts) {
    const linkedBooking = alert.bookingId ? bookingMap.get(alert.bookingId) ?? null : null;
    queue.push({
      id: `fc-${alert.id}`,
      kind: 'FORM_C',
      urgencyRank: alert.isOverdue ? 0 : 1,
      booking: linkedBooking,
      alert,
      guestName: alert.guestFullName,
      nationality: alert.nationality,
      bookingNo: alert.bookingNo || linkedBooking?.bookingNo || null,
      roomLabel: linkedBooking?.roomType || alert.visaType,
      deadlineHours: alert.hoursRemaining,
      isOverdue: alert.isOverdue,
      checkInDate: alert.arrivalDate,
      checkOutDate: linkedBooking?.checkOutDate || null,
    });
  }

  for (const booking of upcomingArrivals) {
    queue.push({
      id: `arr-${booking.id}`,
      kind: 'ARRIVAL',
      urgencyRank: booking.status === 'CONFIRMED' ? 2 : 3,
      booking,
      alert: null,
      guestName: booking.patient?.user?.fullName || booking.bookingNo,
      nationality: booking.patient?.nationality || '',
      bookingNo: booking.bookingNo,
      roomLabel: booking.roomType,
      deadlineHours: null,
      isOverdue: false,
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
    });
  }

  for (const booking of inHouseGuests) {
    queue.push({
      id: `stay-${booking.id}`,
      kind: 'IN_HOUSE',
      urgencyRank: 4,
      booking,
      alert: null,
      guestName: booking.patient?.user?.fullName || booking.bookingNo,
      nationality: booking.patient?.nationality || '',
      bookingNo: booking.bookingNo,
      roomLabel: booking.roomType,
      deadlineHours: null,
      isOverdue: false,
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
    });
  }

  return queue.sort((a, b) => {
    if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
    if (a.deadlineHours !== null && b.deadlineHours !== null) {
      return a.deadlineHours - b.deadlineHours;
    }
    const aTime = a.checkInDate ? new Date(a.checkInDate).getTime() : Number.MAX_SAFE_INTEGER;
    const bTime = b.checkInDate ? new Date(b.checkInDate).getTime() : Number.MAX_SAFE_INTEGER;
    return aTime - bTime;
  });
}
