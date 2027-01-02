'use client';

/**
 * Afzal Healthcare — Embedded Case Transfers & Airport Pickups Panel
 * Surfaces linked TransferBooking rows inside Case Command Center Tab 3
 * with a one-click jump to schedule or manage pickups for this exact case.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import { Car, Plus } from 'lucide-react';

interface CaseTransferItem {
  id: string;
  transferType: string;
  status: string;
  scheduledAt: string;
  pickupLocation: string;
  dropLocation: string;
  vehicleType?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  passengerCount?: number;
  appointment?: {
    id: string;
    appointmentType: string;
    scheduledAt: string;
  } | null;
}

export function CaseTransfersPanel({
  caseId,
  role,
}: {
  caseId: string;
  role: 'ADMIN' | 'MANAGER';
}) {
  const locale = useLocale();
  const tEnums = useTranslations('enums');
  const [transfers, setTransfers] = useState<CaseTransferItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/manager/transfers?caseId=${encodeURIComponent(caseId)}`);
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.success && Array.isArray(json.data?.transfers)) {
        setTransfers(json.data.transfers);
      }
    } catch {
      // Non-blocking secondary panel
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTransfers();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTransfers]);

  const transfersBaseHref = role === 'ADMIN' ? '/admin/transfers' : '/manager/transfers';

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="p-5 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-primary-50 border border-primary-200 flex items-center justify-center shrink-0">
            <Car className="w-4 h-4 text-primary-600" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-surface-900">
              Airport Pickups &amp; Ground Transfers
            </h3>
            <p className="text-xs text-surface-500 mt-0.5">
              Synced dispatch records linked directly to this case and its appointments.
            </p>
          </div>
        </div>

        <Link
          href={`${transfersBaseHref}?caseId=${encodeURIComponent(caseId)}&transferType=AIRPORT_PICKUP`}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Schedule Pickup / Transfer</span>
        </Link>
      </div>

      {loading ? (
        <div className="p-5 text-sm text-surface-500">Loading ground transfers…</div>
      ) : transfers.length === 0 ? (
        <div className="p-5 text-sm text-surface-500">
          No transfers scheduled yet for this case. Confirming airport pickup above or clicking Schedule Pickup creates a dispatch record automatically.
        </div>
      ) : (
        <div className="divide-y divide-surface-200">
          {transfers.map((tr) => {
            const badgeVariant =
              tr.status === 'COMPLETED'
                ? 'success'
                : tr.status === 'CANCELLED'
                ? 'danger'
                : tr.status === 'IN_PROGRESS'
                ? 'warning'
                : 'info';
            return (
              <div
                key={tr.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-surface-900">
                      {localizeEnumLabel(tr.transferType, tEnums, 'label')}
                    </span>
                    <Badge variant={badgeVariant} size="sm" dot>
                      {localizeEnumLabel(tr.status, tEnums, 'status')}
                    </Badge>
                    {tr.appointment && (
                      <Badge variant="default" size="sm">
                        {localizeEnumLabel(tr.appointment.appointmentType, tEnums, 'label')}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-surface-600">
                    {tr.pickupLocation} → {tr.dropLocation} ·{' '}
                    <span className="tabular-nums">
                      {formatLocalizedDate(tr.scheduledAt, locale, 'dateTime')}
                    </span>
                  </p>
                  {(tr.driverName || tr.vehicleType) && (
                    <p className="text-xs text-surface-500">
                      {[tr.driverName, tr.driverPhone, tr.vehicleType].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                <Link
                  href={`${transfersBaseHref}?caseId=${encodeURIComponent(caseId)}`}
                  className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-md text-xs font-semibold border border-surface-300 bg-white text-surface-700 hover:bg-surface-50 shrink-0"
                >
                  Manage Dispatch
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
