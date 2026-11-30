'use client';

/**
 * Afzal Healthcare — Partner Hotel Reservations & Check-In Console
 * Filter bookings, confirm requests, process check-in/out, and edit stay dates/rooms.
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import {
  CalendarCheck,
  CheckCircle2,
  Edit3,
  FileCheck2,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';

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
    id: string;
    nationality: string;
    primaryLanguage: string;
    user: { fullName: string; email: string; phone: string | null };
  };
  case?: {
    id: string;
    status: string;
    hospital?: { id: string; name: string; city: string } | null;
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

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Reservation Statuses' },
  { value: 'PENDING', label: 'Pending Confirmation' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'CHECKED_IN', label: 'Checked In' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export default function HotelBookingsPage() {
  const [hotel, setHotel] = useState<HotelMeta | null>(null);
  const [bookings, setBookings] = useState<HotelBookingRecord[]>([]);
  const [metrics, setMetrics] = useState({ totalBookings: 0, grossRevenueUsd: 0, commissionAmountUsd: 0, netPayoutUsd: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

  // Edit Modal state
  const [editing, setEditing] = useState<HotelBookingRecord | null>(null);
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editRoomType, setEditRoomType] = useState('');
  const [editNumGuests, setEditNumGuests] = useState('2');
  const [editRequests, setEditRequests] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Status / Cancel confirmation state
  const [pendingStatusConfirm, setPendingStatusConfirm] = useState<{
    booking: HotelBookingRecord;
    targetStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';
  } | null>(null);

  const searchInputId = useId();
  const checkInInputId = useId();
  const checkOutInputId = useId();
  const roomInputId = useId();
  const guestsInputId = useId();
  const requestsInputId = useId();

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
        toast.error(json.error?.message || 'Failed to load hotel bookings');
      }
    } catch {
      toast.error('Unable to reach reservations service');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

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
          toast.error(json.error?.message || 'Failed to load hotel bookings');
        }
      })
      .catch(() => {
        if (active) toast.error('Unable to reach reservations service');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [statusFilter, search]);

  const handleStatusTransition = async (
    bookingId: string,
    nextStatus: 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED'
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
        toast.error(json.error?.message || 'Status transition failed');
        return;
      }
      toast.success(
        nextStatus === 'CHECKED_IN'
          ? 'Guest checked in. Please submit FRRO Form C within 24 hours.'
          : nextStatus === 'CANCELLED'
          ? 'Reservation cancelled'
          : `Booking moved to ${humanizeLabel(nextStatus)}`
      );
      await fetchBookings();
    } catch {
      toast.error('Network error while updating booking');
    } finally {
      setBusyBookingId(null);
      setPendingStatusConfirm(null);
    }
  };

  const openEditModal = (booking: HotelBookingRecord) => {
    setEditing(booking);
    setEditCheckIn(booking.checkInDate.slice(0, 10));
    setEditCheckOut(booking.checkOutDate.slice(0, 10));
    setEditRoomType(booking.roomType);
    setEditNumGuests(String(booking.numGuests));
    setEditRequests(booking.specialRequests || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const res = await fetch('/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: editing.id,
          checkInDate: editCheckIn,
          checkOutDate: editCheckOut,
          roomType: editRoomType.trim(),
          numGuests: Number(editNumGuests),
          specialRequests: editRequests.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error?.message || 'Could not update reservation');
        return;
      }
      toast.success('Reservation dates and tariff updated');
      setEditing(null);
      await fetchBookings();
    } catch {
      toast.error('Error while saving reservation changes');
    } finally {
      setSavingEdit(false);
    }
  };

  const estimatedEditNights = (() => {
    if (!editCheckIn || !editCheckOut) return 0;
    const diff = (new Date(editCheckOut).getTime() - new Date(editCheckIn).getTime()) / (1000 * 60 * 60 * 24);
    return diff > 0 ? Math.round(diff) : 0;
  })();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservations & Front Desk"
        subtitle={
          hotel
            ? `${hotel.name} · Nightly benchmark rate $${hotel.nightlyRateUsd} USD/night (${hotel.commissionPercent}% contracted fee)`
            : 'Confirm bookings, manage guest check-in/check-out, and coordinate medical arrival adjustments.'
        }
        breadcrumbs={[
          { label: 'Partner Hotel Desk', href: '/hotel/dashboard' },
          { label: 'Reservations' },
        ]}
        actions={
          <Link
            href="/hotel/form-c"
            className="inline-flex items-center gap-2 min-h-11 px-4 rounded-md text-sm font-medium bg-white border border-surface-400 text-surface-700 hover:bg-surface-100"
          >
            <FileCheck2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
            <span>FRRO Form &lsquo;C&rsquo; Desk</span>
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">Shown Stays</p>
          <p className="text-xl font-bold text-surface-900 tabular-nums">{metrics.totalBookings}</p>
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">Gross Tariff</p>
          <PriceTag amountInINR={metrics.grossRevenueUsd} sourceCurrency="USD" size="lg" />
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">Afzal Commission</p>
          <PriceTag amountInINR={metrics.commissionAmountUsd} sourceCurrency="USD" size="lg" />
        </Card>
        <Card padding="sm" className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-surface-500">Net Hotel Payout</p>
          <PriceTag amountInINR={metrics.netPayoutUsd} sourceCurrency="USD" size="lg" className="text-primary-700" />
        </Card>
      </div>

      <Card padding="sm">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1 space-y-1">
            <label htmlFor={searchInputId} className="block text-xs font-medium text-surface-700">
              Search Guest or Reservation
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                id={searchInputId}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Booking no, guest name, nationality, room suite..."
                className="w-full min-h-11 pl-9 pr-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>
          <Select
            label="Reservation Status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_OPTIONS}
            className="sm:w-56"
          />
          <Button variant="secondary" onClick={fetchBookings} aria-label="Refresh bookings">
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Refresh</span>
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
            title="No reservations match filter"
            description="Adjust the status dropdown or search query to view historical or upcoming stays."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Reservation</th>
                  <th className="px-4 py-3 font-semibold">Guest &amp; Treating Center</th>
                  <th className="px-4 py-3 font-semibold">Stay Dates</th>
                  <th className="px-4 py-3 font-semibold">Gross / Net</th>
                  <th className="px-4 py-3 font-semibold">Form &lsquo;C&rsquo;</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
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
                  const canEdit = b.status !== 'COMPLETED' && b.status !== 'CANCELLED';

                  return (
                    <tr key={b.id} className="hover:bg-surface-50/70 transition-colors align-top">
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-mono text-xs font-bold text-surface-900">{b.bookingNo}</p>
                        <p className="text-xs font-medium text-surface-700">{b.roomType}</p>
                        <p className="text-xs text-surface-500">{b.numGuests} guests</p>
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-semibold text-surface-900">{b.patient.user.fullName}</p>
                        <p className="text-xs text-surface-600">
                          {b.patient.nationality} · {b.patient.primaryLanguage}
                        </p>
                        {b.case?.hospital && (
                          <p className="text-xs text-surface-500">Hospital: {b.case.hospital.name}</p>
                        )}
                        {b.specialRequests && (
                          <p className="text-xs text-surface-500 max-w-xs line-clamp-2">{b.specialRequests}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <p className="text-xs font-semibold text-surface-900">
                          {new Date(b.checkInDate).toLocaleDateString()} – {new Date(b.checkOutDate).toLocaleDateString()}
                        </p>
                        <p className="text-xs text-surface-500">{b.numNights} nights</p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <PriceTag amountInINR={b.totalAmountUsd} sourceCurrency="USD" size="sm" />
                        <p className="text-xs text-primary-700">
                          Net: <PriceTag amountInINR={netUsd} sourceCurrency="USD" size="xs" />
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {hasPendingFormC ? (
                          <Badge variant="danger" dot>Due / Overdue</Badge>
                        ) : hasFiledFormC ? (
                          <Badge variant="success" dot>Filed ({regs.length})</Badge>
                        ) : b.status === 'CHECKED_IN' ? (
                          <Badge variant="warning">Required (24h)</Badge>
                        ) : (
                          <span className="text-xs text-surface-400">On arrival</span>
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
                              <span>Confirm</span>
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
                              <span>Check In</span>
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
                              <span>Check Out</span>
                            </Button>
                          )}
                          {canEdit && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditModal(b)}
                              aria-label={`Modify reservation ${b.bookingNo}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                          )}
                          {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-danger-700 hover:bg-danger-50"
                              onClick={() =>
                                setPendingStatusConfirm({
                                  booking: b,
                                  targetStatus: 'CANCELLED',
                                })
                              }
                              aria-label={`Cancel reservation ${b.bookingNo}`}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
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

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Modify Stay ${editing.bookingNo}` : 'Modify Reservation'}
        subtitle={editing ? `${editing.patient.user.fullName} · ${editing.patient.nationality}` : undefined}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={checkInInputId} className="block text-xs font-medium text-surface-700">
                Check-In Date *
              </label>
              <input
                id={checkInInputId}
                type="date"
                required
                value={editCheckIn}
                onChange={(e) => setEditCheckIn(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={checkOutInputId} className="block text-xs font-medium text-surface-700">
                Check-Out Date *
              </label>
              <input
                id={checkOutInputId}
                type="date"
                required
                value={editCheckOut}
                onChange={(e) => setEditCheckOut(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor={roomInputId} className="block text-xs font-medium text-surface-700">
                Suite / Room Category *
              </label>
              <input
                id={roomInputId}
                type="text"
                required
                value={editRoomType}
                onChange={(e) => setEditRoomType(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={guestsInputId} className="block text-xs font-medium text-surface-700">
                Guests *
              </label>
              <input
                id={guestsInputId}
                type="number"
                min={1}
                max={10}
                required
                value={editNumGuests}
                onChange={(e) => setEditNumGuests(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={requestsInputId} className="block text-xs font-medium text-surface-700">
              Concierge &amp; Accessibility Notes
            </label>
            <textarea
              id={requestsInputId}
              rows={3}
              value={editRequests}
              onChange={(e) => setEditRequests(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          {hotel && estimatedEditNights > 0 && (
            <div className="rounded-lg bg-surface-50 border border-surface-200 px-4 py-3 text-xs flex items-center justify-between">
              <span className="text-surface-600">
                Recalculated estimate ({estimatedEditNights} nights × ${hotel.nightlyRateUsd}/night)
              </span>
              <PriceTag
                amountInINR={estimatedEditNights * hotel.nightlyRateUsd}
                sourceCurrency="USD"
                size="sm"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={savingEdit}>
              Save Stay Changes
            </Button>
          </div>
        </form>
      </Modal>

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
        const roomDatesLabel = `${booking.roomType} · ${new Date(
          booking.checkInDate
        ).toLocaleDateString()} – ${new Date(
          booking.checkOutDate
        ).toLocaleDateString()} (${booking.numNights} nights)`;

        const config = {
          CONFIRMED: {
            title: 'Confirm Hotel Reservation?',
            message:
              'Confirming locks the requested room category and stay dates and notifies the patient and case coordinator.',
            confirmLabel: 'Confirm Stay',
            variant: 'primary' as const,
            targetLabel: 'Confirmed',
          },
          CHECKED_IN: {
            title: 'Check In International Guest?',
            message:
              "Checking in an international guest immediately starts the statutory 24-hour BoI e-FRRO Form 'C' reporting clock. Ensure guest passport and visa details are recorded.",
            confirmLabel: 'Confirm Check-In',
            variant: 'warning' as const,
            targetLabel: "Checked In (24h Form 'C' Clock Active)",
          },
          COMPLETED: {
            title: 'Check Out Guest & Complete Stay?',
            message:
              'Checking out completes the recovery accommodation stay and finalizes partner payout accounting.',
            confirmLabel: 'Confirm Check-Out',
            variant: 'primary' as const,
            targetLabel: 'Completed',
          },
          CANCELLED: {
            title: 'Cancel Hotel Reservation',
            message: `Cancel reservation ${booking.bookingNo} for ${booking.patient.user.fullName}? Both the patient and case manager will be notified.`,
            confirmLabel: 'Cancel Reservation',
            variant: 'danger' as const,
            targetLabel: 'Cancelled',
          },
        }[targetStatus];

        return (
          <ConfirmDialog
            open
            title={config.title}
            message={config.message}
            details={[
              {
                label: 'Guest',
                value: `${booking.patient.user.fullName} · ${booking.bookingNo}`,
              },
              { label: 'Room / Dates', value: roomDatesLabel },
              { label: 'Target Status', value: config.targetLabel },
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
