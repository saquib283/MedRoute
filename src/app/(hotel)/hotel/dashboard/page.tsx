'use client';

/**
 * Afzal Healthcare — Partner Hotel Concierge Dashboard
 * Live arrivals, in-house guests, 24h e-FRRO Form 'C' alerts, and stay earnings.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  MapPin,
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
import { humanizeLabel } from '@/lib/labels';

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
    id: string;
    nationality: string;
    primaryLanguage: string;
    user: { fullName: string; email: string; phone: string | null };
  };
  case?: {
    id: string;
    status: string;
    hospital?: { id: string; name: string; city: string } | null;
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
        toast.error(json.error?.message || 'Unable to load hotel dashboard');
      }
    } catch {
      toast.error('Failed to reach hotel operations service');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/dashboard')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          setData(json.data as DashboardPayload);
        } else {
          toast.error(json.error?.message || 'Unable to load hotel dashboard');
        }
      })
      .catch(() => {
        if (active) toast.error('Failed to reach hotel operations service');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
        toast.error(json.error?.message || 'Failed to update reservation');
        return;
      }
      if (nextStatus === 'CHECKED_IN') {
        toast.success('Guest checked in. Remember to file FRRO Form C within 24 hours.');
      } else {
        toast.success(`Reservation updated to ${humanizeLabel(nextStatus)}`);
      }
      await loadDashboard();
    } catch {
      toast.error('Network error while updating reservation');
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
          title="Partner hotel workspace unavailable"
          description="Verify your account is linked to an active partner hotel in Administration."
        />
      </Card>
    );
  }

  const { hotel, stats, upcomingArrivals, inHouseGuests, urgentFormCAlerts } = data;
  const proximityLine = hotel.nearHospital
    ? `${hotel.city} · ${hotel.distanceKm} km from ${hotel.nearHospital.name}`
    : `${hotel.city} · ${hotel.address}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={hotel.name}
        subtitle={proximityLine}
        breadcrumbs={[
          { label: 'Partner Hotel Desk' },
          { label: 'Overview' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/hotel/form-c"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-white border border-surface-400 text-surface-700 hover:bg-surface-100 hover:border-surface-600 transition-colors"
            >
              <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
              <span>FRRO Form &lsquo;C&rsquo; Desk</span>
            </Link>
            <Link
              href="/hotel/bookings"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-primary-600 text-white hover:bg-primary-700 transition-colors"
            >
              <BedDouble className="w-4 h-4" aria-hidden="true" />
              <span>Manage Reservations</span>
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
                  ? `${stats.overdueFormCCount} Overdue e-FRRO Form 'C' Filing${stats.overdueFormCCount > 1 ? 's' : ''} Exceeded 24h Statutory SLA`
                  : `${stats.pendingFormCCount} Pending e-FRRO Form 'C' Submission${stats.pendingFormCCount > 1 ? 's' : ''}`}
              </p>
              <p className="text-xs opacity-90">
                Bureau of Immigration registration is mandatory within 24 hours of international guest check-in.
              </p>
            </div>
          </div>
          <Link
            href="/hotel/form-c"
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md text-xs font-semibold bg-white border border-surface-300 text-surface-900 hover:bg-surface-100 shrink-0"
          >
            <span>Open Form &lsquo;C&rsquo; Queue</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="In-House Guests"
          value={stats.checkedInCount}
          subtitle={`${stats.arrivingTodayCount} scheduled check-in today`}
          icon={<BedDouble className="w-5 h-5" aria-hidden="true" />}
          variant="primary"
        />
        <StatCard
          title="Pending Confirmation"
          value={stats.pendingCount}
          subtitle={`${stats.confirmedCount} confirmed upcoming stays`}
          icon={<CalendarClock className="w-5 h-5" aria-hidden="true" />}
          variant={stats.pendingCount > 0 ? 'warning' : 'default'}
        />
        <StatCard
          title="24h Form 'C' Queue"
          value={stats.pendingFormCCount}
          subtitle={
            stats.overdueFormCCount > 0
              ? `${stats.overdueFormCCount} overdue (>24h SLA)`
              : 'All open filings within 24h window'
          }
          icon={<AlertTriangle className="w-5 h-5" aria-hidden="true" />}
          variant={stats.overdueFormCCount > 0 ? 'danger' : 'warning'}
        />
        <StatCard
          title="Net Hotel Earnings"
          value={<PriceTag amountInINR={stats.netPayoutUsd} sourceCurrency="USD" size="inherit" />}
          subtitle={`After ${hotel.commissionPercent}% Afzal facilitation fee`}
          icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-surface-900">Upcoming Arrivals &amp; Action Queue</h2>
              <p className="text-xs text-surface-500">Confirm pending bookings or check in arriving medical guests</p>
            </div>
            <Link href="/hotel/bookings" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
              View all
            </Link>
          </div>

          {upcomingArrivals.length === 0 ? (
            <EmptyState
              title="No pending arrivals"
              description="All upcoming patient recovery bookings have already checked in."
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
                      {b.roomType} · {b.numNights} nights ({new Date(b.checkInDate).toLocaleDateString()} – {new Date(b.checkOutDate).toLocaleDateString()})
                    </p>
                    {b.case?.hospital && (
                      <p className="text-xs text-surface-500 inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                        <span>Treating at {b.case.hospital.name}</span>
                      </p>
                    )}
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
                        Confirm Stay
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
                        Check In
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
              <h2 className="text-base font-bold text-surface-900">FRRO Form &lsquo;C&rsquo; Statutory Alerts</h2>
              <p className="text-xs text-surface-500">Foreign guest arrivals awaiting BoI submission</p>
            </div>
            <Link href="/hotel/form-c" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
              File online
            </Link>
          </div>

          {urgentFormCAlerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-success-600" aria-hidden="true" />}
              title="100% FRRO compliant"
              description="Every checked-in international guest and attendant has an active Form C submission."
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
                          ? `Overdue ${Math.abs(alert.hoursRemaining)}h`
                          : `${alert.hoursRemaining}h left`}
                      </Badge>
                    </div>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {alert.nationality} · Passport {alert.passportNumber} · {humanizeLabel(alert.visaType)}
                    </p>
                    <p className="text-xs text-surface-500 tabular-nums">
                      Arrival: {new Date(alert.arrivalDate).toLocaleString()}
                      {alert.bookingNo ? ` · Ref ${alert.bookingNo}` : ''}
                    </p>
                  </div>
                  <Link
                    href="/hotel/form-c"
                    className="inline-flex items-center justify-center min-h-11 px-3 rounded-md text-xs font-semibold bg-white border border-surface-400 text-surface-800 hover:bg-surface-100 shrink-0"
                  >
                    File BoI Ref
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
            <h2 className="text-base font-bold text-surface-900">Currently In-House Medical Guests</h2>
            <p className="text-xs text-surface-500">Checked-in guests actively recuperating at {hotel.name}</p>
          </div>
          <Link href="/hotel/bookings?status=CHECKED_IN" className="text-xs font-semibold text-primary-700 hover:text-primary-800">
            Full roster
          </Link>
        </div>

        {inHouseGuests.length === 0 ? (
          <EmptyState
            title="No checked-in guests right now"
            description="Confirmed arrivals checked in at the front desk will appear here."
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
                        <Badge variant="danger" dot>{pendingCount} Form C Pending</Badge>
                      ) : filedCount > 0 ? (
                        <Badge variant="success" dot>Form C Filed ({filedCount})</Badge>
                      ) : (
                        <Badge variant="warning">Form C Not Started</Badge>
                      )}
                    </div>
                    <p className="text-sm font-bold text-surface-900">{guest.patient.user.fullName}</p>
                    <p className="text-xs text-surface-600">
                      {guest.roomType} · {guest.numGuests} guests · Check-out {new Date(guest.checkOutDate).toLocaleDateString()}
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
                      Check Out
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
        const guestCaseLabel = booking.case?.id
          ? `${booking.patient.user.fullName} · ${booking.bookingNo} (Case #${booking.case.id.slice(-6)})`
          : `${booking.patient.user.fullName} · ${booking.bookingNo}`;
        const datesLabel = `${new Date(booking.checkInDate).toLocaleDateString()} – ${new Date(
          booking.checkOutDate
        ).toLocaleDateString()} (${booking.numNights} nights)`;

        const dialogCopy = {
          CONFIRMED: {
            title: 'Confirm Medical Recovery Stay?',
            message:
              'Confirming locks the recovery suite reservation dates and notifies the patient and assigned care coordinator.',
            actionLabel: 'Confirm Stay',
            confirmLabel: 'Confirm Stay',
            variant: 'primary' as const,
          },
          CHECKED_IN: {
            title: 'Check In International Guest?',
            message:
              "Checking in an international guest immediately starts the statutory 24-hour Bureau of Immigration (BoI) Form 'C' reporting clock. Ensure passport and visa details are verified at the front desk.",
            actionLabel: "Check In (Starts 24h Form 'C' Clock)",
            confirmLabel: 'Confirm Check-In',
            variant: 'warning' as const,
          },
          COMPLETED: {
            title: 'Check Out Guest & Complete Stay?',
            message:
              'Checking out marks this recovery stay completed, removes the guest from the in-house roster, and finalizes settlement accounting.',
            actionLabel: 'Check Out & Complete Stay',
            confirmLabel: 'Confirm Check-Out',
            variant: 'primary' as const,
          },
        }[nextStatus];

        return (
          <ConfirmDialog
            open
            title={dialogCopy.title}
            message={dialogCopy.message}
            details={[
              { label: 'Guest / Case', value: guestCaseLabel },
              { label: 'Dates', value: datesLabel },
              { label: 'Action', value: dialogCopy.actionLabel },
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
