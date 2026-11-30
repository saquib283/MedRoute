'use client';

/**
 * Afzal Healthcare — Manager Patient Billing & Invoicing Workspace
 * Upload medical bills, create itemized line-item breakdowns, track payment statuses, and attach receipts.
 */

import React, { useState, useEffect, useMemo, useId } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select, SelectOption } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { humanizeLabel, humanizeStatus } from '@/lib/labels';
import type { MultiPageOcrExtractionResult } from '@/lib/services/billing-ocr.service';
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

const CATEGORY_OPTIONS: SelectOption[] = [
  { value: 'HOSPITAL_SURGERY', label: 'Hospital & Surgery Bill', description: 'In-patient surgical procedures, OT, and bed charges' },
  { value: 'PHARMACY', label: 'Pharmacy & Implants', description: 'Medications, stents, prosthetics, and supplies' },
  { value: 'DIAGNOSTICS', label: 'Diagnostics & Radiology', description: 'MRI, CT, Angiography, Pathology panels' },
  { value: 'CONSULTATION', label: 'Doctor Consultation Fees', description: 'Specialist physician evaluation rounds' },
  { value: 'GENERAL', label: 'General Administrative Logistics', description: 'Visa assistance, transport, translation' },
];

const ITEM_CATEGORY_OPTIONS: SelectOption[] = [
  { value: 'SURGERY_OT', label: 'Surgery & OT Charges' },
  { value: 'BED_RENT', label: 'ICU / Ward Bed Rent' },
  { value: 'PHARMACY', label: 'Pharmacy & Implants' },
  { value: 'DIAGNOSTICS', label: 'Diagnostics & Imaging' },
  { value: 'CONSULTATION', label: 'Doctor Consultation' },
  { value: 'ADMIN_SERVICE', label: 'Administrative Service' },
];

type PendingSettlementConfirm =
  | {
      kind: 'MARK_PAID_IN_FULL';
      bill: MedicalBillData;
      totalAmount: number;
      remaining: number;
      payload: Record<string, unknown>;
    }
  | {
      kind: 'SETTLEMENT_STATUS';
      bill: MedicalBillData;
      targetStatus: 'PAID' | 'CANCELLED';
      incrementAmount: number;
      totalAmount: number;
      remaining: number;
      payload: Record<string, unknown>;
    };

function formatExactBillAmount(amount: number, currencyCode: string): string {
  const curr = (currencyCode || 'USD').toUpperCase();
  const locale = curr === 'INR' ? 'en-IN' : 'en-US';
  return `${curr} ${amount.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function ManagerBillingPage() {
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

  const { convert, format } = useCurrency();
  const settlePayId = useId();
  const settleStatusId = useId();
  const settleNotesId = useId();
  const billCaseId = useId();
  const billHospitalId = useId();
  const billTitleId = useId();
  const billCurrencyId = useId();
  const billStatusId = useId();
  const billPaidId = useId();
  const billDueId = useId();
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
        const ocr = data.data.ocr as MultiPageOcrExtractionResult;
        setBillTitle(ocr.title || 'Multi-Page Hospital Medical Bill');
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
            'Scanned image fallback active — please verify and enter line-item amounts manually.',
            'Verify Line Items'
          );
        } else {
          toast.success(
            `Digital PDF text extracted ${ocr.items?.length || 0} line items across ${ocr.pageCount || 1} page(s).`,
            'PDF Extraction Complete'
          );
        }
      } else {
        toast.apiError(data, 'Failed to parse bill with OCR. You can enter items manually.', 'OCR Warning');
      }
    } catch (err) {
      console.error('Multi-Page OCR Error', err);
      toast.apiError(err, 'OCR Connection Error', 'Scan Failed');
    } finally {
      setIsOcrScanning(false);
    }
  };

  // Dynamic Line Items State
  const [lineItems, setLineItems] = useState<BillItemData[]>([
    { description: 'Operating Suite & Surgical Charges', quantity: 1, unitPrice: 1500, amount: 1500, category: 'SURGERY_OT' },
  ]);

  const fetchBillingData = async () => {
    try {
      const res = await fetch('/api/v1/manager/billing?meta=true');
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.apiError(data, 'Failed to load billing data', 'Fetch Error');
        return;
      }

      setBills(data.data.bills || []);

      const rawCases: MetadataCaseItem[] = data.data.metadata?.cases || [];
      const opts: CaseOption[] = rawCases.map((c) => ({
        caseId: c.id,
        patientId: c.patientId,
        patientName: c.patient?.user?.fullName || 'Patient',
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
      toast.apiError(err, 'Failed to load billing data', 'Fetch Error');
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
            ? `Invoice ${updatedBill.billNumber} marked as Paid in Full.`
            : `Invoice ${updatedBill.billNumber} updated (${updatedBill.status.replace(/_/g, ' ')}).`,
          'Bill Updated'
        );
      } else {
        toast.apiError(data, 'Failed to update medical bill', 'Update Error');
      }
    } catch (err) {
      toast.apiError(err, 'Network error updating medical bill', 'Connection Error');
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
        toast.error('Payment increment must be a positive amount.', 'Validation Error');
        return;
      }
      if (parsedIncrement > remaining + 0.005) {
        toast.error(
          `Payment increment cannot exceed remaining balance (${formatExactBillAmount(
            remaining,
            selectedBillForDetails.currency || 'USD'
          )}).`,
          'Validation Error'
        );
        return;
      }
      payload.paymentAmount = parsedIncrement;
    }

    payload.status = settlementStatus;
    payload.notes = settlementNotes.trim();

    if (settlementStatus === 'PAID' || settlementStatus === 'CANCELLED') {
      setPendingSettlementConfirm({
        kind: 'SETTLEMENT_STATUS',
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
    setIsModalOpen(false);
    setCreateStep(1);
    setStep1Error(null);
  };

  const validateStep1 = (): boolean => {
    if (!selectedPatientId || !selectedCaseId) {
      const msg = 'Please select a patient and clinical case before continuing.';
      setStep1Error(msg);
      toast.error(msg, 'Validation Error');
      return false;
    }
    if (!billTitle.trim()) {
      const msg = 'Please enter an invoice title before continuing to line items.';
      setStep1Error(msg);
      toast.error(msg, 'Validation Error');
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

  const handleFormSubmit = async (e: React.FormEvent) => {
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
      toast.error('Please enter a description for every line item.', 'Validation Error');
      return;
    }

    const parsedPaid = paidAmountInput.trim() ? parseFloat(paidAmountInput) : 0;
    if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > computedTotal + 0.005) {
      toast.error(
        'Deposit / paid amount cannot be negative or exceed the itemized total.',
        'Validation Error'
      );
      return;
    }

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
        toast.success(`Invoice ${data.data.bill.billNumber} created with ${lineItems.length} itemized breakdowns!`, 'Bill Created');
        closeCreateModal();
        resetForm();
        void fetchBillingData();
      } else {
        toast.apiError(data, 'Failed to create medical bill', 'Creation Error');
      }
    } catch (err) {
      toast.apiError(err, 'Network error creating bill', 'Connection Error');
    } finally {
      setIsSubmitting(false);
    }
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
    setLineItems([{ description: 'Operating Suite & Surgical Charges', quantity: 1, unitPrice: 1500, amount: 1500, category: 'SURGERY_OT' }]);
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
          <span className="inline-flex items-center gap-1 bg-success-50 text-success-800 border border-success-200 px-2 py-0.5 rounded text-xs font-medium">
            <CheckCircle2 className="w-3 h-3 text-success-600" aria-hidden="true" /> Paid in Full
          </span>
        );
      case 'PARTIALLY_PAID':
        return (
          <span className="inline-flex items-center gap-1 bg-info-50 text-info-800 border border-info-200 px-2 py-0.5 rounded text-xs font-medium">
            <Percent className="w-3 h-3 text-info-600" aria-hidden="true" /> Partially Paid
          </span>
        );
      case 'OVERDUE':
        return (
          <span className="inline-flex items-center gap-1 bg-danger-50 text-danger-800 border border-danger-200 px-2 py-0.5 rounded text-xs font-medium">
            <AlertCircle className="w-3 h-3 text-danger-600" aria-hidden="true" /> Overdue
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="inline-flex items-center gap-1 bg-surface-100 text-surface-700 border border-surface-200 px-2 py-0.5 rounded text-xs font-medium">
            <Ban className="w-3 h-3 text-surface-500" aria-hidden="true" /> Cancelled
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 bg-warning-50 text-warning-800 border border-warning-200 px-2 py-0.5 rounded text-xs font-medium">
            <Clock className="w-3 h-3 text-warning-600" aria-hidden="true" /> Pending Payment
          </span>
        );
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-surface-500">Loading patient billing workspace...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── Page Title & Action Bar ─────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">
            Patient Billing &amp; Itemized Invoicing Workspace
          </h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            Upload hospital invoices, configure itemized line-item breakdowns, and issue official financial receipts to international patients.
          </p>
        </div>

        <Button
          size="sm"
          onClick={openCreateModal}
          className="shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Create New Medical Bill</span>
        </Button>
      </div>

      {/* ─── KPI Widgets ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">Total Invoiced</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {format(metrics.totalRevINR, 'INR')}
            </p>
            <p className="text-xs text-surface-500 mt-1">Across active patient cases</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">Paid Amount</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {format(metrics.paidRevINR, 'INR')}
            </p>
            <p className="text-xs text-surface-500 mt-1">Settled by patients</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">Pending Invoices</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics.pendingCount}
            </p>
            <p className="text-xs text-surface-500 mt-1">Awaiting payment settlement</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">Partially Paid</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics.partialCount}
            </p>
            <p className="text-xs text-surface-500 mt-1">Deposit received</p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Percent className="w-4 h-4" />
          </div>
        </Card>
      </div>

      {/* ─── Search & Status Filters ────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar" role="group" aria-label="Filter bills by payment status">
          {['ALL', 'PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'].map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={activeStatusFilter === st}
              onClick={() => setActiveStatusFilter(st)}
              className={`min-h-11 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border ${
                activeStatusFilter === st
                  ? 'bg-surface-900 text-white border-surface-900'
                  : 'bg-white text-surface-700 hover:bg-surface-50 border-surface-300'
              }`}
            >
              {st === 'ALL' ? 'All Bills' : humanizeStatus(st)}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            aria-label="Search invoices by bill number, title, or patient"
            placeholder="Search invoice #, title, or patient..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-11 pl-9 pr-4 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 w-full sm:w-72"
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
            <h2 className="text-sm font-semibold text-surface-900">No medical bills found</h2>
            <p className="text-xs text-surface-500 max-w-sm mx-auto">
              {searchQuery || activeStatusFilter !== 'ALL'
                ? 'Try clearing your status filter or search query, or issue a new itemized invoice.'
                : "Click 'Create New Medical Bill' to issue itemized hospital invoices for your patients."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-surface-50 border-b border-surface-200">
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Invoice # &amp; Title</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Patient</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Itemized Breakdown</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Total Amount</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Paid Balance</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600">Status</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-surface-600 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {filteredBills.map((bill) => {
                  const billCurrency = bill.currency || 'USD';
                  const remainingAmount = Math.max(0, Number(bill.totalAmount) - Number(bill.paidAmount));
                  return (
                    <tr key={bill.id} className="hover:bg-surface-50 transition-colors">
                      <td className="px-4 py-3.5">
                        <span className="text-xs font-mono font-medium text-surface-600 block">
                          {bill.billNumber}
                        </span>
                        <p className="text-sm font-semibold text-surface-900 mt-0.5" title={bill.title}>
                          {bill.title}
                        </p>
                        <p className="text-xs text-surface-500 mt-0.5 tabular-nums">
                          Issued: {new Date(bill.createdAt).toLocaleDateString()}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-surface-100 text-surface-700 border border-surface-200 font-semibold flex items-center justify-center text-xs shrink-0">
                            {bill.patient?.user?.fullName?.charAt(0) || 'P'}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-surface-900 truncate">{bill.patient?.user?.fullName}</p>
                            <p className="text-xs text-surface-500 truncate">{bill.patient?.user?.email}</p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => openBillDetails(bill)}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 bg-surface-50 hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium border border-surface-300 transition-colors tabular-nums"
                        >
                          <Layers className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          <span>{bill.items?.length || 0} Sub-Items</span>
                        </button>
                      </td>

                      <td className="px-4 py-3.5">
                        <PriceTag
                          amountInINR={Number(bill.totalAmount)}
                          sourceCurrency={billCurrency}
                          size="sm"
                          showCode
                          showOriginalINR={billCurrency !== 'INR'}
                        />
                      </td>

                      <td className="px-4 py-3.5 tabular-nums">
                        <PriceTag
                          amountInINR={Number(bill.paidAmount)}
                          sourceCurrency={billCurrency}
                          size="sm"
                          className="text-success-700"
                        />
                        <div className="text-xs text-surface-500 flex items-center gap-1 mt-0.5">
                          <span>Due:</span>
                          <PriceTag
                            amountInINR={remainingAmount}
                            sourceCurrency={billCurrency}
                            size="xs"
                          />
                        </div>
                      </td>

                      <td className="px-4 py-3.5">{renderStatusBadge(bill.status)}</td>

                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {bill.fileUrl && (
                            <a
                              href={bill.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Download hospital PDF invoice ${bill.billNumber}`}
                              className="inline-flex items-center justify-center min-h-11 min-w-11 text-surface-600 hover:text-surface-900 hover:bg-surface-100 rounded-md transition-colors"
                              title="Download Hospital PDF Invoice"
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
                            View &amp; Settle
                          </Button>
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

      {/* ─── Itemized Breakdown & Settlement Modal ──────────────────────── */}
      <Modal
        open={Boolean(selectedBillForDetails)}
        onClose={() => {
          setPendingSettlementConfirm(null);
          setSelectedBillForDetails(null);
        }}
        preventClose={isUpdatingBill || Boolean(pendingSettlementConfirm)}
        title={selectedBillForDetails ? `${selectedBillForDetails.billNumber} — ${selectedBillForDetails.title}` : 'Invoice Details'}
        subtitle={
          selectedBillForDetails
            ? `Patient: ${selectedBillForDetails.patient?.user?.fullName || 'Unknown'}${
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
                Billed in {selectedBillForDetails.currency || 'USD'} · Issued{' '}
                {new Date(selectedBillForDetails.createdAt).toLocaleDateString()}
              </span>
            </div>

            {/* Balance Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-surface-50 p-3.5 rounded-md border border-surface-200 text-xs">
              <div>
                <span className="text-surface-500 font-medium block">Invoice Total</span>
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
                <span className="text-surface-500 font-medium block">Paid So Far</span>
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
                <span className="text-surface-500 font-medium block">Remaining Due</span>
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
                Itemized Cost Breakdown
              </h3>

              <div className="border border-surface-200 rounded-md overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-surface-50 border-b border-surface-200">
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-surface-600">Description</th>
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-surface-600 text-center">Category</th>
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-surface-600 text-center">Qty</th>
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-surface-600 text-right">Unit Price</th>
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-surface-600 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-200">
                    {selectedBillForDetails.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-surface-50">
                        <td className="px-3 py-2.5 font-medium text-surface-900">{item.description}</td>
                        <td className="px-3 py-2.5 text-center">
                          <span className="px-2 py-0.5 bg-surface-100 text-surface-700 rounded text-xs font-medium border border-surface-200 whitespace-nowrap">
                            {humanizeLabel(item.category || 'GENERAL')}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-medium tabular-nums">{item.quantity}</td>
                        <td className="px-3 py-2.5 text-right text-surface-600 tabular-nums">
                          <PriceTag
                            amountInINR={Number(item.unitPrice)}
                            sourceCurrency={selectedBillForDetails.currency || 'USD'}
                            size="xs"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-surface-900">
                          <PriceTag
                            amountInINR={Number(item.amount)}
                            sourceCurrency={selectedBillForDetails.currency || 'USD'}
                            size="xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-surface-50 border-t border-surface-200">
                    <tr>
                      <td colSpan={4} className="px-3 py-2.5 text-right text-surface-600 font-medium text-xs">
                        Net Invoice Total
                      </td>
                      <td className="px-3 py-2.5 text-right text-sm text-surface-900 font-semibold tabular-nums">
                        <PriceTag
                          amountInINR={Number(selectedBillForDetails.totalAmount)}
                          sourceCurrency={selectedBillForDetails.currency || 'USD'}
                          size="sm"
                          showCode
                        />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Payment & Status Settlement Panel */}
            <div className="p-4 bg-surface-50 rounded-lg border border-surface-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-surface-900">
                    Payment &amp; Status Settlement
                  </h3>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Record incremental payments, mark paid in full, or update status and notes.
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
                  <span>Mark Paid in Full</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor={settlePayId} className="text-xs font-medium text-surface-700 block">
                    Record Incremental Payment ({selectedBillForDetails.currency})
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

                <div className="space-y-1">
                  <label htmlFor={settleStatusId} className="text-xs font-medium text-surface-700 block">
                    Status
                  </label>
                  <select
                    id={settleStatusId}
                    value={settlementStatus}
                    onChange={(e) => setSettlementStatus(e.target.value)}
                    disabled={isUpdatingBill}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  >
                    <option value="PENDING">Pending</option>
                    <option value="PARTIALLY_PAID">Partially Paid</option>
                    <option value="PAID">Paid in Full</option>
                    <option value="OVERDUE">Overdue</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor={settleNotesId} className="text-xs font-medium text-surface-700 block">
                  Billing / Settlement Notes
                </label>
                <textarea
                  id={settleNotesId}
                  rows={2}
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  disabled={isUpdatingBill}
                  placeholder="Add receipt reference, wire details, or coordinator remarks..."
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
                  {isUpdatingBill ? 'Saving Changes...' : 'Save Settlement & Status'}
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
                  <span>Download Official PDF Invoice</span>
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
                Close Breakdown
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ─── Create Medical Bill Modal (2-Step Wizard) ─────────────────── */}
      <Modal
        open={isModalOpen}
        onClose={closeCreateModal}
        preventClose={isSubmitting}
        title="Create Patient Medical Bill & Invoice"
        subtitle="Issue an itemized hospital bill with cost breakdowns for international patients."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleFormSubmit} className="space-y-5">
          {/* Step Indicator */}
          <nav aria-label="Create medical bill steps" className="grid grid-cols-2 gap-2">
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
                  Bill Metadata &amp; OCR Scan
                </span>
                <span className="text-xs text-surface-500 block truncate">
                  Case, title, currency &amp; PDF scan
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
                  Line Items &amp; Review
                </span>
                <span className="text-xs text-surface-500 block truncate">
                  Itemized charges, deposit &amp; issue
                </span>
              </div>
            </button>
          </nav>

          {createStep === 1 ? (
            <div className="space-y-5">
              {/* ─── OCR Bill Auto-Scanner Dropzone ───────────────────────── */}
              <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-md bg-white text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <UploadCloud className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-surface-900 flex flex-wrap items-center gap-2">
                        <span>Smart OCR Bill Auto-Scanner (Optional)</span>
                        <span className="bg-primary-50 text-primary-700 text-xs font-medium px-2 py-0.5 rounded border border-primary-200">
                          PDF Stream Extract
                        </span>
                      </h3>
                      <p className="text-xs text-surface-500 mt-0.5">
                        Upload a hospital PDF invoice or scan to pre-fill title, currency, and line items.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative border border-dashed border-surface-400 hover:border-primary-600 rounded-md p-3.5 bg-white transition-colors text-center cursor-pointer">
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png"
                    aria-label="Upload multi-page bill or batch files for OCR extraction"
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
                      <span>Scanning multi-page medical bill...</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2 text-xs font-medium text-surface-600 py-1">
                      <UploadCloud className="w-4 h-4 text-surface-500" aria-hidden="true" />
                      <span>Drop multi-page bill or batch files here (PDF/JPG/PNG) for OCR extraction</span>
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
                              ? 'Raster / Scanned Document Loaded'
                              : `Multi-Page OCR Stitched (${ocrSuccessData.confidence}% Confidence)`}
                          </p>
                          <p className="text-xs text-surface-600">
                            {ocrSuccessData.itemCount} sub-items across {ocrSuccessData.pageCount} page(s)
                            {ocrSuccessData.hospitalName ? ` (${ocrSuccessData.hospitalName})` : ''}.
                          </p>
                        </div>
                      </div>
                      {ocrSuccessData.extractionMode === 'SCANNED_FALLBACK' ? (
                        <span className="text-xs font-medium bg-warning-100 text-warning-800 border border-warning-200 px-2 py-0.5 rounded shrink-0">
                          Scanned Image Fallback — Verify amounts in Step 2
                        </span>
                      ) : (
                        <span className="text-xs font-medium bg-success-100 text-success-800 border border-success-200 px-2 py-0.5 rounded shrink-0">
                          Digital PDF Text Extracted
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
                            <span>Page {p.pageNumber}:</span>
                            <span>{p.itemsFound} items</span>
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
                <div className="space-y-1">
                  <label htmlFor={billCaseId} className="text-xs font-medium text-surface-700 block">
                    Select Patient &amp; Case <span className="text-danger-600">*</span>
                  </label>
                  <select
                    id={billCaseId}
                    value={selectedCaseId}
                    onChange={(e) => handleCaseSelectChange(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                    required
                  >
                    {caseOptions.length === 0 ? (
                      <option value="">No active cases available</option>
                    ) : (
                      caseOptions.map((opt) => (
                        <option key={opt.caseId} value={opt.caseId}>
                          {opt.patientName} — Case #{opt.caseId.slice(-6)} ({humanizeStatus(opt.caseStatus)})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={billHospitalId} className="text-xs font-medium text-surface-700 block">
                    Partner Hospital (Optional)
                  </label>
                  <select
                    id={billHospitalId}
                    value={selectedHospitalId}
                    onChange={(e) => setSelectedHospitalId(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  >
                    <option value="">None / Unspecified</option>
                    {hospitals.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.city})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={billTitleId} className="text-xs font-medium text-surface-700 block">
                    Invoice Title <span className="text-danger-600">*</span>
                  </label>
                  <input
                    id={billTitleId}
                    type="text"
                    placeholder="e.g. Surgical & Hospital Care Bill"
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
                  label="Bill Type / Category"
                  options={CATEGORY_OPTIONS}
                  value={billCategory}
                  onChange={(val) => setBillCategory(val)}
                />

                <div className="space-y-1">
                  <label htmlFor={billCurrencyId} className="text-xs font-medium text-surface-700 block">
                    Invoice Currency
                  </label>
                  <select
                    id={billCurrencyId}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  >
                    <option value="USD">USD — US Dollar</option>
                    <option value="INR">INR — Indian Rupee</option>
                    <option value="GBP">GBP — British Pound</option>
                    <option value="EUR">EUR — Euro</option>
                    <option value="AED">AED — UAE Dirham</option>
                    <option value="SAR">SAR — Saudi Riyal</option>
                    <option value="OMR">OMR — Omani Rial</option>
                    <option value="BDT">BDT — Bangladeshi Taka</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={billDueId} className="text-xs font-medium text-surface-700 block">
                    Due Date (Optional)
                  </label>
                  <input
                    id={billDueId}
                    type="date"
                    value={dueDateInput}
                    onChange={(e) => setDueDateInput(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  />
                </div>
              </div>

              {/* Upload PDF Attachment */}
              <div className="space-y-1.5">
                <label htmlFor={billFileId} className="text-xs font-medium text-surface-700 block">
                  Attach Official Hospital PDF Invoice (Optional)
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
                    Attached: <span className="font-medium text-surface-900">{billFile.name}</span>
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
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleNextStep}
                >
                  <span>Next: Line Items</span>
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
                    {caseOptions.find((o) => o.caseId === selectedCaseId)?.patientName || 'Patient'} · Case #{selectedCaseId.slice(-6)}
                    {selectedHospitalId
                      ? ` · ${hospitals.find((h) => h.id === selectedHospitalId)?.name || 'Hospital'}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="px-2 py-0.5 rounded-md bg-white border border-surface-200 font-medium text-surface-700">
                    {currency}
                  </span>
                  {dueDateInput && (
                    <span className="text-surface-600">Due: {dueDateInput}</span>
                  )}
                </div>
              </div>

              {/* Dynamic Line-Item Breakdown Builder */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-surface-900">
                    Itemized Sub-Charge Breakdowns
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    onClick={addLineItem}
                    variant="secondary"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Line Item</span>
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
                          Line item description
                        </label>
                        <input
                          type="text"
                          aria-label={`Line item ${idx + 1} description`}
                          placeholder="Sub-item description (e.g. Operating Theater)"
                          value={item.description}
                          onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                          className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                          required
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          Category
                        </label>
                        <select
                          aria-label={`Line item ${idx + 1} category`}
                          value={item.category}
                          onChange={(e) => updateLineItem(idx, 'category', e.target.value)}
                          className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600"
                        >
                          {ITEM_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-1">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          Quantity
                        </label>
                        <input
                          type="number"
                          min="1"
                          aria-label={`Line item ${idx + 1} quantity`}
                          placeholder="Qty"
                          value={item.quantity}
                          onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                          className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-center focus:outline-none focus:border-primary-600"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-xs text-surface-600 block sm:sr-only mb-1">
                          Unit price ({currency})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Line item ${idx + 1} unit price in ${currency}`}
                          placeholder={`Price (${currency})`}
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
                            aria-label={`Remove line item ${idx + 1}`}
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
                <div className="space-y-1">
                  <label htmlFor={billStatusId} className="text-xs font-medium text-surface-700 block">
                    Initial Payment Status
                  </label>
                  <select
                    id={billStatusId}
                    value={billStatus}
                    onChange={(e) => setBillStatus(e.target.value)}
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                  >
                    <option value="PENDING">Pending (Unpaid)</option>
                    <option value="PARTIALLY_PAID">Partially Paid (Deposit Received)</option>
                    <option value="PAID">Paid in Full</option>
                    <option value="OVERDUE">Overdue</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={billPaidId} className="text-xs font-medium text-surface-700 block">
                    Paid Deposit Amount ({currency})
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
                    Billing Notes (Optional)
                  </label>
                  <input
                    id={billNotesId}
                    type="text"
                    placeholder="Payment instructions or invoice remarks"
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
                    Total Calculated Invoice Amount ({lineItems.length} item
                    {lineItems.length === 1 ? '' : 's'})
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
                  <span>Estimated Remaining Due After Deposit</span>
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
                  <span>Back</span>
                </Button>

                <div className="flex items-center gap-2.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={closeCreateModal}
                    variant="secondary"
                    disabled={isSubmitting}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    isLoading={isSubmitting}
                    disabled={isSubmitting}
                  >
                    {!isSubmitting && <Receipt className="w-4 h-4" aria-hidden="true" />}
                    <span>{isSubmitting ? 'Creating Invoice...' : 'Issue Medical Bill'}</span>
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
          ? `${bill.patient?.user?.fullName || 'Patient'} (Case #${bill.caseId.slice(-6)})`
          : bill.patient?.user?.fullName || 'Patient';

        if (pendingSettlementConfirm.kind === 'MARK_PAID_IN_FULL') {
          const details: ConfirmDialogDetail[] = [
            { label: 'Invoice #', value: `${bill.billNumber} — ${bill.title}` },
            { label: 'Patient / Case', value: patientCaseLabel },
            {
              label: 'Outstanding Balance',
              value: formatExactBillAmount(remaining, billCurrency),
            },
            {
              label: 'Full Settlement Total',
              value: formatExactBillAmount(totalAmount, billCurrency),
            },
          ];

          return (
            <ConfirmDialog
              open
              title="Mark Invoice Paid in Full?"
              message="Recording full payment marks this hospital invoice Paid in Full and clears it from unpaid billing obligations on the patient case."
              details={details}
              confirmLabel="Confirm Paid in Full"
              variant="warning"
              loading={isUpdatingBill}
              onConfirm={() => void executeBillSettlement(payload, true)}
              onCancel={() => setPendingSettlementConfirm(null)}
            />
          );
        }

        const isCancelling = pendingSettlementConfirm.targetStatus === 'CANCELLED';
        const amountSummary =
          pendingSettlementConfirm.incrementAmount > 0
            ? `${formatExactBillAmount(
                pendingSettlementConfirm.incrementAmount,
                billCurrency
              )} payment (Total: ${formatExactBillAmount(totalAmount, billCurrency)})`
            : `${formatExactBillAmount(
                totalAmount,
                billCurrency
              )} (Outstanding: ${formatExactBillAmount(remaining, billCurrency)})`;

        const details: ConfirmDialogDetail[] = [
          { label: 'Invoice #', value: `${bill.billNumber} — ${bill.title}` },
          {
            label: 'Target Status',
            value: humanizeStatus(pendingSettlementConfirm.targetStatus),
          },
          { label: 'Amount', value: amountSummary },
        ];

        return (
          <ConfirmDialog
            open
            title={
              isCancelling
                ? 'Cancel Medical Invoice?'
                : 'Save Invoice Settlement as Paid?'
            }
            message={
              isCancelling
                ? 'Cancelling this invoice removes it from active billed revenue and unpaid case obligations. Only cancel duplicate or voided invoices.'
                : 'Saving this settlement sets the invoice status to Paid and unlocks billing closure gates on the patient case.'
            }
            details={details}
            confirmLabel={isCancelling ? 'Confirm Cancel Invoice' : 'Confirm Paid Status'}
            variant={isCancelling ? 'danger' : 'warning'}
            loading={isUpdatingBill}
            onConfirm={() => void executeBillSettlement(payload, false)}
            onCancel={() => setPendingSettlementConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
