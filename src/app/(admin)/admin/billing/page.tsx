'use client';

/**
 * Afzal Healthcare (MediRoute India) — Master Billing & Commission Engine Command Center
 * Manage split invoices, patient payment claims, commission rules, and partner payouts.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { PriceTag } from '@/components/ui/PriceTag';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { DollarSign, RotateCcw, XCircle } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  AlertCircle,
  FileCheck2,
  Pencil,
  PlusCircle,
  Receipt,
  Scale,
  Send,
  Settings,
} from 'lucide-react';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  milestoneName: string | null;
  installmentNumber: number | null;
  totalInstallments: number | null;
  subtotal?: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  currency: string;
  status: string;
  issuedAt: string | null;
  case?: { patient?: { nationality: string; user?: { fullName: string } } };
  hospital?: { name: string };
  commissionAmount: number | null;
  hotelCommissionAmount?: number | null;
  facilitationFeeAmount?: number | null;
}

interface CommissionRuleItem {
  id: string;
  ruleName: string;
  category: string;
  partnerId: string | null;
  partnerName: string | null;
  ratePercent: number;
  flatFee: number | null;
  minFee: number | null;
  maxFee: number | null;
  currency: string;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  notes: string | null;
}

interface SettlementItem {
  id: string;
  settlementNumber: string;
  partnerType: string;
  partnerName: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netPayable: number;
  currency: string;
  status: string;
  paymentReference: string | null;
  createdAt: string;
  invoice?: {
    invoiceNumber: string;
    status?: string;
    case?: { patient?: { user?: { fullName: string } } };
  };
}

interface PaymentClaimItem {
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
  reviewNotes?: string | null;
  createdAt: string;
  invoice?: { id: string; invoiceNumber: string; status: string } | null;
  medicalBill?: { id: string; billNumber: string; title: string; status: string } | null;
  patient?: { id: string; user?: { fullName?: string; email?: string } };
}

interface RulePartnersState {
  hospitals: { id: string; name: string }[];
  hotels: { id: string; name: string }[];
  referralPartners: { id: string; name: string }[];
}

type PendingInvoiceAction = {
  invoice: InvoiceItem;
  targetStatus: 'SENT' | 'CANCELLED' | 'REFUNDED';
};

type PendingSettlementAction = {
  settlement: SettlementItem;
  targetStatus: 'APPROVED' | 'DISPUTED';
};

type PendingRuleToggle = {
  rule: CommissionRuleItem;
  nextActive: boolean;
};

type PendingClaimReview = {
  claim: PaymentClaimItem;
  action: 'APPROVE' | 'REJECT';
};

function generateClientIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatExactMoney(amount: number, currencyCode: string, intlTag: string): string {
  const rowCurr = (currencyCode || 'INR').toUpperCase();
  const intlLocale = rowCurr === 'INR' ? 'en-IN' : intlTag;
  return `${rowCurr} ${amount.toLocaleString(intlLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function AdminBillingMasterPage() {
  const t = useTranslations('admin.billing');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;

  const getRuleCategoryLabel = (cat: string) =>
    t.has(`ruleCategories.${cat}`) ? t(`ruleCategories.${cat}`) : localizeEnumLabel(cat, tEnums, 'label');
  const getPartnerTypeLabel = (pt: string) =>
    t.has(`partnerTypes.${pt}`) ? t(`partnerTypes.${pt}`) : localizeEnumLabel(pt, tEnums, 'label');
  const getInvoiceTypeLabel = (it: string) => localizeEnumLabel(it, tEnums, 'label');

  const [activeTab, setActiveTab] = useState<'overview' | 'claims' | 'rules' | 'settlements'>('overview');

  // Invoices state
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);
  const [invoiceSummary, setInvoiceSummary] = useState<{
    reportingCurrency?: string;
    totalBilled: number;
    totalPaid: number;
    totalOutstanding: number;
    totalCommission: number;
    draftCount?: number;
    pendingClaimsCount?: number;
  } | null>(null);
  const [pendingInvoiceAction, setPendingInvoiceAction] = useState<PendingInvoiceAction | null>(null);
  const [updatingInvoiceStatus, setUpdatingInvoiceStatus] = useState(false);

  // Invoice payment modal state
  const [payingInvoice, setPayingInvoice] = useState<InvoiceItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);

  // Claims state
  const [claims, setClaims] = useState<PaymentClaimItem[]>([]);
  const [loadingClaims, setLoadingClaims] = useState(true);
  const [claimsError, setClaimsError] = useState<string | null>(null);
  const [pendingClaimsCount, setPendingClaimsCount] = useState(0);
  const [pendingClaimReview, setPendingClaimReview] = useState<PendingClaimReview | null>(null);
  const [claimReviewNotes, setClaimReviewNotes] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);

  // Commission Rules state
  const [rules, setRules] = useState<CommissionRuleItem[]>([]);
  const [partners, setPartners] = useState<RulePartnersState>({
    hospitals: [],
    hotels: [],
    referralPartners: [],
  });
  const [loadingRules, setLoadingRules] = useState(true);
  const [rulesError, setRulesError] = useState<string | null>(null);

  const [showRuleForm, setShowRuleForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState('HOSPITAL_SURGICAL');
  const [ruleRate, setRuleRate] = useState('12.5');
  const [rulePartnerId, setRulePartnerId] = useState('');
  const [ruleFlatFee, setRuleFlatFee] = useState('');
  const [ruleMinFee, setRuleMinFee] = useState('');
  const [ruleMaxFee, setRuleMaxFee] = useState('');
  const [ruleCurrency, setRuleCurrency] = useState('INR');
  const [ruleStartDate, setRuleStartDate] = useState('');
  const [ruleEndDate, setRuleEndDate] = useState('');
  const [ruleNotes, setRuleNotes] = useState('');
  const [savingRule, setSavingRule] = useState(false);
  const [confirmRuleOpen, setConfirmRuleOpen] = useState(false);
  const [pendingRuleToggle, setPendingRuleToggle] = useState<PendingRuleToggle | null>(null);
  const [togglingRule, setTogglingRule] = useState(false);

  // Settlements state
  const [settlements, setSettlements] = useState<SettlementItem[]>([]);
  const [loadingSettlements, setLoadingSettlements] = useState(true);
  const [settlementsError, setSettlementsError] = useState<string | null>(null);
  const [settlementModalId, setSettlementModalId] = useState<string | null>(null);
  const [utrReference, setUtrReference] = useState('');
  const [processingSettlement, setProcessingSettlement] = useState(false);
  const [confirmSettlementOpen, setConfirmSettlementOpen] = useState(false);
  const [pendingSettlementAction, setPendingSettlementAction] =
    useState<PendingSettlementAction | null>(null);

  // Manual settlement creation modal state
  const [createSettlementOpen, setCreateSettlementOpen] = useState(false);
  const [newSetInvoiceId, setNewSetInvoiceId] = useState('');
  const [newSetPartnerType, setNewSetPartnerType] = useState<'HOSPITAL' | 'HOTEL' | 'LOGISTICS'>('HOSPITAL');
  const [newSetPartnerId, setNewSetPartnerId] = useState('');
  const [newSetPartnerName, setNewSetPartnerName] = useState('');
  const [newSetGrossAmount, setNewSetGrossAmount] = useState('');
  const [newSetCommRate, setNewSetCommRate] = useState('');
  const [newSetNotes, setNewSetNotes] = useState('');
  const [creatingSettlement, setCreatingSettlement] = useState(false);

  const ruleNameId = useId();
  const ruleRateId = useId();
  const ruleFlatId = useId();
  const ruleMinId = useId();
  const ruleMaxId = useId();
  const ruleStartId = useId();
  const ruleEndId = useId();
  const ruleNotesId = useId();
  const utrRefId = useId();
  const payAmountId = useId();
  const payRefId = useId();
  const payDateId = useId();
  const payNotesId = useId();
  const claimNotesId = useId();
  const newSetPartnerIdInputId = useId();
  const newSetPartnerNameInputId = useId();
  const newSetGrossId = useId();
  const newSetRateId = useId();
  const newSetNotesId = useId();

  const currencyOptions = useMemo(
    () =>
      Object.keys(SUPPORTED_CURRENCIES).map((code) => ({
        value: code,
        label: `${code} — ${SUPPORTED_CURRENCIES[code].name}`,
      })),
    []
  );

  const fetchInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    setInvoicesError(null);
    try {
      const res = await fetch('/api/v1/finance/invoices');
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d.data) {
        setInvoicesError(translateApiError(d, tErrors, t('loadInvoicesFailed')));
        return;
      }
      setInvoices(d.data.invoices || []);
      setInvoiceSummary(d.data.summary || null);
      if (typeof d.data.summary?.pendingClaimsCount === 'number') {
        setPendingClaimsCount(d.data.summary.pendingClaimsCount);
      }
    } catch {
      setInvoicesError(t('loadInvoicesFailed'));
    } finally {
      setLoadingInvoices(false);
    }
  }, [t, tErrors]);

  const fetchClaims = useCallback(async () => {
    setLoadingClaims(true);
    setClaimsError(null);
    try {
      const res = await fetch('/api/v1/finance/claims');
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d.data) {
        setClaimsError(translateApiError(d, tErrors, t('loadClaimsFailed')));
        return;
      }
      setClaims(d.data.claims || []);
      setPendingClaimsCount(Number(d.data.summary?.pendingCount ?? 0));
    } catch {
      setClaimsError(t('loadClaimsFailed'));
    } finally {
      setLoadingClaims(false);
    }
  }, [t, tErrors]);

  const fetchRules = useCallback(async () => {
    setLoadingRules(true);
    setRulesError(null);
    try {
      const res = await fetch('/api/v1/finance/commission-rules');
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d.data) {
        setRulesError(translateApiError(d, tErrors, t('loadRulesFailed')));
        return;
      }
      setRules(d.data.rules || []);
      setPartners({
        hospitals: d.data.partners?.hospitals || [],
        hotels: d.data.partners?.hotels || [],
        referralPartners: d.data.partners?.referralPartners || [],
      });
    } catch {
      setRulesError(t('loadRulesFailed'));
    } finally {
      setLoadingRules(false);
    }
  }, [t, tErrors]);

  const fetchSettlements = useCallback(async () => {
    setLoadingSettlements(true);
    setSettlementsError(null);
    try {
      const res = await fetch('/api/v1/finance/settlements');
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d.data) {
        setSettlementsError(translateApiError(d, tErrors, t('loadSettlementsFailed')));
        return;
      }
      setSettlements(d.data.settlements || []);
    } catch {
      setSettlementsError(t('loadSettlementsFailed'));
    } finally {
      setLoadingSettlements(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => {
      void fetchInvoices();
      void fetchClaims();
      void fetchRules();
      void fetchSettlements();
    });
  }, [fetchInvoices, fetchClaims, fetchRules, fetchSettlements]);

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleCategory('HOSPITAL_SURGICAL');
    setRuleRate('12.5');
    setRulePartnerId('');
    setRuleFlatFee('');
    setRuleMinFee('');
    setRuleMaxFee('');
    setRuleCurrency('INR');
    setRuleStartDate('');
    setRuleEndDate('');
    setRuleNotes('');
  };

  const openEditRule = (rule: CommissionRuleItem) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.ruleName);
    setRuleCategory(rule.category);
    setRuleRate(String(rule.ratePercent));
    setRulePartnerId(rule.partnerId || '');
    setRuleFlatFee(rule.flatFee !== null && rule.flatFee !== undefined ? String(rule.flatFee) : '');
    setRuleMinFee(rule.minFee !== null && rule.minFee !== undefined ? String(rule.minFee) : '');
    setRuleMaxFee(rule.maxFee !== null && rule.maxFee !== undefined ? String(rule.maxFee) : '');
    setRuleCurrency(rule.currency || 'INR');
    setRuleStartDate(rule.startDate ? rule.startDate.slice(0, 10) : '');
    setRuleEndDate(rule.endDate ? rule.endDate.slice(0, 10) : '');
    setRuleNotes(rule.notes || '');
    setShowRuleForm(true);
  };

  const resolvePartnerName = (partnerId: string): string | undefined => {
    if (!partnerId) return undefined;
    return (
      partners.hospitals.find((p) => p.id === partnerId)?.name ||
      partners.hotels.find((p) => p.id === partnerId)?.name ||
      partners.referralPartners.find((p) => p.id === partnerId)?.name
    );
  };

  const handleSaveRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || ruleRate === '') {
      toast.error(t('fillRuleFields'));
      return;
    }
    setConfirmRuleOpen(true);
  };

  const executeSaveRule = async () => {
    setSavingRule(true);
    try {
      const selectedPartnerName = resolvePartnerName(rulePartnerId);
      const payload = {
        ...(editingRuleId ? { id: editingRuleId } : {}),
        ruleName: ruleName.trim(),
        category: ruleCategory,
        partnerId: rulePartnerId || null,
        partnerName: selectedPartnerName || null,
        ratePercent: parseFloat(ruleRate),
        flatFee: ruleFlatFee.trim() === '' ? null : parseFloat(ruleFlatFee),
        minFee: ruleMinFee.trim() === '' ? null : parseFloat(ruleMinFee),
        maxFee: ruleMaxFee.trim() === '' ? null : parseFloat(ruleMaxFee),
        currency: ruleCurrency,
        startDate: ruleStartDate.trim() || null,
        endDate: ruleEndDate.trim() || null,
        notes: ruleNotes.trim() || null,
      };

      const res = await fetch('/api/v1/finance/commission-rules', {
        method: editingRuleId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(editingRuleId ? t('ruleUpdated') : t('ruleSaved'));
        setShowRuleForm(false);
        resetRuleForm();
        await fetchRules();
      } else {
        toast.error(translateApiError(d, tErrors, t('ruleSaveFailed')));
      }
    } catch {
      toast.error(t('ruleNetworkError'));
    } finally {
      setSavingRule(false);
      setConfirmRuleOpen(false);
    }
  };

  const executeRuleToggle = async () => {
    if (!pendingRuleToggle) return;
    setTogglingRule(true);
    try {
      const res = pendingRuleToggle.nextActive
        ? await fetch('/api/v1/finance/commission-rules', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: pendingRuleToggle.rule.id, isActive: true }),
          })
        : await fetch(
            `/api/v1/finance/commission-rules?id=${encodeURIComponent(pendingRuleToggle.rule.id)}`,
            { method: 'DELETE' }
          );
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('ruleToggled'));
        await fetchRules();
      } else {
        toast.error(translateApiError(d, tErrors, t('ruleToggleFailed')));
      }
    } catch {
      toast.error(t('ruleToggleFailed'));
    } finally {
      setTogglingRule(false);
      setPendingRuleToggle(null);
    }
  };

  // Invoice actions
  const openPayModal = (inv: InvoiceItem) => {
    setPayingInvoice(inv);
    setPayAmount(Number(inv.balanceDue) > 0 ? Number(inv.balanceDue).toFixed(2) : '');
    setPayMethod('BANK_TRANSFER');
    setPayRef('');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayNotes('');
    setPayIdempotencyKey(generateClientIdempotencyKey(`admin-pay-${inv.id}`));
  };

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt < 0.01) {
      toast.error(t('fillRuleFields'));
      return;
    }
    setConfirmPayOpen(true);
  };

  const executeRecordInvoicePayment = async () => {
    if (!payingInvoice) return;
    setSavingPayment(true);
    try {
      const res = await fetch(
        `/api/v1/manager/invoices/${encodeURIComponent(payingInvoice.id)}/payments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': payIdempotencyKey || generateClientIdempotencyKey(`admin-pay-${payingInvoice.id}`),
          },
          body: JSON.stringify({
            amount: Number(payAmount),
            paymentMethod: payMethod,
            referenceNo: payRef.trim() || undefined,
            paidAt: payDate,
            notes: payNotes.trim() || undefined,
          }),
        }
      );
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('paymentRecorded', { invoiceNo: payingInvoice.invoiceNumber }));
        setPayingInvoice(null);
        await Promise.all([fetchInvoices(), fetchSettlements()]);
      } else {
        toast.error(translateApiError(d, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setSavingPayment(false);
      setConfirmPayOpen(false);
    }
  };

  const executeInvoiceStatusAction = async () => {
    if (!pendingInvoiceAction) return;
    setUpdatingInvoiceStatus(true);
    try {
      const res = await fetch(
        `/api/v1/manager/invoices/${encodeURIComponent(pendingInvoiceAction.invoice.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: pendingInvoiceAction.targetStatus }),
        }
      );
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(
          t('invoiceUpdated', {
            invoiceNo: pendingInvoiceAction.invoice.invoiceNumber,
            status: localizeEnumLabel(pendingInvoiceAction.targetStatus, tEnums, 'status'),
          })
        );
        await Promise.all([fetchInvoices(), fetchSettlements()]);
      } else {
        toast.error(translateApiError(d, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setUpdatingInvoiceStatus(false);
      setPendingInvoiceAction(null);
    }
  };

  // Claim review
  const executeClaimReview = async () => {
    if (!pendingClaimReview) return;
    if (pendingClaimReview.action === 'REJECT' && !claimReviewNotes.trim()) {
      toast.error(t('rejectNotesRequired'));
      return;
    }
    setSubmittingClaim(true);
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
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(
          pendingClaimReview.action === 'APPROVE' ? t('claimApproved') : t('claimRejected')
        );
        setPendingClaimReview(null);
        setClaimReviewNotes('');
        await Promise.all([fetchClaims(), fetchInvoices(), fetchSettlements()]);
      } else {
        toast.error(translateApiError(d, tErrors, t('claimActionFailed')));
      }
    } catch {
      toast.error(t('claimActionFailed'));
    } finally {
      setSubmittingClaim(false);
    }
  };

  // Settlements actions
  const executeSettlementStatusAction = async () => {
    if (!pendingSettlementAction) return;
    setProcessingSettlement(true);
    try {
      const res = await fetch('/api/v1/finance/settlements', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: pendingSettlementAction.settlement.id,
          status: pendingSettlementAction.targetStatus,
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(localizeEnumLabel(pendingSettlementAction.targetStatus, tEnums, 'status'));
        await fetchSettlements();
      } else {
        toast.error(translateApiError(d, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setProcessingSettlement(false);
      setPendingSettlementAction(null);
    }
  };

  const handleProcessSettlement = (id: string) => {
    setSettlementModalId(id);
    setUtrReference('');
  };

  const submitSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlementModalId || !utrReference.trim()) {
      toast.error(t('enterUtrError'));
      return;
    }
    setConfirmSettlementOpen(true);
  };

  const executeSettlement = async () => {
    if (!settlementModalId || !utrReference.trim()) return;
    setProcessingSettlement(true);
    try {
      const res = await fetch('/api/v1/finance/settlements', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: settlementModalId,
          status: 'PROCESSED',
          paymentReference: utrReference.trim(),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('payoutProcessed'));
        setSettlementModalId(null);
        setUtrReference('');
        await fetchSettlements();
      } else {
        toast.error(translateApiError(d, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setProcessingSettlement(false);
      setConfirmSettlementOpen(false);
    }
  };

  const selectedSettlement = settlements.find((s) => s.id === settlementModalId) ?? null;
  const eligibleSettlementInvoices = useMemo(
    () => invoices.filter((inv) => !['DRAFT', 'CANCELLED', 'REFUNDED'].includes(inv.status)),
    [invoices]
  );
  const selectedNewSetInvoice = useMemo(
    () => eligibleSettlementInvoices.find((inv) => inv.id === newSetInvoiceId) ?? null,
    [eligibleSettlementInvoices, newSetInvoiceId]
  );

  const openCreateSettlementModal = () => {
    const firstInv = eligibleSettlementInvoices[0] ?? null;
    setNewSetInvoiceId(firstInv?.id ?? '');
    setNewSetPartnerType('HOSPITAL');
    setNewSetPartnerId(partners.hospitals[0]?.id ?? '');
    setNewSetPartnerName('');
    setNewSetGrossAmount(
      firstInv
        ? String(
            firstInv.subtotal !== undefined && Number(firstInv.subtotal) > 0
              ? Number(firstInv.subtotal)
              : Number(firstInv.totalAmount)
          )
        : ''
    );
    setNewSetCommRate('');
    setNewSetNotes('');
    setCreateSettlementOpen(true);
  };

  const handleCreateSettlementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSetInvoiceId || !selectedNewSetInvoice) {
      toast.error('Please select an issued invoice.');
      return;
    }
    const trimmedPartnerId = newSetPartnerId.trim();
    if (!trimmedPartnerId) {
      toast.error('Please select or enter a partner.');
      return;
    }
    const payload: Record<string, unknown> = {
      invoiceId: newSetInvoiceId,
      partnerType: newSetPartnerType,
      partnerId: trimmedPartnerId,
    };
    if (newSetPartnerName.trim()) {
      payload.partnerName = newSetPartnerName.trim();
    }
    if (newSetGrossAmount.trim()) {
      const grossNum = Number(newSetGrossAmount);
      if (!Number.isFinite(grossNum) || grossNum <= 0) {
        toast.error('Gross amount must be greater than zero.');
        return;
      }
      if (grossNum > Number(selectedNewSetInvoice.totalAmount) + 0.01) {
        toast.error(
          `Gross amount cannot exceed invoice total (${formatExactMoney(
            Number(selectedNewSetInvoice.totalAmount),
            selectedNewSetInvoice.currency || 'INR',
            intlTag
          )}).`
        );
        return;
      }
      payload.grossAmount = grossNum;
    }
    if (newSetCommRate.trim()) {
      const rateNum = Number(newSetCommRate);
      if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
        toast.error('Commission rate must be between 0 and 100.');
        return;
      }
      payload.commissionRate = rateNum;
    }
    if (newSetNotes.trim()) {
      payload.notes = newSetNotes.trim();
    }

    setCreatingSettlement(true);
    try {
      const res = await fetch('/api/v1/finance/settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(
          `Settlement ${d.data?.settlement?.settlementNumber || ''} created.`
        );
        setCreateSettlementOpen(false);
        await fetchSettlements();
      } else {
        toast.error(translateApiError(d, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setCreatingSettlement(false);
    }
  };

  const summaryCurrency = invoiceSummary?.reportingCurrency || 'INR';

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbBilling') },
        ]}
      />

      {invoiceSummary && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md" className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('summaryBilledTitle')}</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900">
                <PriceTag amountInINR={invoiceSummary.totalBilled} sourceCurrency={summaryCurrency} size="inherit" showCode />
              </div>
              <span className="text-xs text-surface-500 block">{t('summaryBilledSub', { currency: summaryCurrency })}</span>
            </Card>

            <Card padding="md" className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('summaryCommissionTitle')}</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-primary-800">
                <PriceTag
                  amountInINR={invoiceSummary.totalCommission}
                  sourceCurrency={summaryCurrency}
                  size="inherit"
                  showCode
                  className="text-primary-800"
                />
              </div>
              <span className="text-xs text-surface-500 block">{t('summaryCommissionSub')}</span>
            </Card>

            <Card padding="md" className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('summaryCollectedTitle')}</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-success-700">
                <PriceTag
                  amountInINR={invoiceSummary.totalPaid}
                  sourceCurrency={summaryCurrency}
                  size="inherit"
                  showCode
                  className="text-success-700"
                />
              </div>
              <span className="text-xs text-surface-500 block">{t('summaryCollectedSub')}</span>
            </Card>

            <Card padding="md" className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">{t('summaryOutstandingTitle')}</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-warning-700">
                <PriceTag
                  amountInINR={invoiceSummary.totalOutstanding}
                  sourceCurrency={summaryCurrency}
                  size="inherit"
                  showCode
                  className="text-warning-700"
                />
              </div>
              <span className="text-xs text-surface-500 block">{t('summaryOutstandingSub')}</span>
            </Card>
          </div>
          {Boolean(invoiceSummary.draftCount && invoiceSummary.draftCount > 0) && (
            <p className="text-xs text-surface-500">
              {t('draftNote', { count: invoiceSummary.draftCount ?? 0 })}
            </p>
          )}
        </div>
      )}

      {/* Main Tabs Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Tabs
          tabs={[
            { id: 'overview', label: t('tabOverview'), icon: <Receipt className="w-4 h-4" aria-hidden="true" /> },
            {
              id: 'claims',
              label: t('tabClaims'),
              icon: <FileCheck2 className="w-4 h-4" aria-hidden="true" />,
              badge: pendingClaimsCount > 0 ? pendingClaimsCount : undefined,
            },
            { id: 'rules', label: t('tabRules'), icon: <Settings className="w-4 h-4" aria-hidden="true" /> },
            { id: 'settlements', label: t('tabSettlements'), icon: <Scale className="w-4 h-4" aria-hidden="true" /> },
          ]}
          activeTab={activeTab}
          onChange={(id) => setActiveTab(id as 'overview' | 'claims' | 'rules' | 'settlements')}
        />

        <Link
          href="/admin/billing/create"
          className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-medium border border-primary-700/20 shadow-2xs transition-colors shrink-0"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>{t('createInvoiceBtn')}</span>
        </Link>
      </div>

      {/* Tab 1: Invoices */}
      {activeTab === 'overview' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('overviewHeading')}</h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('overviewSub')}</p>
            </div>

            {invoicesError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{invoicesError}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void fetchInvoices()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : loadingInvoices ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : invoices.length === 0 ? (
              <EmptyState icon={<Receipt className="w-6 h-6" aria-hidden="true" />} title={t('noInvoices')} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('thInvoiceNo')}</TableHead>
                    <TableHead className="px-4">{t('thPatientCountry')}</TableHead>
                    <TableHead className="px-4">{t('thMilestoneType')}</TableHead>
                    <TableHead className="px-4">{t('thTotalAmount')}</TableHead>
                    <TableHead className="px-4">{t('thPlatformFee')}</TableHead>
                    <TableHead className="px-4">{t('thStatus')}</TableHead>
                    <TableHead className="px-4">{t('thIssuedDate')}</TableHead>
                    <TableHead align="end" className="px-4">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {invoices.map((inv) => {
                    const canMarkSent = inv.status === 'DRAFT';
                    const canPay = ['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) && Number(inv.balanceDue) > 0;
                    const canCancel = ['DRAFT', 'SENT', 'OVERDUE'].includes(inv.status) && Number(inv.paidAmount) <= 0;
                    const canRefund = inv.status === 'PAID' || (['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) && Number(inv.paidAmount) > 0);
                    return (
                      <TableRow key={inv.id}>
                        <TableCell dataLabel={t('thInvoiceNo')} numeric className="px-4 py-3.5 font-mono font-semibold text-primary-700">
                          {inv.invoiceNumber}
                        </TableCell>
                        <TableCell dataLabel={t('thPatientCountry')} className="px-4 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-900 block">
                              {inv.case?.patient?.user?.fullName || t('patientFallback')}
                            </span>
                            <span className="text-xs text-surface-500 block">{inv.case?.patient?.nationality}</span>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thMilestoneType')} className="px-4 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-800 block">
                              {inv.milestoneName || getInvoiceTypeLabel(inv.invoiceType)}
                            </span>
                            <span className="text-xs text-surface-500 block">
                              {t('hospitalLinePrefix', { name: inv.hospital?.name || t('networkFallback') })}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thTotalAmount')} numeric className="px-4 py-3.5 whitespace-nowrap">
                          <PriceTag amountInINR={Number(inv.totalAmount)} sourceCurrency={inv.currency || 'USD'} size="sm" showCode />
                        </TableCell>
                        <TableCell dataLabel={t('thPlatformFee')} numeric className="px-4 py-3.5 whitespace-nowrap">
                          <PriceTag
                            amountInINR={
                              Number(inv.commissionAmount || 0) +
                              Number(inv.hotelCommissionAmount || 0) +
                              Number(inv.facilitationFeeAmount || 0)
                            }
                            sourceCurrency={inv.currency || 'USD'}
                            size="sm"
                            showCode
                            className="text-primary-700"
                          />
                        </TableCell>
                        <TableCell dataLabel={t('thStatus')} className="px-4 py-3.5">
                          <StatusBadge status={inv.status} />
                        </TableCell>
                        <TableCell dataLabel={t('thIssuedDate')} numeric className="px-4 py-3.5 text-xs text-surface-600 whitespace-nowrap">
                          {inv.issuedAt ? formatLocalizedDate(inv.issuedAt, locale, 'short') : '—'}
                        </TableCell>
                        <TableCell dataLabel={t('thActions')} align="end" className="px-4 py-3.5">
                          {(() => {
                            const actionItems: RowActionItem[] = [];
                            if (canPay) {
                              actionItems.push({
                                key: 'pay',
                                label: t('actionRecordPayment'),
                                icon: <DollarSign className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                onClick: () => openPayModal(inv),
                              });
                            }
                            if (canMarkSent) {
                              actionItems.push({
                                key: 'send',
                                label: t('actionMarkSent'),
                                icon: <Send className="w-4 h-4 text-surface-600" />,
                                onClick: () => setPendingInvoiceAction({ invoice: inv, targetStatus: 'SENT' }),
                              });
                            }
                            if (canRefund) {
                              actionItems.push({
                                key: 'refund',
                                label: t('actionRefund'),
                                icon: <RotateCcw className="w-4 h-4 text-warning-700" />,
                                dividerBefore: actionItems.length > 0,
                                onClick: () => setPendingInvoiceAction({ invoice: inv, targetStatus: 'REFUNDED' }),
                              });
                            }
                            if (canCancel) {
                              actionItems.push({
                                key: 'cancel',
                                label: t('actionCancel'),
                                icon: <XCircle className="w-4 h-4 text-danger-600" />,
                                variant: 'danger',
                                dividerBefore: !canRefund && actionItems.length > 0,
                                onClick: () => setPendingInvoiceAction({ invoice: inv, targetStatus: 'CANCELLED' }),
                              });
                            }
                            return (
                              <RowActionsMenu
                                items={actionItems}
                                ariaLabel={`${t('thActions')} — ${inv.invoiceNumber}`}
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

      {/* Tab 2: Payment Claims */}
      {activeTab === 'claims' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('claimsHeading')}</h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('claimsSub')}</p>
            </div>

            {claimsError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{claimsError}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void fetchClaims()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : loadingClaims ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : claims.length === 0 ? (
              <EmptyState icon={<FileCheck2 className="w-6 h-6" aria-hidden="true" />} title={t('noClaims')} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('thClaimRef')}</TableHead>
                    <TableHead className="px-4">{t('thPatientCountry')}</TableHead>
                    <TableHead className="px-4">{t('thTarget')}</TableHead>
                    <TableHead className="px-4">{t('thTotalAmount')}</TableHead>
                    <TableHead className="px-4">{t('thMethod')}</TableHead>
                    <TableHead className="px-4">{t('thStatus')}</TableHead>
                    <TableHead className="px-4">{t('thSubmitted')}</TableHead>
                    <TableHead align="end" className="px-4">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {claims.map((claim) => (
                    <TableRow key={claim.id}>
                      <TableCell dataLabel={t('thClaimRef')} className="px-4 py-3.5 font-mono text-xs text-surface-900">
                        {claim.referenceNo || '—'}
                      </TableCell>
                      <TableCell dataLabel={t('thPatientCountry')} className="px-4 py-3.5">
                        <span className="font-medium text-surface-900">
                          {claim.patient?.user?.fullName || t('patientFallback')}
                        </span>
                      </TableCell>
                      <TableCell dataLabel={t('thTarget')} className="px-4 py-3.5 font-mono text-xs text-primary-700">
                        {claim.invoice?.invoiceNumber || claim.medicalBill?.billNumber || `#${claim.caseId.slice(-6)}`}
                      </TableCell>
                      <TableCell dataLabel={t('thTotalAmount')} numeric className="px-4 py-3.5 whitespace-nowrap">
                        <PriceTag amountInINR={Number(claim.amount)} sourceCurrency={claim.currency || 'USD'} size="sm" showCode />
                      </TableCell>
                      <TableCell dataLabel={t('thMethod')} className="px-4 py-3.5 text-xs text-surface-700">
                        {localizeEnumLabel(claim.paymentMethod, tEnums, 'label')}
                      </TableCell>
                      <TableCell dataLabel={t('thStatus')} className="px-4 py-3.5">
                        <StatusBadge status={claim.status} />
                      </TableCell>
                      <TableCell dataLabel={t('thSubmitted')} numeric className="px-4 py-3.5 text-xs text-surface-600 whitespace-nowrap">
                        {formatLocalizedDate(claim.createdAt, locale, 'short')}
                      </TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-4 py-3.5">
                        {claim.status === 'PENDING_VERIFICATION' ? (
                          <RowActionsMenu
                            ariaLabel={`${t('thActions')} — ${claim.referenceNo || claim.id}`}
                            items={[
                              {
                                key: 'approve',
                                label: t('approveBtn'),
                                icon: <FileCheck2 className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                onClick: () => {
                                  setClaimReviewNotes('');
                                  setPendingClaimReview({ claim, action: 'APPROVE' });
                                },
                              },
                              {
                                key: 'reject',
                                label: t('rejectBtn'),
                                icon: <XCircle className="w-4 h-4 text-danger-600" />,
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
                          <span className="text-xs text-surface-500">{claim.reviewNotes || '—'}</span>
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

      {/* Tab 3: Commission Rules Configurator */}
      {activeTab === 'rules' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('rulesHeading')}</h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('rulesSub')}</p>
              </div>

              <Button
                size="sm"
                onClick={() => {
                  if (showRuleForm) {
                    setShowRuleForm(false);
                    resetRuleForm();
                  } else {
                    resetRuleForm();
                    setShowRuleForm(true);
                  }
                }}
              >
                <PlusCircle className="w-3.5 h-3.5 me-1" aria-hidden="true" />
                {showRuleForm ? t('closeFormBtn') : t('addRuleBtn')}
              </Button>
            </div>

            {showRuleForm && (
              <div className="px-5 py-5 border-b border-surface-200 bg-white">
                <form onSubmit={handleSaveRuleSubmit} className="space-y-4 text-sm animate-scale-in">
                  <span className="font-semibold text-surface-900 text-[15px] block">
                    {editingRuleId ? t('editRuleHeading') : t('newRuleHeading')}
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label htmlFor={ruleNameId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelRuleName')}
                      </label>
                      <input
                        id={ruleNameId}
                        type="text"
                        value={ruleName}
                        onChange={(e) => setRuleName(e.target.value)}
                        placeholder={t('placeholderRuleName')}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                        required
                      />
                    </div>

                    <Select
                      label={t('labelCategory')}
                      value={ruleCategory}
                      onChange={(val) => setRuleCategory(val)}
                      options={[
                        { value: 'HOSPITAL_SURGICAL', label: t('ruleCategories.HOSPITAL_SURGICAL') },
                        { value: 'HOTEL_ACCOMMODATION', label: t('ruleCategories.HOTEL_ACCOMMODATION') },
                        { value: 'LOGISTICS_TRANSFER', label: t('ruleCategories.LOGISTICS_TRANSFER') },
                        { value: 'FACILITATION_FEE', label: t('ruleCategories.FACILITATION_FEE') },
                        { value: 'AFFILIATE_BROKER', label: t('ruleCategories.AFFILIATE_BROKER') },
                      ]}
                    />

                    <Select
                      label={t('labelSpecificPartner')}
                      searchable
                      value={rulePartnerId}
                      onChange={(val) => setRulePartnerId(val)}
                      options={[
                        { value: '', label: t('globalDefaultOption') },
                        ...partners.hospitals.map((h) => ({
                          value: h.id,
                          label: h.name,
                          description: t('optgroupHospitals'),
                        })),
                        ...partners.hotels.map((h) => ({
                          value: h.id,
                          label: h.name,
                          description: t('optgroupHotels'),
                        })),
                        ...partners.referralPartners.map((p) => ({
                          value: p.id,
                          label: p.name,
                          description: t('optgroupReferrals'),
                        })),
                      ]}
                    />

                    <div>
                      <label htmlFor={ruleRateId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelCommissionRate')}
                      </label>
                      <input
                        id={ruleRateId}
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={ruleRate}
                        onChange={(e) => setRuleRate(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-semibold text-surface-900 focus:outline-none focus:border-primary-600 tabular-nums"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label htmlFor={ruleFlatId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelFlatFee')}
                      </label>
                      <input
                        id={ruleFlatId}
                        type="number"
                        step="0.01"
                        min="0"
                        value={ruleFlatFee}
                        onChange={(e) => setRuleFlatFee(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div>
                      <label htmlFor={ruleMinId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelMinFee')}
                      </label>
                      <input
                        id={ruleMinId}
                        type="number"
                        step="0.01"
                        min="0"
                        value={ruleMinFee}
                        onChange={(e) => setRuleMinFee(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div>
                      <label htmlFor={ruleMaxId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelMaxFee')}
                      </label>
                      <input
                        id={ruleMaxId}
                        type="number"
                        step="0.01"
                        min="0"
                        value={ruleMaxFee}
                        onChange={(e) => setRuleMaxFee(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <Select
                      label={t('labelCurrency')}
                      searchable
                      value={ruleCurrency}
                      onChange={(val) => setRuleCurrency(val)}
                      options={currencyOptions}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor={ruleStartId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelStartDate')}
                      </label>
                      <input
                        id={ruleStartId}
                        type="date"
                        value={ruleStartDate}
                        onChange={(e) => setRuleStartDate(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div>
                      <label htmlFor={ruleEndId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelEndDate')}
                      </label>
                      <input
                        id={ruleEndId}
                        type="date"
                        value={ruleEndDate}
                        onChange={(e) => setRuleEndDate(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div>
                      <label htmlFor={ruleNotesId} className="block text-xs font-semibold text-surface-600 mb-1">
                        {t('labelNotes')}
                      </label>
                      <input
                        id={ruleNotesId}
                        type="text"
                        value={ruleNotes}
                        onChange={(e) => setRuleNotes(e.target.value)}
                        placeholder={t('placeholderNotes')}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setShowRuleForm(false);
                        resetRuleForm();
                      }}
                    >
                      {t('cancelBtn')}
                    </Button>
                    <Button type="submit" size="sm" isLoading={savingRule} disabled={savingRule}>
                      {editingRuleId ? t('updateRuleBtn') : t('saveRuleBtn')}
                    </Button>
                  </div>
                </form>
              </div>
            )}

            {rulesError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{rulesError}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void fetchRules()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : loadingRules ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : rules.length === 0 ? (
              <EmptyState icon={<Settings className="w-6 h-6" aria-hidden="true" />} title={t('noRules')} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('thRuleName')}</TableHead>
                    <TableHead className="px-4">{t('labelCategory')}</TableHead>
                    <TableHead className="px-4">{t('thScopePartner')}</TableHead>
                    <TableHead align="end" className="px-4">{t('thPlatformFeePct')}</TableHead>
                    <TableHead className="px-4">{t('thFeeLimits')}</TableHead>
                    <TableHead className="px-4">{t('thEffectiveWindow')}</TableHead>
                    <TableHead className="px-4">{t('thStatus')}</TableHead>
                    <TableHead align="end" className="px-4">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {rules.map((r) => {
                    const feeParts: string[] = [];
                    if (r.flatFee !== null && r.flatFee !== undefined) feeParts.push(`+${r.currency} ${Number(r.flatFee)}`);
                    if (r.minFee !== null && r.minFee !== undefined) feeParts.push(`≥${Number(r.minFee)}`);
                    if (r.maxFee !== null && r.maxFee !== undefined) feeParts.push(`≤${Number(r.maxFee)}`);
                    const windowLabel =
                      r.startDate || r.endDate
                        ? `${r.startDate ? formatLocalizedDate(r.startDate, locale, 'short') : '—'} → ${
                            r.endDate ? formatLocalizedDate(r.endDate, locale, 'short') : '—'
                          }`
                        : '—';
                    return (
                      <TableRow key={r.id}>
                        <TableCell dataLabel={t('thRuleName')} className="px-4 py-3.5">
                          <span className="font-medium text-surface-900 block">{r.ruleName}</span>
                          {r.notes && <span className="text-xs text-surface-500 block">{r.notes}</span>}
                        </TableCell>
                        <TableCell dataLabel={t('labelCategory')} className="px-4 py-3.5 font-medium text-primary-800">
                          {getRuleCategoryLabel(r.category)}
                        </TableCell>
                        <TableCell dataLabel={t('thScopePartner')} className="px-4 py-3.5 text-surface-700">
                          {r.partnerName ? (
                            <span className="font-medium text-surface-900">{r.partnerName}</span>
                          ) : (
                            <span className="text-surface-500">{t('globalDefaultBadge')}</span>
                          )}
                        </TableCell>
                        <TableCell dataLabel={t('thPlatformFeePct')} align="end" numeric className="px-4 py-3.5 font-semibold text-primary-700">
                          {r.ratePercent}%
                        </TableCell>
                        <TableCell dataLabel={t('thFeeLimits')} className="px-4 py-3.5 text-xs text-surface-600 tabular-nums whitespace-nowrap">
                          {feeParts.length > 0 ? feeParts.join(' · ') : r.currency}
                        </TableCell>
                        <TableCell dataLabel={t('thEffectiveWindow')} className="px-4 py-3.5 text-xs text-surface-600 tabular-nums whitespace-nowrap">
                          {windowLabel}
                        </TableCell>
                        <TableCell dataLabel={t('thStatus')} className="px-4 py-3.5">
                          {r.isActive ? (
                            <span className="inline-flex items-center gap-1 text-success-800 font-semibold text-xs px-2 py-0.5 rounded bg-success-50 border border-success-200">
                              {t('ruleActive')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-surface-600 font-semibold text-xs px-2 py-0.5 rounded bg-surface-100 border border-surface-300">
                              {t('inactiveBadge')}
                            </span>
                          )}
                        </TableCell>
                        <TableCell dataLabel={t('thActions')} align="end" className="px-4 py-3.5">
                          <RowActionsMenu
                            ariaLabel={`${t('thActions')} — ${r.partnerName || r.id}`}
                            items={[
                              {
                                key: 'edit',
                                label: t('actionEdit'),
                                icon: <Pencil className="w-4 h-4 text-surface-500" />,
                                onClick: () => openEditRule(r),
                              },
                              {
                                key: 'toggle',
                                label: r.isActive ? t('actionDeactivate') : t('actionActivate'),
                                icon: <Settings className="w-4 h-4 text-surface-500" />,
                                variant: r.isActive ? 'danger' : 'primary',
                                dividerBefore: true,
                                onClick: () => setPendingRuleToggle({ rule: r, nextActive: !r.isActive }),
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
        </TabPanel>
      )}

      {/* Tab 4: Partner Settlements & Payouts */}
      {activeTab === 'settlements' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('settlementsHeading')}</h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">{t('settlementsSub')}</p>
              </div>
              <Button
                size="sm"
                onClick={openCreateSettlementModal}
                disabled={eligibleSettlementInvoices.length === 0}
                title={eligibleSettlementInvoices.length === 0 ? 'No issued invoices available' : undefined}
              >
                <PlusCircle className="w-3.5 h-3.5 me-1" aria-hidden="true" />
                <span>Create Settlement</span>
              </Button>
            </div>

            {settlementsError ? (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm text-surface-700">{settlementsError}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void fetchSettlements()}>
                  {t('retryBtn')}
                </Button>
              </div>
            ) : loadingSettlements ? (
              <div className="p-6">
                <PageLoader />
              </div>
            ) : settlements.length === 0 ? (
              <EmptyState icon={<Scale className="w-6 h-6" aria-hidden="true" />} title={t('noSettlements')} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-4">{t('thVoucherNo')}</TableHead>
                    <TableHead className="px-4">{t('thPartnerType')}</TableHead>
                    <TableHead className="px-4">{t('thInvoiceStatus')}</TableHead>
                    <TableHead className="px-4">{t('thGrossBilled')}</TableHead>
                    <TableHead className="px-4">{t('thPlatformFee')}</TableHead>
                    <TableHead className="px-4">{t('thNetPayout')}</TableHead>
                    <TableHead className="px-4">{t('thStatus')}</TableHead>
                    <TableHead align="end" className="px-4">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {settlements.map((s) => {
                    const rowCurrency = s.currency || 'INR';
                    const invStatus = s.invoice?.status;
                    const invoiceIsPaid = invStatus === 'PAID';
                    return (
                      <TableRow key={s.id}>
                        <TableCell dataLabel={t('thVoucherNo')} numeric className="px-4 py-3.5 font-mono font-semibold text-primary-700">
                          {s.settlementNumber}
                        </TableCell>
                        <TableCell dataLabel={t('thPartnerType')} className="px-4 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-900 block">{s.partnerName}</span>
                            <span className="text-xs text-surface-500 block">{getPartnerTypeLabel(s.partnerType)}</span>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thInvoiceStatus')} className="px-4 py-3.5">
                          <div className="space-y-1">
                            <span className="text-xs font-mono text-surface-600 block">
                              {s.invoice?.invoiceNumber || '—'}
                            </span>
                            {invStatus && <StatusBadge status={invStatus} />}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thGrossBilled')} numeric className="px-4 py-3.5 whitespace-nowrap">
                          <PriceTag amountInINR={Number(s.grossAmount)} sourceCurrency={rowCurrency} size="sm" showCode />
                        </TableCell>
                        <TableCell dataLabel={t('thPlatformFee')} numeric className="px-4 py-3.5 font-semibold text-primary-800 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 flex-wrap">
                            <PriceTag amountInINR={Number(s.commissionAmount)} sourceCurrency={rowCurrency} size="sm" />
                            <span className="text-xs text-surface-600 tabular-nums">({s.commissionRate}%)</span>
                          </span>
                        </TableCell>
                        <TableCell dataLabel={t('thNetPayout')} numeric className="px-4 py-3.5 whitespace-nowrap">
                          <PriceTag
                            amountInINR={Number(s.netPayable)}
                            sourceCurrency={rowCurrency}
                            size="sm"
                            showCode
                            className="text-success-700"
                          />
                        </TableCell>
                        <TableCell dataLabel={t('thStatus')} className="px-4 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <StatusBadge status={s.status} />
                            {s.paymentReference && (
                              <span className="block text-xs font-mono text-surface-500 mt-0.5">
                                {t('refPrefix', { ref: s.paymentReference })}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thActions')} align="end" className="px-4 py-3.5">
                          <div className="flex flex-col items-end gap-1">
                            {(() => {
                              const items: RowActionItem[] = [];
                              if (s.status === 'PENDING' || s.status === 'DISPUTED') {
                                items.push({
                                  key: 'approve',
                                  label: t('actionApprove'),
                                  icon: <FileCheck2 className="w-4 h-4 text-primary-600" />,
                                  variant: 'primary',
                                  disabled: processingSettlement,
                                  onClick: () => setPendingSettlementAction({ settlement: s, targetStatus: 'APPROVED' }),
                                });
                              }
                              if (s.status === 'APPROVED') {
                                items.push({
                                  key: 'record-utr',
                                  label: t('recordUtrBtn'),
                                  icon: <DollarSign className="w-4 h-4 text-primary-600" />,
                                  variant: 'primary',
                                  disabled: !invoiceIsPaid || processingSettlement,
                                  onClick: () => handleProcessSettlement(s.id),
                                });
                              }
                              if (s.status === 'PENDING' || s.status === 'APPROVED') {
                                items.push({
                                  key: 'dispute',
                                  label: t('actionDispute'),
                                  icon: <AlertCircle className="w-4 h-4 text-danger-600" />,
                                  variant: 'danger',
                                  dividerBefore: items.length > 0,
                                  disabled: processingSettlement,
                                  onClick: () => setPendingSettlementAction({ settlement: s, targetStatus: 'DISPUTED' }),
                                });
                              }
                              return (
                                <RowActionsMenu
                                  items={items}
                                  ariaLabel={`${t('thActions')} — ${s.settlementNumber}`}
                                  disabled={processingSettlement}
                                />
                              );
                            })()}
                            {s.status === 'APPROVED' && !invoiceIsPaid && (
                              <span className="text-xs text-warning-700">{t('settlementNotPaidHint')}</span>
                            )}
                          </div>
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

      {/* Invoice Payment Modal */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => {
          setConfirmPayOpen(false);
          setPayingInvoice(null);
        }}
        preventClose={savingPayment || confirmPayOpen}
        title={t('payModalTitle')}
        subtitle={
          payingInvoice
            ? t('payModalSubtitle', {
                invoiceNo: payingInvoice.invoiceNumber,
                due: formatExactMoney(Number(payingInvoice.balanceDue), payingInvoice.currency || 'INR', intlTag),
              })
            : undefined
        }
        maxWidth="md"
      >
        {payingInvoice && (
          <form onSubmit={handlePaySubmit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor={payAmountId} className="block text-xs font-semibold text-surface-600">
                {t('amountLabel', { currency: payingInvoice.currency || 'INR' })}
              </label>
              <input
                id={payAmountId}
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums focus:outline-none focus:border-primary-600"
              />
            </div>

            <Select
              label={t('methodLabel')}
              value={payMethod}
              onChange={(val) => setPayMethod(val)}
              options={[
                { value: 'BANK_TRANSFER', label: t('methods.BANK_TRANSFER') },
                { value: 'INTERNATIONAL_WIRE', label: t('methods.INTERNATIONAL_WIRE') },
                { value: 'CARD', label: t('methods.CARD') },
                { value: 'UPI', label: t('methods.UPI') },
                { value: 'CASH', label: t('methods.CASH') },
              ]}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor={payRefId} className="block text-xs font-semibold text-surface-600">
                  {t('refLabel')}
                </label>
                <input
                  id={payRefId}
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder={t('refPlaceholder')}
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-mono focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={payDateId} className="block text-xs font-semibold text-surface-600">
                  {t('paidAtLabel')}
                </label>
                <input
                  id={payDateId}
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor={payNotesId} className="block text-xs font-semibold text-surface-600">
                {t('notesLabel')}
              </label>
              <textarea
                id={payNotesId}
                rows={2}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setPayingInvoice(null)}>
                {t('cancelBtn')}
              </Button>
              <Button type="submit" isLoading={savingPayment}>
                {t('submitPayBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Claim Review Modal */}
      <Modal
        open={Boolean(pendingClaimReview)}
        onClose={() => {
          setPendingClaimReview(null);
          setClaimReviewNotes('');
        }}
        preventClose={submittingClaim}
        title={pendingClaimReview?.action === 'REJECT' ? t('rejectClaimTitle') : t('approveClaimTitle')}
        subtitle={
          pendingClaimReview
            ? t(pendingClaimReview.action === 'REJECT' ? 'rejectClaimMsg' : 'approveClaimMsg', {
                amount: formatExactMoney(
                  Number(pendingClaimReview.claim.amount),
                  pendingClaimReview.claim.currency || 'USD',
                  intlTag
                ),
                ref: pendingClaimReview.claim.referenceNo || '—',
              })
            : undefined
        }
        maxWidth="md"
      >
        {pendingClaimReview && (
          <div className="space-y-4">
            <div className="space-y-1">
              <label htmlFor={claimNotesId} className="block text-xs font-semibold text-surface-600">
                {t('reviewNotesLabel')}
                {pendingClaimReview.action === 'REJECT' && <span className="text-danger-600"> *</span>}
              </label>
              <textarea
                id={claimNotesId}
                rows={3}
                value={claimReviewNotes}
                onChange={(e) => setClaimReviewNotes(e.target.value)}
                placeholder={t('reviewNotesPlaceholder')}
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
                {t('cancelBtn')}
              </Button>
              <Button
                type="button"
                variant={pendingClaimReview.action === 'REJECT' ? 'danger' : 'primary'}
                isLoading={submittingClaim}
                onClick={() => void executeClaimReview()}
              >
                {pendingClaimReview.action === 'REJECT' ? t('rejectBtn') : t('approveBtn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Manual Create Settlement Modal */}
      <Modal
        open={createSettlementOpen}
        onClose={() => setCreateSettlementOpen(false)}
        preventClose={creatingSettlement}
        title="Create Partner Settlement"
        subtitle="Manually generate a pending payout voucher linked to an issued invoice."
        maxWidth="md"
      >
        <form onSubmit={(e) => void handleCreateSettlementSubmit(e)} className="space-y-4">
          <Select
            label="Issued Invoice"
            searchable
            required
            value={newSetInvoiceId}
            onChange={(val) => {
              setNewSetInvoiceId(val);
              const inv = eligibleSettlementInvoices.find((i) => i.id === val);
              if (inv) {
                setNewSetGrossAmount(
                  String(
                    inv.subtotal !== undefined && Number(inv.subtotal) > 0
                      ? Number(inv.subtotal)
                      : Number(inv.totalAmount)
                  )
                );
              }
            }}
            options={eligibleSettlementInvoices.map((inv) => ({
              value: inv.id,
              label: `${inv.invoiceNumber} — ${inv.case?.patient?.user?.fullName || t('patientFallback')} (${formatExactMoney(Number(inv.totalAmount), inv.currency || 'INR', intlTag)})`,
            }))}
          />

          <Select
            label="Partner Type"
            value={newSetPartnerType}
            onChange={(val) => {
              const nextType = val as 'HOSPITAL' | 'HOTEL' | 'LOGISTICS';
              setNewSetPartnerType(nextType);
              setNewSetPartnerName('');
              if (nextType === 'HOSPITAL') {
                setNewSetPartnerId(partners.hospitals[0]?.id ?? '');
              } else if (nextType === 'HOTEL') {
                setNewSetPartnerId(partners.hotels[0]?.id ?? '');
              } else {
                setNewSetPartnerId('');
              }
            }}
            options={[
              { value: 'HOSPITAL', label: getPartnerTypeLabel('HOSPITAL') },
              { value: 'HOTEL', label: getPartnerTypeLabel('HOTEL') },
              { value: 'LOGISTICS', label: getPartnerTypeLabel('LOGISTICS') },
            ]}
          />

          {newSetPartnerType === 'HOSPITAL' ? (
            <Select
              label="Hospital Partner"
              searchable
              required
              value={newSetPartnerId}
              onChange={(val) => setNewSetPartnerId(val)}
              options={partners.hospitals.map((h) => ({ value: h.id, label: h.name }))}
            />
          ) : newSetPartnerType === 'HOTEL' ? (
            <Select
              label="Hotel Partner"
              searchable
              required
              value={newSetPartnerId}
              onChange={(val) => setNewSetPartnerId(val)}
              options={partners.hotels.map((h) => ({ value: h.id, label: h.name }))}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor={newSetPartnerIdInputId} className="block text-xs font-semibold text-surface-600">
                  Logistics Partner ID <span className="text-danger-600">*</span>
                </label>
                <input
                  id={newSetPartnerIdInputId}
                  type="text"
                  required
                  value={newSetPartnerId}
                  onChange={(e) => setNewSetPartnerId(e.target.value)}
                  placeholder="e.g. log-airport-transfer"
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-mono focus:outline-none focus:border-primary-600"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={newSetPartnerNameInputId} className="block text-xs font-semibold text-surface-600">
                  Partner Name
                </label>
                <input
                  id={newSetPartnerNameInputId}
                  type="text"
                  value={newSetPartnerName}
                  onChange={(e) => setNewSetPartnerName(e.target.value)}
                  placeholder="e.g. MedRoute Transfers"
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={newSetGrossId} className="block text-xs font-semibold text-surface-600">
                Gross Amount ({selectedNewSetInvoice?.currency || 'INR'})
              </label>
              <input
                id={newSetGrossId}
                type="number"
                step="0.01"
                min="0.01"
                value={newSetGrossAmount}
                onChange={(e) => setNewSetGrossAmount(e.target.value)}
                placeholder="Defaults to invoice subtotal"
                className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={newSetRateId} className="block text-xs font-semibold text-surface-600">
                Commission Rate % (optional)
              </label>
              <input
                id={newSetRateId}
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={newSetCommRate}
                onChange={(e) => setNewSetCommRate(e.target.value)}
                placeholder="Auto from active rule"
                className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm tabular-nums focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={newSetNotesId} className="block text-xs font-semibold text-surface-600">
              Notes (optional)
            </label>
            <textarea
              id={newSetNotesId}
              rows={2}
              value={newSetNotes}
              onChange={(e) => setNewSetNotes(e.target.value)}
              placeholder="Optional settlement reference or memo"
              className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateSettlementOpen(false)}
              disabled={creatingSettlement}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={creatingSettlement} disabled={creatingSettlement}>
              Create Settlement
            </Button>
          </div>
        </form>
      </Modal>

      {/* Settlement UTR Modal */}
      <Modal
        open={Boolean(settlementModalId)}
        onClose={() => {
          setConfirmSettlementOpen(false);
          setSettlementModalId(null);
          setUtrReference('');
        }}
        preventClose={processingSettlement || confirmSettlementOpen}
        title={t('utrModalTitle')}
        subtitle={t('utrModalSubtitle')}
        maxWidth="md"
      >
        <form onSubmit={submitSettlement} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={utrRefId} className="block text-xs font-semibold text-surface-600">
              {t('utrLabel')}
            </label>
            <input
              id={utrRefId}
              type="text"
              required
              value={utrReference}
              onChange={(e) => setUtrReference(e.target.value)}
              placeholder={t('utrPlaceholder')}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-mono text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setSettlementModalId(null);
                setUtrReference('');
              }}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={processingSettlement}>
              {t('confirmSettlementBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ConfirmDialogs */}
      <ConfirmDialog
        open={confirmPayOpen && Boolean(payingInvoice)}
        title={t('confirmPayTitle')}
        message={t('confirmPayMsg')}
        details={
          payingInvoice
            ? [
                { label: t('thInvoiceNo'), value: payingInvoice.invoiceNumber },
                {
                  label: t('thTotalAmount'),
                  value: formatExactMoney(Number(payAmount) || 0, payingInvoice.currency || 'INR', intlTag),
                },
                { label: t('methodLabel'), value: t(`methods.${payMethod}`) },
              ]
            : undefined
        }
        confirmLabel={t('submitPayBtn')}
        variant="warning"
        loading={savingPayment}
        onConfirm={() => void executeRecordInvoicePayment()}
        onCancel={() => setConfirmPayOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingInvoiceAction)}
        title={
          pendingInvoiceAction?.targetStatus === 'REFUNDED'
            ? t('confirmRefundInvTitle')
            : pendingInvoiceAction?.targetStatus === 'CANCELLED'
            ? t('confirmCancelInvTitle')
            : t('confirmMarkSentTitle')
        }
        message={
          pendingInvoiceAction?.targetStatus === 'REFUNDED'
            ? t('confirmRefundInvMsg', { invoiceNo: pendingInvoiceAction.invoice.invoiceNumber })
            : pendingInvoiceAction?.targetStatus === 'CANCELLED'
            ? t('confirmCancelInvMsg', { invoiceNo: pendingInvoiceAction.invoice.invoiceNumber })
            : t('confirmMarkSentMsg', { invoiceNo: pendingInvoiceAction?.invoice.invoiceNumber || '' })
        }
        confirmLabel={
          pendingInvoiceAction?.targetStatus === 'REFUNDED'
            ? t('actionRefund')
            : pendingInvoiceAction?.targetStatus === 'CANCELLED'
            ? t('actionCancel')
            : t('actionMarkSent')
        }
        variant={pendingInvoiceAction?.targetStatus === 'SENT' ? 'primary' : 'danger'}
        loading={updatingInvoiceStatus}
        onConfirm={() => void executeInvoiceStatusAction()}
        onCancel={() => setPendingInvoiceAction(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingSettlementAction)}
        title={
          pendingSettlementAction?.targetStatus === 'DISPUTED'
            ? t('confirmDisputeSettlementTitle')
            : t('confirmApproveSettlementTitle')
        }
        message={
          pendingSettlementAction?.targetStatus === 'DISPUTED'
            ? t('confirmDisputeSettlementMsg', { ref: pendingSettlementAction.settlement.settlementNumber })
            : t('confirmApproveSettlementMsg', { ref: pendingSettlementAction?.settlement.settlementNumber || '' })
        }
        confirmLabel={
          pendingSettlementAction?.targetStatus === 'DISPUTED' ? t('actionDispute') : t('actionApprove')
        }
        variant="warning"
        loading={processingSettlement}
        onConfirm={() => void executeSettlementStatusAction()}
        onCancel={() => setPendingSettlementAction(null)}
      />

      <ConfirmDialog
        open={confirmSettlementOpen && Boolean(selectedSettlement)}
        title={t('confirmPayoutTitle')}
        message={t('confirmPayoutMsg')}
        details={
          selectedSettlement
            ? ([
                {
                  label: t('detailPayoutRef'),
                  value: selectedSettlement.invoice?.invoiceNumber
                    ? t('detailPayoutInv', {
                        settlement: selectedSettlement.settlementNumber,
                        invoice: selectedSettlement.invoice.invoiceNumber,
                      })
                    : selectedSettlement.settlementNumber,
                },
                {
                  label: t('detailRecipient'),
                  value: `${selectedSettlement.partnerName} (${getPartnerTypeLabel(selectedSettlement.partnerType)})`,
                },
                {
                  label: t('detailAmountUtr'),
                  value: `${formatExactMoney(
                    Number(selectedSettlement.netPayable),
                    selectedSettlement.currency || 'INR',
                    intlTag
                  )} · UTR ${utrReference.trim()}`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('confirmRecordPayoutBtn')}
        variant="warning"
        loading={processingSettlement}
        onConfirm={() => void executeSettlement()}
        onCancel={() => setConfirmSettlementOpen(false)}
      />

      <ConfirmDialog
        open={confirmRuleOpen}
        title={editingRuleId ? t('confirmEditRuleTitle') : t('confirmNewRuleTitle')}
        message={editingRuleId ? t('confirmEditRuleMsg') : t('confirmNewRuleMsg')}
        details={[
          { label: t('labelRuleName'), value: ruleName.trim() },
          { label: t('labelCategory'), value: getRuleCategoryLabel(ruleCategory) },
          {
            label: t('thScopePartner'),
            value: resolvePartnerName(rulePartnerId) || t('globalDefaultOption'),
          },
          { label: t('labelCommissionRate'), value: `${ruleRate}%` },
        ]}
        confirmLabel={editingRuleId ? t('updateRuleBtn') : t('saveRuleBtn')}
        variant="warning"
        loading={savingRule}
        onConfirm={() => void executeSaveRule()}
        onCancel={() => setConfirmRuleOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingRuleToggle)}
        title={
          pendingRuleToggle?.nextActive ? t('confirmActivateRuleTitle') : t('confirmDeactivateRuleTitle')
        }
        message={
          pendingRuleToggle?.nextActive
            ? t('confirmActivateRuleMsg', { name: pendingRuleToggle.rule.ruleName })
            : t('confirmDeactivateRuleMsg', { name: pendingRuleToggle?.rule.ruleName || '' })
        }
        confirmLabel={pendingRuleToggle?.nextActive ? t('actionActivate') : t('actionDeactivate')}
        variant={pendingRuleToggle?.nextActive ? 'primary' : 'warning'}
        loading={togglingRule}
        onConfirm={() => void executeRuleToggle()}
        onCancel={() => setPendingRuleToggle(null)}
      />
    </div>
  );
}
