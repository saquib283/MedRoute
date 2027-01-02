'use client';

/**
 * Afzal Healthcare — Manager Patient Billing, Invoices & Payment Claims Workspace
 * Manage itemized medical bills, formal split invoices, and verify patient payment claims.
 */

import React, { Suspense, useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { Modal } from '@/components/ui/Modal';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  FileCheck2,
  Layers,
  Percent,
  Plus,
  Receipt,
  Search,
  Send,
  X,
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

interface ManagerInvoiceData {
  id: string;
  caseId: string;
  invoiceNumber: string;
  invoiceType: string;
  milestoneName?: string | null;
  totalAmount: number | string;
  paidAmount: number | string;
  balanceDue: number | string;
  currency: string;
  status: string;
  dueDate?: string | null;
  issuedAt?: string | null;
  createdAt: string;
  hospital?: { id: string; name: string; city: string } | null;
  hotel?: { id: string; name: string; city: string } | null;
  case?: {
    id: string;
    status: string;
    patient?: { id: string; user?: { fullName?: string; email?: string } };
  };
}

interface PaymentClaimData {
  id: string;
  invoiceId?: string | null;
  medicalBillId?: string | null;
  caseId: string;
  amount: number | string;
  currency: string;
  paymentMethod: string;
  referenceNo?: string | null;
  notes?: string | null;
  status: 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED' | string;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  createdAt: string;
  invoice?: { id: string; invoiceNumber: string; status: string } | null;
  medicalBill?: { id: string; billNumber: string; title: string; status: string } | null;
  patient?: { id: string; user?: { fullName?: string; email?: string } };
}

const KNOWN_ITEM_CATEGORIES = new Set([
  'SURGERY_OT',
  'BED_RENT',
  'ICU_CARE',
  'PHARMACY',
  'DIAGNOSTICS',
  'LABS',
  'IMPLANT',
  'ANESTHESIA',
  'CONSULTATION',
  'REHAB',
  'ACCOMMODATION',
  'ADMIN_SERVICE',
  'GENERAL',
]);

const ALLOWED_BILL_NEXT_STATUS: Record<string, Set<string>> = {
  PENDING: new Set(['PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
  OVERDUE: new Set(['OVERDUE', 'PARTIALLY_PAID', 'PAID', 'PENDING', 'CANCELLED']),
  PARTIALLY_PAID: new Set(['PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
  PAID: new Set(['PAID']),
  CANCELLED: new Set(['CANCELLED']),
};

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

type PendingInvoiceStatusConfirm = {
  invoice: ManagerInvoiceData;
  targetStatus: 'SENT' | 'CANCELLED';
};

type PendingClaimReview = {
  claim: PaymentClaimData;
  action: 'APPROVE' | 'REJECT';
};

function generateClientIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatExactAmount(amount: number, currencyCode: string, intlTag: string = 'en-US'): string {
  const curr = (currencyCode || 'USD').toUpperCase();
  const formatLocale = curr === 'INR' && intlTag === 'en-US' ? 'en-IN' : intlTag;
  return `${curr} ${amount.toLocaleString(formatLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function ManagerBillingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const caseIdFilter = searchParams.get('caseId')?.trim() || '';

  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('portals.manager.billing');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const { convert, formatExact, currentCurrency } = useCurrency();

  const [activeTab, setActiveTab] = useState<'bills' | 'invoices' | 'claims'>('bills');

  // Bills state
  const [bills, setBills] = useState<MedicalBillData[]>([]);
  const [isLoadingBills, setIsLoadingBills] = useState(true);
  const [billsError, setBillsError] = useState<string | null>(null);
  const [activeStatusFilter, setActiveStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBillForDetails, setSelectedBillForDetails] = useState<MedicalBillData | null>(null);

  // Bill Settlement modal state
  const [settlementPaymentAmount, setSettlementPaymentAmount] = useState('');
  const [settlementStatus, setSettlementStatus] = useState('PENDING');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [isUpdatingBill, setIsUpdatingBill] = useState(false);
  const [pendingSettlementConfirm, setPendingSettlementConfirm] =
    useState<PendingSettlementConfirm | null>(null);

  // Invoices state
  const [invoices, setInvoices] = useState<ManagerInvoiceData[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(true);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<ManagerInvoiceData | null>(null);
  const [invPayAmount, setInvPayAmount] = useState('');
  const [invPayMethod, setInvPayMethod] = useState('BANK_TRANSFER');
  const [invPayRef, setInvPayRef] = useState('');
  const [invPayDate, setInvPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invPayNotes, setInvPayNotes] = useState('');
  const [invPayIdempotencyKey, setInvPayIdempotencyKey] = useState('');
  const [isSubmittingInvPay, setIsSubmittingInvPay] = useState(false);
  const [confirmInvPayOpen, setConfirmInvPayOpen] = useState(false);
  const [pendingInvoiceStatus, setPendingInvoiceStatus] =
    useState<PendingInvoiceStatusConfirm | null>(null);
  const [isUpdatingInvStatus, setIsUpdatingInvStatus] = useState(false);

  // Payment Claims state
  const [claims, setClaims] = useState<PaymentClaimData[]>([]);
  const [pendingClaimsCount, setPendingClaimsCount] = useState(0);
  const [isLoadingClaims, setIsLoadingClaims] = useState(true);
  const [claimsError, setClaimsError] = useState<string | null>(null);
  const [pendingClaimReview, setPendingClaimReview] = useState<PendingClaimReview | null>(null);
  const [claimReviewNotes, setClaimReviewNotes] = useState('');
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);

  const settlePayId = useId();
  const settleNotesId = useId();
  const invAmountId = useId();
  const invRefId = useId();
  const invDateId = useId();
  const invNotesId = useId();
  const claimNotesId = useId();

  const querySuffix = caseIdFilter ? `?caseId=${encodeURIComponent(caseIdFilter)}` : '';

  const fetchBills = useCallback(async () => {
    setIsLoadingBills(true);
    setBillsError(null);
    try {
      const res = await fetch(`/api/v1/manager/billing${querySuffix}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        const msg = translateApiError(data, tErrors, t('toasts.loadFailed'));
        setBillsError(msg);
        return;
      }
      setBills(data.data?.bills || []);
    } catch (err) {
      setBillsError(translateApiError(err, tErrors, t('toasts.loadFailed')));
    } finally {
      setIsLoadingBills(false);
    }
  }, [querySuffix, t, tErrors]);

  const fetchInvoices = useCallback(async () => {
    setIsLoadingInvoices(true);
    setInvoicesError(null);
    try {
      const res = await fetch(`/api/v1/manager/invoices${querySuffix}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setInvoicesError(translateApiError(data, tErrors, t('invoicesTab.loadFailed')));
        return;
      }
      setInvoices(data.data?.invoices || []);
    } catch (err) {
      setInvoicesError(translateApiError(err, tErrors, t('invoicesTab.loadFailed')));
    } finally {
      setIsLoadingInvoices(false);
    }
  }, [querySuffix, t, tErrors]);

  const fetchClaims = useCallback(async () => {
    setIsLoadingClaims(true);
    setClaimsError(null);
    try {
      const res = await fetch(`/api/v1/finance/claims${querySuffix}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setClaimsError(translateApiError(data, tErrors, t('claimsTab.loadFailed')));
        return;
      }
      setClaims(data.data?.claims || []);
      setPendingClaimsCount(Number(data.data?.summary?.pendingCount ?? 0));
    } catch (err) {
      setClaimsError(translateApiError(err, tErrors, t('claimsTab.loadFailed')));
    } finally {
      setIsLoadingClaims(false);
    }
  }, [querySuffix, t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchBills();
      void fetchInvoices();
      void fetchClaims();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchBills, fetchInvoices, fetchClaims]);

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
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.data?.bill) {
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
            amount: formatExactAmount(remaining, selectedBillForDetails.currency || 'USD', intlTag),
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

  // Invoice payment handlers
  const openInvoicePaymentModal = (inv: ManagerInvoiceData) => {
    const due = Math.max(0, Number(inv.balanceDue) || 0);
    setPayingInvoice(inv);
    setInvPayAmount(due > 0 ? due.toFixed(2) : '');
    setInvPayMethod('BANK_TRANSFER');
    setInvPayRef('');
    setInvPayDate(new Date().toISOString().slice(0, 10));
    setInvPayNotes('');
    setInvPayIdempotencyKey(generateClientIdempotencyKey(`inv-pay-${inv.id}`));
  };

  const handleInvoicePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    const amountNum = Number(invPayAmount);
    const balanceDue = Math.max(0, Number(payingInvoice.balanceDue) || 0);
    if (!Number.isFinite(amountNum) || amountNum < 0.01) {
      toast.error(t('validation.incrementPositive'), t('validation.title'));
      return;
    }
    if (amountNum > balanceDue + 0.005) {
      toast.error(
        t('validation.incrementExceeds', {
          amount: formatExactAmount(balanceDue, payingInvoice.currency || 'INR', intlTag),
        }),
        t('validation.title')
      );
      return;
    }
    if (!invPayDate.trim()) {
      toast.error(t('validation.paidAtRequired'), t('validation.title'));
      return;
    }
    setConfirmInvPayOpen(true);
  };

  const executeInvoicePayment = async () => {
    if (!payingInvoice) return;
    setIsSubmittingInvPay(true);
    try {
      const res = await fetch(`/api/v1/manager/invoices/${encodeURIComponent(payingInvoice.id)}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': invPayIdempotencyKey || generateClientIdempotencyKey(`inv-pay-${payingInvoice.id}`),
        },
        body: JSON.stringify({
          amount: Number(invPayAmount),
          paymentMethod: invPayMethod,
          referenceNo: invPayRef.trim() || undefined,
          paidAt: invPayDate,
          notes: invPayNotes.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(t('invoicesTab.paymentSuccess', { invoiceNo: payingInvoice.invoiceNumber }));
        setPayingInvoice(null);
        await fetchInvoices();
      } else {
        toast.error(translateApiError(data, tErrors, t('toasts.updateFailed')));
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('toasts.netError')));
    } finally {
      setIsSubmittingInvPay(false);
      setConfirmInvPayOpen(false);
    }
  };

  const executeInvoiceStatusUpdate = async () => {
    if (!pendingInvoiceStatus) return;
    setIsUpdatingInvStatus(true);
    try {
      const res = await fetch(
        `/api/v1/manager/invoices/${encodeURIComponent(pendingInvoiceStatus.invoice.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: pendingInvoiceStatus.targetStatus }),
        }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(
          t('invoicesTab.statusUpdated', {
            invoiceNo: pendingInvoiceStatus.invoice.invoiceNumber,
            status: localizeEnumLabel(pendingInvoiceStatus.targetStatus, tEnums, 'status'),
          })
        );
        await fetchInvoices();
      } else {
        toast.error(translateApiError(data, tErrors, t('toasts.updateFailed')));
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('toasts.netError')));
    } finally {
      setIsUpdatingInvStatus(false);
      setPendingInvoiceStatus(null);
    }
  };

  const executeClaimReview = async () => {
    if (!pendingClaimReview) return;
    if (pendingClaimReview.action === 'REJECT' && !claimReviewNotes.trim()) {
      toast.error(t('validation.rejectReasonRequired'), t('validation.title'));
      return;
    }
    setIsSubmittingClaim(true);
    try {
      const res = await fetch('/api/v1/finance/claims', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: pendingClaimReview.claim.id,
          action: pendingClaimReview.action,
          reviewNotes: claimReviewNotes.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(
          pendingClaimReview.action === 'APPROVE'
            ? t('claimsTab.approveSuccess')
            : t('claimsTab.rejectSuccess')
        );
        setPendingClaimReview(null);
        setClaimReviewNotes('');
        await Promise.all([fetchClaims(), fetchBills(), fetchInvoices()]);
      } else {
        toast.error(translateApiError(data, tErrors, t('claimsTab.actionFailed')));
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('claimsTab.actionFailed')));
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  // Avoid double FX roundtrip / markup inflation when source currency matches viewer currency
  const metrics = useMemo(() => {
    const activeBills = bills.filter((b) => b.status !== 'CANCELLED');
    const round2 = (n: number) => Math.round((n + 1e-9) * 100) / 100;
    const totalRev = round2(
      activeBills.reduce(
        (acc, b) =>
          acc +
          convert(
            Number(b.totalAmount) || 0,
            currentCurrency,
            (b.currency || 'USD').toUpperCase()
          ),
        0
      )
    );
    const paidRev = round2(
      activeBills.reduce(
        (acc, b) =>
          acc +
          convert(
            Number(b.paidAmount) || 0,
            currentCurrency,
            (b.currency || 'USD').toUpperCase()
          ),
        0
      )
    );
    const pendingCount = bills.filter((b) => b.status === 'PENDING').length;
    const partialCount = bills.filter((b) => b.status === 'PARTIALLY_PAID').length;
    return { totalRev, paidRev, pendingCount, partialCount };
  }, [bills, convert, currentCurrency]);

  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (activeStatusFilter !== 'ALL' && b.status !== activeStatusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const patientName = (b.patient?.user?.fullName || '').toLowerCase();
        const patientEmail = (b.patient?.user?.email || '').toLowerCase();
        const hospitalName = (b.hospital?.name || '').toLowerCase();
        return (
          b.billNumber.toLowerCase().includes(q) ||
          b.title.toLowerCase().includes(q) ||
          patientName.includes(q) ||
          patientEmail.includes(q) ||
          hospitalName.includes(q)
        );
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

  const allowedSettlementOptions = useMemo(() => {
    const current = selectedBillForDetails?.status || 'PENDING';
    const allowed = ALLOWED_BILL_NEXT_STATUS[current] ?? ALLOWED_BILL_NEXT_STATUS.PENDING;
    const allOptions = [
      { value: 'PENDING', label: localizeEnumLabel('PENDING', tEnums, 'status') },
      { value: 'PARTIALLY_PAID', label: t('statuses.PARTIALLY_PAID') },
      { value: 'PAID', label: t('statuses.PAID') },
      { value: 'OVERDUE', label: t('statuses.OVERDUE') },
      { value: 'CANCELLED', label: t('statuses.CANCELLED') },
    ];
    return allOptions.map((opt) => ({
      ...opt,
      disabled: !allowed.has(opt.value),
    }));
  }, [selectedBillForDetails?.status, t, tEnums]);

  const createBillHref = caseIdFilter
    ? `/manager/billing/create?caseId=${encodeURIComponent(caseIdFilter)}`
    : '/manager/billing/create';

  if (isLoadingBills && bills.length === 0 && !billsError) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Link
            href={createBillHref}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-3 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-[13px] font-medium shadow-2xs transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('createBtn')}</span>
          </Link>
        }
      />

      {caseIdFilter && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-primary-50 border border-primary-200 text-xs font-medium text-primary-900">
            <span>{t('activeCaseFilter', { caseShort: caseIdFilter.slice(-6) })}</span>
            <button
              type="button"
              onClick={() => router.push('/manager/billing')}
              className="inline-flex items-center gap-1 min-h-11 px-3 rounded-md bg-white border border-primary-200 text-primary-800 hover:bg-primary-100 transition-colors"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>{t('showAllCasesBtn')}</span>
            </button>
          </span>
        </div>
      )}

      {/* KPI Widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiTotalInvoiced')}</p>
            <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1.5">
              {formatExact(metrics.totalRev, currentCurrency)}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiActiveSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiPaidAmount')}</p>
            <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1.5">
              {formatExact(metrics.paidRev, currentCurrency)}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiPaidSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiPendingInvoices')}</p>
            <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1.5">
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
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiPartiallyPaid')}</p>
            <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1.5">
              {metrics.partialCount}
            </p>
            <p className="text-xs text-surface-500 mt-1">{t('kpiPartialSub')}</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Percent className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs
        tabs={[
          { id: 'bills', label: t('tabBills'), icon: <Receipt className="w-4 h-4" aria-hidden="true" /> },
          { id: 'invoices', label: t('tabInvoices'), icon: <Layers className="w-4 h-4" aria-hidden="true" /> },
          {
            id: 'claims',
            label: t('tabClaims'),
            icon: <FileCheck2 className="w-4 h-4" aria-hidden="true" />,
            badge: pendingClaimsCount > 0 ? pendingClaimsCount : undefined,
          },
        ]}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as 'bills' | 'invoices' | 'claims')}
      />

      {/* Tab 1: Medical Bills */}
      {activeTab === 'bills' && (
        <TabPanel>
          <div className="space-y-4">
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

              <div className="relative w-full lg:w-72 shrink-0">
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

            <Card padding="none" className="overflow-hidden">
              {billsError ? (
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-surface-900">{t('toasts.fetchErrorTitle')}</p>
                      <p className="text-sm text-surface-600">{billsError}</p>
                    </div>
                  </div>
                  <Button type="button" size="sm" variant="secondary" onClick={() => void fetchBills()}>
                    {t('retryBtn')}
                  </Button>
                </div>
              ) : isLoadingBills ? (
                <div className="p-6">
                  <PageLoader label={t('loading')} />
                </div>
              ) : filteredBills.length === 0 ? (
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
                          <TableCell dataLabel={t('colInvoice')} className="px-3 py-3 max-w-[210px]">
                            <div className="space-y-0.5 min-w-0">
                              <span className="text-xs font-mono font-medium text-surface-600 block truncate">
                                {bill.billNumber}
                              </span>
                              <p className="text-sm font-semibold text-surface-900 truncate" title={bill.title}>
                                {bill.title}
                              </p>
                              <p className="text-xs text-surface-500 tabular-nums whitespace-nowrap">
                                {t('issuedPrefix', { date: formatLocalizedDate(bill.createdAt, locale, 'short') })}
                                {bill.dueDate ? ` · ${t('duePrefix')} ${formatLocalizedDate(bill.dueDate, locale, 'short')}` : ''}
                              </p>
                            </div>
                          </TableCell>

                          <TableCell dataLabel={t('colPatient')} className="px-3 py-3 max-w-[180px]">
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
                            <RowActionsMenu
                              ariaLabel={`${t('colActions')} — ${bill.billNumber}`}
                              items={[
                                {
                                  key: 'view-settle',
                                  label: t('viewSettleBtn'),
                                  icon: <CreditCard className="w-4 h-4 text-primary-600" />,
                                  variant: 'primary',
                                  onClick: () => openBillDetails(bill),
                                },
                                {
                                  key: 'download',
                                  label: t('downloadPdfTitle'),
                                  href: bill.fileUrl || undefined,
                                  external: true,
                                  icon: <Download className="w-4 h-4 text-surface-500" />,
                                  hidden: !bill.fileUrl,
                                },
                              ]}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </TabPanel>
      )}

      {/* Tab 2: Formal Invoices */}
      {activeTab === 'invoices' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('invoicesTab.heading')}</h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('invoicesTab.subtitle')}</p>
            </div>

            {invoicesError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{invoicesError}</p>
                </div>
                <Button type="button" size="sm" variant="secondary" onClick={() => void fetchInvoices()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : isLoadingInvoices ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : invoices.length === 0 ? (
              <EmptyState
                icon={<Layers className="w-6 h-6" aria-hidden="true" />}
                title={t('invoicesTab.emptyTitle')}
                description={t('invoicesTab.emptyDesc')}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('invoicesTab.colInvoiceNo')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colCasePatient')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colType')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colTotal')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colPaidDue')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colStatus')}</TableHead>
                    <TableHead className="px-4">{t('invoicesTab.colDueDate')}</TableHead>
                    <TableHead align="end" className="px-4">{t('invoicesTab.colActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => {
                    const curr = inv.currency || 'INR';
                    const canMarkSent = inv.status === 'DRAFT';
                    const canRecordPay = ['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) && Number(inv.balanceDue) > 0;
                    const canCancel = ['DRAFT', 'SENT', 'OVERDUE'].includes(inv.status) && Number(inv.paidAmount) <= 0;
                    return (
                      <TableRow key={inv.id}>
                        <TableCell dataLabel={t('invoicesTab.colInvoiceNo')} className="px-4 py-3 font-mono text-xs font-semibold text-primary-700">
                          {inv.invoiceNumber}
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colCasePatient')} className="px-4 py-3">
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium text-surface-900">
                              {inv.case?.patient?.user?.fullName || t('patientFallback')}
                            </p>
                            <p className="text-xs text-surface-500 font-mono">
                              #{inv.caseId.slice(-6)}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colType')} className="px-4 py-3 text-xs text-surface-700">
                          {inv.milestoneName || localizeEnumLabel(inv.invoiceType, tEnums, 'label')}
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colTotal')} numeric className="px-4 py-3 whitespace-nowrap">
                          <PriceTag amountInINR={Number(inv.totalAmount)} sourceCurrency={curr} size="sm" showCode />
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colPaidDue')} numeric className="px-4 py-3 whitespace-nowrap">
                          <div className="space-y-0.5">
                            <PriceTag amountInINR={Number(inv.paidAmount)} sourceCurrency={curr} size="xs" className="text-success-700" />
                            <div className="text-xs text-surface-500 flex items-center gap-1">
                              <span>{t('duePrefix')}</span>
                              <PriceTag amountInINR={Number(inv.balanceDue)} sourceCurrency={curr} size="xs" />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colStatus')} className="px-4 py-3">
                          <StatusBadge status={inv.status} />
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colDueDate')} className="px-4 py-3 text-xs text-surface-600 tabular-nums whitespace-nowrap">
                          {inv.dueDate ? formatLocalizedDate(inv.dueDate, locale, 'short') : '—'}
                        </TableCell>
                        <TableCell dataLabel={t('invoicesTab.colActions')} align="end" className="px-4 py-3">
                          {(() => {
                            const items: RowActionItem[] = [];
                            if (canRecordPay) {
                              items.push({
                                key: 'record-payment',
                                label: t('invoicesTab.recordPaymentBtn'),
                                icon: <DollarSign className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                onClick: () => openInvoicePaymentModal(inv),
                              });
                            }
                            if (canMarkSent) {
                              items.push({
                                key: 'mark-sent',
                                label: t('invoicesTab.markSentBtn'),
                                icon: <Send className="w-4 h-4 text-surface-600" />,
                                onClick: () => setPendingInvoiceStatus({ invoice: inv, targetStatus: 'SENT' }),
                              });
                            }
                            if (canCancel) {
                              items.push({
                                key: 'cancel-invoice',
                                label: t('invoicesTab.cancelInvoiceBtn'),
                                icon: <Ban className="w-4 h-4 text-danger-600" />,
                                variant: 'danger',
                                dividerBefore: items.length > 0,
                                onClick: () => setPendingInvoiceStatus({ invoice: inv, targetStatus: 'CANCELLED' }),
                              });
                            }
                            return (
                              <RowActionsMenu
                                items={items}
                                ariaLabel={`${t('invoicesTab.colActions')} — ${inv.invoiceNumber}`}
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
        </TabPanel>
      )}

      {/* Tab 3: Payment Claims */}
      {activeTab === 'claims' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('claimsTab.heading')}</h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('claimsTab.subtitle')}</p>
            </div>

            {claimsError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{claimsError}</p>
                </div>
                <Button type="button" size="sm" variant="secondary" onClick={() => void fetchClaims()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : isLoadingClaims ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : claims.length === 0 ? (
              <EmptyState
                icon={<FileCheck2 className="w-6 h-6" aria-hidden="true" />}
                title={t('claimsTab.emptyTitle')}
                description={t('claimsTab.emptyDesc')}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('claimsTab.colRef')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colPatient')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colTarget')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colAmount')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colMethod')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colStatus')}</TableHead>
                    <TableHead className="px-4">{t('claimsTab.colSubmitted')}</TableHead>
                    <TableHead align="end" className="px-4">{t('claimsTab.colActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {claims.map((claim) => (
                    <TableRow key={claim.id}>
                      <TableCell dataLabel={t('claimsTab.colRef')} className="px-4 py-3 font-mono text-xs text-surface-900">
                        {claim.referenceNo || '—'}
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colPatient')} className="px-4 py-3">
                        <p className="text-sm font-medium text-surface-900">
                          {claim.patient?.user?.fullName || t('patientFallback')}
                        </p>
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colTarget')} className="px-4 py-3 text-xs font-mono text-primary-700">
                        {claim.invoice?.invoiceNumber || claim.medicalBill?.billNumber || `#${claim.caseId.slice(-6)}`}
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colAmount')} numeric className="px-4 py-3 whitespace-nowrap">
                        <PriceTag amountInINR={Number(claim.amount)} sourceCurrency={claim.currency || 'USD'} size="sm" showCode />
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colMethod')} className="px-4 py-3 text-xs text-surface-700">
                        {localizeEnumLabel(claim.paymentMethod, tEnums, 'label')}
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colStatus')} className="px-4 py-3">
                        <StatusBadge status={claim.status} />
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colSubmitted')} className="px-4 py-3 text-xs text-surface-600 tabular-nums whitespace-nowrap">
                        {formatLocalizedDate(claim.createdAt, locale, 'short')}
                      </TableCell>
                      <TableCell dataLabel={t('claimsTab.colActions')} align="end" className="px-4 py-3">
                        {claim.status === 'PENDING_VERIFICATION' ? (
                          <RowActionsMenu
                            ariaLabel={`${t('claimsTab.colActions')} — ${claim.referenceNo || claim.id}`}
                            items={[
                              {
                                key: 'approve',
                                label: t('claimsTab.approveBtn'),
                                icon: <CheckCircle2 className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                onClick: () => {
                                  setClaimReviewNotes('');
                                  setPendingClaimReview({ claim, action: 'APPROVE' });
                                },
                              },
                              {
                                key: 'reject',
                                label: t('claimsTab.rejectBtn'),
                                icon: <X className="w-4 h-4 text-danger-600" />,
                                variant: 'danger',
                                dividerBefore: true,
                                onClick: () => {
                                  setClaimReviewNotes('');
                                  setPendingClaimReview({ claim, action: 'REJECT' });
                                },
                              },
                            ]}
                          />
                        ) : (
                          <span className="text-xs text-surface-500">
                            {claim.reviewNotes || '—'}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Bill Details & Settlement Modal */}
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
                {selectedBillForDetails.dueDate
                  ? ` · ${t('detailsModal.dueDateLabel', {
                      date: formatLocalizedDate(selectedBillForDetails.dueDate, locale, 'short'),
                    })}`
                  : ''}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden text-xs">
              <div className="bg-white px-3.5 py-3">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('detailsModal.invoiceTotal')}</span>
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
              <div className="bg-white px-3.5 py-3">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('detailsModal.paidSoFar')}</span>
                <div className="mt-1">
                  <PriceTag
                    amountInINR={Number(selectedBillForDetails.paidAmount)}
                    sourceCurrency={selectedBillForDetails.currency || 'USD'}
                    size="sm"
                    className="text-success-700"
                  />
                </div>
              </div>
              <div className="bg-white px-3.5 py-3">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('detailsModal.remainingDue')}</span>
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

            <div className="space-y-2.5">
              <h3 className="text-[15px] font-semibold text-surface-900">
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
                    <TableRow key={item.id ?? `${item.description}-${idx}`}>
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

            <div className="pt-5 border-t border-surface-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-surface-900">
                    {t('detailsModal.settlementHeading')}
                  </h3>
                  <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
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
                  <label htmlFor={settlePayId} className="text-xs font-semibold text-surface-600 block">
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
                    disabled={
                      selectedBillForDetails.status === 'CANCELLED' ||
                      selectedBillForDetails.status === 'PAID' ||
                      isUpdatingBill
                    }
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 disabled:bg-surface-100"
                  />
                </div>

                <Select
                  label={t('detailsModal.statusLabel')}
                  value={settlementStatus}
                  onChange={(val) => setSettlementStatus(val)}
                  disabled={isUpdatingBill || selectedBillForDetails.status === 'PAID' || selectedBillForDetails.status === 'CANCELLED'}
                  options={allowedSettlementOptions}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={settleNotesId} className="text-xs font-semibold text-surface-600 block">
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

      {/* Record Invoice Payment Modal */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => {
          setConfirmInvPayOpen(false);
          setPayingInvoice(null);
        }}
        preventClose={isSubmittingInvPay || confirmInvPayOpen}
        title={t('invoicesTab.payModalTitle')}
        subtitle={
          payingInvoice
            ? t('invoicesTab.payModalSubtitle', {
                invoiceNo: payingInvoice.invoiceNumber,
                due: formatExactAmount(Number(payingInvoice.balanceDue), payingInvoice.currency || 'INR', intlTag),
              })
            : undefined
        }
        maxWidth="md"
      >
        {payingInvoice && (
          <form onSubmit={handleInvoicePaymentSubmit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor={invAmountId} className="block text-xs font-semibold text-surface-600">
                {t('invoicesTab.amountLabel', { currency: payingInvoice.currency || 'INR' })}
              </label>
              <input
                id={invAmountId}
                type="number"
                step="0.01"
                min="0.01"
                required
                value={invPayAmount}
                onChange={(e) => setInvPayAmount(e.target.value)}
                className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums focus:outline-none focus:border-primary-600"
              />
            </div>

            <Select
              label={t('invoicesTab.methodLabel')}
              value={invPayMethod}
              onChange={(val) => setInvPayMethod(val)}
              options={[
                { value: 'BANK_TRANSFER', label: t('invoicesTab.methods.BANK_TRANSFER') },
                { value: 'INTERNATIONAL_WIRE', label: t('invoicesTab.methods.INTERNATIONAL_WIRE') },
                { value: 'CARD', label: t('invoicesTab.methods.CARD') },
                { value: 'UPI', label: t('invoicesTab.methods.UPI') },
                { value: 'CASH', label: t('invoicesTab.methods.CASH') },
              ]}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor={invRefId} className="block text-xs font-semibold text-surface-600">
                  {t('invoicesTab.refLabel')}
                </label>
                <input
                  id={invRefId}
                  type="text"
                  value={invPayRef}
                  onChange={(e) => setInvPayRef(e.target.value)}
                  placeholder={t('invoicesTab.refPlaceholder')}
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-mono focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={invDateId} className="block text-xs font-semibold text-surface-600">
                  {t('invoicesTab.paidAtLabel')}
                </label>
                <input
                  id={invDateId}
                  type="date"
                  required
                  value={invPayDate}
                  onChange={(e) => setInvPayDate(e.target.value)}
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor={invNotesId} className="block text-xs font-semibold text-surface-600">
                {t('invoicesTab.notesLabel')}
              </label>
              <textarea
                id={invNotesId}
                rows={2}
                value={invPayNotes}
                onChange={(e) => setInvPayNotes(e.target.value)}
                className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setPayingInvoice(null)}>
                {t('createModal.cancelBtn')}
              </Button>
              <Button type="submit" isLoading={isSubmittingInvPay}>
                {t('invoicesTab.submitPayBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Claim Review Modal (Approve / Reject) */}
      <Modal
        open={Boolean(pendingClaimReview)}
        onClose={() => {
          setPendingClaimReview(null);
          setClaimReviewNotes('');
        }}
        preventClose={isSubmittingClaim}
        title={
          pendingClaimReview?.action === 'REJECT'
            ? t('claimsTab.rejectTitle')
            : t('claimsTab.approveTitle')
        }
        subtitle={
          pendingClaimReview
            ? t(
                pendingClaimReview.action === 'REJECT'
                  ? 'claimsTab.rejectMsg'
                  : 'claimsTab.approveMsg',
                {
                  amount: formatExactAmount(
                    Number(pendingClaimReview.claim.amount),
                    pendingClaimReview.claim.currency || 'USD',
                    intlTag
                  ),
                  ref: pendingClaimReview.claim.referenceNo || '—',
                }
              )
            : undefined
        }
        maxWidth="md"
      >
        {pendingClaimReview && (
          <div className="space-y-4">
            <div className="space-y-1">
              <label htmlFor={claimNotesId} className="block text-xs font-semibold text-surface-600">
                {t('claimsTab.reviewNotesLabel')}
                {pendingClaimReview.action === 'REJECT' && <span className="text-danger-600"> *</span>}
              </label>
              <textarea
                id={claimNotesId}
                rows={3}
                value={claimReviewNotes}
                onChange={(e) => setClaimReviewNotes(e.target.value)}
                placeholder={t('claimsTab.reviewNotesPlaceholder')}
                className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setPendingClaimReview(null);
                  setClaimReviewNotes('');
                }}
              >
                {t('createModal.cancelBtn')}
              </Button>
              <Button
                type="button"
                variant={pendingClaimReview.action === 'REJECT' ? 'danger' : 'primary'}
                isLoading={isSubmittingClaim}
                onClick={() => void executeClaimReview()}
              >
                {pendingClaimReview.action === 'REJECT'
                  ? t('claimsTab.rejectBtn')
                  : t('claimsTab.approveBtn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bill Settlement ConfirmDialog */}
      {(() => {
        if (!pendingSettlementConfirm) return null;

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
              value: formatExactAmount(remaining, billCurrency, intlTag),
            },
            {
              label: t('confirmSettle.detailFullTotal'),
              value: formatExactAmount(totalAmount, billCurrency, intlTag),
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
                paid: formatExactAmount(pendingSettlementConfirm.incrementAmount, billCurrency, intlTag),
                total: formatExactAmount(totalAmount, billCurrency, intlTag),
              })
            : t('confirmSettle.amountBalance', {
                total: formatExactAmount(totalAmount, billCurrency, intlTag),
                remaining: formatExactAmount(remaining, billCurrency, intlTag),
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

        return (
          <ConfirmDialog
            open
            title={
              isCancelling
                ? t('confirmSettle.cancelTitle')
                : isMarkingPaid
                ? t('confirmSettle.markPaidTitle')
                : t('detailsModal.settlementHeading')
            }
            message={
              isCancelling
                ? t('confirmSettle.cancelMsg')
                : isMarkingPaid
                ? t('confirmSettle.markPaidMsg')
                : t('detailsModal.settlementDesc')
            }
            details={details}
            confirmLabel={
              isCancelling
                ? t('confirmSettle.cancelBtn')
                : isMarkingPaid
                ? t('confirmSettle.markPaidBtn')
                : t('detailsModal.saveBtn')
            }
            variant={isCancelling ? 'danger' : isMarkingPaid ? 'warning' : 'primary'}
            loading={isUpdatingBill}
            onConfirm={() => void executeBillSettlement(payload, false)}
            onCancel={() => setPendingSettlementConfirm(null)}
          />
        );
      })()}

      {/* Invoice Payment ConfirmDialog */}
      <ConfirmDialog
        open={confirmInvPayOpen && Boolean(payingInvoice)}
        title={t('invoicesTab.confirmPayTitle')}
        message={t('invoicesTab.confirmPayMsg')}
        details={
          payingInvoice
            ? [
                { label: t('invoicesTab.colInvoiceNo'), value: payingInvoice.invoiceNumber },
                {
                  label: t('confirmSettle.detailAmount'),
                  value: formatExactAmount(Number(invPayAmount) || 0, payingInvoice.currency || 'INR', intlTag),
                },
                { label: t('invoicesTab.methodLabel'), value: t(`invoicesTab.methods.${invPayMethod}`) },
              ]
            : undefined
        }
        confirmLabel={t('invoicesTab.submitPayBtn')}
        variant="warning"
        loading={isSubmittingInvPay}
        onConfirm={() => void executeInvoicePayment()}
        onCancel={() => setConfirmInvPayOpen(false)}
      />

      {/* Invoice Status ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(pendingInvoiceStatus)}
        title={
          pendingInvoiceStatus?.targetStatus === 'CANCELLED'
            ? t('invoicesTab.confirmCancelTitle')
            : t('invoicesTab.confirmMarkSentTitle')
        }
        message={
          pendingInvoiceStatus?.targetStatus === 'CANCELLED'
            ? t('invoicesTab.confirmCancelMsg', { invoiceNo: pendingInvoiceStatus.invoice.invoiceNumber })
            : t('invoicesTab.confirmMarkSentMsg', { invoiceNo: pendingInvoiceStatus?.invoice.invoiceNumber || '' })
        }
        confirmLabel={
          pendingInvoiceStatus?.targetStatus === 'CANCELLED'
            ? t('invoicesTab.cancelInvoiceBtn')
            : t('invoicesTab.markSentBtn')
        }
        variant={pendingInvoiceStatus?.targetStatus === 'CANCELLED' ? 'danger' : 'primary'}
        loading={isUpdatingInvStatus}
        onConfirm={() => void executeInvoiceStatusUpdate()}
        onCancel={() => setPendingInvoiceStatus(null)}
      />
    </div>
  );
}

export default function ManagerBillingPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ManagerBillingContent />
    </Suspense>
  );
}
