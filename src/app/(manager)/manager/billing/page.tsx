'use client';

/**
 * Afzal Healthcare — Manager Patient Billing & Invoicing Workspace
 * Upload medical bills, create itemized line-item breakdowns, track payment statuses, and attach receipts.
 */

import React, { useState, useEffect, useMemo, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select, SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { PageHeader } from '@/components/ui/PageHeader';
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
  Trash2,
  CheckCircle2,
  Clock,
  AlertCircle,
  Layers,
  CreditCard,
  Percent,
  UploadCloud,
  FileCheck2,
  Ban,
  ArrowLeft,
  ArrowRight,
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

interface CaseOption {
  caseId: string;
  patientId: string;
  patientName: string;
  caseStatus: string;
}

interface HospitalOption {
  id: string;
  name: string;
  city: string;
}

interface MetadataCaseItem {
  id: string;
  patientId: string;
  status: string;
  createdAt: string;
  patient?: {
    id: string;
    user?: {
      fullName?: string;
      email?: string;
    };
  };
}

interface OcrExtractionPayload {
  title?: string;
  category?: string;
  currency?: string;
  confidenceScore?: number;
  extractionMode: 'PDF_TEXT' | 'SCANNED_FALLBACK';
  hospitalName?: string;
  invoiceNumber?: string;
  pageCount?: number;
  pages?: { pageNumber: number; itemsFound: number; pageSubtotal: number }[];
  items?: {
    description: string;
    quantity: number;
    unitPrice: number;
    amount: number;
    category: string;
  }[];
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

  const categoryOptions: SelectOption[] = useMemo(
    () => [
      { value: 'HOSPITAL_SURGERY', label: t('categories.HOSPITAL_SURGERY'), description: t('categories.HOSPITAL_SURGERY_DESC') },
      { value: 'PHARMACY', label: t('categories.PHARMACY'), description: t('categories.PHARMACY_DESC') },
      { value: 'DIAGNOSTICS', label: t('categories.DIAGNOSTICS'), description: t('categories.DIAGNOSTICS_DESC') },
      { value: 'CONSULTATION', label: t('categories.CONSULTATION'), description: t('categories.CONSULTATION_DESC') },
      { value: 'GENERAL', label: t('categories.GENERAL'), description: t('categories.GENERAL_DESC') },
    ],
    [t]
  );

  const itemCategoryOptions: SelectOption[] = useMemo(
    () => [
      { value: 'SURGERY_OT', label: t('itemCategories.SURGERY_OT') },
      { value: 'BED_RENT', label: t('itemCategories.BED_RENT') },
      { value: 'PHARMACY', label: t('itemCategories.PHARMACY') },
      { value: 'DIAGNOSTICS', label: t('itemCategories.DIAGNOSTICS') },
      { value: 'CONSULTATION', label: t('itemCategories.CONSULTATION') },
      { value: 'ADMIN_SERVICE', label: t('itemCategories.ADMIN_SERVICE') },
    ],
    [t]
  );

  const [bills, setBills] = useState<MedicalBillData[]>([]);
  const [caseOptions, setCaseOptions] = useState<CaseOption[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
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

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingCreateConfirm, setPendingCreateConfirm] = useState(false);

  const { convert, format } = useCurrency();
  const settlePayId = useId();
  const settleNotesId = useId();
  const billTitleId = useId();
  const billPaidId = useId();
  const billNotesId = useId();
  const billFileId = useId();

  // Form State
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [billTitle, setBillTitle] = useState('');
  const [billCategory, setBillCategory] = useState('HOSPITAL_SURGERY');
  const [currency, setCurrency] = useState('USD');
  const [billStatus, setBillStatus] = useState('PENDING');
  const [paidAmountInput, setPaidAmountInput] = useState('0');
  const [dueDateInput, setDueDateInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [billFile, setBillFile] = useState<File | null>(null);

  // OCR Processing States
  const [isOcrScanning, setIsOcrScanning] = useState(false);
  const [ocrSuccessData, setOcrSuccessData] = useState<{
    confidence: number;
    extractionMode: 'PDF_TEXT' | 'SCANNED_FALLBACK';
    hospitalName?: string;
    invoiceNumber?: string;
    itemCount: number;
    pageCount: number;
    pages: { pageNumber: number; itemsFound: number; pageSubtotal: number }[];
  } | null>(null);

  const handleOcrFileUpload = async (filesInput: FileList | File[]) => {
    const files = Array.from(filesInput).filter((f) => f && f.size > 0);
    if (files.length === 0) return;

    setBillFile(files[0]);
    setIsOcrScanning(true);
    setOcrSuccessData(null);

    try {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));

      const res = await fetch('/api/v1/manager/billing/ocr', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success && data.data?.ocr) {
        const ocr = data.data.ocr as OcrExtractionPayload;
        setBillTitle(ocr.title || t('createModal.ocrFallbackTitleDefault'));
        setBillCategory(ocr.category || 'HOSPITAL_SURGERY');
        setCurrency(ocr.currency || 'USD');

        if (ocr.items && ocr.items.length > 0) {
          setLineItems(
            ocr.items.map((it) => ({
              description: it.description,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              amount: it.amount,
              category: it.category,
            }))
          );
        }

        const confidencePct = Math.round((ocr.confidenceScore ?? 0.65) * 100);
        setOcrSuccessData({
          confidence: confidencePct,
          extractionMode: ocr.extractionMode,
          hospitalName: ocr.hospitalName,
          invoiceNumber: ocr.invoiceNumber,
          itemCount: ocr.items?.length || 0,
          pageCount: ocr.pageCount || 1,
          pages: ocr.pages || [],
        });

        if (ocr.extractionMode === 'SCANNED_FALLBACK') {
          toast.warning(
            t('toasts.ocrFallbackWarn'),
            t('toasts.ocrFallbackTitle')
          );
        } else {
          toast.success(
            t('toasts.ocrSuccessDesc', {
              count: ocr.items?.length || 0,
              pages: ocr.pageCount || 1,
            }),
            t('toasts.ocrSuccessTitle')
          );
        }
      } else {
        toast.error(translateApiError(data, tErrors, t('toasts.ocrFailed')), t('toasts.ocrFailedTitle'));
      }
    } catch (err) {
      console.error('Multi-Page OCR Error', err);
      toast.error(translateApiError(err, tErrors, t('toasts.ocrNetError')), t('toasts.ocrScanFailedTitle'));
    } finally {
      setIsOcrScanning(false);
    }
  };

  // Dynamic Line Items State
  const [lineItems, setLineItems] = useState<BillItemData[]>([
    { description: t('defaultSurgicalItem'), quantity: 1, unitPrice: 1500, amount: 1500, category: 'SURGERY_OT' },
  ]);

  const fetchBillingData = async () => {
    try {
      const res = await fetch('/api/v1/manager/billing?meta=true');
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(translateApiError(data, tErrors, t('toasts.loadFailed')), t('toasts.fetchErrorTitle'));
        return;
      }

      setBills(data.data.bills || []);

      const rawCases: MetadataCaseItem[] = data.data.metadata?.cases || [];
      const opts: CaseOption[] = rawCases.map((c) => ({
        caseId: c.id,
        patientId: c.patientId,
        patientName: c.patient?.user?.fullName || t('patientFallback'),
        caseStatus: c.status,
      }));
      setCaseOptions(opts);

      const rawHospitals: HospitalOption[] = data.data.metadata?.hospitals || [];
      setHospitals(rawHospitals);

      if (opts.length > 0) {
        const requestedCaseId =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('caseId')
            : null;
        setSelectedCaseId((prev) => {
          if (prev && opts.some((o) => o.caseId === prev)) return prev;
          if (requestedCaseId && opts.some((o) => o.caseId === requestedCaseId)) {
            return requestedCaseId;
          }
          return opts[0].caseId;
        });
      }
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

  // Line Item Handlers
  const addLineItem = () => {
    setLineItems([
      ...lineItems,
      { description: '', quantity: 1, unitPrice: 0, amount: 0, category: 'SURGERY_OT' },
    ]);
  };

  const removeLineItem = (index: number) => {
    if (lineItems.length === 1) return;
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const updateLineItem = (index: number, field: keyof BillItemData, value: string | number) => {
    const updated = [...lineItems];
    const item = { ...updated[index], [field]: value };

    if (field === 'quantity' || field === 'unitPrice') {
      const qty = field === 'quantity' ? parseInt(String(value), 10) || 0 : item.quantity;
      const price = field === 'unitPrice' ? parseFloat(String(value)) || 0 : item.unitPrice;
      item.amount = qty * price;
    }

    updated[index] = item;
    setLineItems(updated);
  };

  const computedTotal = useMemo(() => {
    return lineItems.reduce((acc, item) => acc + (item.amount || 0), 0);
  }, [lineItems]);

  const selectedPatientId = useMemo(
    () => caseOptions.find((opt) => opt.caseId === selectedCaseId)?.patientId ?? '',
    [caseOptions, selectedCaseId]
  );

  const handleCaseSelectChange = (caseIdVal: string) => {
    setSelectedCaseId(caseIdVal);
    if (step1Error) setStep1Error(null);
  };

  const openCreateModal = () => {
    setCreateStep(1);
    setStep1Error(null);
    setIsModalOpen(true);
  };

  const closeCreateModal = () => {
    setPendingCreateConfirm(false);
    setIsModalOpen(false);
    setCreateStep(1);
    setStep1Error(null);
  };

  const validateStep1 = (): boolean => {
    if (!selectedPatientId || !selectedCaseId) {
      const msg = t('validation.selectCaseReq');
      setStep1Error(msg);
      toast.error(msg, t('validation.title'));
      return false;
    }
    if (!billTitle.trim()) {
      const msg = t('validation.titleReq');
      setStep1Error(msg);
      toast.error(msg, t('validation.title'));
      return false;
    }
    setStep1Error(null);
    return true;
  };

  const handleNextStep = () => {
    if (validateStep1()) {
      setCreateStep(2);
    }
  };

  const executeCreateBill = async () => {
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('caseId', selectedCaseId);
      formData.append('patientId', selectedPatientId);
      if (selectedHospitalId) formData.append('hospitalId', selectedHospitalId);
      formData.append('title', billTitle.trim());
      formData.append('category', billCategory);
      formData.append('currency', currency);
      formData.append('status', billStatus);
      formData.append('paidAmount', paidAmountInput || '0');
      if (dueDateInput) formData.append('dueDate', dueDateInput);
      if (notesInput) formData.append('notes', notesInput);
      formData.append('items', JSON.stringify(lineItems));
      if (billFile) formData.append('file', billFile);

      const res = await fetch('/api/v1/manager/billing', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(
          t('toasts.createSuccess', {
            billNumber: data.data.bill.billNumber,
            count: lineItems.length,
          }),
          t('toasts.billCreatedTitle')
        );
        closeCreateModal();
        resetForm();
        void fetchBillingData();
      } else {
        toast.error(translateApiError(data, tErrors, t('toasts.createFailed')), t('toasts.createErrorTitle'));
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('toasts.createNetError')), t('toasts.connErrorTitle'));
    } finally {
      setIsSubmitting(false);
      setPendingCreateConfirm(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (createStep === 1) {
      handleNextStep();
      return;
    }

    if (!validateStep1()) {
      setCreateStep(1);
      return;
    }

    if (lineItems.length === 0 || lineItems.some((item) => !item.description.trim())) {
      toast.error(t('validation.descReq'), t('validation.title'));
      return;
    }

    const parsedPaid = paidAmountInput.trim() ? parseFloat(paidAmountInput) : 0;
    if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > computedTotal + 0.005) {
      toast.error(t('validation.paidInvalid'), t('validation.title'));
      return;
    }

    setPendingCreateConfirm(true);
  };

  const resetForm = () => {
    setCreateStep(1);
    setStep1Error(null);
    setSelectedHospitalId('');
    setBillTitle('');
    setBillCategory('HOSPITAL_SURGERY');
    setCurrency('USD');
    setBillStatus('PENDING');
    setPaidAmountInput('0');
    setDueDateInput('');
    setNotesInput('');
    setBillFile(null);
    setOcrSuccessData(null);
    setLineItems([{ description: t('defaultSurgicalItem'), quantity: 1, unitPrice: 1500, amount: 1500, category: 'SURGERY_OT' }]);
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
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-surface-500">{t('loading')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── Page Title & Action Bar ─────────────────────────────────────── */}
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button
            size="sm"
            onClick={openCreateModal}
            className="shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('createBtn')}</span>
          </Button>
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
            <Clock className="w-4 h-4" />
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
            <Percent className="w-4 h-4" />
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
              className={`min-h-10 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border ${
                activeStatusFilter === st
                  ? 'bg-surface-900 text-white border-surface-900'
                  : 'bg-white text-surface-700 hover:bg-surface-50 border-surface-300'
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
            className="min-h-11 ps-9 pe-4 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 w-full"
          />
        </div>
      </div>

      {/* ─── Medical Bills Table ────────────────────────────────────────── */}
      <Card padding="none" className="overflow-hidden">
        {filteredBills.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-10 h-10 rounded-md bg-surface-100 text-surface-500 border border-surface-200 flex items-center justify-center mx-auto">
              <Receipt className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-surface-900">{t('emptyTitle')}</h2>
            <p className="text-xs text-surface-500 max-w-sm mx-auto">
              {searchQuery || activeStatusFilter !== 'ALL'
                ? t('emptyFilteredDesc')
                : t('emptyDefaultDesc')}
            </p>
          </div>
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
                    <TableCell className="px-3 py-3 max-w-[190px]">
                      <span className="text-xs font-mono font-medium text-surface-600 block truncate">
                        {bill.billNumber}
                      </span>
                      <p className="text-sm font-semibold text-surface-900 mt-0.5 truncate" title={bill.title}>
                        {bill.title}
                      </p>
                      <p className="text-xs text-surface-500 mt-0.5 tabular-nums whitespace-nowrap">
                        {t('issuedPrefix', { date: formatLocalizedDate(bill.createdAt, locale, 'short') })}
                      </p>
                    </TableCell>

                    <TableCell className="px-3 py-3 max-w-[170px]">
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

                    <TableCell className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => openBillDetails(bill)}
                        className="inline-flex items-center gap-1.5 min-h-10 px-2.5 py-1.5 bg-surface-50 hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium border border-surface-300 transition-colors tabular-nums whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                        <span>{t('subItemsCount', { count: bill.items?.length || 0 })}</span>
                      </button>
                    </TableCell>

                    <TableCell className="px-3 py-3 whitespace-nowrap">
                      <PriceTag
                        amountInINR={Number(bill.totalAmount)}
                        sourceCurrency={billCurrency}
                        size="sm"
                        showCode
                      />
                    </TableCell>

                    <TableCell numeric className="px-3 py-3 whitespace-nowrap">
                      <PriceTag
                        amountInINR={Number(bill.paidAmount)}
                        sourceCurrency={billCurrency}
                        size="sm"
                        className="text-success-700"
                      />
                      <div className="text-xs text-surface-500 flex items-center gap-1 mt-0.5">
                        <span>{t('duePrefix')}</span>
                        <PriceTag
                          amountInINR={remainingAmount}
                          sourceCurrency={billCurrency}
                          size="xs"
                        />
                      </div>
                    </TableCell>

                    <TableCell className="px-3 py-3">{renderStatusBadge(bill.status)}</TableCell>

                    <TableCell align="end" className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {bill.fileUrl && (
                          <a
                            href={bill.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('downloadPdfAria', { billNumber: bill.billNumber })}
                            className="inline-flex items-center justify-center min-h-10 min-w-10 text-surface-600 hover:text-surface-900 hover:bg-surface-100 rounded-md transition-colors"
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
                      <TableCell className="px-3 py-2.5 font-medium text-surface-900">{item.description}</TableCell>
                      <TableCell align="center" className="px-3 py-2.5">
                        <span className="px-2 py-0.5 bg-surface-100 text-surface-700 rounded text-xs font-medium border border-surface-200 whitespace-nowrap">
                          {KNOWN_ITEM_CATEGORIES.has(item.category)
                            ? t(`itemCategories.${item.category}`)
                            : localizeEnumLabel(item.category || 'GENERAL', tEnums, 'label')}
                        </span>
                      </TableCell>
                      <TableCell align="center" numeric className="px-3 py-2.5 font-medium">{item.quantity}</TableCell>
                      <TableCell align="end" numeric className="px-3 py-2.5 text-surface-600">
                        <PriceTag
                          amountInINR={Number(item.unitPrice)}
                          sourceCurrency={selectedBillForDetails.currency || 'USD'}
                          size="xs"
                        />
                      </TableCell>
                      <TableCell align="end" numeric className="px-3 py-2.5 font-semibold text-surface-900">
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
                    <TableCell colSpan={4} align="end" className="px-3 py-2.5 text-surface-600 font-medium text-xs">
                      {t('detailsModal.netTotal')}
                    </TableCell>
                    <TableCell align="end" numeric className="px-3 py-2.5 text-sm text-surface-900 font-semibold">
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
                  <label htmlFor={settlePayId} className="text-xs font-medium text-surface-700 block">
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
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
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
                <label htmlFor={settleNotesId} className="text-xs font-medium text-surface-700 block">
                  {t('detailsModal.notesLabel')}
                </label>
                <textarea
                  id={settleNotesId}
                  rows={2}
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  disabled={isUpdatingBill}
                  placeholder={t('detailsModal.notesPlaceholder')}
                  className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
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

      {/* ─── Create Medical Bill Modal (2-Step Wizard) ─────────────────── */}
      <Modal
        open={isModalOpen}
        onClose={closeCreateModal}
        preventClose={isSubmitting || isOcrScanning || pendingCreateConfirm}
        title={t('createModal.title')}
        subtitle={t('createModal.subtitle')}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleFormSubmit} className="space-y-5">
          {/* Step Indicator */}
          <nav aria-label={t('createModal.stepsAria')} className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setStep1Error(null);
                setCreateStep(1);
              }}
              aria-current={createStep === 1 ? 'step' : undefined}
              className={`min-h-11 px-3 py-2 rounded-md border text-left transition-colors flex items-center gap-2.5 ${
                createStep === 1
                  ? 'border-primary-600 bg-primary-50/70 text-primary-900'
                  : 'border-surface-200 bg-surface-50 text-surface-700 hover:bg-surface-100'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-md text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 ${
                  createStep === 1
                    ? 'bg-primary-600 text-white'
                    : 'bg-success-100 text-success-800'
                }`}
              >
                {createStep > 1 ? '✓' : '1'}
              </span>
              <div className="min-w-0">
                <span className="text-xs font-semibold block truncate">
                  {t('createModal.step1Title')}
                </span>
                <span className="text-xs text-surface-500 block truncate">
                  {t('createModal.step1Desc')}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={handleNextStep}
              aria-current={createStep === 2 ? 'step' : undefined}
              className={`min-h-11 px-3 py-2 rounded-md border text-left transition-colors flex items-center gap-2.5 ${
                createStep === 2
                  ? 'border-primary-600 bg-primary-50/70 text-primary-900'
                  : 'border-surface-200 bg-white text-surface-600 hover:bg-surface-50'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-md text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 ${
                  createStep === 2
                    ? 'bg-primary-600 text-white'
                    : 'bg-surface-100 text-surface-600'
                }`}
              >
                2
              </span>
              <div className="min-w-0">
                <span className="text-xs font-semibold block truncate">
                  {t('createModal.step2Title')}
                </span>
                <span className="text-xs text-surface-500 block truncate">
                  {t('createModal.step2Desc')}
                </span>
              </div>
            </button>
          </nav>

          {createStep === 1 ? (
            <div className="space-y-5">
              {/* ─── OCR Bill Auto-Scanner Dropzone ───────────────────────── */}
              <div className="p-4 bg-surface-50 border border-surface-200 rounded-md space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-md bg-white text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <UploadCloud className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-surface-900 flex flex-wrap items-center gap-2">
                        <span>{t('createModal.ocrTitle')}</span>
                        <span className="bg-primary-50 text-primary-700 text-xs font-medium px-2 py-0.5 rounded border border-primary-200">
                          {t('createModal.ocrBadge')}
                        </span>
                      </h3>
                      <p className="text-xs text-surface-500 mt-0.5">
                        {t('createModal.ocrDesc')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative border border-dashed border-surface-400 hover:border-primary-600 rounded-md p-3.5 bg-white transition-colors text-center cursor-pointer">
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png"
                    aria-label={t('createModal.ocrAria')}
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        handleOcrFileUpload(e.target.files);
                      }
                    }}
                    disabled={isOcrScanning}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  {isOcrScanning ? (
                    <div className="flex items-center justify-center gap-2 text-xs font-medium text-primary-700 py-1">
                      <div className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                      <span>{t('createModal.ocrScanning')}</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2 text-xs font-medium text-surface-600 py-1">
                      <UploadCloud className="w-4 h-4 text-surface-500" aria-hidden="true" />
                      <span>{t('createModal.ocrDropHint')}</span>
                    </div>
                  )}
                </div>

                {ocrSuccessData && (
                  <div
                    className={`p-3 rounded-md border text-xs space-y-2 ${
                      ocrSuccessData.extractionMode === 'SCANNED_FALLBACK'
                        ? 'bg-warning-50 border-warning-200 text-warning-900'
                        : 'bg-success-50 border-success-200 text-success-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileCheck2
                          className={`w-4 h-4 shrink-0 ${
                            ocrSuccessData.extractionMode === 'SCANNED_FALLBACK'
                              ? 'text-warning-600'
                              : 'text-success-600'
                          }`}
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-semibold text-surface-900">
                            {ocrSuccessData.extractionMode === 'SCANNED_FALLBACK'
                              ? t('createModal.ocrFallbackHeading')
                              : t('createModal.ocrSuccessHeading', { confidence: ocrSuccessData.confidence })}
                          </p>
                          <p className="text-xs text-surface-600">
                            {t('createModal.ocrItemsPages', {
                              itemCount: ocrSuccessData.itemCount,
                              pageCount: ocrSuccessData.pageCount,
                            })}
                            {ocrSuccessData.hospitalName ? ` (${ocrSuccessData.hospitalName})` : ''}.
                          </p>
                        </div>
                      </div>
                      {ocrSuccessData.extractionMode === 'SCANNED_FALLBACK' ? (
                        <span className="text-xs font-medium bg-warning-100 text-warning-800 border border-warning-200 px-2 py-0.5 rounded shrink-0">
                          {t('createModal.ocrFallbackBadge')}
                        </span>
                      ) : (
                        <span className="text-xs font-medium bg-success-100 text-success-800 border border-success-200 px-2 py-0.5 rounded shrink-0">
                          {t('createModal.ocrDigitalBadge')}
                        </span>
                      )}
                    </div>

                    {ocrSuccessData.pages && ocrSuccessData.pages.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-surface-200">
                        {ocrSuccessData.pages.map((p) => (
                          <span
                            key={p.pageNumber}
                            className="bg-white text-surface-700 text-xs font-medium px-2 py-0.5 rounded border border-surface-200 flex items-center gap-1 tabular-nums"
                          >
                            <span>{t('createModal.ocrPageItem', { pageNumber: p.pageNumber })}</span>
                            <span>{t('createModal.ocrPageItemsCount', { itemsFound: p.itemsFound })}</span>
                            <span className="font-semibold text-surface-900">
                              (<PriceTag amountInINR={p.pageSubtotal} sourceCurrency={currency} size="xs" />)
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Patient Case, Hospital & Bill Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label={t('createModal.selectCaseLabel')}
                  required
                  searchable
                  value={selectedCaseId}
                  onChange={(val) => handleCaseSelectChange(val)}
                  placeholder={t('createModal.noActiveCases')}
                  options={caseOptions.map((opt) => ({
                    value: opt.caseId,
                    label: t('createModal.caseOptionLabel', {
                      patientName: opt.patientName,
                      caseShort: opt.caseId.slice(-6),
                      status: localizeEnumLabel(opt.caseStatus, tEnums, 'status'),
                    }),
                  }))}
                />

                <Select
                  label={t('createModal.partnerHospitalLabel')}
                  searchable
                  value={selectedHospitalId}
                  onChange={(val) => setSelectedHospitalId(val)}
                  options={[
                    { value: '', label: t('createModal.noneOption') },
                    ...hospitals.map((h) => ({
                      value: h.id,
                      label: `${h.name} (${h.city})`,
                    })),
                  ]}
                />

                <div className="space-y-1">
                  <label htmlFor={billTitleId} className="text-xs font-medium text-surface-700 block">
                    {t('createModal.invoiceTitleLabel')} <span className="text-danger-600">*</span>
                  </label>
                  <input
                    id={billTitleId}
                    type="text"
                    placeholder={t('createModal.invoiceTitlePlaceholder')}
                    value={billTitle}
                    onChange={(e) => {
                      setBillTitle(e.target.value);
                      if (step1Error) setStep1Error(null);
                    }}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                    required
                  />
                </div>

                <Select
                  label={t('createModal.billTypeLabel')}
                  options={categoryOptions}
                  value={billCategory}
                  onChange={(val) => setBillCategory(val)}
                />

                <Select
                  label={t('createModal.currencyLabel')}
                  value={currency}
                  onChange={(val) => setCurrency(val)}
                  options={[
                    { value: 'USD', label: t('currencies.USD') },
                    { value: 'INR', label: t('currencies.INR') },
                    { value: 'GBP', label: t('currencies.GBP') },
                    { value: 'EUR', label: t('currencies.EUR') },
                    { value: 'AED', label: t('currencies.AED') },
                    { value: 'SAR', label: t('currencies.SAR') },
                    { value: 'OMR', label: t('currencies.OMR') },
                    { value: 'BDT', label: t('currencies.BDT') },
                  ]}
                />

                <DatePicker
                  label={t('createModal.dueDateLabel')}
                  value={dueDateInput}
                  onChange={(val) => setDueDateInput(val)}
                />
              </div>

              {/* Upload PDF Attachment */}
              <div className="space-y-1.5">
                <label htmlFor={billFileId} className="text-xs font-medium text-surface-700 block">
                  {t('createModal.attachPdfLabel')}
                </label>
                <input
                  id={billFileId}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-surface-600 file:mr-4 file:py-2 file:px-3.5 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50 min-h-11"
                />
                {billFile && (
                  <p className="text-xs text-surface-600">
                    {t('createModal.attachedPrefix')}{' '}
                    <span className="font-medium text-surface-900">{billFile.name}</span>
                  </p>
                )}
              </div>

              {step1Error && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-danger-50 border border-danger-200 text-xs font-medium text-danger-800"
                >
                  {step1Error}
                </div>
              )}

              <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-surface-200">
                <Button
                  type="button"
                  size="sm"
                  onClick={closeCreateModal}
                  variant="secondary"
                >
                  {t('createModal.cancelBtn')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleNextStep}
                >
                  <span>{t('createModal.nextStepBtn')}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Step 1 Summary Header */}
              <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-surface-900 truncate">{billTitle}</p>
                  <p className="text-surface-600 mt-0.5 truncate">
                    {t('createModal.caseSummaryLine', {
                      patient: caseOptions.find((o) => o.caseId === selectedCaseId)?.patientName || t('patientFallback'),
                      caseShort: selectedCaseId.slice(-6),
                    })}
                    {selectedHospitalId
                      ? ` · ${hospitals.find((h) => h.id === selectedHospitalId)?.name || t('hospitalFallback')}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="px-2 py-0.5 rounded-md bg-white border border-surface-200 font-medium text-surface-700">
                    {currency}
                  </span>
                  {dueDateInput && (
                    <span className="text-surface-600">
                      {t('createModal.dueDateShort', { date: dueDateInput })}
                    </span>
                  )}
                </div>
              </div>

              {/* Dynamic Line-Item Breakdown Builder */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-surface-900">
                    {t('createModal.subChargesHeading')}
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    onClick={addLineItem}
                    variant="secondary"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('createModal.addLineItemBtn')}</span>
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {lineItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-surface-50 rounded-md border border-surface-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-5">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          {t('createModal.descSrLabel')}
                        </label>
                        <input
                          type="text"
                          aria-label={t('createModal.descAria', { index: idx + 1 })}
                          placeholder={t('createModal.descPlaceholder')}
                          value={item.description}
                          onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                          className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                          required
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <Select
                          ariaLabel={t('createModal.catAria', { index: idx + 1 })}
                          value={item.category}
                          onChange={(val) => updateLineItem(idx, 'category', val)}
                          options={itemCategoryOptions}
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          {t('createModal.qtySrLabel')}
                        </label>
                        <input
                          type="number"
                          min="1"
                          aria-label={t('createModal.qtyAria', { index: idx + 1 })}
                          placeholder={t('createModal.qtyPlaceholder')}
                          value={item.quantity}
                          onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                          className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-center focus:outline-none focus:border-primary-600"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          {t('createModal.unitPriceSrLabel', { currency })}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={t('createModal.unitPriceAria', { index: idx + 1, currency })}
                          placeholder={t('createModal.unitPricePlaceholder', { currency })}
                          value={item.unitPrice}
                          onChange={(e) => updateLineItem(idx, 'unitPrice', e.target.value)}
                          className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-right focus:outline-none focus:border-primary-600"
                        />
                      </div>

                      <div className="sm:col-span-2 flex items-center justify-between pl-1">
                        <PriceTag
                          amountInINR={item.amount || 0}
                          sourceCurrency={currency}
                          size="sm"
                        />
                        {lineItems.length > 1 && (
                          <button
                            type="button"
                            aria-label={t('createModal.removeItemAria', { index: idx + 1 })}
                            onClick={() => removeLineItem(idx)}
                            className="min-h-11 min-w-11 inline-flex items-center justify-center text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Payment Status, Deposit & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-surface-200">
                <Select
                  label={t('createModal.initStatusLabel')}
                  value={billStatus}
                  onChange={(val) => setBillStatus(val)}
                  options={[
                    { value: 'PENDING', label: t('statuses.PENDING_OPT') },
                    { value: 'PARTIALLY_PAID', label: t('statuses.PARTIAL_OPT') },
                    { value: 'PAID', label: t('statuses.PAID') },
                    { value: 'OVERDUE', label: t('statuses.OVERDUE') },
                  ]}
                />

                <div className="space-y-1">
                  <label htmlFor={billPaidId} className="text-xs font-medium text-surface-700 block">
                    {t('createModal.paidDepositLabel', { currency })}
                  </label>
                  <input
                    id={billPaidId}
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor={billNotesId} className="text-xs font-medium text-surface-700 block">
                    {t('createModal.billingNotesLabel')}
                  </label>
                  <input
                    id={billNotesId}
                    type="text"
                    placeholder={t('createModal.billingNotesPlaceholder')}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  />
                </div>
              </div>

              {/* Live Total Review */}
              <div className="p-3.5 bg-surface-50 rounded-md border border-surface-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-surface-600">
                    {lineItems.length === 1
                      ? t('createModal.totalInvoiceOne')
                      : t('createModal.totalInvoiceMany', { count: lineItems.length })}
                  </span>
                  <PriceTag
                    amountInINR={computedTotal}
                    sourceCurrency={currency}
                    size="md"
                    showCode
                    showOriginalINR={currency !== 'INR'}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-surface-600 pt-1.5 border-t border-surface-200">
                  <span>{t('createModal.totalEstimatedDue')}</span>
                  <PriceTag
                    amountInINR={Math.max(
                      0,
                      computedTotal - (parseFloat(paidAmountInput || '0') || 0)
                    )}
                    sourceCurrency={currency}
                    size="sm"
                    showCode
                  />
                </div>
              </div>

              <div className="pt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-surface-200">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setCreateStep(1)}
                  disabled={isSubmitting}
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>{t('createModal.backBtn')}</span>
                </Button>

                <div className="flex items-center gap-2.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={closeCreateModal}
                    variant="secondary"
                    disabled={isSubmitting}
                  >
                    {t('createModal.cancelBtn')}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    isLoading={isSubmitting}
                    disabled={isSubmitting}
                  >
                    {!isSubmitting && <Receipt className="w-4 h-4" aria-hidden="true" />}
                    <span>{isSubmitting ? t('createModal.creatingBtn') : t('createModal.issueBtn')}</span>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </form>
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

      {/* ─── Confirm New Medical Bill Creation ──────────────────────────── */}
      <ConfirmDialog
        open={pendingCreateConfirm}
        title={t('createModal.title')}
        message={t('createModal.subtitle')}
        details={
          pendingCreateConfirm
            ? ([
                {
                  label: t('confirmSettle.detailPatientCase'),
                  value: t('confirmSettle.patientCaseShort', {
                    patient:
                      caseOptions.find((o) => o.caseId === selectedCaseId)?.patientName ||
                      t('patientFallback'),
                    caseShort: selectedCaseId.slice(-6),
                  }),
                },
                {
                  label: t('createModal.invoiceTitleLabel'),
                  value: billTitle.trim(),
                },
                {
                  label: t('confirmSettle.detailTargetStatus'),
                  value: localizeEnumLabel(billStatus, tEnums, 'status'),
                },
                {
                  label: t('confirmSettle.detailAmount'),
                  value: formatExactBillAmount(computedTotal, currency, intlTag),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('createModal.issueBtn')}
        variant="primary"
        loading={isSubmitting}
        onConfirm={() => void executeCreateBill()}
        onCancel={() => setPendingCreateConfirm(false)}
      />
    </div>
  );
}
