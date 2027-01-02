'use client';

/**
 * Afzal Healthcare — Manager & Admin Airport Arrivals, Reception & Ground Transfers Console
 * Supports Guest House/Hotel vs Direct-to-Hospital/Doctor routing, 1-click self-assign
 * ("I'll Receive"), mid-route redirects, flight/terminal tracking, and unbooked arrival radar.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  formatDateTimeLocalInIst,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';
import {
  TRANSFER_DESTINATION_TYPES,
  TRANSFER_ROUTING_REASONS,
  VEHICLE_TYPES,
} from '@/lib/constants';
import {
  Building2,
  Car,
  CheckCircle2,
  Pencil,
  Phone,
  PlaneLanding,
  Plus,
  Search,
  Stethoscope,
  UserCheck,
} from 'lucide-react';

type TransferType =
  | 'AIRPORT_PICKUP'
  | 'AIRPORT_DROP'
  | 'HOSPITAL_TRANSFER'
  | 'HOTEL_TRANSFER';
type TransferStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
type DestinationType = (typeof TRANSFER_DESTINATION_TYPES)[number];
type RoutingReason = (typeof TRANSFER_ROUTING_REASONS)[number];
type WindowFilter = 'all' | 'today' | '48h' | '7d';

interface HotelBookingOption {
  id: string;
  bookingNo?: string | null;
  status: string;
  checkInDate?: string;
  hotel?: { id?: string; name: string; city?: string | null; address?: string | null } | null;
}

interface TransferAppointmentRef {
  id: string;
  appointmentType: string;
  scheduledAt: string;
  status?: string;
  hospital?: { id?: string; name: string; city?: string | null } | null;
  doctor?: { id?: string; fullName: string } | null;
}

interface TransferRecord {
  id: string;
  caseId: string;
  appointmentId?: string | null;
  hotelBookingId?: string | null;
  assignedReceiverId?: string | null;
  assignedReceiver?: { id: string; fullName: string; phone?: string | null } | null;
  appointment?: TransferAppointmentRef | null;
  hotelBooking?: HotelBookingOption | null;
  transferType: TransferType;
  destinationType?: DestinationType | null;
  routingReason?: RoutingReason | null;
  isUrgent?: boolean;
  scheduledAt: string;
  pickupLocation: string;
  dropLocation: string;
  flightNumber?: string | null;
  terminalInfo?: string | null;
  vehicleType?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  estimatedCost?: number | string | null;
  actualCost?: number | string | null;
  passengerCount: number;
  specialRequests?: string | null;
  notes?: string | null;
  status: TransferStatus;
  case: {
    id: string;
    isUrgent?: boolean;
    hospital?: { id: string; name: string; city?: string | null } | null;
    primaryDoctor?: { id: string; fullName: string } | null;
    hotelBookings?: HotelBookingOption[];
    travelLogistics?: {
      arrivalFlightNo?: string | null;
      arrivalAirport?: string | null;
      wheelchairSsrCode?: string | null;
      pickupDestinationPreference?: string | null;
      pickupUrgentRequested?: boolean;
    } | null;
    patient: {
      user: {
        fullName: string;
        phone?: string | null;
      };
    };
  };
}

interface PendingFlightArrival {
  caseId: string;
  patientName: string;
  patientPhone?: string | null;
  arrivalAt: string | null;
  arrivalAirport?: string | null;
  arrivalAirline?: string | null;
  arrivalFlightNo?: string | null;
  wheelchairSsrCode?: string | null;
  companionCount: number;
  pickupPreferenceNotes?: string | null;
  caseIsUrgent?: boolean;
  hospital?: { id: string; name: string; city?: string | null } | null;
  primaryDoctor?: { id: string; fullName: string } | null;
  hotelBookings?: HotelBookingOption[];
  suggestedDestination?: {
    destinationType: DestinationType;
    dropLocation: string;
    hotelBookingId: string | null;
    isUrgent: boolean;
    routingReason: RoutingReason;
  };
}

interface CaseOptionRecord {
  id: string;
  status: string;
  hospital?: { id: string; name: string; city?: string | null } | null;
  hotelBookings?: HotelBookingOption[];
  patient: {
    user: {
      fullName: string;
    };
  };
}

const TRANSFER_TYPES: TransferType[] = [
  'AIRPORT_PICKUP',
  'AIRPORT_DROP',
  'HOSPITAL_TRANSFER',
  'HOTEL_TRANSFER',
];

const TRANSFER_STATUSES: TransferStatus[] = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];

function cleanPhoneForWhatsApp(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 ? digits : null;
}

export default function ManagerTransfersPage() {
  const locale = useLocale();
  const pathname = usePathname();
  const isAdminView = pathname.startsWith('/admin');
  const caseBaseHref = isAdminView ? '/admin/cases' : '/manager/cases';
  const t = useTranslations('portals.manager.transfers');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const notesId = useId();
  const editNotesId = useId();

  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [pendingArrivals, setPendingArrivals] = useState<PendingFlightArrival[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [cases, setCases] = useState<CaseOptionRecord[]>([]);
  const [appointments, setAppointments] = useState<Array<TransferAppointmentRef & { caseId: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | TransferStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransferType>('ALL');
  const [windowFilter, setWindowFilter] = useState<WindowFilter>('all');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<TransferRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [caseId, setCaseId] = useState('');
  const [appointmentId, setAppointmentId] = useState('');
  const [hotelBookingId, setHotelBookingId] = useState('');
  const [transferType, setTransferType] = useState<TransferType>('AIRPORT_PICKUP');
  const [destinationType, setDestinationType] = useState<DestinationType>('HOTEL');
  const [routingReason, setRoutingReason] = useState<RoutingReason>('STANDARD_RECOVERY_STAY');
  const [isUrgent, setIsUrgent] = useState(false);
  const [selfAssign, setSelfAssign] = useState(true);
  const [scheduledAt, setScheduledAt] = useState('');
  const [pickupLocation, setPickupLocation] = useState('');
  const [dropLocation, setDropLocation] = useState('');
  const [flightNumber, setFlightNumber] = useState('');
  const [terminalInfo, setTerminalInfo] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [passengerCount, setPassengerCount] = useState('1');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [notes, setNotes] = useState('');

  // Edit form state
  const [editStatus, setEditStatus] = useState<TransferStatus>('SCHEDULED');
  const [editTransferType, setEditTransferType] = useState<TransferType>('AIRPORT_PICKUP');
  const [editDestinationType, setEditDestinationType] = useState<DestinationType>('HOTEL');
  const [editRoutingReason, setEditRoutingReason] = useState<RoutingReason>('STANDARD_RECOVERY_STAY');
  const [editIsUrgent, setEditIsUrgent] = useState(false);
  const [editSelfAssign, setEditSelfAssign] = useState(false);
  const [editScheduledAt, setEditScheduledAt] = useState('');
  const [editPickupLocation, setEditPickupLocation] = useState('');
  const [editDropLocation, setEditDropLocation] = useState('');
  const [editFlightNumber, setEditFlightNumber] = useState('');
  const [editTerminalInfo, setEditTerminalInfo] = useState('');
  const [editAppointmentId, setEditAppointmentId] = useState('');
  const [editHotelBookingId, setEditHotelBookingId] = useState('');
  const [editVehicleType, setEditVehicleType] = useState('');
  const [editPassengerCount, setEditPassengerCount] = useState('1');
  const [editDriverName, setEditDriverName] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editEstimatedCost, setEditEstimatedCost] = useState('');
  const [editActualCost, setEditActualCost] = useState('');
  const [editSpecialRequests, setEditSpecialRequests] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Read URL query filter params once on mount (deferred to avoid sync setState in effect)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window === 'undefined') return;
      const sp = new URLSearchParams(window.location.search);
      const qWindow = sp.get('window');
      if (qWindow === 'today' || qWindow === '48h' || qWindow === '7d') {
        setWindowFilter(qWindow);
      }
      if (sp.get('urgent') === 'true') setUrgentOnly(true);
      if (sp.get('unassigned') === 'true') setUnassignedOnly(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const loadData = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({ includePendingArrivals: '1' });
      if (windowFilter !== 'all') qs.set('window', windowFilter);
      if (urgentOnly) qs.set('urgent', 'true');
      if (unassignedOnly) qs.set('unassigned', 'true');

      const [transfersRes, apptsRes] = await Promise.all([
        fetch(`/api/v1/manager/transfers?${qs.toString()}`),
        fetch('/api/v1/manager/appointments?limit=100'),
      ]);
      const transfersData = await transfersRes.json().catch(() => null);
      if (!transfersRes.ok || !transfersData?.success) {
        setLoadError(translateApiError(transfersData, tErrors, t('loadError')));
        return;
      }
      setTransfers(transfersData.data?.transfers || []);
      setPendingArrivals(transfersData.data?.pendingFlightArrivals || []);
      if (transfersData.data?.currentUserId) {
        setCurrentUserId(transfersData.data.currentUserId);
      }

      const openCases: CaseOptionRecord[] = Array.isArray(transfersData.data?.caseOptions)
        ? transfersData.data.caseOptions
        : [];
      setCases(openCases);
      if (typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        const qCase = sp.get('caseId');
        const qAppt = sp.get('appointmentId');
        const qType = sp.get('transferType');
        if (qCase && openCases.some((c) => c.id === qCase)) {
          setCaseId(qCase);
          if (qAppt) setAppointmentId(qAppt);
          if (qType && TRANSFER_TYPES.includes(qType as TransferType)) {
            setTransferType(qType as TransferType);
            setCreateOpen(true);
          }
        } else {
          setCaseId((prev) => prev || openCases[0]?.id || '');
        }
      } else {
        setCaseId((prev) => prev || openCases[0]?.id || '');
      }

      if (apptsRes.ok) {
        const apptsData = await apptsRes.json().catch(() => null);
        const list = Array.isArray(apptsData?.appointments)
          ? apptsData.appointments
          : Array.isArray(apptsData?.data?.appointments)
          ? apptsData.data.appointments
          : [];
        setAppointments(list);
      }
    } catch (err) {
      console.error('Failed to load transfers:', err);
      setLoadError(translateApiError(err, tErrors, t('loadError')));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors, windowFilter, urgentOnly, unassignedOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transfers.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && item.transferType !== typeFilter) return false;
      if (q) {
        const haystack = [
          item.case.patient.user.fullName,
          item.caseId,
          item.pickupLocation,
          item.dropLocation,
          item.flightNumber || '',
          item.assignedReceiver?.fullName || '',
          item.driverName || '',
          item.vehicleType || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [transfers, statusFilter, typeFilter, searchQuery]);

  const caseAppointments = useMemo(
    () => appointments.filter((a) => a.caseId === caseId && a.status !== 'CANCELLED'),
    [appointments, caseId]
  );

  const selectedCaseOption = useMemo(
    () => cases.find((c) => c.id === caseId) ?? null,
    [cases, caseId]
  );

  const prefillFromPendingArrival = (arr: PendingFlightArrival) => {
    setCaseId(arr.caseId);
    setAppointmentId('');
    setTransferType('AIRPORT_PICKUP');
    const suggested = arr.suggestedDestination;
    setDestinationType(suggested?.destinationType || 'HOTEL');
    setRoutingReason(suggested?.routingReason || 'STANDARD_RECOVERY_STAY');
    const urgent = Boolean(suggested?.isUrgent || arr.caseIsUrgent);
    setIsUrgent(urgent);
    setHotelBookingId(suggested?.hotelBookingId || '');
    setPickupLocation(arr.arrivalAirport || 'Arrival Airport');
    setDropLocation(
      suggested?.dropLocation ||
        (arr.hospital?.name
          ? `${arr.hospital.name}${arr.hospital.city ? ` (${arr.hospital.city})` : ''}`
          : '')
    );
    setScheduledAt(formatDateTimeLocalInIst(arr.arrivalAt));
    setFlightNumber(arr.arrivalFlightNo || '');
    setTerminalInfo('');
    setPassengerCount(String(Math.max(1, (arr.companionCount || 0) + 1)));
    setVehicleType(urgent ? 'AMBULANCE' : '');
    const srParts = [
      arr.wheelchairSsrCode && arr.wheelchairSsrCode !== 'NONE'
        ? `SSR: ${arr.wheelchairSsrCode}`
        : null,
      arr.pickupPreferenceNotes || null,
    ].filter(Boolean);
    setSpecialRequests(srParts.join(' · '));
    setSelfAssign(true);
    setCreateOpen(true);
  };

  const handleQuickAction = async (
    tr: TransferRecord,
    action: 'SELF_ASSIGN' | 'REDIRECT_HOSPITAL' | 'START' | 'COMPLETE'
  ) => {
    setActingId(tr.id);
    try {
      const payload =
        action === 'SELF_ASSIGN'
          ? { selfAssign: true }
          : action === 'REDIRECT_HOSPITAL'
          ? { redirectToHospital: true }
          : action === 'START'
          ? { status: 'IN_PROGRESS' }
          : { status: 'COMPLETED' };

      const res = await fetch(`/api/v1/manager/transfers?id=${encodeURIComponent(tr.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(translateApiError(data, tErrors, t('updateFailed')));
        return;
      }
      toast.success(
        action === 'SELF_ASSIGN'
          ? t('selfAssignSuccess')
          : action === 'REDIRECT_HOSPITAL'
          ? t('redirectSuccess')
          : t('updateSuccess')
      );
      await loadData();
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('updateFailed')));
    } finally {
      setActingId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !scheduledAt || !pickupLocation.trim() || !dropLocation.trim()) {
      toast.error(t('missingFieldsError'));
      return;
    }
    setSubmitting(true);
    try {
      const parsedCost = estimatedCost.trim() ? Number(estimatedCost) : undefined;
      if (parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
        toast.error(t('invalidCostError'));
        setSubmitting(false);
        return;
      }
      const parsedPassengers = Math.max(1, parseInt(passengerCount, 10) || 1);
      const scheduledIso = parseIstDateTimeInputToIso(scheduledAt) ?? scheduledAt;
      const res = await fetch('/api/v1/manager/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId,
          appointmentId: appointmentId || undefined,
          hotelBookingId: hotelBookingId || undefined,
          selfAssign,
          transferType,
          destinationType,
          routingReason,
          isUrgent,
          scheduledAt: scheduledIso,
          pickupLocation: pickupLocation.trim(),
          dropLocation: dropLocation.trim(),
          flightNumber: flightNumber.trim() || undefined,
          terminalInfo: terminalInfo.trim() || undefined,
          vehicleType: vehicleType.trim() || undefined,
          driverName: driverName.trim() || undefined,
          driverPhone: driverPhone.trim() || undefined,
          estimatedCost: parsedCost,
          passengerCount: parsedPassengers,
          specialRequests: specialRequests.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(translateApiError(data, tErrors, t('createFailed')));
        return;
      }
      toast.success(t('createSuccess'));
      setCreateOpen(false);
      setAppointmentId('');
      setHotelBookingId('');
      setPickupLocation('');
      setDropLocation('');
      setFlightNumber('');
      setTerminalInfo('');
      setVehicleType('');
      setDriverName('');
      setDriverPhone('');
      setPassengerCount('1');
      setEstimatedCost('');
      setSpecialRequests('');
      setNotes('');
      setScheduledAt('');
      setIsUrgent(false);
      setRoutingReason('STANDARD_RECOVERY_STAY');
      await loadData();
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('createFailed')));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (transfer: TransferRecord) => {
    setEditingTransfer(transfer);
    setEditStatus(transfer.status);
    setEditTransferType(transfer.transferType);
    setEditDestinationType(transfer.destinationType || 'HOTEL');
    setEditRoutingReason(transfer.routingReason || 'STANDARD_RECOVERY_STAY');
    setEditIsUrgent(Boolean(transfer.isUrgent));
    setEditSelfAssign(
      Boolean(currentUserId && transfer.assignedReceiverId === currentUserId)
    );
    setEditScheduledAt(formatDateTimeLocalInIst(transfer.scheduledAt));
    setEditPickupLocation(transfer.pickupLocation);
    setEditDropLocation(transfer.dropLocation);
    setEditFlightNumber(transfer.flightNumber || '');
    setEditTerminalInfo(transfer.terminalInfo || '');
    setEditAppointmentId(transfer.appointmentId || '');
    setEditHotelBookingId(transfer.hotelBookingId || '');
    setEditVehicleType(transfer.vehicleType || '');
    setEditPassengerCount(String(transfer.passengerCount || 1));
    setEditDriverName(transfer.driverName || '');
    setEditDriverPhone(transfer.driverPhone || '');
    setEditEstimatedCost(
      transfer.estimatedCost !== null && transfer.estimatedCost !== undefined
        ? String(transfer.estimatedCost)
        : ''
    );
    setEditActualCost(
      transfer.actualCost !== null && transfer.actualCost !== undefined
        ? String(transfer.actualCost)
        : ''
    );
    setEditSpecialRequests(transfer.specialRequests || '');
    setEditNotes(transfer.notes || '');
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTransfer) return;
    setSubmitting(true);
    try {
      const parsedEstimated = editEstimatedCost.trim() ? Number(editEstimatedCost) : null;
      if (parsedEstimated !== null && (!Number.isFinite(parsedEstimated) || parsedEstimated < 0)) {
        toast.error(t('invalidCostError'));
        setSubmitting(false);
        return;
      }
      const parsedActual = editActualCost.trim() ? Number(editActualCost) : null;
      if (parsedActual !== null && (!Number.isFinite(parsedActual) || parsedActual < 0)) {
        toast.error(t('invalidCostError'));
        setSubmitting(false);
        return;
      }
      const parsedPassengers = Math.max(1, parseInt(editPassengerCount, 10) || 1);
      const scheduledIso = editScheduledAt
        ? parseIstDateTimeInputToIso(editScheduledAt) ?? editScheduledAt
        : undefined;

      const res = await fetch(`/api/v1/manager/transfers?id=${encodeURIComponent(editingTransfer.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
          transferType: editTransferType,
          destinationType: editDestinationType,
          routingReason: editRoutingReason,
          isUrgent: editIsUrgent,
          ...(editSelfAssign ? { selfAssign: true } : {}),
          scheduledAt: scheduledIso,
          pickupLocation: editPickupLocation.trim() || undefined,
          dropLocation: editDropLocation.trim() || undefined,
          flightNumber: editFlightNumber.trim() || null,
          terminalInfo: editTerminalInfo.trim() || null,
          appointmentId: editAppointmentId || null,
          hotelBookingId: editHotelBookingId || null,
          vehicleType: editVehicleType.trim() || null,
          passengerCount: parsedPassengers,
          driverName: editDriverName.trim() || null,
          driverPhone: editDriverPhone.trim() || null,
          estimatedCost: parsedEstimated,
          actualCost: parsedActual,
          specialRequests: editSpecialRequests.trim() || null,
          notes: editNotes.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(translateApiError(data, tErrors, t('updateFailed')));
        return;
      }
      toast.success(t('updateSuccess'));
      setEditingTransfer(null);
      await loadData();
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('updateFailed')));
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusVariant = (status: TransferStatus): 'success' | 'danger' | 'info' | 'warning' => {
    if (status === 'COMPLETED') return 'success';
    if (status === 'CANCELLED') return 'danger';
    if (status === 'IN_PROGRESS') return 'warning';
    return 'info';
  };

  const vehicleOptions = useMemo(
    () => [
      { value: '', label: t('vehicleUnselected') },
      ...VEHICLE_TYPES.map((v) => ({ value: v, label: v })),
    ],
    [t]
  );

  const destinationOptions = useMemo(() => {
    const labels: Record<DestinationType, string> = {
      GUEST_HOUSE: t('destStayShort'),
      HOTEL: t('destStayShort'),
      HOSPITAL_DIRECT: t('destHospitalShort'),
      AIRPORT: t('destAirportShort'),
      OTHER: t('destOtherShort'),
    };
    return TRANSFER_DESTINATION_TYPES.map((dt) => ({
      value: dt,
      label: labels[dt],
    }));
  }, [t]);

  const routingReasonOptions = useMemo(
    () =>
      TRANSFER_ROUTING_REASONS.map((rr) => ({
        value: rr,
        label: t(`routingReasons.${rr}`),
      })),
    [t]
  );

  if (loading) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('scheduleBtn')}</span>
          </Button>
        }
      />

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-md bg-danger-50 border border-danger-200 flex flex-wrap items-center justify-between gap-3 text-sm text-danger-800"
        >
          <span>{loadError}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => void loadData()}>
            {t('retryBtn')}
          </Button>
        </div>
      )}

      {/* Pending Flight Arrivals (Flight entered, no pickup booked yet) */}
      {pendingArrivals.length > 0 && (
        <Card padding="none" className="overflow-hidden border-warning-200">
          <div className="px-5 py-3.5 bg-warning-50/70 border-b border-warning-200 flex items-center gap-2.5">
            <PlaneLanding className="w-4 h-4 text-warning-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-warning-900">
                {t('pendingArrivalsTitle', { count: pendingArrivals.length })}
              </h2>
              <p className="text-xs text-warning-800">{t('pendingArrivalsSubtitle')}</p>
            </div>
          </div>
          <div className="divide-y divide-surface-200">
            {pendingArrivals.map((arr) => (
              <div
                key={arr.caseId}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`${caseBaseHref}/${arr.caseId}?tab=visa_travel`}
                      className="text-sm font-semibold text-surface-900 hover:text-primary-700"
                    >
                      {arr.patientName}
                    </Link>
                    {(arr.suggestedDestination?.isUrgent || arr.caseIsUrgent) && (
                      <Badge variant="danger" size="sm" dot>
                        {t('urgentBadge')}
                      </Badge>
                    )}
                    {arr.suggestedDestination?.destinationType === 'HOSPITAL_DIRECT' && (
                      <Badge variant="warning" size="sm">
                        {t('destHospitalShort')}
                      </Badge>
                    )}
                    {arr.wheelchairSsrCode && arr.wheelchairSsrCode !== 'NONE' && (
                      <Badge variant="default" size="sm">
                        {arr.wheelchairSsrCode}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-surface-600 tabular-nums">
                    {arr.arrivalAt
                      ? formatLocalizedDate(arr.arrivalAt, locale, 'dateTime')
                      : '—'}
                    {arr.arrivalFlightNo ? ` · ${arr.arrivalFlightNo}` : ''}
                    {arr.arrivalAirport ? ` · ${arr.arrivalAirport}` : ''}
                    {arr.suggestedDestination?.dropLocation
                      ? ` → ${arr.suggestedDestination.dropLocation}`
                      : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => prefillFromPendingArrival(arr)}
                >
                  <Car className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('bookPickupBtn')}</span>
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Time-window & Priority Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'today', '48h', '7d'] as WindowFilter[]).map((w) => (
          <button
            key={w}
            type="button"
            aria-pressed={windowFilter === w}
            onClick={() => setWindowFilter(w)}
            className={`min-h-11 px-3 rounded-md text-xs font-medium border transition-colors ${
              windowFilter === w
                ? 'bg-primary-700 text-white border-primary-700'
                : 'bg-white text-surface-700 border-surface-300 hover:bg-surface-50'
            }`}
          >
            {t(`windowFilter.${w}`)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={urgentOnly}
          onClick={() => setUrgentOnly((v) => !v)}
          className={`min-h-11 px-3 rounded-md text-xs font-medium border transition-colors ${
            urgentOnly
              ? 'bg-danger-700 text-white border-danger-700'
              : 'bg-white text-danger-800 border-danger-200 hover:bg-danger-50'
          }`}
        >
          {t('filterUrgentDirect')}
        </button>
        <button
          type="button"
          aria-pressed={unassignedOnly}
          onClick={() => setUnassignedOnly((v) => !v)}
          className={`min-h-11 px-3 rounded-md text-xs font-medium border transition-colors ${
            unassignedOnly
              ? 'bg-warning-700 text-white border-warning-700'
              : 'bg-white text-warning-900 border-warning-200 hover:bg-warning-50'
          }`}
        >
          {t('filterUnassigned')}
        </button>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('filterAria')}>
          {(['ALL', ...TRANSFER_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
              className={`min-h-11 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border ${
                statusFilter === st
                  ? 'bg-surface-900 text-white border-surface-900'
                  : 'bg-white text-surface-700 hover:bg-surface-50 border-surface-400'
              }`}
            >
              {st === 'ALL' ? t('allStatuses') : localizeEnumLabel(st, tEnums, 'status')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px]">
            <Search
              className="w-4 h-4 text-surface-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchAria')}
              className="w-full min-h-11 ps-9 pe-3 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="min-w-[180px]">
            <Select
              ariaLabel={t('typeFilterAria')}
              value={typeFilter}
              onChange={(val) => setTypeFilter(val as 'ALL' | TransferType)}
              options={[
                { value: 'ALL', label: t('allTypes') },
                ...TRANSFER_TYPES.map((type) => ({
                  value: type,
                  label: localizeEnumLabel(type, tEnums, 'label'),
                })),
              ]}
            />
          </div>
        </div>
      </div>

      <Card padding="none" className="overflow-hidden">
        {filteredTransfers.length === 0 ? (
          <EmptyState
            icon={<Car className="w-6 h-6" aria-hidden="true" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            action={
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t('scheduleBtn')}</span>
              </Button>
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('colPatient')}</TableHead>
                <TableHead>{t('colType')}</TableHead>
                <TableHead>{t('colRoute')}</TableHead>
                <TableHead>{t('colScheduled')}</TableHead>
                <TableHead>{t('colDriver')}</TableHead>
                <TableHead>{t('colStatus')}</TableHead>
                <TableHead align="end">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredTransfers.map((tr) => {
                const isDirect = tr.destinationType === 'HOSPITAL_DIRECT';
                const isStay =
                  tr.destinationType === 'HOTEL' || tr.destinationType === 'GUEST_HOUSE';
                const isMine = Boolean(currentUserId && tr.assignedReceiverId === currentUserId);
                const waDigits = cleanPhoneForWhatsApp(tr.case.patient.user.phone);

                return (
                  <TableRow key={tr.id}>
                    <TableCell dataLabel={t('colPatient')}>
                      <div className="space-y-0.5 min-w-0">
                        <Link
                          href={`${caseBaseHref}/${tr.caseId}?tab=visa_travel`}
                          className="text-sm font-semibold text-primary-700 hover:underline truncate block"
                        >
                          {tr.case.patient.user.fullName}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-surface-500">
                          <span className="font-mono">{tr.caseId.slice(-8)}</span>
                          {tr.case.patient.user.phone && (
                            <a
                              href={`tel:${tr.case.patient.user.phone}`}
                              className="inline-flex items-center gap-1 text-primary-700 hover:underline tabular-nums"
                            >
                              <Phone className="w-3 h-3" aria-hidden="true" />
                              <span>{tr.case.patient.user.phone}</span>
                            </a>
                          )}
                          {waDigits && (
                            <a
                              href={`https://wa.me/${waDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-success-700 hover:underline font-medium"
                            >
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colType')}>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-surface-800">
                            {localizeEnumLabel(tr.transferType, tEnums, 'label')}
                          </span>
                          {tr.isUrgent && (
                            <Badge variant="danger" size="sm" dot>
                              {t('urgentBadge')}
                            </Badge>
                          )}
                        </div>
                        {isDirect && (
                          <Badge variant="warning" size="sm">
                            <span className="inline-flex items-center gap-1">
                              <Stethoscope className="w-3 h-3" aria-hidden="true" />
                              {t('destHospitalShort')}
                            </span>
                          </Badge>
                        )}
                        {isStay && (
                          <Badge variant="info" size="sm">
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="w-3 h-3" aria-hidden="true" />
                              {t('destStayShort')}
                            </span>
                          </Badge>
                        )}
                        <span className="text-xs text-surface-500 block tabular-nums">
                          {[tr.vehicleType, `${tr.passengerCount} pax`].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colRoute')}>
                      <div className="space-y-0.5 min-w-0 text-xs">
                        <p className="text-surface-900 font-medium truncate">{tr.pickupLocation}</p>
                        <p className="text-surface-500 truncate">{tr.dropLocation}</p>
                        {(tr.flightNumber || tr.terminalInfo) && (
                          <p className="text-surface-600 tabular-nums truncate">
                            {[tr.flightNumber, tr.terminalInfo].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {tr.appointment && (
                          <p className="text-primary-700 font-medium truncate max-w-[220px]">
                            {t('linkedApptPrefix')}:{' '}
                            {localizeEnumLabel(tr.appointment.appointmentType, tEnums, 'label')}
                          </p>
                        )}
                        {tr.specialRequests && (
                          <p
                            className="text-primary-700 truncate max-w-[220px]"
                            title={tr.specialRequests}
                          >
                            {tr.specialRequests}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    <TableCell numeric dataLabel={t('colScheduled')}>
                      <div className="space-y-0.5">
                        <span className="text-xs text-surface-700 whitespace-nowrap block">
                          {formatLocalizedDate(tr.scheduledAt, locale, 'dateTime')}
                        </span>
                        {(tr.estimatedCost !== null && tr.estimatedCost !== undefined) ||
                        (tr.actualCost !== null && tr.actualCost !== undefined) ? (
                          <span className="text-xs text-surface-500 tabular-nums whitespace-nowrap block">
                            {tr.estimatedCost !== null && tr.estimatedCost !== undefined
                              ? `Est: ${tr.estimatedCost}`
                              : ''}
                            {tr.estimatedCost !== null &&
                            tr.estimatedCost !== undefined &&
                            tr.actualCost !== null &&
                            tr.actualCost !== undefined
                              ? ' · '
                              : ''}
                            {tr.actualCost !== null && tr.actualCost !== undefined
                              ? `Act: ${tr.actualCost}`
                              : ''}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colDriver')}>
                      <div className="space-y-0.5 min-w-0 text-xs">
                        {tr.assignedReceiver ? (
                          <p className="text-primary-800 font-medium">
                            {t('receiverPrefix')}: {tr.assignedReceiver.fullName}
                          </p>
                        ) : null}
                        <p className="text-surface-800 font-medium">
                          {tr.driverName ? `${t('driverPrefix')}: ${tr.driverName}` : tr.assignedReceiver ? '' : '—'}
                        </p>
                        {(tr.driverPhone || tr.assignedReceiver?.phone) && (
                          <p className="text-surface-500 tabular-nums">
                            {tr.driverPhone || tr.assignedReceiver?.phone}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colStatus')}>
                      <Badge variant={getStatusVariant(tr.status)} size="sm" dot>
                        {localizeEnumLabel(tr.status, tEnums, 'status')}
                      </Badge>
                    </TableCell>

                    <TableCell align="end" dataLabel={t('colActions')}>
                      {(() => {
                        const actionItems: RowActionItem[] = [];
                        if (!isMine && tr.status !== 'COMPLETED' && tr.status !== 'CANCELLED') {
                          actionItems.push({
                            key: 'self-assign',
                            label: t('illReceiveBtn'),
                            icon: <UserCheck className="w-4 h-4 text-primary-600" />,
                            variant: 'primary',
                            disabled: actingId === tr.id,
                            onClick: () => void handleQuickAction(tr, 'SELF_ASSIGN'),
                          });
                        }
                        if (
                          tr.transferType === 'AIRPORT_PICKUP' &&
                          !isDirect &&
                          tr.case.hospital?.name &&
                          tr.status !== 'COMPLETED' &&
                          tr.status !== 'CANCELLED'
                        ) {
                          actionItems.push({
                            key: 'redirect-hospital',
                            label: t('redirectToDoctorBtn'),
                            icon: <Stethoscope className="w-4 h-4 text-warning-700" />,
                            disabled: actingId === tr.id,
                            onClick: () => void handleQuickAction(tr, 'REDIRECT_HOSPITAL'),
                          });
                        }
                        if (tr.status === 'SCHEDULED') {
                          actionItems.push({
                            key: 'start',
                            label: t('startPickupBtn'),
                            icon: <Car className="w-4 h-4 text-surface-600" />,
                            disabled: actingId === tr.id,
                            onClick: () => void handleQuickAction(tr, 'START'),
                          });
                        }
                        if (tr.status === 'IN_PROGRESS') {
                          actionItems.push({
                            key: 'complete',
                            label: t('completePickupBtn'),
                            icon: <CheckCircle2 className="w-4 h-4 text-success-600" />,
                            variant: 'primary',
                            disabled: actingId === tr.id,
                            onClick: () => void handleQuickAction(tr, 'COMPLETE'),
                          });
                        }
                        actionItems.push({
                          key: 'update',
                          label: t('updateBtn'),
                          icon: <Pencil className="w-4 h-4 text-surface-500" />,
                          dividerBefore: actionItems.length > 0,
                          onClick: () => openEditModal(tr),
                        });
                        return (
                          <RowActionsMenu
                            items={actionItems}
                            ariaLabel={`${t('colActions')} — ${tr.case.patient.user.fullName}`}
                            disabled={actingId === tr.id}
                          />
                        );
                      })()}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Book Transfer Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        preventClose={submitting}
        title={t('createModalTitle')}
        subtitle={t('createModalSubtitle')}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Select
            label={t('caseLabel')}
            required
            searchable
            value={caseId}
            onChange={(val) => {
              setCaseId(val);
              setAppointmentId('');
              setHotelBookingId('');
            }}
            options={cases.map((c) => ({
              value: c.id,
              label: `${c.patient.user.fullName} · ${c.id.slice(-8)}`,
            }))}
          />
          {selectedCaseOption?.hotelBookings &&
            selectedCaseOption.hotelBookings.length > 0 && (
              <Select
                label={t('hotelBookingLabel')}
                value={hotelBookingId}
                onChange={(val) => {
                  setHotelBookingId(val);
                  const found = selectedCaseOption.hotelBookings?.find((h) => h.id === val);
                  if (found?.hotel?.name) {
                    setDestinationType('HOTEL');
                    setDropLocation(
                      `${found.hotel.name}${found.hotel.city ? ` (${found.hotel.city})` : ''}`
                    );
                  }
                }}
                options={[
                  { value: '', label: t('hotelBookingNone') },
                  ...selectedCaseOption.hotelBookings.map((h) => ({
                    value: h.id,
                    label: `${h.hotel?.name || h.bookingNo || h.id} · ${h.status}`,
                  })),
                ]}
              />
            )}
          {caseAppointments.length > 0 && (
            <Select
              label={t('linkedAppointmentLabel')}
              value={appointmentId}
              onChange={setAppointmentId}
              options={[
                { value: '', label: t('linkedAppointmentNone') },
                ...caseAppointments.map((a) => ({
                  value: a.id,
                  label: `${localizeEnumLabel(a.appointmentType, tEnums, 'label')} · ${formatLocalizedDate(a.scheduledAt, locale, 'dateTime')}`,
                })),
              ]}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('typeLabel')}
              required
              value={transferType}
              onChange={(val) => setTransferType(val as TransferType)}
              options={TRANSFER_TYPES.map((type) => ({
                value: type,
                label: localizeEnumLabel(type, tEnums, 'label'),
              }))}
            />
            <DatePicker
              label={t('scheduledLabel')}
              value={scheduledAt}
              onChange={setScheduledAt}
              showTimePicker
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('destinationTypeLabel')}
              value={destinationType}
              onChange={(val) => {
                const next = val as DestinationType;
                setDestinationType(next);
                if (next === 'HOSPITAL_DIRECT' && selectedCaseOption?.hospital?.name) {
                  setHotelBookingId('');
                  setDropLocation(
                    `${selectedCaseOption.hospital.name}${
                      selectedCaseOption.hospital.city
                        ? ` (${selectedCaseOption.hospital.city})`
                        : ''
                    }`
                  );
                }
              }}
              options={destinationOptions}
            />
            <Select
              label={t('routingReasonLabel')}
              value={routingReason}
              onChange={(val) => {
                const next = val as RoutingReason;
                setRoutingReason(next);
                if (next === 'CLINICAL_URGENCY') {
                  setIsUrgent(true);
                  if (!vehicleType) setVehicleType('AMBULANCE');
                }
              }}
              options={routingReasonOptions}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="flex items-center gap-2.5 min-h-11 px-3 rounded-md border border-surface-300 bg-surface-50 cursor-pointer text-xs font-medium text-surface-800">
              <input
                type="checkbox"
                checked={selfAssign}
                onChange={(e) => setSelfAssign(e.target.checked)}
                className="h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
              />
              <span>{t('selfAssignLabel')}</span>
            </label>
            <label className="flex items-center gap-2.5 min-h-11 px-3 rounded-md border border-danger-200 bg-danger-50/50 cursor-pointer text-xs font-medium text-danger-800">
              <input
                type="checkbox"
                checked={isUrgent}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsUrgent(checked);
                  if (checked && !vehicleType) setVehicleType('AMBULANCE');
                }}
                className="h-4 w-4 rounded border-danger-400 text-danger-600 focus:ring-danger-600"
              />
              <span>{t('urgentFlagLabel')}</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('pickupLabel')}
              required
              value={pickupLocation}
              onChange={(e) => setPickupLocation(e.target.value)}
            />
            <Input
              label={t('dropLabel')}
              required
              value={dropLocation}
              onChange={(e) => setDropLocation(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('flightNumberLabel')}
              value={flightNumber}
              onChange={(e) => setFlightNumber(e.target.value)}
              placeholder="e.g. HY 421"
            />
            <Input
              label={t('terminalInfoLabel')}
              value={terminalInfo}
              onChange={(e) => setTerminalInfo(e.target.value)}
              placeholder="e.g. Terminal 3, Gate 5"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Select
              label={t('vehicleLabel')}
              value={vehicleType}
              onChange={setVehicleType}
              options={vehicleOptions}
            />
            <Input
              label={t('passengersLabel')}
              type="number"
              min="1"
              value={passengerCount}
              onChange={(e) => setPassengerCount(e.target.value)}
            />
            <Input
              label={t('estimatedCostLabel')}
              type="number"
              min="0"
              step="0.01"
              value={estimatedCost}
              onChange={(e) => setEstimatedCost(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('driverNameLabel')}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
            />
            <Input
              label={t('driverPhoneLabel')}
              type="tel"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
            />
          </div>
          <Input
            label={t('specialRequestsLabel')}
            value={specialRequests}
            onChange={(e) => setSpecialRequests(e.target.value)}
            placeholder={t('specialRequestsPlaceholder')}
          />
          <div className="space-y-1.5">
            <label htmlFor={notesId} className="block text-xs font-semibold text-surface-600">
              {t('notesLabel')}
            </label>
            <textarea
              id={notesId}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-surface-200">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={submitting}
              onClick={() => setCreateOpen(false)}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" size="sm" isLoading={submitting} disabled={submitting}>
              {t('createBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Transfer Modal */}
      <Modal
        open={Boolean(editingTransfer)}
        onClose={() => setEditingTransfer(null)}
        preventClose={submitting}
        title={t('updateModalTitle')}
        subtitle={
          editingTransfer
            ? `${editingTransfer.case.patient.user.fullName} · ${localizeEnumLabel(
                editingTransfer.transferType,
                tEnums,
                'label'
              )}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('statusLabel')}
              value={editStatus}
              onChange={(val) => setEditStatus(val as TransferStatus)}
              options={TRANSFER_STATUSES.map((st) => ({
                value: st,
                label: localizeEnumLabel(st, tEnums, 'status'),
              }))}
            />
            <Select
              label={t('typeLabel')}
              value={editTransferType}
              onChange={(val) => setEditTransferType(val as TransferType)}
              options={TRANSFER_TYPES.map((type) => ({
                value: type,
                label: localizeEnumLabel(type, tEnums, 'label'),
              }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <DatePicker
              label={t('scheduledLabel')}
              value={editScheduledAt}
              onChange={setEditScheduledAt}
              showTimePicker
            />
            <Select
              label={t('destinationTypeLabel')}
              value={editDestinationType}
              onChange={(val) => {
                const next = val as DestinationType;
                setEditDestinationType(next);
                if (next === 'HOSPITAL_DIRECT' && editingTransfer?.case.hospital?.name) {
                  setEditHotelBookingId('');
                  setEditDropLocation(
                    `${editingTransfer.case.hospital.name}${
                      editingTransfer.case.hospital.city
                        ? ` (${editingTransfer.case.hospital.city})`
                        : ''
                    }`
                  );
                }
              }}
              options={destinationOptions}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('pickupLabel')}
              required
              value={editPickupLocation}
              onChange={(e) => setEditPickupLocation(e.target.value)}
            />
            <Input
              label={t('dropLabel')}
              required
              value={editDropLocation}
              onChange={(e) => setEditDropLocation(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('routingReasonLabel')}
              value={editRoutingReason}
              onChange={(val) => {
                const next = val as RoutingReason;
                setEditRoutingReason(next);
                if (next === 'CLINICAL_URGENCY') {
                  setEditIsUrgent(true);
                  if (!editVehicleType) setEditVehicleType('AMBULANCE');
                }
              }}
              options={routingReasonOptions}
            />
            <label className="flex items-center gap-2.5 min-h-11 mt-auto px-3 rounded-md border border-danger-200 bg-danger-50/50 cursor-pointer text-xs font-medium text-danger-800">
              <input
                type="checkbox"
                checked={editIsUrgent}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setEditIsUrgent(checked);
                  if (checked && !editVehicleType) setEditVehicleType('AMBULANCE');
                }}
                className="h-4 w-4 rounded border-danger-400 text-danger-600 focus:ring-danger-600"
              />
              <span>{t('urgentFlagLabel')}</span>
            </label>
          </div>
          <label className="flex items-center gap-2.5 min-h-11 px-3 rounded-md border border-surface-300 bg-surface-50 cursor-pointer text-xs font-medium text-surface-800">
            <input
              type="checkbox"
              checked={editSelfAssign}
              onChange={(e) => setEditSelfAssign(e.target.checked)}
              className="h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
            />
            <span>{t('selfAssignLabel')}</span>
          </label>
          {editingTransfer &&
            editingTransfer.case.hotelBookings &&
            editingTransfer.case.hotelBookings.length > 0 && (
              <Select
                label={t('hotelBookingLabel')}
                value={editHotelBookingId}
                onChange={setEditHotelBookingId}
                options={[
                  { value: '', label: t('hotelBookingNone') },
                  ...editingTransfer.case.hotelBookings.map((h) => ({
                    value: h.id,
                    label: `${h.hotel?.name || h.bookingNo || h.id} · ${h.status}`,
                  })),
                ]}
              />
            )}
          {editingTransfer && (
            <Select
              label={t('linkedAppointmentLabel')}
              value={editAppointmentId}
              onChange={setEditAppointmentId}
              options={[
                { value: '', label: t('linkedAppointmentNone') },
                ...appointments
                  .filter(
                    (a) =>
                      a.caseId === editingTransfer.caseId &&
                      (a.status !== 'CANCELLED' || a.id === editingTransfer.appointmentId)
                  )
                  .map((a) => ({
                    value: a.id,
                    label: `${localizeEnumLabel(a.appointmentType, tEnums, 'label')} · ${formatLocalizedDate(a.scheduledAt, locale, 'dateTime')}`,
                  })),
              ]}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('flightNumberLabel')}
              value={editFlightNumber}
              onChange={(e) => setEditFlightNumber(e.target.value)}
            />
            <Input
              label={t('terminalInfoLabel')}
              value={editTerminalInfo}
              onChange={(e) => setEditTerminalInfo(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('vehicleLabel')}
              value={editVehicleType}
              onChange={setEditVehicleType}
              options={vehicleOptions}
            />
            <Input
              label={t('passengersLabel')}
              type="number"
              min="1"
              value={editPassengerCount}
              onChange={(e) => setEditPassengerCount(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('driverNameLabel')}
              value={editDriverName}
              onChange={(e) => setEditDriverName(e.target.value)}
            />
            <Input
              label={t('driverPhoneLabel')}
              type="tel"
              value={editDriverPhone}
              onChange={(e) => setEditDriverPhone(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('estimatedCostLabel')}
              type="number"
              min="0"
              step="0.01"
              value={editEstimatedCost}
              onChange={(e) => setEditEstimatedCost(e.target.value)}
            />
            <Input
              label={t('actualCostLabel')}
              type="number"
              min="0"
              step="0.01"
              value={editActualCost}
              onChange={(e) => setEditActualCost(e.target.value)}
            />
          </div>
          <Input
            label={t('specialRequestsLabel')}
            value={editSpecialRequests}
            onChange={(e) => setEditSpecialRequests(e.target.value)}
            placeholder={t('specialRequestsPlaceholder')}
          />
          <div className="space-y-1.5">
            <label htmlFor={editNotesId} className="block text-xs font-semibold text-surface-600">
              {t('notesLabel')}
            </label>
            <textarea
              id={editNotesId}
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-surface-200">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={submitting}
              onClick={() => setEditingTransfer(null)}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" size="sm" isLoading={submitting} disabled={submitting}>
              {t('saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
