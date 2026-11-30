'use client';

/**
 * Afzal Healthcare — Partner Hotel e-FRRO Form 'C' Compliance Desk
 * Foreigner arrival registration within 24h under Foreigners Act (1946) & BoI e-FRRO rules.
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';

interface FormCRecord {
  id: string;
  caseId: string;
  bookingId: string | null;
  hotelName: string;
  guestFullName: string;
  nationality: string;
  passportNumber: string;
  visaNumber: string;
  visaType: string;
  arrivalDate: string;
  departureDate: string | null;
  deadline: string;
  status: string;
  formCApplicationNumber: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  notes: string | null;
  hoursRemaining: number;
  booking?: {
    id: string;
    bookingNo: string;
    roomType: string;
    status: string;
  } | null;
}

interface EligibleBooking {
  id: string;
  bookingNo: string;
  caseId: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  roomType: string;
  numGuests: number;
  patient: {
    nationality: string;
    user: { fullName: string };
  };
  _count: { formCRegistrations: number };
}

export default function HotelFormCPage() {
  const [hotelName, setHotelName] = useState('Partner Hotel');
  const [records, setRecords] = useState<FormCRecord[]>([]);
  const [eligibleBookings, setEligibleBookings] = useState<EligibleBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // New Form C Filing Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [guestFullName, setGuestFullName] = useState('');
  const [nationality, setNationality] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [visaNumber, setVisaNumber] = useState('');
  const [visaType, setVisaType] = useState('MEDICAL');
  const [arrivalDate, setArrivalDate] = useState('');
  const [departureDate, setDepartureDate] = useState('');
  const [formCApplicationNumber, setFormCApplicationNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);

  // Submit / Update BoI App Number Modal
  const [submittingRecord, setSubmittingRecord] = useState<FormCRecord | null>(null);
  const [boiAppNo, setBoiAppNo] = useState('');
  const [boiNextStatus, setBoiNextStatus] = useState('SUBMITTED_TO_BOI');
  const [boiNotes, setBoiNotes] = useState('');
  const [updatingBoi, setUpdatingBoi] = useState(false);
  const [pendingFormCConfirm, setPendingFormCConfirm] = useState<'CREATE' | 'UPDATE_BOI' | null>(null);

  const guestNameId = useId();
  const nationalityId = useId();
  const passportId = useId();
  const visaNoId = useId();
  const arrivalId = useId();
  const departureId = useId();
  const appNoId = useId();
  const notesId = useId();
  const boiInputId = useId();
  const boiNotesId = useId();

  const fetchFormC = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c');
      const json = await res.json();
      if (json.success && json.data) {
        if (json.data.hotel) {
          setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
        }
        setRecords(json.data.records || []);
        setEligibleBookings(json.data.eligibleBookings || []);
      } else {
        toast.error(json.error?.message || 'Unable to load Form C filings');
      }
    } catch {
      toast.error('Failed to connect to FRRO compliance endpoint');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/form-c')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data) {
          if (json.data.hotel) {
            setHotelName(`${json.data.hotel.name}, ${json.data.hotel.city}`);
          }
          setRecords(json.data.records || []);
          setEligibleBookings(json.data.eligibleBookings || []);
        } else {
          toast.error(json.error?.message || 'Unable to load Form C filings');
        }
      })
      .catch(() => {
        if (active) toast.error('Failed to connect to FRRO compliance endpoint');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const applyBookingPreset = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    const match = eligibleBookings.find((b) => b.id === bookingId);
    if (!match) return;
    setGuestFullName(match.patient.user.fullName);
    setNationality(match.patient.nationality);
    setArrivalDate(match.checkInDate.slice(0, 16));
    setDepartureDate(match.checkOutDate.slice(0, 10));
    setVisaType(match._count.formCRegistrations > 0 ? 'MEDICAL_ATTENDANT' : 'MEDICAL');
  };

  const openCreateModal = () => {
    const defaultBooking =
      eligibleBookings.find((b) => b.status === 'CHECKED_IN' && b._count.formCRegistrations === 0) ||
      eligibleBookings[0];

    setPassportNumber('');
    setVisaNumber('');
    setFormCApplicationNumber('');
    setNotes('');
    if (defaultBooking) {
      applyBookingPreset(defaultBooking.id);
    } else {
      setSelectedBookingId('');
      setGuestFullName('');
      setNationality('');
      setVisaType('MEDICAL');
      setArrivalDate(new Date().toISOString().slice(0, 16));
      setDepartureDate('');
    }
    setShowCreateModal(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookingId) {
      toast.error('Select an eligible hotel reservation first.');
      return;
    }
    setPendingFormCConfirm('CREATE');
  };

  const executeCreateSubmit = async () => {
    if (!selectedBookingId) return;
    setCreating(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: selectedBookingId,
          guestFullName,
          nationality,
          passportNumber,
          visaNumber,
          visaType,
          arrivalDate: new Date(arrivalDate).toISOString(),
          departureDate: departureDate ? new Date(departureDate).toISOString() : undefined,
          formCApplicationNumber: formCApplicationNumber.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error?.message || 'Failed to register Form C filing');
        return;
      }
      toast.success('FRRO Form C filing logged with encrypted passport archival');
      setShowCreateModal(false);
      await fetchFormC();
    } catch {
      toast.error('Error submitting Form C record');
    } finally {
      setCreating(false);
      setPendingFormCConfirm(null);
    }
  };

  const openSubmitModal = (record: FormCRecord) => {
    setSubmittingRecord(record);
    setBoiAppNo(record.formCApplicationNumber || '');
    setBoiNextStatus(
      record.status === 'SUBMITTED_TO_BOI' ? 'ACKNOWLEDGED' : 'SUBMITTED_TO_BOI'
    );
    setBoiNotes(record.notes || '');
  };

  const handleUpdateBoi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submittingRecord || !boiAppNo.trim()) {
      toast.error('BoI e-FRRO Reference Number is required.');
      return;
    }
    setPendingFormCConfirm('UPDATE_BOI');
  };

  const executeUpdateBoi = async () => {
    if (!submittingRecord) return;
    setUpdatingBoi(true);
    try {
      const res = await fetch('/api/v1/hotel/form-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: submittingRecord.id,
          status: boiNextStatus,
          formCApplicationNumber: boiAppNo.trim(),
          notes: boiNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error?.message || 'Failed to record BoI acknowledgement');
        return;
      }
      toast.success('BoI e-FRRO status updated and audited');
      setSubmittingRecord(null);
      await fetchFormC();
    } catch {
      toast.error('Network error updating Form C status');
    } finally {
      setUpdatingBoi(false);
      setPendingFormCConfirm(null);
    }
  };

  const filteredRecords = records.filter(
    (r) => statusFilter === 'ALL' || r.status === statusFilter
  );
  const pendingCount = records.filter((r) => r.status === 'PENDING_SUBMISSION').length;
  const overdueCount = records.filter(
    (r) => r.status === 'PENDING_SUBMISSION' && r.hoursRemaining < 0
  ).length;
  const compliantCount = records.filter(
    (r) => r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED'
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Statutory e-FRRO Form 'C' Desk"
        subtitle={`24-hour foreign national reporting ledger for ${hotelName} under Bureau of Immigration rules.`}
        breadcrumbs={[
          { label: 'Partner Hotel Desk', href: '/hotel/dashboard' },
          { label: "FRRO Form 'C'" },
        ]}
        actions={
          <Button onClick={openCreateModal} disabled={eligibleBookings.length === 0}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Register Form &lsquo;C&rsquo;</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Filings"
          value={records.length}
          subtitle="Patients & MED-X attendants"
          icon={<FileCheck2 className="w-5 h-5" aria-hidden="true" />}
        />
        <StatCard
          title="Pending Submission"
          value={pendingCount}
          subtitle="Awaiting BoI Reference No"
          icon={<Clock className="w-5 h-5" aria-hidden="true" />}
          variant={pendingCount > 0 ? 'warning' : 'default'}
        />
        <StatCard
          title="Overdue (>24h SLA)"
          value={overdueCount}
          subtitle="Immediate escalation required"
          icon={<AlertTriangle className="w-5 h-5" aria-hidden="true" />}
          variant={overdueCount > 0 ? 'danger' : 'default'}
        />
        <StatCard
          title="BoI Compliant"
          value={compliantCount}
          subtitle="Submitted or acknowledged"
          icon={<ShieldCheck className="w-5 h-5" aria-hidden="true" />}
          variant="success"
        />
      </div>

      <Card padding="sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-surface-600 leading-relaxed max-w-2xl">
            Passport numbers are encrypted at rest with AES-256-GCM and displayed masked after submission. Both primary{' '}
            <span className="font-semibold text-surface-800">Medical (MED)</span> patients and accompanying{' '}
            <span className="font-semibold text-surface-800">Medical Attendant (MED-X)</span> guests require individual Form &lsquo;C&rsquo; filings.
          </p>
          <Select
            label="Filter Status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ALL', label: 'All Filings' },
              { value: 'PENDING_SUBMISSION', label: 'Pending Submission' },
              { value: 'SUBMITTED_TO_BOI', label: 'Submitted to BoI' },
              { value: 'ACKNOWLEDGED', label: 'FRRO Acknowledged' },
            ]}
            className="sm:w-56 shrink-0"
          />
        </div>
      </Card>

      <Card padding="none">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-surface-150 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-6 h-6" aria-hidden="true" />}
            title="No Form 'C' filings in this view"
            description="Check in an international guest on Reservations first, then register their Form C entry here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-50 border-b border-surface-200 text-xs uppercase tracking-wider text-surface-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Guest &amp; Visa</th>
                  <th className="px-4 py-3 font-semibold">Reservation</th>
                  <th className="px-4 py-3 font-semibold">Passport &amp; Visa No</th>
                  <th className="px-4 py-3 font-semibold">24h Statutory Window</th>
                  <th className="px-4 py-3 font-semibold">BoI Application</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {filteredRecords.map((rec) => {
                  const isPending = rec.status === 'PENDING_SUBMISSION';
                  const isOverdue = isPending && rec.hoursRemaining < 0;

                  return (
                    <tr key={rec.id} className="hover:bg-surface-50/70 transition-colors align-top">
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-semibold text-surface-900">{rec.guestFullName}</p>
                        <p className="text-xs text-surface-600">
                          {rec.nationality} · {humanizeLabel(rec.visaType)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-surface-900">
                          {rec.booking?.bookingNo || 'Linked Case'}
                        </p>
                        {rec.booking?.roomType && (
                          <p className="text-xs text-surface-500">{rec.booking.roomType}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-0.5 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-surface-900">{rec.passportNumber}</p>
                        <p className="font-mono text-xs text-surface-500">{rec.visaNumber}</p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums space-y-1 whitespace-nowrap">
                        <p className="text-xs text-surface-700">
                          Deadline: {new Date(rec.deadline).toLocaleString()}
                        </p>
                        {isPending ? (
                          <Badge variant={isOverdue ? 'danger' : 'warning'} dot>
                            {isOverdue
                              ? `Overdue by ${Math.abs(rec.hoursRemaining)}h`
                              : `${rec.hoursRemaining}h remaining`}
                          </Badge>
                        ) : (
                          <span className="text-xs text-surface-500">
                            Filed {rec.submittedAt ? new Date(rec.submittedAt).toLocaleString() : '—'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="font-mono text-xs font-semibold text-surface-900">
                          {rec.formCApplicationNumber || '—'}
                        </p>
                        {rec.submittedBy && (
                          <p className="text-xs text-surface-500 truncate max-w-44">{rec.submittedBy}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={rec.status} size="sm" />
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {rec.status === 'PENDING_SUBMISSION' && (
                          <Button size="sm" onClick={() => openSubmitModal(rec)}>
                            Record BoI Filing
                          </Button>
                        )}
                        {rec.status === 'SUBMITTED_TO_BOI' && (
                          <Button size="sm" variant="secondary" onClick={() => openSubmitModal(rec)}>
                            Mark Acknowledged
                          </Button>
                        )}
                        {rec.status === 'ACKNOWLEDGED' && (
                          <span className="text-xs font-medium text-success-700">Archived</span>
                        )}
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
        open={showCreateModal}
        onClose={() => {
          setPendingFormCConfirm(null);
          setShowCreateModal(false);
        }}
        preventClose={creating || pendingFormCConfirm === 'CREATE'}
        title="Register Guest e-FRRO Form 'C' Filing"
        subtitle="Log incoming international patient or MED-X attendant arrival details"
        maxWidth="lg"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Select
            label="Select Reservation *"
            value={selectedBookingId}
            onChange={applyBookingPreset}
            options={eligibleBookings.map((b) => ({
              value: b.id,
              label: `${b.bookingNo} — ${b.patient.user.fullName} (${b.patient.nationality})`,
            }))}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={guestNameId} className="block text-xs font-medium text-surface-700">
                Guest Full Name (as on Passport) *
              </label>
              <input
                id={guestNameId}
                type="text"
                required
                value={guestFullName}
                onChange={(e) => setGuestFullName(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={nationalityId} className="block text-xs font-medium text-surface-700">
                Nationality *
              </label>
              <input
                id={nationalityId}
                type="text"
                required
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={passportId} className="block text-xs font-medium text-surface-700">
                Passport Number *
              </label>
              <input
                id={passportId}
                type="text"
                required
                placeholder="e.g. A12345678"
                value={passportNumber}
                onChange={(e) => setPassportNumber(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={visaNoId} className="block text-xs font-medium text-surface-700">
                Indian Visa Number *
              </label>
              <input
                id={visaNoId}
                type="text"
                required
                placeholder="IND-MED-2026-..."
                value={visaNumber}
                onChange={(e) => setVisaNumber(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <Select
              label="Visa Category *"
              value={visaType}
              onChange={setVisaType}
              options={[
                { value: 'MEDICAL', label: 'Medical (MED)' },
                { value: 'MEDICAL_ATTENDANT', label: 'Attendant (MED-X)' },
                { value: 'E_MEDICAL', label: 'e-Medical Visa' },
              ]}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={arrivalId} className="block text-xs font-medium text-surface-700">
                Hotel Check-In Timestamp (Starts 24h Clock) *
              </label>
              <input
                id={arrivalId}
                type="datetime-local"
                required
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={departureId} className="block text-xs font-medium text-surface-700">
                Scheduled Departure Date
              </label>
              <input
                id={departureId}
                type="date"
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={appNoId} className="block text-xs font-medium text-surface-700">
              BoI Form &lsquo;C&rsquo; Application Number (Optional — marks submitted immediately)
            </label>
            <input
              id={appNoId}
              type="text"
              placeholder="e.g. BOI-DEL-2026-89500"
              value={formCApplicationNumber}
              onChange={(e) => setFormCApplicationNumber(e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={notesId} className="block text-xs font-medium text-surface-700">
              Front Desk Remarks
            </label>
            <textarea
              id={notesId}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreateModal(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={creating}>
              Save Form &lsquo;C&rsquo; Record
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(submittingRecord)}
        onClose={() => {
          setPendingFormCConfirm(null);
          setSubmittingRecord(null);
        }}
        preventClose={updatingBoi || pendingFormCConfirm === 'UPDATE_BOI'}
        title="Record Bureau of Immigration (BoI) Filing"
        subtitle={
          submittingRecord
            ? `${submittingRecord.guestFullName} · ${submittingRecord.nationality}`
            : undefined
        }
      >
        <form onSubmit={handleUpdateBoi} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={boiInputId} className="block text-xs font-medium text-surface-700">
              BoI e-FRRO Reference / Application Number *
            </label>
            <input
              id={boiInputId}
              type="text"
              required
              placeholder="BOI-DEL-2026-..."
              value={boiAppNo}
              onChange={(e) => setBoiAppNo(e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <Select
            label="Filing Stage"
            value={boiNextStatus}
            onChange={setBoiNextStatus}
            options={[
              { value: 'SUBMITTED_TO_BOI', label: 'Submitted to BoI Portal' },
              { value: 'ACKNOWLEDGED', label: 'FRRO Acknowledgement Received' },
            ]}
          />
          <div className="space-y-1.5">
            <label htmlFor={boiNotesId} className="block text-xs font-medium text-surface-700">
              Audit Note
            </label>
            <textarea
              id={boiNotesId}
              rows={2}
              value={boiNotes}
              onChange={(e) => setBoiNotes(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSubmittingRecord(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={updatingBoi}>
              Confirm Filing
            </Button>
          </div>
        </form>
      </Modal>

      {(() => {
        if (!pendingFormCConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingFormCConfirm(null)}
            />
          );
        }

        if (pendingFormCConfirm === 'CREATE') {
          const matchedBooking = eligibleBookings.find(
            (b) => b.id === selectedBookingId
          );
          return (
            <ConfirmDialog
              open
              title="Save Statutory BoI Form 'C' Filing?"
              message="Saving this e-FRRO Form 'C' entry encrypts and archives the guest passport and visa details under Indian Foreigners Act (1946) compliance."
              details={[
                {
                  label: 'Guest / Case',
                  value: matchedBooking
                    ? `${guestFullName.trim()} (${nationality.trim()}) · ${matchedBooking.bookingNo}`
                    : `${guestFullName.trim()} (${nationality.trim()})`,
                },
                {
                  label: 'Passport #',
                  value: `${passportNumber.trim()} · Visa ${visaNumber.trim()}`,
                },
                {
                  label: 'FRRO / Registration Ref',
                  value: formCApplicationNumber.trim()
                    ? `BoI App # ${formCApplicationNumber.trim()}`
                    : 'Pending BoI Portal Reference',
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel="Confirm & Save Form 'C'"
              variant="warning"
              loading={creating}
              onConfirm={() => void executeCreateSubmit()}
              onCancel={() => setPendingFormCConfirm(null)}
            />
          );
        }

        if (!submittingRecord) return null;

        return (
          <ConfirmDialog
            open
            title="Submit Statutory BoI Form 'C' Update?"
            message="Recording this Bureau of Immigration e-FRRO reference updates the statutory 24-hour arrival compliance ledger and creates an immutable audit record."
            details={[
              {
                label: 'Guest / Case',
                value: `${submittingRecord.guestFullName} · ${
                  submittingRecord.booking?.bookingNo ||
                  `Case ${submittingRecord.caseId.slice(-8)}`
                }`,
              },
              {
                label: 'Passport #',
                value: submittingRecord.passportNumber,
              },
              {
                label: 'FRRO / Registration Ref',
                value: `${boiAppNo.trim()} · ${
                  boiNextStatus === 'ACKNOWLEDGED'
                    ? 'FRRO Acknowledged'
                    : 'Submitted to BoI'
                }`,
              },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel="Confirm & File BoI Record"
            variant="warning"
            loading={updatingBoi}
            onConfirm={() => void executeUpdateBoi()}
            onCancel={() => setPendingFormCConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
