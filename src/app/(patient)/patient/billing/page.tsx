'use client';

/**
 * Afzal Healthcare — Patient Medical Billing & Receipts
 * Clean 8px/6px clinical invoice layout, container-adaptive mobile table, and restrained typography.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Select, SelectOption } from '@/components/ui/Select';
import { PriceTag } from '@/components/ui/PriceTag';
import { PageHeader } from '@/components/ui/PageHeader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from '@/components/ui/Table';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import type { CurrencyCode } from '@/lib/currency/types';
import {
  Receipt,
  Download,
  CheckCircle2,
  AlertCircle,
  Building2,
  ShieldCheck,
  CreditCard,
  Landmark,
  FileCheck,
  RefreshCw,
  Copy,
  ChevronDown,
  Clock,
  X,
} from 'lucide-react';

interface BillItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  category?: string | null;
}

interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category?: string | null;
}

interface InvoicePayment {
  id: string;
  amount: number;
  paymentMethod: string;
  referenceNo?: string | null;
  paidAt: string;
}

interface RelationalInvoice {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  milestoneName?: string | null;
  status: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  currency: string;
  dueDate?: string | null;
  issuedAt?: string | null;
  createdAt: string;
  notes?: string | null;
  hospital?: {
    name: string;
    city: string;
  } | null;
  lineItems: InvoiceLineItem[];
  payments: InvoicePayment[];
}

interface MedicalBill {
  id: string;
  billNumber: string;
  title: string;
  category: string;
  totalAmount: number;
  paidAmount: number;
  currency: string;
  status: 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | string;
  dueDate?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  notes?: string | null;
  createdAt: string;
  hospital?: {
    name: string;
    city: string;
  } | null;
  items: BillItem[];
}

interface PayableStatement {
  kind: 'BILL' | 'INVOICE';
  id: string;
  number: string;
  title: string;
  totalAmount: number;
  paidAmount: number;
  remainingDue: number;
  currency: string;
}

type PaymentMethodOption = 'WIRE_TRANSFER' | 'INSURANCE_DIRECT' | 'CARD' | 'UPI';

interface PendingVerificationClaim {
  claimReference: string;
  statementNumber: string;
  amount: number;
  currency: string;
  paymentMethod: PaymentMethodOption | string;
  referenceNo?: string | null;
  message?: string;
}

interface BankDetailsPayload {
  bankName: string;
  accountName: string;
  accountNumber: string;
  swiftCode?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  currency: string;
}

interface PersistentPendingClaim {
  id: string;
  invoiceId?: string | null;
  medicalBillId?: string | null;
  amount: number | string;
  currency: string;
  paymentMethod: string;
  referenceNo: string;
  status: string;
  createdAt: string;
  invoice?: { invoiceNumber: string } | null;
  medicalBill?: { billNumber: string; title: string } | null;
}

interface BillingCurrencyTotals {
  billed: number;
  paid: number;
  balanceDue: number;
}

interface BillingSummaryPayload {
  totalBilled: number;
  totalPaid: number;
  totalBalanceDue: number;
  currency: string;
  paidMilestonesCount: number;
  totalMilestonesCount: number;
  billsSummary?: {
    totalBilled: number;
    totalPaid: number;
    totalBalanceDue: number;
    currency: string;
    paidBillsCount: number;
    totalBillsCount: number;
  };
}

function formatBillCategory(raw?: string | null): string {
  if (!raw) return 'Hospital Care';
  return raw
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export default function PatientBillingPage() {
  const locale = normalizeLocale(useLocale());
  const t = useTranslations('patient.billing');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const { formatExact } = useCurrency();

  const paymentMethodOptions: SelectOption[] = useMemo(
    () => [
      {
        value: 'WIRE_TRANSFER',
        label: t('paymentMethods.WIRE_TRANSFER.label'),
        description: t('paymentMethods.WIRE_TRANSFER.desc'),
      },
      {
        value: 'INSURANCE_DIRECT',
        label: t('paymentMethods.INSURANCE_DIRECT.label'),
        description: t('paymentMethods.INSURANCE_DIRECT.desc'),
      },
      {
        value: 'CARD',
        label: t('paymentMethods.CARD.label'),
        description: t.has('gatewayUnavailableOptionDesc')
          ? t('gatewayUnavailableOptionDesc')
          : 'Unavailable for direct self-settlement until payment gateway verification is enabled',
        disabled: true,
      },
      {
        value: 'UPI',
        label: t.has('paymentMethods.UPI.label')
          ? t('paymentMethods.UPI.label')
          : 'UPI (Unavailable)',
        description: t.has('gatewayUnavailableOptionDesc')
          ? t('gatewayUnavailableOptionDesc')
          : 'Unavailable for direct self-settlement until payment gateway verification is enabled',
        disabled: true,
      },
    ],
    [t]
  );

  const resolveCategoryLabel = (raw?: string | null) => {
    if (!raw) return t('categories.GENERAL');
    return t.has(`categories.${raw}`) ? t(`categories.${raw}`) : formatBillCategory(raw);
  };

  const [bills, setBills] = useState<MedicalBill[]>([]);
  const [invoices, setInvoices] = useState<RelationalInvoice[]>([]);
  const [pendingClaims, setPendingClaims] = useState<PersistentPendingClaim[]>([]);
  const [bankDetails, setBankDetails] = useState<BankDetailsPayload | null>(null);
  const [billingSummary, setBillingSummary] = useState<BillingSummaryPayload | null>(null);
  const [totalsByCurrency, setTotalsByCurrency] = useState<Record<string, BillingCurrencyTotals>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [paymentModalTarget, setPaymentModalTarget] = useState<PayableStatement | null>(null);
  const [paymentMode, setPaymentMode] = useState<'FULL' | 'CUSTOM'>('FULL');
  const [customAmount, setCustomAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodOption>('WIRE_TRANSFER');
  const [referenceNo, setReferenceNo] = useState('');
  const [isPaying, setIsPaying] = useState(false);
  const [expandedBillIds, setExpandedBillIds] = useState<Record<string, boolean>>({});
  const [showWireDetails, setShowWireDetails] = useState(false);
  const [pendingVerificationClaim, setPendingVerificationClaim] =
    useState<PendingVerificationClaim | null>(null);
  const [pendingPaymentConfirm, setPendingPaymentConfirm] = useState<{
    target: PayableStatement;
    amount: number;
    paymentMethod: PaymentMethodOption;
    referenceNo: string;
  } | null>(null);

  const activeBills = useMemo(
    () => bills.filter((b) => b.status !== 'CANCELLED' && b.status !== 'REFUNDED'),
    [bills]
  );
  const archivedBills = useMemo(
    () => bills.filter((b) => b.status === 'CANCELLED' || b.status === 'REFUNDED'),
    [bills]
  );
  const activeInvoices = useMemo(
    () => invoices.filter((inv) => inv.status !== 'CANCELLED' && inv.status !== 'REFUNDED'),
    [invoices]
  );
  const archivedInvoices = useMemo(
    () => invoices.filter((inv) => inv.status === 'CANCELLED' || inv.status === 'REFUNDED'),
    [invoices]
  );
  const archivedCount = archivedBills.length + archivedInvoices.length;
  const currencyBucketEntries = useMemo(
    () => Object.entries(totalsByCurrency),
    [totalsByCurrency]
  );

  const firstUnsettledBillId = useMemo(
    () =>
      activeBills.find((b) => {
        if (b.status === 'PAID') return false;
        const total = Number(b.totalAmount) || 0;
        const paid = Number(b.paidAmount) || 0;
        return total - paid > 0;
      })?.id ?? null,
    [activeBills]
  );

  const isBillExpanded = useCallback(
    (billId: string) =>
      expandedBillIds[billId] !== undefined
        ? expandedBillIds[billId]
        : billId === firstUnsettledBillId,
    [expandedBillIds, firstUnsettledBillId]
  );

  const toggleBillItems = (billId: string) => {
    const current = isBillExpanded(billId);
    setExpandedBillIds((prev) => ({ ...prev, [billId]: !current }));
  };

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('copiedToast', { label, value }));
    } catch {
      toast.error(t('copyError', { label: label.toLowerCase() }));
    }
  };

  const fetchPatientBills = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/v1/patient/billing');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setBills(data.data.bills || []);
        setInvoices(data.data.invoices || []);
        setPendingClaims(data.data.pendingClaims || []);
        setBankDetails(data.data.bankDetails ?? null);
        setBillingSummary(data.data.summary ?? null);
        setTotalsByCurrency(data.data.totalsByCurrency ?? {});
      } else {
        const msg = translateApiError(data?.error, tErrors, t('fetchError'));
        setLoadError(msg);
        toast.error(msg);
      }
    } catch (err) {
      console.error('Error loading patient bills', err);
      const msg = t('fetchConnectionError');
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPatientBills();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchPatientBills]);

  const openPaymentModal = (target: PayableStatement) => {
    setPaymentModalTarget(target);
    setPaymentMode('FULL');
    setCustomAmount(target.remainingDue.toFixed(2));
    setPaymentMethod('WIRE_TRANSFER');
    setShowWireDetails(false);
    setReferenceNo('');
  };

  const openBillPaymentModal = (bill: MedicalBill) => {
    const total = Number(bill.totalAmount) || 0;
    const paid = Number(bill.paidAmount) || 0;
    const due = Math.max(0, Math.round((total - paid) * 100) / 100);
    openPaymentModal({
      kind: 'BILL',
      id: bill.id,
      number: bill.billNumber,
      title: bill.title,
      totalAmount: total,
      paidAmount: paid,
      remainingDue: due,
      currency: bill.currency || 'USD',
    });
  };

  const openInvoicePaymentModal = (inv: RelationalInvoice) => {
    const total = Number(inv.totalAmount) || 0;
    const paid = Number(inv.paidAmount) || 0;
    const due = Math.max(
      0,
      Math.round((inv.balanceDue !== undefined ? Number(inv.balanceDue) : total - paid) * 100) / 100
    );
    openPaymentModal({
      kind: 'INVOICE',
      id: inv.id,
      number: inv.invoiceNumber,
      title: inv.milestoneName || localizeEnumLabel(inv.invoiceType, tEnums, 'label'),
      totalAmount: total,
      paidAmount: paid,
      remainingDue: due,
      currency: inv.currency || 'INR',
    });
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalTarget) return;

    const remainingDue = paymentModalTarget.remainingDue;
    const amount = paymentMode === 'FULL' ? remainingDue : parseFloat(customAmount);

    if (!Number.isFinite(amount) || amount < 0.01) {
      toast.error(t('validationInvalidAmount'));
      return;
    }

    if (amount > remainingDue + 0.005) {
      const formattedDue = formatExact(
        remainingDue,
        (paymentModalTarget.currency as CurrencyCode) || 'USD'
      );
      toast.error(t('validationExceedsDue', { due: formattedDue }));
      return;
    }

    const trimmedRef = referenceNo.trim();
    if (
      (paymentMethod === 'WIRE_TRANSFER' || paymentMethod === 'INSURANCE_DIRECT') &&
      !trimmedRef
    ) {
      toast.error('Please enter your transfer or insurance guarantee reference number.');
      return;
    }

    setPendingPaymentConfirm({
      target: paymentModalTarget,
      amount,
      paymentMethod,
      referenceNo: trimmedRef,
    });
  };

  const executePaymentSubmit = async () => {
    if (!pendingPaymentConfirm) return;
    const { target, amount, paymentMethod: method, referenceNo: ref } = pendingPaymentConfirm;

    setIsPaying(true);
    try {
      const isInvoice = target.kind === 'INVOICE';
      const res = await fetch(
        isInvoice ? '/api/v1/patient/billing' : '/api/v1/patient/billing/pay',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            isInvoice
              ? {
                  invoiceId: target.id,
                  amount,
                  paymentMethod: method,
                  ...(ref ? { referenceNo: ref } : {}),
                }
              : {
                  billId: target.id,
                  amount,
                  paymentMethod: method,
                  ...(ref ? { referenceNo: ref } : {}),
                }
          ),
        }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const isPendingVerification =
          res.status === 202 || data.data?.status === 'PENDING_VERIFICATION';
        if (isPendingVerification) {
          const claimRef = String(data.data?.claimReference || '');
          const claimedAmount = Number(data.data?.claimedAmount ?? amount);
          setPendingVerificationClaim({
            claimReference: claimRef,
            statementNumber: target.number,
            amount: claimedAmount,
            currency: String(data.data?.currency || target.currency || 'USD'),
            paymentMethod: method,
            referenceNo: data.data?.referenceNo ?? (ref || null),
            message: typeof data.data?.message === 'string' ? data.data.message : undefined,
          });
          toast.info(
            t.has('pendingVerificationToast')
              ? t('pendingVerificationToast', { ref: claimRef || target.number })
              : `Reference ${claimRef || target.number} submitted for coordinator verification. Balance updates after confirmation.`
          );
          setPaymentModalTarget(null);
          await fetchPatientBills();
        } else {
          const formattedPaid = formatExact(
            amount,
            (target.currency as CurrencyCode) || 'USD'
          );
          const isSimulated = Boolean(data.data?.simulated || data.data?.isSimulated);
          toast.success(
            isSimulated
              ? `[SIMULATED] ${t('paymentSuccessToast', { amount: formattedPaid, billNo: target.number })}`
              : t('paymentSuccessToast', { amount: formattedPaid, billNo: target.number })
          );
          setPaymentModalTarget(null);
          await fetchPatientBills();
        }
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('paymentError')));
      }
    } catch {
      toast.error(t('paymentNetworkError'));
    } finally {
      setIsPaying(false);
      setPendingPaymentConfirm(null);
    }
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'PAID':
        return <Badge variant="success" dot>{t('statusLabels.PAID')}</Badge>;
      case 'SENT':
        return <Badge variant="primary" dot>{localizeEnumLabel('SENT', tEnums, 'status')}</Badge>;
      case 'PARTIALLY_PAID':
        return <Badge variant="info" dot>{t('statusLabels.PARTIALLY_PAID')}</Badge>;
      case 'OVERDUE':
        return <Badge variant="danger" dot>{t('statusLabels.OVERDUE')}</Badge>;
      case 'REFUNDED':
        return <Badge variant="default">{localizeEnumLabel('REFUNDED', tEnums, 'status')}</Badge>;
      case 'CANCELLED':
        return <Badge variant="default">{t('statusLabels.CANCELLED')}</Badge>;
      default:
        return <Badge variant="warning" dot>{t('statusLabels.PENDING')}</Badge>;
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-14 w-64 rounded-lg bg-surface-200/70 animate-pulse" />
        <div className="h-96 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  const modalDue = paymentModalTarget ? paymentModalTarget.remainingDue : 0;

  return (
    <div className="space-y-6 pb-10 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        className="pb-5 border-b border-surface-200"
      />

      {pendingVerificationClaim && (
        <div
          role="status"
          aria-live="polite"
          className="p-4 rounded-lg bg-warning-50 border border-warning-300 text-warning-950 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <Clock className="w-5 h-5 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5 min-w-0 max-w-prose">
              <h2 className="text-[15px] font-semibold leading-[1.4] text-warning-950">
                {t.has('pendingVerificationTitle')
                  ? t('pendingVerificationTitle')
                  : 'Payment Reference Submitted — Pending Verification'}
              </h2>
              <p className="text-[13px] text-warning-900 leading-[1.45]">
                {t.has('pendingVerificationDesc')
                  ? t('pendingVerificationDesc', {
                      statementNo: pendingVerificationClaim.statementNumber,
                    })
                  : `Your reference for ${pendingVerificationClaim.statementNumber} has been logged for coordinator verification. Your balance and official receipt will not change until funds are confirmed.`}
              </p>
              {pendingVerificationClaim.claimReference && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-xs font-semibold uppercase tracking-[0.05em] text-warning-900">
                    {t.has('claimRefLabel') ? t('claimRefLabel') : 'Claim Reference:'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-warning-300 font-mono text-xs font-semibold text-surface-900 tabular-nums">
                    <span>{pendingVerificationClaim.claimReference}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyToClipboard(
                        pendingVerificationClaim.claimReference,
                        t.has('claimRefCopyLabel') ? t('claimRefCopyLabel') : 'Claim reference'
                      )
                    }
                    aria-label={
                      t.has('claimRefCopyAria')
                        ? t('claimRefCopyAria')
                        : 'Copy claim reference number'
                    }
                    className="inline-flex items-center justify-center gap-1.5 min-h-11 min-w-11 px-3 rounded-md bg-white border border-warning-300 text-xs font-medium text-warning-950 hover:bg-warning-100 transition-colors"
                  >
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>{t.has('copyBtn') ? t('copyBtn') : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPendingVerificationClaim(null)}
            aria-label={tActions('close')}
            className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-md text-warning-800 hover:bg-warning-100 transition-colors shrink-0 self-end sm:self-start"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {pendingClaims.length > 0 && (
        <Card className="p-4 border-warning-200 bg-warning-50/50 space-y-2.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold leading-[1.4] text-warning-950">
            <Clock className="w-4 h-4 text-warning-700 shrink-0" aria-hidden="true" />
            <span>Pending payment verifications ({pendingClaims.length})</span>
          </h2>
          <div className="divide-y divide-warning-200/80 text-xs">
            {pendingClaims.map((claim) => (
              <div key={claim.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-medium text-surface-900">
                    {claim.invoice?.invoiceNumber || claim.medicalBill?.billNumber || 'Statement'}{' '}
                    <span className="font-mono text-surface-600">· Ref {claim.referenceNo}</span>
                  </p>
                  <p className="text-surface-600 tabular-nums">
                    Submitted {formatLocalizedDate(claim.createdAt, locale, 'short')} ·{' '}
                    {localizeEnumLabel(claim.paymentMethod, tEnums, 'label')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-semibold tabular-nums text-surface-900">
                    {formatExact(Number(claim.amount), claim.currency as CurrencyCode)}
                  </span>
                  <Badge variant="warning" size="sm">Pending Review</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {loadError ? (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold leading-[1.4]">{t('loadErrorTitle')}</h2>
              <p className="text-[13px] text-danger-800 mt-0.5 leading-[1.45]">{loadError}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchPatientBills()}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retry')}</span>
          </Button>
        </div>
      ) : bills.length === 0 && invoices.length === 0 ? (
        <Card className="p-10 text-center space-y-2.5">
          <div className="w-10 h-10 rounded-md bg-surface-100 text-surface-500 border border-surface-200 flex items-center justify-center mx-auto">
            <Receipt className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-[15px] font-semibold leading-[1.4] text-surface-900">{t('emptyTitle')}</h2>
          <p className="text-[13px] text-surface-500 max-w-sm mx-auto leading-[1.45]">
            {t('emptyDesc')}
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {(activeBills.length > 0 || activeInvoices.length > 0 || archivedCount > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card padding="md" className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Active Balance Due
                </p>
                {currencyBucketEntries.length > 0 ? (
                  <div className="space-y-0.5">
                    {currencyBucketEntries.map(([code, bucket]) => (
                      <p
                        key={`due-${code}`}
                        className="text-xl font-bold tracking-[-0.02em] tabular-nums text-warning-800"
                      >
                        {formatExact(bucket.balanceDue, code as CurrencyCode)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xl font-bold tracking-[-0.02em] tabular-nums text-surface-900">
                    {formatExact(0, (billingSummary?.currency || 'USD') as CurrencyCode)}
                  </p>
                )}
                <p className="text-xs text-surface-500">
                  {activeBills.length + activeInvoices.length} active statement(s)
                  {archivedCount > 0 ? ` · ${archivedCount} cancelled/refunded excluded` : ''}
                </p>
              </Card>

              <Card padding="md" className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Total Paid
                </p>
                {currencyBucketEntries.length > 0 ? (
                  <div className="space-y-0.5">
                    {currencyBucketEntries.map(([code, bucket]) => (
                      <p
                        key={`paid-${code}`}
                        className="text-xl font-bold tracking-[-0.02em] tabular-nums text-success-700"
                      >
                        {formatExact(bucket.paid, code as CurrencyCode)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xl font-bold tracking-[-0.02em] tabular-nums text-success-700">
                    {formatExact(0, (billingSummary?.currency || 'USD') as CurrencyCode)}
                  </p>
                )}
                <p className="text-xs text-surface-500">
                  Verified payments on active statements
                </p>
              </Card>

              <Card padding="md" className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  Total Active Billed
                </p>
                {currencyBucketEntries.length > 0 ? (
                  <div className="space-y-0.5">
                    {currencyBucketEntries.map(([code, bucket]) => (
                      <p
                        key={`billed-${code}`}
                        className="text-xl font-bold tracking-[-0.02em] tabular-nums text-surface-900"
                      >
                        {formatExact(bucket.billed, code as CurrencyCode)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xl font-bold tracking-[-0.02em] tabular-nums text-surface-900">
                    {formatExact(0, (billingSummary?.currency || 'USD') as CurrencyCode)}
                  </p>
                )}
                <p className="text-xs text-surface-500">
                  {(billingSummary?.paidMilestonesCount ?? 0) +
                    (billingSummary?.billsSummary?.paidBillsCount ?? 0)}{' '}
                  of {activeBills.length + activeInvoices.length} settled
                </p>
              </Card>
            </div>
          )}

          {activeBills.length === 0 && activeInvoices.length === 0 && archivedCount > 0 && (
            <Card className="p-6 text-center text-sm text-surface-600">
              You have no active owed bills or invoices.
            </Card>
          )}

          {activeBills.map((bill) => {
            const total = Number(bill.totalAmount) || 0;
            const paid = Number(bill.paidAmount) || 0;
            const due = Math.max(0, total - paid);
            const paidPercent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
            const breakdownHeadingId = `invoice-breakdown-${bill.id}`;
            const breakdownPanelId = `invoice-breakdown-panel-${bill.id}`;
            const expanded = isBillExpanded(bill.id);

            return (
              <Card key={bill.id} className="p-5 sm:p-6 space-y-5">
                {/* Bill Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-surface-200 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-medium text-surface-700 bg-surface-100 border border-surface-200 px-2 py-0.5 rounded tabular-nums">
                        {bill.billNumber}
                      </span>
                      {renderStatusBadge(bill.status)}
                    </div>
                    <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] leading-[1.3] text-surface-900 pt-0.5">
                      {bill.title}
                    </h2>
                    <p className="text-[13px] text-surface-500 tabular-nums leading-[1.45]">
                      {t('issuedDate', {
                        date: formatLocalizedDate(bill.createdAt, locale, 'short'),
                      })}
                      {bill.dueDate
                        ? ` · Due ${formatLocalizedDate(bill.dueDate, locale, 'short')}`
                        : ''}
                    </p>
                  </div>

                  <div className="sm:text-end sm:border-s sm:border-surface-200 sm:ps-6">
                    <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('totalInvoice')}</p>
                    <div className="mt-0.5">
                      <PriceTag
                        amountInINR={total}
                        sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                        size="2xl"
                        showCode
                        showOriginalINR
                        className="font-bold"
                      />
                    </div>
                    {due > 0 ? (
                      <div className="text-xs font-medium text-warning-800 mt-1 flex items-center sm:justify-end gap-1 flex-wrap">
                        <span>{t('balanceDue')}</span>
                        <PriceTag
                          amountInINR={due}
                          sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                          size="xs"
                          className="text-warning-800 font-semibold"
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-medium text-success-700 mt-1 tabular-nums">
                        {t('paidInFull')}
                      </p>
                    )}
                  </div>
                </div>

                {/* Settlement Progress */}
                <div className="pb-4 border-b border-surface-200 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('settlementProgress')}</span>
                    <span className="font-bold text-surface-900 tabular-nums inline-flex items-center gap-1 flex-wrap">
                      <span>{t('percentSettledPrefix', { percent: paidPercent })}</span>
                      <PriceTag
                        amountInINR={paid}
                        sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                        size="xs"
                      />
                      <span>{t('ofWord')}</span>
                      <PriceTag
                        amountInINR={total}
                        sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                        size="xs"
                      />
                      <span>)</span>
                    </span>
                  </div>
                  <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-300"
                      style={{ width: `${paidPercent}%` }}
                    />
                  </div>
                </div>

                {/* Collapsible Container-Adaptive Itemized Breakdown Table */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    id={breakdownHeadingId}
                    onClick={() => toggleBillItems(bill.id)}
                    aria-expanded={expanded}
                    aria-controls={breakdownPanelId}
                    className="w-full min-h-11 px-2 py-2 rounded-md border-b border-surface-200 hover:bg-surface-50 flex items-center justify-between gap-3 text-xs font-semibold text-surface-800 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <span>{t('itemizedCharges')}</span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-surface-200 text-surface-600 tabular-nums">
                        {bill.items.length}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-primary-700">
                      <span>{expanded ? tActions('close') : tActions('view')}</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-150 ${
                          expanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>

                  {expanded && (
                    <div id={breakdownPanelId}>
                      <Table
                        stackedOnMobile
                        tabIndex={0}
                        role="region"
                        aria-labelledby={breakdownHeadingId}
                        className="border border-surface-200 rounded-md bg-white"
                      >
                        <TableHeader>
                          <TableRow hover={false}>
                            <TableHead>{t('colDescription')}</TableHead>
                            <TableHead>{t('colDepartment')}</TableHead>
                            <TableHead align="center">{t('colQty')}</TableHead>
                            <TableHead align="end">{t('colUnitRate')}</TableHead>
                            <TableHead align="end">{t('colAmount')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-surface-100">
                          {bill.items.length === 0 ? (
                            <TableRow hover={false}>
                              <TableCell colSpan={5} className="text-center py-6 text-xs text-surface-500">
                                No itemized line items attached to this statement.
                              </TableCell>
                            </TableRow>
                          ) : (
                            bill.items.map((item) => (
                            <TableRow key={item.id}>
                              <th scope="row" className="px-4 py-3 font-medium text-surface-900">
                                {item.description}
                              </th>
                              <TableCell dataLabel={t('colDepartment')}>
                                <span className="inline-flex items-center px-2 py-0.5 bg-surface-100 text-surface-700 border border-surface-200 rounded text-xs font-medium">
                                  {resolveCategoryLabel(item.category)}
                                </span>
                              </TableCell>
                              <TableCell
                                dataLabel={t('colQty')}
                                align="center"
                                numeric
                                className="text-surface-700"
                              >
                                {item.quantity}
                              </TableCell>
                              <TableCell
                                dataLabel={t('colUnitRate')}
                                align="end"
                                numeric
                                className="text-surface-700"
                              >
                                <PriceTag
                                  amountInINR={item.unitPrice}
                                  sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                                  size="xs"
                                  className="font-normal text-surface-700"
                                />
                              </TableCell>
                              <TableCell
                                dataLabel={t('colAmount')}
                                align="end"
                                numeric
                                className="font-semibold text-surface-900"
                              >
                                <PriceTag
                                  amountInINR={item.amount}
                                  sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                                  size="xs"
                                />
                              </TableCell>
                            </TableRow>
                          )))}
                        </TableBody>
                        <TableFooter>
                          <TableRow hover={false}>
                            <TableCell colSpan={4} dataLabel={t('netInvoicedTotal')} className="sm:text-end font-medium text-surface-600 text-xs">
                              {t('netInvoicedTotal')}
                            </TableCell>
                            <TableCell dataLabel={t('colAmount')} align="end" numeric className="text-sm text-surface-900 font-semibold">
                              <PriceTag
                                amountInINR={total}
                                sourceCurrency={(bill.currency as CurrencyCode) || 'USD'}
                                size="sm"
                                showCode
                              />
                            </TableCell>
                          </TableRow>
                        </TableFooter>
                      </Table>
                    </div>
                  )}
                </div>

                {/* Hospital & Billing Note */}
                {(bill.hospital || bill.notes) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px] text-surface-600 pt-4 border-t border-surface-200">
                    {bill.hospital && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-surface-800">
                        <Building2 className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                        <span>
                          {bill.hospital.name} ({bill.hospital.city})
                        </span>
                      </span>
                    )}
                    {bill.notes && (
                      <p className="text-surface-600">
                        <span className="font-medium text-surface-800">{t('notePrefix')}</span> {bill.notes}
                      </p>
                    )}
                  </div>
                )}

                {/* Footer Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-surface-500 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                    <span>{t('officialFooter')}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {bill.fileUrl && (
                      <a
                        href={bill.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 min-h-11 px-3.5 bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 font-medium rounded-md text-xs transition-colors shadow-2xs"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('downloadPdf')}</span>
                      </a>
                    )}

                    {bill.status !== 'CANCELLED' && due > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openBillPaymentModal(bill)}
                      >
                        <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('payBalance')}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}

          {activeInvoices.map((inv) => {
            const total = Number(inv.totalAmount) || 0;
            const paid = Number(inv.paidAmount) || 0;
            const due = Math.max(
              0,
              inv.balanceDue !== undefined ? Number(inv.balanceDue) : total - paid
            );
            const paidPercent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
            const invCurrency = (inv.currency as CurrencyCode) || 'INR';
            const breakdownHeadingId = `rel-invoice-breakdown-${inv.id}`;
            const breakdownPanelId = `rel-invoice-breakdown-panel-${inv.id}`;
            const expanded = isBillExpanded(`inv-${inv.id}`);
            const canPay =
              !['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(inv.status) && due > 0;

            return (
              <Card key={`inv-${inv.id}`} className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-surface-200 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-medium text-surface-700 bg-surface-100 border border-surface-200 px-2 py-0.5 rounded tabular-nums">
                        {inv.invoiceNumber}
                      </span>
                      {renderStatusBadge(inv.status)}
                    </div>
                    <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] leading-[1.3] text-surface-900 pt-0.5">
                      {inv.milestoneName || localizeEnumLabel(inv.invoiceType, tEnums, 'label')}
                    </h2>
                    <p className="text-[13px] text-surface-500 tabular-nums leading-[1.45]">
                      {t('issuedDate', {
                        date: formatLocalizedDate(inv.issuedAt || inv.createdAt, locale, 'short'),
                      })}
                      {inv.dueDate
                        ? ` · Due ${formatLocalizedDate(inv.dueDate, locale, 'short')}`
                        : ''}
                    </p>
                  </div>

                  <div className="sm:text-end sm:border-s sm:border-surface-200 sm:ps-6">
                    <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('totalInvoice')}</p>
                    <div className="mt-0.5">
                      <PriceTag
                        amountInINR={total}
                        sourceCurrency={invCurrency}
                        size="2xl"
                        showCode
                        showOriginalINR
                        className="font-bold"
                      />
                    </div>
                    {due > 0 ? (
                      <div className="text-xs font-medium text-warning-800 mt-1 flex items-center sm:justify-end gap-1 flex-wrap">
                        <span>{t('balanceDue')}</span>
                        <PriceTag
                          amountInINR={due}
                          sourceCurrency={invCurrency}
                          size="xs"
                          className="text-warning-800 font-semibold"
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-medium text-success-700 mt-1 tabular-nums">
                        {t('paidInFull')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pb-4 border-b border-surface-200 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('settlementProgress')}</span>
                    <span className="font-bold text-surface-900 tabular-nums inline-flex items-center gap-1 flex-wrap">
                      <span>{t('percentSettledPrefix', { percent: paidPercent })}</span>
                      <PriceTag amountInINR={paid} sourceCurrency={invCurrency} size="xs" />
                      <span>{t('ofWord')}</span>
                      <PriceTag amountInINR={total} sourceCurrency={invCurrency} size="xs" />
                      <span>)</span>
                    </span>
                  </div>
                  <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-300"
                      style={{ width: `${paidPercent}%` }}
                    />
                  </div>
                </div>

                {inv.lineItems && inv.lineItems.length > 0 && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      id={breakdownHeadingId}
                      onClick={() => toggleBillItems(`inv-${inv.id}`)}
                      aria-expanded={expanded}
                      aria-controls={breakdownPanelId}
                      className="w-full min-h-11 px-2 py-2 rounded-md border-b border-surface-200 hover:bg-surface-50 flex items-center justify-between gap-3 text-xs font-semibold text-surface-800 transition-colors"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span>{t('itemizedCharges')}</span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-surface-200 text-surface-600 tabular-nums">
                          {inv.lineItems.length}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-primary-700">
                        <span>{expanded ? tActions('close') : tActions('view')}</span>
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-150 ${
                            expanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </span>
                    </button>

                    {expanded && (
                      <div id={breakdownPanelId}>
                        <Table
                          stackedOnMobile
                          tabIndex={0}
                          role="region"
                          aria-labelledby={breakdownHeadingId}
                          className="border border-surface-200 rounded-md bg-white"
                        >
                          <TableHeader>
                            <TableRow hover={false}>
                              <TableHead>{t('colDescription')}</TableHead>
                              <TableHead>{t('colDepartment')}</TableHead>
                              <TableHead align="center">{t('colQty')}</TableHead>
                              <TableHead align="end">{t('colUnitRate')}</TableHead>
                              <TableHead align="end">{t('colAmount')}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-surface-100">
                            {inv.lineItems.map((item) => (
                              <TableRow key={item.id}>
                                <th scope="row" className="px-4 py-3 font-medium text-surface-900">
                                  {item.description}
                                </th>
                                <TableCell dataLabel={t('colDepartment')}>
                                  <span className="inline-flex items-center px-2 py-0.5 bg-surface-100 text-surface-700 border border-surface-200 rounded text-xs font-medium">
                                    {resolveCategoryLabel(item.category)}
                                  </span>
                                </TableCell>
                                <TableCell
                                  dataLabel={t('colQty')}
                                  align="center"
                                  numeric
                                  className="text-surface-700"
                                >
                                  {item.quantity}
                                </TableCell>
                                <TableCell
                                  dataLabel={t('colUnitRate')}
                                  align="end"
                                  numeric
                                  className="text-surface-700"
                                >
                                  <PriceTag
                                    amountInINR={item.unitPrice}
                                    sourceCurrency={invCurrency}
                                    size="xs"
                                    className="font-normal text-surface-700"
                                  />
                                </TableCell>
                                <TableCell
                                  dataLabel={t('colAmount')}
                                  align="end"
                                  numeric
                                  className="font-semibold text-surface-900"
                                >
                                  <PriceTag
                                    amountInINR={item.totalPrice}
                                    sourceCurrency={invCurrency}
                                    size="xs"
                                  />
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                          <TableFooter>
                            <TableRow hover={false}>
                              <TableCell colSpan={4} dataLabel={t('netInvoicedTotal')} className="sm:text-end font-medium text-surface-600 text-xs">
                                {t('netInvoicedTotal')}
                              </TableCell>
                              <TableCell dataLabel={t('colAmount')} align="end" numeric className="text-sm text-surface-900 font-semibold">
                                <PriceTag
                                  amountInINR={total}
                                  sourceCurrency={invCurrency}
                                  size="sm"
                                  showCode
                                />
                              </TableCell>
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </div>
                    )}
                  </div>
                )}

                {inv.payments && inv.payments.length > 0 && (
                  <div className="pt-4 border-t border-surface-200 space-y-2 text-xs">
                    <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">Payment history ({inv.payments.length})</p>
                    <div className="divide-y divide-surface-200">
                      {inv.payments.map((pmt) => (
                        <div key={pmt.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                          <span className="text-surface-600">
                            {formatLocalizedDate(pmt.paidAt, locale, 'short')} ·{' '}
                            {localizeEnumLabel(pmt.paymentMethod, tEnums, 'label')}
                            {pmt.referenceNo ? ` · Ref ${pmt.referenceNo}` : ''}
                          </span>
                          <span className="font-bold text-success-700 tabular-nums">
                            {formatExact(Number(pmt.amount), invCurrency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(inv.hospital || inv.notes) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px] text-surface-600 pt-4 border-t border-surface-200">
                    {inv.hospital && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-surface-800">
                        <Building2 className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                        <span>
                          {inv.hospital.name} ({inv.hospital.city})
                        </span>
                      </span>
                    )}
                    {inv.notes && (
                      <p className="text-surface-600">
                        <span className="font-medium text-surface-800">{t('notePrefix')}</span> {inv.notes}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-surface-500 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                    <span>{t('officialFooter')}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {canPay && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openInvoicePaymentModal(inv)}
                      >
                        <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('payBalance')}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}

          {archivedCount > 0 && (
            <section className="pt-4 border-t border-surface-200 space-y-3">
              <button
                type="button"
                onClick={() => setShowArchived((prev) => !prev)}
                aria-expanded={showArchived}
                className="w-full min-h-11 px-3 py-2 rounded-md bg-surface-100/80 hover:bg-surface-100 border border-surface-200 flex items-center justify-between gap-3 text-sm font-medium text-surface-700 transition-colors"
              >
                <span>
                  Cancelled &amp; Refunded Statements ({archivedCount})
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-surface-500 transition-transform duration-150 ${
                    showArchived ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {showArchived && (
                <div className="space-y-3 opacity-80">
                  {archivedBills.map((bill) => (
                    <Card key={`arch-bill-${bill.id}`} className="p-4 bg-surface-50 border-surface-200">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-surface-600 bg-white border border-surface-200 px-2 py-0.5 rounded tabular-nums">
                              {bill.billNumber}
                            </span>
                            {renderStatusBadge(bill.status)}
                          </div>
                          <p className="text-sm font-medium text-surface-700 line-through">
                            {bill.title}
                          </p>
                          <p className="text-xs text-surface-500 tabular-nums">
                            {t('issuedDate', {
                              date: formatLocalizedDate(bill.createdAt, locale, 'short'),
                            })}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className="text-xs text-surface-500">Excluded from balance</p>
                          <p className="text-sm font-semibold text-surface-600 tabular-nums line-through">
                            {formatExact(Number(bill.totalAmount) || 0, (bill.currency as CurrencyCode) || 'USD')}
                          </p>
                        </div>
                      </div>
                    </Card>
                  ))}

                  {archivedInvoices.map((inv) => (
                    <Card key={`arch-inv-${inv.id}`} className="p-4 bg-surface-50 border-surface-200">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-surface-600 bg-white border border-surface-200 px-2 py-0.5 rounded tabular-nums">
                              {inv.invoiceNumber}
                            </span>
                            {renderStatusBadge(inv.status)}
                          </div>
                          <p className="text-sm font-medium text-surface-700 line-through">
                            {inv.milestoneName || localizeEnumLabel(inv.invoiceType, tEnums, 'label')}
                          </p>
                          <p className="text-xs text-surface-500 tabular-nums">
                            {t('issuedDate', {
                              date: formatLocalizedDate(inv.issuedAt || inv.createdAt, locale, 'short'),
                            })}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className="text-xs text-surface-500">Excluded from balance</p>
                          <p className="text-sm font-semibold text-surface-600 tabular-nums line-through">
                            {formatExact(Number(inv.totalAmount) || 0, (inv.currency as CurrencyCode) || 'INR')}
                          </p>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Accessible Native <dialog> Payment Modal */}
      <Modal
        open={Boolean(paymentModalTarget)}
        onClose={() => {
          setPendingPaymentConfirm(null);
          setPaymentModalTarget(null);
        }}
        preventClose={isPaying || Boolean(pendingPaymentConfirm)}
        title={t('modalTitle')}
        subtitle={
          paymentModalTarget
            ? `${paymentModalTarget.number} • ${paymentModalTarget.title}`
            : undefined
        }
        icon={<CreditCard className="w-4 h-4" />}
      >
        {paymentModalTarget && (
          <form onSubmit={handlePaymentSubmit} className="space-y-4">
            <div className="pb-3 border-b border-surface-200 flex items-center justify-between text-xs">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('remainingDue')}</span>
              <PriceTag
                amountInINR={modalDue}
                sourceCurrency={(paymentModalTarget.currency as CurrencyCode) || 'USD'}
                size="md"
                showCode
                showOriginalINR
                className="font-bold"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-surface-600">{t('paymentAmountLegend')}</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMode('FULL');
                    setCustomAmount(modalDue.toFixed(2));
                  }}
                  className={`min-h-14 p-3 rounded-md border text-start transition-colors ${
                    paymentMode === 'FULL'
                      ? 'border-primary-600 bg-primary-50/70 text-surface-900'
                      : 'border-surface-400 bg-white text-surface-700 hover:bg-surface-50'
                  }`}
                >
                  <span className="text-xs font-medium block">{t('fullBalanceOption')}</span>
                  <span className="mt-0.5 block">
                    <PriceTag
                      amountInINR={modalDue}
                      sourceCurrency={(paymentModalTarget.currency as CurrencyCode) || 'USD'}
                      size="xs"
                      showCode
                      className="text-primary-700"
                    />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMode('CUSTOM')}
                  className={`min-h-14 p-3 rounded-md border text-start transition-colors ${
                    paymentMode === 'CUSTOM'
                      ? 'border-primary-600 bg-primary-50/70 text-surface-900'
                      : 'border-surface-400 bg-white text-surface-700 hover:bg-surface-50'
                  }`}
                >
                  <span className="text-xs font-medium block">{t('customDepositOption')}</span>
                  <span className="text-xs text-surface-500 mt-0.5 block">
                    {t('customDepositDesc')}
                  </span>
                </button>
              </div>

              {paymentMode === 'CUSTOM' && (
                <div className="pt-1">
                  <label
                    htmlFor="custom-payment-amount"
                    className="block text-xs font-semibold text-surface-600 mb-1"
                  >
                    {t('installmentAmountLabel', { currency: paymentModalTarget.currency })} (billed in {paymentModalTarget.currency})
                  </label>
                  <input
                    id="custom-payment-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={modalDue.toFixed(2)}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    placeholder={t('upToPlaceholder', { max: modalDue.toFixed(2) })}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 tabular-nums focus:outline-none focus:border-primary-600"
                    required
                  />
                </div>
              )}
            </fieldset>

            <Select
              label={t('settlementMethodLabel')}
              options={paymentMethodOptions}
              value={paymentMethod}
              onChange={(val) => {
                setPaymentMethod(val as PaymentMethodOption);
                setShowWireDetails(false);
              }}
              required
            />

            <p role="note" className="text-xs text-surface-600 bg-surface-50 border border-surface-200 rounded-md px-3 py-2 leading-relaxed">
              {t.has('gatewayUnavailableNotice')
                ? t('gatewayUnavailableNotice')
                : 'Direct online card and UPI self-settlement are currently unavailable pending payment gateway verification. Submit a wire transfer or insurance guarantee reference for coordinator confirmation.'}
            </p>

            {paymentMethod === 'WIRE_TRANSFER' && (
              <div className="border-y border-surface-200 text-xs text-surface-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowWireDetails((prev) => !prev)}
                  aria-expanded={showWireDetails}
                  className="w-full min-h-11 px-1 py-2.5 flex items-center justify-between gap-2 font-semibold text-surface-900 hover:bg-surface-50 transition-colors rounded-md"
                >
                  <span className="inline-flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                    <span>{t('wireDetailsTitle')}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-primary-700">
                    <span>{showWireDetails ? tActions('close') : tActions('view')}</span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-150 ${
                        showWireDetails ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {showWireDetails && (
                  <div className="px-1 pb-3.5 pt-2.5 border-t border-surface-200 space-y-2">
                    {bankDetails ? (
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('beneficiaryLabel')}</dt>
                          <dd className="font-medium text-surface-900 mt-0.5">{bankDetails.accountName}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('bankBranchLabel')}</dt>
                          <dd className="font-medium text-surface-900 mt-0.5">
                            {bankDetails.branch
                              ? `${bankDetails.bankName}, ${bankDetails.branch}`
                              : bankDetails.bankName}
                          </dd>
                        </div>
                        {bankDetails.swiftCode && (
                          <div>
                            <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('swiftCodeLabel')}</dt>
                            <dd className="flex items-center gap-1.5 font-mono font-medium text-surface-900">
                              <span>{bankDetails.swiftCode}</span>
                              <button
                                type="button"
                                onClick={() => void copyToClipboard(bankDetails.swiftCode!, t('swiftLabel'))}
                                aria-label={t('swiftCopyAria')}
                                className="inline-flex items-center justify-center min-h-11 min-w-11 p-2 text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                              >
                                <Copy className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </dd>
                          </div>
                        )}
                        {bankDetails.ifscCode && (
                          <div>
                            <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">IFSC Code</dt>
                            <dd className="flex items-center gap-1.5 font-mono font-medium text-surface-900">
                              <span>{bankDetails.ifscCode}</span>
                              <button
                                type="button"
                                onClick={() => void copyToClipboard(bankDetails.ifscCode!, 'IFSC')}
                                aria-label="Copy IFSC code"
                                className="inline-flex items-center justify-center min-h-11 min-w-11 p-2 text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                              >
                                <Copy className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('escrowAccountLabel')}</dt>
                          <dd className="flex items-center gap-1.5 font-mono font-medium text-surface-900 tabular-nums">
                            <span>{bankDetails.accountNumber}</span>
                            <button
                              type="button"
                              onClick={() => void copyToClipboard(bankDetails.accountNumber, t('escrowLabel'))}
                              aria-label={t('escrowCopyAria')}
                              className="inline-flex items-center justify-center min-h-11 min-w-11 p-2 text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                            >
                              <Copy className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="text-xs text-surface-700 leading-relaxed">
                        Verified beneficiary bank details are provided directly by your assigned coordinator on your official hospital invoice PDF. Please request or confirm those instructions before initiating a wire transfer.
                      </p>
                    )}
                    <p className="text-xs text-surface-600 pt-1.5 border-t border-surface-200 leading-relaxed">
                      {t('wireMemoNotePrefix')}
                      <strong className="font-mono font-medium text-surface-900">{paymentModalTarget.number}</strong>
                      {t('wireMemoNoteSuffix')}
                    </p>
                    <p className="text-xs text-warning-900 bg-warning-50 border border-warning-200 rounded px-2.5 py-1.5 leading-relaxed">
                      {t.has('wireConfirmWithCoordinatorNote')
                        ? t('wireConfirmWithCoordinatorNote')
                        : 'Please verify beneficiary bank details on your official hospital invoice PDF or with your assigned coordinator before initiating an international transfer.'}
                    </p>
                  </div>
                )}
              </div>
            )}

            {paymentMethod === 'INSURANCE_DIRECT' && (
              <div className="py-3 border-y border-surface-200 text-xs text-surface-700 flex items-start gap-2.5">
                <FileCheck className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  {t('insuranceNote')}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="payment-reference-input"
                className="text-xs font-semibold text-surface-600 block"
              >
                {paymentMethod === 'INSURANCE_DIRECT'
                  ? t('refLabelInsurance')
                  : t('refLabelWire')}
              </label>
              <input
                id="payment-reference-input"
                type="text"
                required
                maxLength={120}
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder={
                  paymentMethod === 'INSURANCE_DIRECT'
                    ? t('refPlaceholderInsurance')
                    : t('refPlaceholderWire')
                }
                className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPaymentModalTarget(null)}
                disabled={isPaying}
              >
                {tActions('cancel')}
              </Button>
              <Button type="submit" size="sm" isLoading={isPaying}>
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isPaying ? t('submitting') : t('submitRefBtn')}</span>
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingPaymentConfirm)}
        title={
          t.has('confirmTitleVerification')
            ? t('confirmTitleVerification')
            : 'Submit Payment Reference for Verification?'
        }
        message={
          t.has('confirmMessageVerification')
            ? t('confirmMessageVerification')
            : 'Offline payment methods (wire transfer or insurance guarantee) submit a claim reference for finance coordinator verification. Your invoice balance and official receipt do not update until funds are confirmed.'
        }
        details={
          pendingPaymentConfirm
            ? (() => {
                const { target, amount, paymentMethod: method, referenceNo: ref } =
                  pendingPaymentConfirm;
                const billCurr = (target.currency || 'USD').toUpperCase();
                const numTag = LOCALE_META[locale].intlTag;
                const exactAmount = `${billCurr} ${amount.toLocaleString(numTag, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                const methodLabel =
                  paymentMethodOptions.find((m) => m.value === method)?.label || method;
                return [
                  {
                    label: t('confirmDetailInvoice'),
                    value: `${target.number} · ${target.title}`,
                  },
                  {
                    label: t('confirmDetailAmount'),
                    value: exactAmount,
                  },
                  {
                    label: t('confirmDetailMethod'),
                    value: ref
                      ? `${methodLabel} · ${t('confirmMethodRefSuffix', { ref })}`
                      : methodLabel,
                  },
                ] satisfies ConfirmDialogDetail[];
              })()
            : undefined
        }
        confirmLabel={
          t.has('confirmBtnVerification')
            ? t('confirmBtnVerification')
            : 'Submit Reference for Verification'
        }
        variant="warning"
        loading={isPaying}
        onConfirm={() => void executePaymentSubmit()}
        onCancel={() => setPendingPaymentConfirm(null)}
      />
    </div>
  );
}
