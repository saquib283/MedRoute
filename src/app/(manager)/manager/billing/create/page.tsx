'use client';

/**
 * Afzal Healthcare — Dedicated Create Medical Bill Wizard Page
 * 2-step OCR auto-scan + itemized line-item builder promoted from modal.
 */

import React, { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { PriceTag } from '@/components/ui/PriceTag';
import { PageLoader } from '@/components/ui/PageLoader';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FileCheck2,
  Plus,
  Receipt,
  Trash2,
  UploadCloud,
} from 'lucide-react';

interface BillItemData {
  key: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  category: string;
}

const PRIORITY_CURRENCIES = ['UZS', 'RUB', 'USD', 'INR', 'GBP', 'EUR', 'AED', 'SAR', 'OMR', 'BDT'] as const;

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Math.sign(value) * 1e-9) * 100) / 100;
}

function deriveEffectiveBillStatus(
  requestedStatus: string,
  totalAmount: number,
  paidAmount: number
): string {
  if (requestedStatus === 'CANCELLED') return 'CANCELLED';
  if (totalAmount > 0 && paidAmount >= totalAmount - 0.005) return 'PAID';
  if (paidAmount > 0.005) return 'PARTIALLY_PAID';
  return requestedStatus === 'OVERDUE' ? 'OVERDUE' : 'PENDING';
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

function formatExactBillAmount(
  amount: number,
  currencyCode: string,
  intlTag: string = 'en-US'
): string {
  const curr = (currencyCode || 'USD').toUpperCase();
  const formatLocale = curr === 'INR' && intlTag === 'en-US' ? 'en-IN' : intlTag;
  return `${curr} ${amount.toLocaleString(formatLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function CreateBillWizardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedCaseId = searchParams.get('caseId');
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('portals.manager.billing');
  const tLayout = useTranslations('portals.manager.layout.breadcrumbs');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const billTitleId = useId();
  const billPaidId = useId();
  const billNotesId = useId();
  const billFileId = useId();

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

  const currencyOptions: SelectOption[] = useMemo(() => {
    const allCodes = Object.keys(SUPPORTED_CURRENCIES);
    const ordered = [
      ...PRIORITY_CURRENCIES.filter((code) => allCodes.includes(code)),
      ...allCodes.filter((code) => !(PRIORITY_CURRENCIES as readonly string[]).includes(code)),
    ];
    return ordered.map((code) => ({
      value: code,
      label: t.has(`currencies.${code}`)
        ? t(`currencies.${code}`)
        : `${code} — ${SUPPORTED_CURRENCIES[code].name}`,
    }));
  }, [t]);

  const itemCategoryOptions: SelectOption[] = useMemo(
    () => [
      { value: 'SURGERY_OT', label: t('itemCategories.SURGERY_OT') },
      { value: 'BED_RENT', label: t('itemCategories.BED_RENT') },
      { value: 'ICU_CARE', label: t('itemCategories.ICU_CARE') },
      { value: 'PHARMACY', label: t('itemCategories.PHARMACY') },
      { value: 'DIAGNOSTICS', label: t('itemCategories.DIAGNOSTICS') },
      { value: 'LABS', label: t('itemCategories.LABS') },
      { value: 'IMPLANT', label: t('itemCategories.IMPLANT') },
      { value: 'ANESTHESIA', label: t('itemCategories.ANESTHESIA') },
      { value: 'CONSULTATION', label: t('itemCategories.CONSULTATION') },
      { value: 'REHAB', label: t('itemCategories.REHAB') },
      { value: 'ACCOMMODATION', label: t('itemCategories.ACCOMMODATION') },
      { value: 'ADMIN_SERVICE', label: t('itemCategories.ADMIN_SERVICE') },
      { value: 'GENERAL', label: t('itemCategories.GENERAL') },
    ],
    [t]
  );

  const nextItemKeyRef = useRef(1);
  const makeBillItemKey = useCallback(() => {
    const key = `item-${nextItemKeyRef.current}`;
    nextItemKeyRef.current += 1;
    return key;
  }, []);

  const defaultLineDescription = t('defaultSurgicalItem');

  const [caseOptions, setCaseOptions] = useState<CaseOption[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [pendingCreateConfirm, setPendingCreateConfirm] = useState(false);

  const [initialCaseId, setInitialCaseId] = useState('');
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
  const [multiFileNotice, setMultiFileNotice] = useState<{ count: number; attachedName: string } | null>(null);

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

  const [lineItems, setLineItems] = useState<BillItemData[]>([
    {
      key: 'item-0',
      description: defaultLineDescription,
      quantity: 1,
      unitPrice: 1500,
      amount: 1500,
      category: 'SURGERY_OT',
    },
  ]);

  const lineItemsDirty = useMemo(() => {
    if (lineItems.length !== 1) return true;
    const only = lineItems[0];
    return (
      only.description !== defaultLineDescription ||
      only.quantity !== 1 ||
      only.unitPrice !== 1500 ||
      only.category !== 'SURGERY_OT'
    );
  }, [lineItems, defaultLineDescription]);

  const isDirty =
    !isSubmitting &&
    !submittedSuccessfully &&
    Boolean(
      (initialCaseId && selectedCaseId !== initialCaseId) ||
        selectedHospitalId ||
        billTitle.trim() ||
        billCategory !== 'HOSPITAL_SURGERY' ||
        currency !== 'USD' ||
        billStatus !== 'PENDING' ||
        (paidAmountInput.trim() && paidAmountInput !== '0') ||
        dueDateInput ||
        notesInput.trim() ||
        billFile ||
        lineItemsDirty
    );
  useUnsavedChangesGuard(isDirty, t('createModal.subtitle'));

  const loadMeta = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/v1/manager/billing?meta=true');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        const msg = translateApiError(data, tErrors, t('toasts.loadFailed'));
        setLoadError(msg);
        toast.error(msg, t('toasts.fetchErrorTitle'));
        return;
      }
      const rawCases: MetadataCaseItem[] = data.data?.metadata?.cases || [];
      const opts: CaseOption[] = rawCases.map((c) => ({
        caseId: c.id,
        patientId: c.patientId,
        patientName: c.patient?.user?.fullName || t('patientFallback'),
        caseStatus: c.status,
      }));
      setCaseOptions(opts);
      setHospitals(data.data?.metadata?.hospitals || []);

      if (opts.length > 0) {
        const defaultId =
          requestedCaseId && opts.some((o) => o.caseId === requestedCaseId)
            ? requestedCaseId
            : opts[0].caseId;
        setInitialCaseId((prev) => prev || defaultId);
        setSelectedCaseId((prev) => {
          if (prev && opts.some((o) => o.caseId === prev)) return prev;
          return defaultId;
        });
      }
    } catch (err) {
      console.error('Failed to load billing metadata', err);
      const msg = translateApiError(err, tErrors, t('toasts.loadFailed'));
      setLoadError(msg);
      toast.error(msg, t('toasts.fetchErrorTitle'));
    } finally {
      setIsLoading(false);
    }
  }, [requestedCaseId, t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadMeta();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadMeta]);

  const handleOcrFileUpload = async (filesInput: FileList | File[]) => {
    const files = Array.from(filesInput).filter((f) => f && f.size > 0);
    if (files.length === 0) return;

    setBillFile(files[0]);
    setMultiFileNotice(
      files.length > 1 ? { count: files.length, attachedName: files[0].name } : null
    );
    setIsOcrScanning(true);
    setOcrSuccessData(null);

    try {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));

      const res = await fetch('/api/v1/manager/billing/ocr', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.data?.ocr) {
        const ocr = data.data.ocr as OcrExtractionPayload;
        setBillTitle(ocr.title || t('createModal.ocrFallbackTitleDefault'));
        setBillCategory(ocr.category || 'HOSPITAL_SURGERY');
        setCurrency(
          ocr.currency && Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, ocr.currency.toUpperCase())
            ? ocr.currency.toUpperCase()
            : 'USD'
        );

        if (ocr.items && ocr.items.length > 0) {
          setLineItems(
            ocr.items.map((it) => {
              const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
              const unit = Math.max(0, Number(it.unitPrice) || 0);
              return {
                key: makeBillItemKey(),
                description: it.description,
                quantity: qty,
                unitPrice: unit,
                amount: roundMoney(it.amount !== undefined ? Number(it.amount) : qty * unit),
                category: it.category,
              };
            })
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
          toast.warning(t('toasts.ocrFallbackWarn'), t('toasts.ocrFallbackTitle'));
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
        toast.error(
          translateApiError(data, tErrors, t('toasts.ocrFailed')),
          t('toasts.ocrFailedTitle')
        );
      }
    } catch (err) {
      console.error('Multi-Page OCR Error', err);
      toast.error(
        translateApiError(err, tErrors, t('toasts.ocrNetError')),
        t('toasts.ocrScanFailedTitle')
      );
    } finally {
      setIsOcrScanning(false);
    }
  };

  const addLineItem = () => {
    setLineItems((prev) => [
      ...prev,
      {
        key: makeBillItemKey(),
        description: '',
        quantity: 1,
        unitPrice: 0,
        amount: 0,
        category: 'SURGERY_OT',
      },
    ]);
  };

  const removeLineItem = (itemKey: string) => {
    setLineItems((prev) => (prev.length === 1 ? prev : prev.filter((item) => item.key !== itemKey)));
  };

  const updateLineItem = (
    itemKey: string,
    field: Exclude<keyof BillItemData, 'key' | 'amount'>,
    value: string | number
  ) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.key !== itemKey) return item;
        const next: BillItemData = { ...item, [field]: value } as BillItemData;
        if (field === 'quantity' || field === 'unitPrice') {
          const qty = field === 'quantity' ? Number(value) : Number(item.quantity);
          const price = field === 'unitPrice' ? Number(value) : Number(item.unitPrice);
          const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
          const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
          next.amount = roundMoney(safeQty * safePrice);
        }
        return next;
      })
    );
  };

  const computedTotal = useMemo(
    () => roundMoney(lineItems.reduce((acc, item) => acc + (Number(item.amount) || 0), 0)),
    [lineItems]
  );

  const parsedPaidAmount = useMemo(() => {
    const num = paidAmountInput.trim() ? Number(paidAmountInput) : 0;
    return Number.isFinite(num) ? roundMoney(num) : NaN;
  }, [paidAmountInput]);

  const derivedEffectiveStatus = useMemo(
    () =>
      deriveEffectiveBillStatus(
        billStatus,
        computedTotal,
        Number.isFinite(parsedPaidAmount) ? parsedPaidAmount : 0
      ),
    [billStatus, computedTotal, parsedPaidAmount]
  );

  const selectedPatientId = useMemo(
    () => caseOptions.find((opt) => opt.caseId === selectedCaseId)?.patientId ?? '',
    [caseOptions, selectedCaseId]
  );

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
      formData.append('status', derivedEffectiveStatus);
      formData.append('paidAmount', String(Number.isFinite(parsedPaidAmount) ? parsedPaidAmount : 0));
      if (dueDateInput) formData.append('dueDate', dueDateInput);
      if (notesInput) formData.append('notes', notesInput);
      formData.append(
        'items',
        JSON.stringify(
          lineItems.map(({ key: _key, ...rest }) => {
            void _key;
            return {
              ...rest,
              description: rest.description.trim(),
              quantity: Math.round(Number(rest.quantity)),
              unitPrice: roundMoney(Number(rest.unitPrice)),
              amount: roundMoney(Number(rest.amount)),
            };
          })
        )
      );
      if (billFile) formData.append('file', billFile);

      const res = await fetch('/api/v1/manager/billing', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSubmittedSuccessfully(true);
        toast.success(
          t('toasts.createSuccess', {
            billNumber: data.data?.bill?.billNumber || '',
            count: lineItems.length,
          }),
          t('toasts.billCreatedTitle')
        );
        router.push('/manager/billing');
      } else {
        toast.error(
          translateApiError(data, tErrors, t('toasts.createFailed')),
          t('toasts.createErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.createNetError')),
        t('toasts.connErrorTitle')
      );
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

    const hasInvalidQty = lineItems.some((item) => {
      const qty = Number(item.quantity);
      return !Number.isFinite(qty) || !Number.isInteger(qty) || qty < 1;
    });
    if (hasInvalidQty) {
      toast.error(t('validation.qtyPositive'), t('validation.title'));
      return;
    }

    const hasInvalidPrice = lineItems.some((item) => {
      const price = Number(item.unitPrice);
      return !Number.isFinite(price) || price <= 0;
    });
    if (hasInvalidPrice || computedTotal <= 0) {
      toast.error(t('validation.pricePositive'), t('validation.title'));
      return;
    }

    if (!Number.isFinite(parsedPaidAmount) || parsedPaidAmount < 0 || parsedPaidAmount > computedTotal + 0.005) {
      toast.error(t('validation.paidInvalid'), t('validation.title'));
      return;
    }

    if (billStatus === 'PAID' && parsedPaidAmount + 0.005 < computedTotal) {
      toast.error(t('validation.paidStatusMismatch'), t('validation.title'));
      return;
    }

    if (billStatus === 'PARTIALLY_PAID' && parsedPaidAmount <= 0.005) {
      toast.error(t('validation.partialStatusMismatch'), t('validation.title'));
      return;
    }

    setPendingCreateConfirm(true);
  };

  if (isLoading) {
    return <PageLoader label={t('loading')} />;
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t('createModal.title')}
          subtitle={t('createModal.subtitle')}
          breadcrumbs={[
            { label: t('title'), href: '/manager/billing' },
            { label: tLayout('createBill') },
          ]}
        />
        <Card className="p-6 max-w-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-surface-900">{t('toasts.fetchErrorTitle')}</p>
                <p className="text-sm text-surface-600">{loadError}</p>
              </div>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={() => void loadMeta()}>
              {t('retryBtn')}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('createModal.title')}
        subtitle={t('createModal.subtitle')}
        breadcrumbs={[
          { label: t('title'), href: '/manager/billing' },
          { label: tLayout('createBill') },
        ]}
        actions={
          <Link
            href="/manager/billing"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('createModal.cancelBtn')}</span>
          </Link>
        }
      />

      <form onSubmit={handleFormSubmit} className="max-w-4xl space-y-6">
        {/* Step Indicator */}
        <nav aria-label={t('createModal.stepsAria')} className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setStep1Error(null);
              setCreateStep(1);
            }}
            aria-current={createStep === 1 ? 'step' : undefined}
            className={`min-h-11 px-4 py-3 rounded-md border text-start transition-colors flex items-center gap-3 ${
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
            className={`min-h-11 px-4 py-3 rounded-md border text-start transition-colors flex items-center gap-3 ${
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
          <div className="space-y-6">
            <FormSectionCard
              icon={<UploadCloud className="w-4 h-4" />}
              title={t('createModal.ocrTitle')}
              description={t('createModal.ocrDesc')}
              headerActions={
                <span className="bg-primary-50 text-primary-700 text-xs font-medium px-2 py-0.5 rounded border border-primary-200">
                  {t('createModal.ocrBadge')}
                </span>
              }
            >
              <div className="relative border border-dashed border-surface-400 hover:border-primary-600 rounded-md p-4 bg-white transition-colors text-center cursor-pointer">
                <input
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png"
                  aria-label={t('createModal.ocrAria')}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      void handleOcrFileUpload(e.target.files);
                    }
                  }}
                  disabled={isOcrScanning}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                />
                {isOcrScanning ? (
                  <div className="flex items-center justify-center gap-2 text-xs font-medium text-primary-700 py-1">
                    <div
                      role="status"
                      className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
                    >
                      <span className="sr-only">{t('createModal.ocrScanning')}</span>
                    </div>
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
                            : t('createModal.ocrSuccessHeading', {
                                confidence: ocrSuccessData.confidence,
                              })}
                        </p>
                        <p className="text-xs text-surface-600">
                          {t('createModal.ocrItemsPages', {
                            itemCount: ocrSuccessData.itemCount,
                            pageCount: ocrSuccessData.pageCount,
                          })}
                          {ocrSuccessData.hospitalName
                            ? ` (${ocrSuccessData.hospitalName})`
                            : ''}
                          .
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium border px-2 py-0.5 rounded shrink-0 ${
                        ocrSuccessData.extractionMode === 'SCANNED_FALLBACK'
                          ? 'bg-warning-100 text-warning-800 border-warning-200'
                          : 'bg-success-100 text-success-800 border-success-200'
                      }`}
                    >
                      {ocrSuccessData.extractionMode === 'SCANNED_FALLBACK'
                        ? t('createModal.ocrFallbackBadge')
                        : t('createModal.ocrDigitalBadge')}
                    </span>
                  </div>

                  {ocrSuccessData.pages && ocrSuccessData.pages.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-surface-200">
                      {ocrSuccessData.pages.map((p) => (
                        <span
                          key={p.pageNumber}
                          className="bg-white text-surface-700 text-xs font-medium px-2 py-0.5 rounded border border-surface-200 flex items-center gap-1 tabular-nums"
                        >
                          <span>
                            {t('createModal.ocrPageItem', { pageNumber: p.pageNumber })}
                          </span>
                          <span>
                            {t('createModal.ocrPageItemsCount', {
                              itemsFound: p.itemsFound,
                            })}
                          </span>
                          <span className="font-semibold text-surface-900">
                            (
                            <PriceTag
                              amountInINR={p.pageSubtotal}
                              sourceCurrency={currency}
                              size="xs"
                            />
                            )
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </FormSectionCard>

            <FormSectionCard
              icon={<Receipt className="w-4 h-4" />}
              title={t('createModal.step1Title')}
              description={t('createModal.step1Desc')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label={t('createModal.selectCaseLabel')}
                  required
                  searchable
                  value={selectedCaseId}
                  onChange={(val) => {
                    setSelectedCaseId(val);
                    if (step1Error) setStep1Error(null);
                  }}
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

                <div className="space-y-1.5">
                  <label
                    htmlFor={billTitleId}
                    className="text-xs font-semibold text-surface-600 block"
                  >
                    {t('createModal.invoiceTitleLabel')}{' '}
                    <span className="text-danger-600">*</span>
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
                    className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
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
                  searchable
                  value={currency}
                  onChange={(val) => setCurrency(val)}
                  options={currencyOptions}
                />

                <DatePicker
                  label={t('createModal.dueDateLabel')}
                  value={dueDateInput}
                  onChange={(val) => setDueDateInput(val)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={billFileId}
                  className="text-xs font-semibold text-surface-600 block"
                >
                  {t('createModal.attachPdfLabel')}
                </label>
                <input
                  id={billFileId}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => {
                    setMultiFileNotice(null);
                    setBillFile(e.target.files?.[0] || null);
                  }}
                  className="w-full text-xs text-surface-600 file:me-4 file:py-2 file:px-3.5 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50 min-h-11"
                />
                {billFile && (
                  <p className="text-xs text-surface-600">
                    {t('createModal.attachedPrefix')}{' '}
                    <span className="font-medium text-surface-900">{billFile.name}</span>
                  </p>
                )}
                {multiFileNotice && (
                  <p className="text-xs text-warning-800 bg-warning-50 border border-warning-200 rounded-md px-2.5 py-1.5">
                    {t('createModal.multiFileNotice', {
                      count: multiFileNotice.count,
                      fileName: multiFileNotice.attachedName,
                    })}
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
                <Link
                  href="/manager/billing"
                  className="inline-flex items-center justify-center min-h-11 px-3.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 text-[13px] font-medium transition-colors"
                >
                  {t('createModal.cancelBtn')}
                </Link>
                <Button type="button" size="sm" onClick={handleNextStep}>
                  <span>{t('createModal.nextStepBtn')}</span>
                  <ArrowRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
                </Button>
              </div>
            </FormSectionCard>
          </div>
        ) : (
          <Card className="space-y-5">
            <div className="pb-4 border-b border-surface-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-surface-900 truncate">{billTitle}</p>
                <p className="text-surface-600 mt-0.5 truncate">
                  {t('createModal.caseSummaryLine', {
                    patient:
                      caseOptions.find((o) => o.caseId === selectedCaseId)?.patientName ||
                      t('patientFallback'),
                    caseShort: selectedCaseId.slice(-6),
                  })}
                  {selectedHospitalId
                    ? ` · ${
                        hospitals.find((h) => h.id === selectedHospitalId)?.name ||
                        t('hospitalFallback')
                      }`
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

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                  {t('createModal.subChargesHeading')}
                </h2>
                <Button type="button" size="sm" onClick={addLineItem} variant="secondary">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('createModal.addLineItemBtn')}</span>
                </Button>
              </div>

              <div className="divide-y divide-surface-200 border-y border-surface-200">
                {lineItems.map((item, idx) => (
                  <div
                    key={item.key}
                    className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                  >
                    <div className="sm:col-span-5">
                      <label className="text-xs font-semibold text-surface-600 block sm:sr-only mb-1">
                        {t('createModal.descSrLabel')}
                      </label>
                      <input
                        type="text"
                        aria-label={t('createModal.descAria', { index: idx + 1 })}
                        placeholder={t('createModal.descPlaceholder')}
                        value={item.description}
                        onChange={(e) => updateLineItem(item.key, 'description', e.target.value)}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <Select
                        ariaLabel={t('createModal.catAria', { index: idx + 1 })}
                        value={item.category}
                        onChange={(val) => updateLineItem(item.key, 'category', val)}
                        options={itemCategoryOptions}
                      />
                    </div>

                    <div className="sm:col-span-1">
                      <label className="text-xs font-semibold text-surface-600 block sm:sr-only mb-1">
                        {t('createModal.qtySrLabel')}
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        aria-label={t('createModal.qtyAria', { index: idx + 1 })}
                        placeholder={t('createModal.qtyPlaceholder')}
                        value={item.quantity}
                        onChange={(e) => updateLineItem(item.key, 'quantity', e.target.value)}
                        className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-center focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-surface-600 block sm:sr-only mb-1">
                        {t('createModal.unitPriceSrLabel', { currency })}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        aria-label={t('createModal.unitPriceAria', {
                          index: idx + 1,
                          currency,
                        })}
                        placeholder={t('createModal.unitPricePlaceholder', { currency })}
                        value={item.unitPrice}
                        onChange={(e) => updateLineItem(item.key, 'unitPrice', e.target.value)}
                        className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-end focus:outline-none focus:border-primary-600"
                      />
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-between ps-1">
                      <PriceTag
                        amountInINR={item.amount || 0}
                        sourceCurrency={currency}
                        size="sm"
                      />
                      {lineItems.length > 1 && (
                        <button
                          type="button"
                          aria-label={t('createModal.removeItemAria', { index: idx + 1 })}
                          onClick={() => removeLineItem(item.key)}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-surface-200">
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

              <div className="space-y-1.5">
                <label
                  htmlFor={billPaidId}
                  className="text-xs font-semibold text-surface-600 block"
                >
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
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor={billNotesId}
                  className="text-xs font-semibold text-surface-600 block"
                >
                  {t('createModal.billingNotesLabel')}
                </label>
                <input
                  id={billNotesId}
                  type="text"
                  placeholder={t('createModal.billingNotesPlaceholder')}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="w-full min-h-11 px-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-surface-200 space-y-2">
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
                    roundMoney(
                      computedTotal - (Number.isFinite(parsedPaidAmount) ? parsedPaidAmount : 0)
                    )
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
                <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                <span>{t('createModal.backBtn')}</span>
              </Button>

              <div className="flex items-center gap-2.5">
                <Link
                  href="/manager/billing"
                  className="inline-flex items-center justify-center min-h-11 px-3.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 text-[13px] font-medium transition-colors"
                >
                  {t('createModal.cancelBtn')}
                </Link>
                <Button
                  type="submit"
                  size="sm"
                  isLoading={isSubmitting}
                  disabled={isSubmitting}
                >
                  {!isSubmitting && <Receipt className="w-4 h-4" aria-hidden="true" />}
                  <span>
                    {isSubmitting
                      ? t('createModal.creatingBtn')
                      : t('createModal.issueBtn')}
                  </span>
                </Button>
              </div>
            </div>
          </Card>
        )}
      </form>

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
                  value: localizeEnumLabel(derivedEffectiveStatus, tEnums, 'status'),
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

export default function ManagerCreateBillPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <CreateBillWizardContent />
    </Suspense>
  );
}
