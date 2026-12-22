'use client';

/**
 * Afzal Healthcare — Manager Patient Billing & Invoicing Workspace
 * Upload medical bills, create itemized line-item breakdowns, track payment statuses, and attach receipts.
 */

import React, { useState, useEffect, useMemo, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  Receipt,
  Plus,
  Search,
  DollarSign,
  Download,
  CheckCircle2,
  Clock,
  AlertCircle,
  Layers,
  CreditCard,
  Percent,
  Ban,
} from 'lucide-react';

interface BillItemData {
  id?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  category: string;
}

interface MedicalBillData {
  id: string;
  caseId?: string;
  hospitalId?: string | null;
  billNumber: string;
  title: string;
  category: string;
  totalAmount: number;
  paidAmount: number;
  currency: string;
  status: 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED' | string;
  dueDate?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  notes?: string | null;
  createdAt: string;
  patient: {
    id: string;
    user: {
      fullName: string;
      email: string;
    };
  };
  hospital?: {
    id?: string;
    name: string;
    city: string;
  } | null;
  items: BillItemData[];
}

const KNOWN_ITEM_CATEGORIES = new Set([
  'SURGERY_OT',
  'BED_RENT',
  'PHARMACY',
  'DIAGNOSTICS',
  'CONSULTATION',
  'ADMIN_SERVICE',
]);

type PendingSettlementConfirm =
  | {
      kind: 'MARK_PAID_IN_FULL';
      bill: MedicalBillData;
      totalAmount: number;
      remaining: number;
      payload: Record<string, unknown>;
    }
  | {
      kind: 'SETTLEMENT_UPDATE';
      bill: MedicalBillData;
      targetStatus: string;
      incrementAmount: number;
      totalAmount: number;
      remaining: number;
      payload: Record<string, unknown>;
    };

function formatExactBillAmount(amount: number, currencyCode: string, intlTag: string = 'en-US'): string {
  const curr = (currencyCode || 'USD').toUpperCase();
  const formatLocale = curr === 'INR' && intlTag === 'en-US' ? 'en-IN' : intlTag;
  return `${curr} ${amount.toLocaleString(formatLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function ManagerBillingPage() {
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('portals.manager.billing');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [bills, setBills] = useState<MedicalBillData[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters & Views
  const [activeStatusFilter, setActiveStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBillForDetails, setSelectedBillForDetails] = useState<MedicalBillData | null>(null);

  // Settlement Drawer State (inside selectedBillForDetails modal)
  const [settlementPaymentAmount, setSettlementPaymentAmount] = useState('');
  const [settlementStatus, setSettlementStatus] = useState('PENDING');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [isUpdatingBill, setIsUpdatingBill] = useState(false);
  const [pendingSettlementConfirm, setPendingSettlementConfirm] =
    useState<PendingSettlementConfirm | null>(null);

  const { convert, format } = useCurrency();
  const settlePayId = useId();
  const settleNotesId = useId();

  const fetchBillingData = async () => {
    try {
      const res = await fetch('/api/v1/manager/billing');
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(translateApiError(data, tErrors, t('toasts.loadFailed')), t('toasts.fetchErrorTitle'));
        return;
      }

      setBills(data.data.bills || []);
    } catch (err) {
      console.error('Failed to load billing workspace', err);
      toast.error(translateApiError(err, tErrors, t('toasts.loadFailed')), t('toasts.fetchErrorTitle'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchBillingData();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const openBillDetails = (bill: MedicalBillData) => {
    setSelectedBillForDetails(bill);
    setSettlementPaymentAmount('');
    setSettlementStatus(bill.status);
    setSettlementNotes(bill.notes || '');
  };

  const executeBillSettlement = async (
    payload: Record<string, unknown>,
    markPaidInFull: boolean
  ) => {
    setIsUpdatingBill(true);
    try {
      const res = await fetch('/api/v1/manager/billing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success && data.data?.bill) {
        const updatedBill = data.data.bill as MedicalBillData;
        setBills((prev) => prev.map((b) => (b.id === updatedBill.id ? updatedBill : b)));
        openBillDetails(updatedBill);
        toast.success(
          markPaidInFull
            ? t('toasts.paidFullSuccess', { billNumber: updatedBill.billNumber })
            : t('toasts.updatedSuccess', {
                billNumber: updatedBill.billNumber,
                status: localizeEnumLabel(updatedBill.status, tEnums, 'status'),
              }),
          t('toasts.billUpdatedTitle')
        );
      } else {
        toast.error(translateApiError(data, tErrors, t('toasts.updateFailed')), t('toasts.updateErrorTitle'));
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('toasts.netError')), t('toasts.connErrorTitle'));
    } finally {
      setIsUpdatingBill(false);
      setPendingSettlementConfirm(null);
    }
  };

  const handleBillSettlement = async (markPaidInFull: boolean) => {
    if (!selectedBillForDetails) return;

    const totalAmount = Number(selectedBillForDetails.totalAmount) || 0;
    const paidAmount = Number(selectedBillForDetails.paidAmount) || 0;
    const remaining = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);

    const payload: Record<string, unknown> = {
      billId: selectedBillForDetails.id,
    };

    if (markPaidInFull) {
      payload.paidAmount = totalAmount;
      payload.status = 'PAID';
      if (settlementNotes.trim() !== (selectedBillForDetails.notes || '').trim()) {
        payload.notes = settlementNotes.trim();
      }
      setPendingSettlementConfirm({
        kind: 'MARK_PAID_IN_FULL',
        bill: selectedBillForDetails,
        totalAmount,
        remaining,
        payload,
      });
      return;
    }

    const parsedIncrement = settlementPaymentAmount.trim()
      ? parseFloat(settlementPaymentAmount)
      : 0;

    if (settlementPaymentAmount.trim()) {
      if (!Number.isFinite(parsedIncrement) || parsedIncrement <= 0) {
        toast.error(t('validation.incrementPositive'), t('validation.title'));
        return;
      }
      if (parsedIncrement > remaining + 0.005) {
        toast.error(
          t('validation.incrementExceeds', {
            amount: formatExactBillAmount(remaining, selectedBillForDetails.currency || 'USD', intlTag),
          }),
          t('validation.title')
        );
        return;
      }
      payload.paymentAmount = parsedIncrement;
    }

    payload.status = settlementStatus;
    payload.notes = settlementNotes.trim();

    const isPaymentRecorded = parsedIncrement > 0;
    const isStatusChanged = settlementStatus !== selectedBillForDetails.status;

    if (
      isPaymentRecorded ||
      isStatusChanged ||
      settlementStatus === 'PAID' ||
      settlementStatus === 'CANCELLED'
    ) {
      setPendingSettlementConfirm({
        kind: 'SETTLEMENT_UPDATE',
        bill: selectedBillForDetails,
        targetStatus: settlementStatus,
        incrementAmount: parsedIncrement,
        totalAmount,
        remaining,
        payload,
      });
      return;
    }

    await executeBillSettlement(payload, false);
  };

  // Metrics (normalized to base INR using live conversion rates so mixed-currency bills aggregate accurately)
  const metrics = useMemo(() => {
    const activeBills = bills.filter((b) => b.status !== 'CANCELLED');
    const totalRevINR = activeBills.reduce(
      (acc, b) => acc + convert(Number(b.totalAmount) || 0, b.currency || 'USD'),
      0
    );
    const paidRevINR = activeBills.reduce(
      (acc, b) => acc + convert(Number(b.paidAmount) || 0, b.currency || 'USD'),
      0
    );
    const pendingCount = bills.filter((b) => b.status === 'PENDING').length;
    const partialCount = bills.filter((b) => b.status === 'PARTIALLY_PAID').length;
    return { totalRevINR, paidRevINR, pendingCount, partialCount };
  }, [bills, convert]);

  // Filtered Bills
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (activeStatusFilter !== 'ALL' && b.status !== activeStatusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const patientName = (b.patient?.user?.fullName || '').toLowerCase();
        return b.billNumber.toLowerCase().includes(q) || b.title.toLowerCase().includes(q) || patientName.includes(q);
      }
      return true;
    });
  }, [bills, activeStatusFilter, searchQuery]);

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'PAID':
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap bg-success-50 text-success-800 border border-success-200 px-2 py-0.5 rounded text-xs font-medium">
            <CheckCircle2 className="w-3 h-3 text-success-600 shrink-0" aria-hidden="true" /> {t('statuses.PAID')}
          </span>
        );
      case 'PARTIALLY_PAID':
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap bg-info-50 text-info-800 border border-info-200 px-2 py-0.5 rounded text-xs font-medium">
            <Percent className="w-3 h-3 text-info-600 shrink-0" aria-hidden="true" /> {t('statuses.PARTIALLY_PAID')}
          </span>
        );
      case 'OVERDUE':
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap bg-danger-50 text-danger-800 border border-danger-200 px-2 py-0.5 rounded text-xs font-medium">
            <AlertCircle className="w-3 h-3 text-danger-600 shrink-0" aria-hidden="true" /> {t('statuses.OVERDUE')}
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap bg-surface-100 text-surface-700 border border-surface-200 px-2 py-0.5 rounded text-xs font-medium">
            <Ban className="w-3 h-3 text-surface-500 shrink-0" aria-hidden="true" /> {t('statuses.CANCELLED')}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap bg-warning-50 text-warning-800 border border-warning-200 px-2 py-0.5 rounded text-xs font-medium">
            <Clock className="w-3 h-3 text-warning-600 shrink-0" aria-hidden="true" /> {t('statuses.PENDING')}
          </span>
        );
    }
  };

  if (isLoading) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="space-y-6">
      {/* ─── Page Title & Action Bar ─────────────────────────────────────── */}
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Link
            href="/manager/billing/create"
            className="inline-flex items-center justify-center gap-2 min-h-11 px-3 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-[13px] font-medium shadow-2xs transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('createBtn')}</span>
          </Link>
        }
      />

      {/* ─── KPI Widgets ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('kpiTotalInvoiced')}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {format(metrics.totalRevINR, 'INR')}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiActiveSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('kpiPaidAmount')}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {format(metrics.paidRevINR, 'INR')}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiPaidSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('kpiPendingInvoices')}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics.pendingCount}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiPendingSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('kpiPartiallyPaid')}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics.partialCount}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiPartialSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Percent className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>
      </div>

      {/* ─── Search & Status Filters ────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('filterGroupAria')}
        >
          {['ALL', 'PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'].map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={activeStatusFilter === st}
              onClick={() => setActiveStatusFilter(st)}
              className={`min-h-11 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border ${
                activeStatusFilter === st
                  ? 'bg-surface-900 text-white border-surface-900'
                  : 'bg-white text-surface-700 hover:bg-surface-50 border-surface-400'
              }`}
            >
              {st === 'ALL' ? t('allBills') : localizeEnumLabel(st, tEnums, 'status')}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            aria-label={t('searchAria')}
            placeholder={t('searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-11 ps-9 pe-4 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 w-full"
          />
        </div>
      </div>

      {/* ─── Medical Bills Table ────────────────────────────────────────── */}
      <Card padding="none" className="overflow-hidden">
        {filteredBills.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-6 h-6" aria-hidden="true" />}
            title={t('emptyTitle')}
            description={
              searchQuery || activeStatusFilter !== 'ALL'
                ? t('emptyFilteredDesc')
                : t('emptyDefaultDesc')
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-3">{t('colInvoice')}</TableHead>
                <TableHead className="px-3">{t('colPatient')}</TableHead>
                <TableHead className="px-3">{t('colBreakdown')}</TableHead>
                <TableHead className="px-3">{t('colTotal')}</TableHead>
                <TableHead className="px-3">{t('colPaid')}</TableHead>
                <TableHead className="px-3">{t('colStatus')}</TableHead>
                <TableHead align="end" className="px-3">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredBills.map((bill) => {
                const billCurrency = bill.currency || 'USD';
                const remainingAmount = Math.max(0, Number(bill.totalAmount) - Number(bill.paidAmount));
                return (
                  <TableRow key={bill.id}>
                    <TableCell dataLabel={t('colInvoice')} className="px-3 py-3 max-w-[190px]">
                      <div className="space-y-0.5 min-w-0">
                        <span className="text-xs font-mono font-medium text-surface-600 block truncate">
                          {bill.billNumber}
                        </span>
                        <p className="text-sm font-semibold text-surface-900 truncate" title={bill.title}>
                          {bill.title}
                        </p>
                        <p className="text-xs text-surface-500 tabular-nums whitespace-nowrap">
                          {t('issuedPrefix', { date: formatLocalizedDate(bill.createdAt, locale, 'short') })}
                        </p>
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colPatient')} className="px-3 py-3 max-w-[170px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-surface-100 text-surface-700 border border-surface-200 font-semibold flex items-center justify-center text-xs shrink-0">
                          {bill.patient?.user?.fullName?.charAt(0) || 'P'}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-surface-900 truncate">
                            {bill.patient?.user?.fullName}
                          </p>
                          <p className="text-xs text-surface-500 truncate">
                            {bill.patient?.user?.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colBreakdown')} className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => openBillDetails(bill)}
                        className="inline-flex items-center gap-1.5 min-h-11 px-2.5 py-1.5 bg-surface-50 hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium border border-surface-400 transition-colors tabular-nums whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                        <span>{t('subItemsCount', { count: bill.items?.length || 0 })}</span>
                      </button>
                    </TableCell>

                    <TableCell dataLabel={t('colTotal')} className="px-3 py-3 whitespace-nowrap">
                      <PriceTag
                        amountInINR={Number(bill.totalAmount)}
                        sourceCurrency={billCurrency}
                        size="sm"
                        showCode
                      />
                    </TableCell>

                    <TableCell numeric dataLabel={t('colPaid')} className="px-3 py-3 whitespace-nowrap">
                      <div className="space-y-0.5 min-w-0">
                        <PriceTag
                          amountInINR={Number(bill.paidAmount)}
                          sourceCurrency={billCurrency}
                          size="sm"
                          className="text-success-700"
                        />
                        <div className="text-xs text-surface-500 flex items-center gap-1">
                          <span>{t('duePrefix')}</span>
                          <PriceTag
                            amountInINR={remainingAmount}
                            sourceCurrency={billCurrency}
                            size="xs"
                          />
                        </div>
                      </div>
                    </TableCell>

                    <TableCell dataLabel={t('colStatus')} className="px-3 py-3">{renderStatusBadge(bill.status)}</TableCell>

                    <TableCell align="end" dataLabel={t('colActions')} className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {bill.fileUrl && (
                          <a
                            href={bill.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('downloadPdfAria', { billNumber: bill.billNumber })}
                            className="inline-flex items-center justify-center min-h-11 min-w-11 text-surface-600 hover:text-surface-900 hover:bg-surface-100 rounded-md transition-colors"
                            title={t('downloadPdfTitle')}
                          >
                            <Download className="w-4 h-4" aria-hidden="true" />
                          </a>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => openBillDetails(bill)}
                        >
                          {t('viewSettleBtn')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* ─── Itemized Breakdown & Settlement Modal ──────────────────────── */}
      <Modal
        open={Boolean(selectedBillForDetails)}
        onClose={() => {
          setPendingSettlementConfirm(null);
          setSelectedBillForDetails(null);
        }}
        preventClose={isUpdatingBill || Boolean(pendingSettlementConfirm)}
        title={selectedBillForDetails ? `${selectedBillForDetails.billNumber} — ${selectedBillForDetails.title}` : t('detailsModal.fallbackTitle')}
        subtitle={
          selectedBillForDetails
            ? `${t('detailsModal.patientSubtitle', {
                name: selectedBillForDetails.patient?.user?.fullName || t('patientFallback'),
              })}${
                selectedBillForDetails.hospital
                  ? ` · ${selectedBillForDetails.hospital.name} (${selectedBillForDetails.hospital.city})`
                  : ''
              }`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedBillForDetails && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {renderStatusBadge(selectedBillForDetails.status)}
              <span className="text-xs text-surface-500 tabular-nums">
                {t('detailsModal.billedInIssued', {
                  currency: selectedBillForDetails.currency || 'USD',
                  date: formatLocalizedDate(selectedBillForDetails.createdAt, locale, 'short'),
                })}
              </span>
            </div>

            {/* Balance Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-surface-50 p-3.5 rounded-md border border-surface-200 text-xs">
              <div>
                <span className="text-surface-500 font-medium block">{t('detailsModal.invoiceTotal')}</span>
                <div className="mt-1">
                  <PriceTag
                    amountInINR={Number(selectedBillForDetails.totalAmount)}
                    sourceCurrency={selectedBillForDetails.currency || 'USD'}
                    size="sm"
                    showCode
                    showOriginalINR={(selectedBillForDetails.currency || 'USD') !== 'INR'}
                  />
                </div>
              </div>
              <div>
                <span className="text-surface-500 font-medium block">{t('detailsModal.paidSoFar')}</span>
                <div className="mt-1">
                  <PriceTag
                    amountInINR={Number(selectedBillForDetails.paidAmount)}
                    sourceCurrency={selectedBillForDetails.currency || 'USD'}
                    size="sm"
                    className="text-success-700"
                  />
                </div>
              </div>
              <div>
                <span className="text-surface-500 font-medium block">{t('detailsModal.remainingDue')}</span>
                <div className="mt-1">
                  <PriceTag
                    amountInINR={Math.max(
                      0,
                      Number(selectedBillForDetails.totalAmount) - Number(selectedBillForDetails.paidAmount)
                    )}
                    sourceCurrency={selectedBillForDetails.currency || 'USD'}
                    size="sm"
                  />
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold text-surface-900">
                {t('detailsModal.breakdownHeading')}
              </h3>

              <Table className="border border-surface-200 rounded-md bg-white">
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-3 py-2.5">{t('detailsModal.colDesc')}</TableHead>
                    <TableHead align="center" className="px-3 py-2.5">{t('detailsModal.colCategory')}</TableHead>
                    <TableHead align="center" className="px-3 py-2.5">{t('detailsModal.colQty')}</TableHead>
                    <TableHead align="end" className="px-3 py-2.5">{t('detailsModal.colUnitPrice')}</TableHead>
                    <TableHead align="end" className="px-3 py-2.5">{t('detailsModal.colAmount')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedBillForDetails.items.map((item, idx) => (
                    <TableRow key={idx}>
                      <TableCell dataLabel={t('detailsModal.colDesc')} className="px-3 py-2.5 font-medium text-surface-900">{item.description}</TableCell>
                      <TableCell align="center" dataLabel={t('detailsModal.colCategory')} className="px-3 py-2.5">
                        <span className="px-2 py-0.5 bg-surface-100 text-surface-700 rounded text-xs font-medium border border-surface-200 whitespace-nowrap">
                          {KNOWN_ITEM_CATEGORIES.has(item.category)
                            ? t(`itemCategories.${item.category}`)
                            : localizeEnumLabel(item.category || 'GENERAL', tEnums, 'label')}
                        </span>
                      </TableCell>
                      <TableCell align="center" numeric dataLabel={t('detailsModal.colQty')} className="px-3 py-2.5 font-medium">{item.quantity}</TableCell>
                      <TableCell align="end" numeric dataLabel={t('detailsModal.colUnitPrice')} className="px-3 py-2.5 text-surface-600">
                        <PriceTag
                          amountInINR={Number(item.unitPrice)}
                          sourceCurrency={selectedBillForDetails.currency || 'USD'}
                          size="xs"
                        />
                      </TableCell>
                      <TableCell align="end" numeric dataLabel={t('detailsModal.colAmount')} className="px-3 py-2.5 font-semibold text-surface-900">
                        <PriceTag
                          amountInINR={Number(item.amount)}
                          sourceCurrency={selectedBillForDetails.currency || 'USD'}
                          size="xs"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow hover={false}>
                    <TableCell colSpan={4} align="end" dataLabel={t('detailsModal.netTotal')} className="px-3 py-2.5 text-surface-600 font-medium text-xs">
                      {t('detailsModal.netTotal')}
                    </TableCell>
                    <TableCell align="end" numeric dataLabel={t('detailsModal.colAmount')} className="px-3 py-2.5 text-sm text-surface-900 font-semibold">
                      <PriceTag
                        amountInINR={Number(selectedBillForDetails.totalAmount)}
                        sourceCurrency={selectedBillForDetails.currency || 'USD'}
                        size="sm"
                        showCode
                      />
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>

            {/* Payment & Status Settlement Panel */}
            <div className="p-4 bg-surface-50 rounded-md border border-surface-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-surface-900">
                    {t('detailsModal.settlementHeading')}
                  </h3>
                  <p className="text-xs text-surface-500 mt-0.5">
                    {t('detailsModal.settlementDesc')}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleBillSettlement(true)}
                  disabled={
                    isUpdatingBill ||
                    selectedBillForDetails.status === 'PAID' ||
                    selectedBillForDetails.status === 'CANCELLED'
                  }
                  className="shrink-0 text-success-700 border-success-200 hover:bg-success-50"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{t('detailsModal.markPaidFullBtn')}</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor={settlePayId} className="text-[13px] font-medium text-surface-700 block">
                    {t('detailsModal.recordPaymentLabel', { currency: selectedBillForDetails.currency })}
                  </label>
                  <input
                    id={settlePayId}
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={settlementPaymentAmount}
                    onChange={(e) => setSettlementPaymentAmount(e.target.value)}
                    disabled={selectedBillForDetails.status === 'CANCELLED' || isUpdatingBill}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                  />
                </div>

                <Select
                  label={t('detailsModal.statusLabel')}
                  value={settlementStatus}
                  onChange={(val) => setSettlementStatus(val)}
                  disabled={isUpdatingBill}
                  options={[
                    { value: 'PENDING', label: localizeEnumLabel('PENDING', tEnums, 'status') },
                    { value: 'PARTIALLY_PAID', label: t('statuses.PARTIALLY_PAID') },
                    { value: 'PAID', label: t('statuses.PAID') },
                    { value: 'OVERDUE', label: t('statuses.OVERDUE') },
                    { value: 'CANCELLED', label: t('statuses.CANCELLED') },
                  ]}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={settleNotesId} className="text-[13px] font-medium text-surface-700 block">
                  {t('detailsModal.notesLabel')}
                </label>
                <textarea
                  id={settleNotesId}
                  rows={2}
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  disabled={isUpdatingBill}
                  placeholder={t('detailsModal.notesPlaceholder')}
                  className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleBillSettlement(false)}
                  disabled={isUpdatingBill}
                >
                  {isUpdatingBill ? t('detailsModal.savingBtn') : t('detailsModal.saveBtn')}
                </Button>
              </div>
            </div>

            <div className="pt-4 border-t border-surface-200 flex items-center justify-between gap-2">
              {selectedBillForDetails.fileUrl ? (
                <a
                  href={selectedBillForDetails.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-11 px-3.5 py-2 bg-white text-surface-700 hover:bg-surface-50 border border-surface-400 rounded-md text-xs font-medium inline-flex items-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>{t('detailsModal.downloadOfficialPdf')}</span>
                </a>
              ) : (
                <div />
              )}

              <Button
                type="button"
                size="sm"
                onClick={() => setSelectedBillForDetails(null)}
                variant="secondary"
              >
                {t('detailsModal.closeBtn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {(() => {
        if (!pendingSettlementConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingSettlementConfirm(null)}
            />
          );
        }

        const { bill, totalAmount, remaining, payload } = pendingSettlementConfirm;
        const billCurrency = bill.currency || 'USD';
        const patientCaseLabel = bill.caseId
          ? t('confirmSettle.patientCaseShort', {
              patient: bill.patient?.user?.fullName || t('patientFallback'),
              caseShort: bill.caseId.slice(-6),
            })
          : bill.patient?.user?.fullName || t('patientFallback');

        if (pendingSettlementConfirm.kind === 'MARK_PAID_IN_FULL') {
          const details: ConfirmDialogDetail[] = [
            { label: t('confirmSettle.detailInvoice'), value: `${bill.billNumber} — ${bill.title}` },
            { label: t('confirmSettle.detailPatientCase'), value: patientCaseLabel },
            {
              label: t('confirmSettle.detailOutstanding'),
              value: formatExactBillAmount(remaining, billCurrency, intlTag),
            },
            {
              label: t('confirmSettle.detailFullTotal'),
              value: formatExactBillAmount(totalAmount, billCurrency, intlTag),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmSettle.paidFullTitle')}
              message={t('confirmSettle.paidFullMsg')}
              details={details}
              confirmLabel={t('confirmSettle.paidFullBtn')}
              variant="warning"
              loading={isUpdatingBill}
              onConfirm={() => void executeBillSettlement(payload, true)}
              onCancel={() => setPendingSettlementConfirm(null)}
            />
          );
        }

        const isCancelling = pendingSettlementConfirm.targetStatus === 'CANCELLED';
        const isMarkingPaid = pendingSettlementConfirm.targetStatus === 'PAID';
        const amountSummary =
          pendingSettlementConfirm.incrementAmount > 0
            ? t('confirmSettle.amountPayment', {
                paid: formatExactBillAmount(pendingSettlementConfirm.incrementAmount, billCurrency, intlTag),
                total: formatExactBillAmount(totalAmount, billCurrency, intlTag),
              })
            : t('confirmSettle.amountBalance', {
                total: formatExactBillAmount(totalAmount, billCurrency, intlTag),
                remaining: formatExactBillAmount(remaining, billCurrency, intlTag),
              });

        const details: ConfirmDialogDetail[] = [
          { label: t('confirmSettle.detailInvoice'), value: `${bill.billNumber} — ${bill.title}` },
          { label: t('confirmSettle.detailPatientCase'), value: patientCaseLabel },
          {
            label: t('confirmSettle.detailTargetStatus'),
            value: localizeEnumLabel(pendingSettlementConfirm.targetStatus, tEnums, 'status'),
          },
          { label: t('confirmSettle.detailAmount'), value: amountSummary },
        ];

        const dialogTitle = isCancelling
          ? t('confirmSettle.cancelTitle')
          : isMarkingPaid
          ? t('confirmSettle.markPaidTitle')
          : t('detailsModal.settlementHeading');
        const dialogMessage = isCancelling
          ? t('confirmSettle.cancelMsg')
          : isMarkingPaid
          ? t('confirmSettle.markPaidMsg')
          : t('detailsModal.settlementDesc');
        const dialogConfirmLabel = isCancelling
          ? t('confirmSettle.cancelBtn')
          : isMarkingPaid
          ? t('confirmSettle.markPaidBtn')
          : t('detailsModal.saveBtn');

        return (
          <ConfirmDialog
            open
            title={dialogTitle}
            message={dialogMessage}
            details={details}
            confirmLabel={dialogConfirmLabel}
            variant={isCancelling ? 'danger' : isMarkingPaid ? 'warning' : 'primary'}
            loading={isUpdatingBill}
            onConfirm={() => void executeBillSettlement(payload, false)}
            onCancel={() => setPendingSettlementConfirm(null)}
          />
        );
      })()}

    </div>
  );
}
