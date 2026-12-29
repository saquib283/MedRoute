'use client';

/**
 * Afzal Healthcare — Manager Airport & Hospital Transfers Page
 * Lightweight logistics scheduler backed by /api/v1/manager/transfers.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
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
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Car, Plus } from 'lucide-react';

type TransferType =
  | 'AIRPORT_PICKUP'
  | 'AIRPORT_DROP'
  | 'HOSPITAL_TRANSFER'
  | 'HOTEL_TRANSFER';
type TransferStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

interface TransferRecord {
  id: string;
  caseId: string;
  transferType: TransferType;
  scheduledAt: string;
  pickupLocation: string;
  dropLocation: string;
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
    patient: {
      user: {
        fullName: string;
      };
    };
  };
}

interface CaseSummary {
  id: string;
  status: string;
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

export default function ManagerTransfersPage() {
  const locale = useLocale();
  const t = useTranslations('portals.manager.transfers');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const notesId = useId();
  const editNotesId = useId();

  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TransferStatus>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<TransferRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [caseId, setCaseId] = useState('');
  const [transferType, setTransferType] = useState<TransferType>('AIRPORT_PICKUP');
  const [scheduledAt, setScheduledAt] = useState('');
  const [pickupLocation, setPickupLocation] = useState('');
  const [dropLocation, setDropLocation] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [passengerCount, setPassengerCount] = useState('1');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [notes, setNotes] = useState('');

  // Edit form state
  const [editStatus, setEditStatus] = useState<TransferStatus>('SCHEDULED');
  const [editVehicleType, setEditVehicleType] = useState('');
  const [editPassengerCount, setEditPassengerCount] = useState('1');
  const [editDriverName, setEditDriverName] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editEstimatedCost, setEditEstimatedCost] = useState('');
  const [editActualCost, setEditActualCost] = useState('');
  const [editSpecialRequests, setEditSpecialRequests] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const [transfersRes, casesRes] = await Promise.all([
        fetch('/api/v1/manager/transfers'),
        fetch('/api/v1/manager/cases'),
      ]);
      const transfersData = await transfersRes.json().catch(() => null);
      if (!transfersRes.ok || !transfersData?.success) {
        setLoadError(translateApiError(transfersData, tErrors, t('loadError')));
        return;
      }
      setTransfers(transfersData.data?.transfers || []);

      if (casesRes.ok) {
        const casesData = await casesRes.json().catch(() => null);
        const openCases: CaseSummary[] = (casesData?.cases || []).filter(
          (c: CaseSummary) => c.status !== 'CLOSED'
        );
        setCases(openCases);
        setCaseId((prev) => prev || openCases[0]?.id || '');
      }
    } catch (err) {
      console.error('Failed to load transfers:', err);
      setLoadError(translateApiError(err, tErrors, t('loadError')));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredTransfers = useMemo(() => {
    if (statusFilter === 'ALL') return transfers;
    return transfers.filter((item) => item.status === statusFilter);
  }, [transfers, statusFilter]);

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
        toast.error('Estimated cost must be a valid non-negative number.');
        setSubmitting(false);
        return;
      }
      const parsedPassengers = Math.max(1, parseInt(passengerCount, 10) || 1);
      const res = await fetch('/api/v1/manager/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId,
          transferType,
          scheduledAt,
          pickupLocation: pickupLocation.trim(),
          dropLocation: dropLocation.trim(),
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
      setPickupLocation('');
      setDropLocation('');
      setVehicleType('');
      setDriverName('');
      setDriverPhone('');
      setPassengerCount('1');
      setEstimatedCost('');
      setSpecialRequests('');
      setNotes('');
      setScheduledAt('');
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
        toast.error('Estimated cost must be a valid non-negative number.');
        setSubmitting(false);
        return;
      }
      const parsedActual = editActualCost.trim() ? Number(editActualCost) : null;
      if (parsedActual !== null && (!Number.isFinite(parsedActual) || parsedActual < 0)) {
        toast.error('Actual cost must be a valid non-negative number.');
        setSubmitting(false);
        return;
      }
      const parsedPassengers = Math.max(1, parseInt(editPassengerCount, 10) || 1);
      const res = await fetch(`/api/v1/manager/transfers?id=${encodeURIComponent(editingTransfer.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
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
              {filteredTransfers.map((tr) => (
                <TableRow key={tr.id}>
                  <TableCell dataLabel={t('colPatient')}>
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 truncate">
                        {tr.case.patient.user.fullName}
                      </p>
                      <p className="text-xs font-mono text-surface-500">
                        {tr.caseId.slice(-8)}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell dataLabel={t('colType')}>
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-xs font-medium text-surface-800 block">
                        {localizeEnumLabel(tr.transferType, tEnums, 'label')}
                      </span>
                      <span className="text-xs text-surface-500 block tabular-nums">
                        {[tr.vehicleType, `${tr.passengerCount} pax`].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell dataLabel={t('colRoute')}>
                    <div className="space-y-0.5 min-w-0 text-xs">
                      <p className="text-surface-900 font-medium truncate">{tr.pickupLocation}</p>
                      <p className="text-surface-500 truncate">{tr.dropLocation}</p>
                      {tr.specialRequests && (
                        <p className="text-primary-700 truncate max-w-[220px]" title={tr.specialRequests}>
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
                      <p className="text-surface-800 font-medium">{tr.driverName || '—'}</p>
                      {tr.driverPhone && (
                        <p className="text-surface-500 tabular-nums">{tr.driverPhone}</p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell dataLabel={t('colStatus')}>
                    <Badge variant={getStatusVariant(tr.status)} size="sm" dot>
                      {localizeEnumLabel(tr.status, tEnums, 'status')}
                    </Badge>
                  </TableCell>
                  <TableCell align="end" dataLabel={t('colActions')}>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(tr)}
                    >
                      {t('updateBtn')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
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
            onChange={setCaseId}
            options={cases.map((c) => ({
              value: c.id,
              label: `${c.patient.user.fullName} · ${c.id.slice(-8)}`,
            }))}
          />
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label={t('vehicleLabel')}
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value)}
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
            label="Special Requests"
            value={specialRequests}
            onChange={(e) => setSpecialRequests(e.target.value)}
            placeholder="e.g. Wheelchair ramp, flight number, oxygen"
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
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <Select
            label={t('statusLabel')}
            value={editStatus}
            onChange={(val) => setEditStatus(val as TransferStatus)}
            options={TRANSFER_STATUSES.map((st) => ({
              value: st,
              label: localizeEnumLabel(st, tEnums, 'status'),
            }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('vehicleLabel')}
              value={editVehicleType}
              onChange={(e) => setEditVehicleType(e.target.value)}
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
            label="Special Requests"
            value={editSpecialRequests}
            onChange={(e) => setEditSpecialRequests(e.target.value)}
            placeholder="e.g. Wheelchair ramp, flight number, oxygen"
          />
          <div className="space-y-1.5">
            <label
              htmlFor={editNotesId}
              className="block text-xs font-semibold text-surface-600"
            >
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
