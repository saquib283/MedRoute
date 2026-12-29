'use client';

/**
 * Afzal Healthcare (MediRoute India) — Dedicated Master Split Invoice Builder
 * Full page for creating multi-party split invoices or 3-stage milestone installments.
 */

import { useState, useEffect, useMemo, useId, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { PriceTag } from '@/components/ui/PriceTag';
import { Select } from '@/components/ui/Select';
import { PageLoader } from '@/components/ui/PageLoader';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import {
  Plus,
  Trash2,
  Save,
  Receipt,
  Calculator,
} from 'lucide-react';

interface CaseOption {
  id: string;
  patient: {
    nationality: string;
    user: { fullName: string; email: string };
  };
}

interface HospitalOption {
  id: string;
  name: string;
  commissionRate: number | null;
}

interface HotelOption {
  id: string;
  name: string;
  commissionPercent: number | null;
}

interface CommissionRuleOption {
  id: string;
  category: string;
  partnerId: string | null;
  ratePercent: number | string;
  flatFee: number | string | null;
  minFee: number | string | null;
  maxFee: number | string | null;
  currency: string;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
}

function isRuleCurrentlyEffective(rule: CommissionRuleOption, nowMs: number): boolean {
  if (!rule.isActive) return false;
  if (rule.startDate) {
    const startMs = new Date(rule.startDate).getTime();
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  if (rule.endDate) {
    const endMs = new Date(rule.endDate).getTime();
    if (Number.isFinite(endMs) && endMs < nowMs) return false;
  }
  return true;
}

function resolvePreviewRule(params: {
  rules: CommissionRuleOption[];
  category: string;
  partnerId: string | null;
  entityRate: number | null | undefined;
  fallbackRate: number;
}): {
  ratePercent: number;
  flatFee: number;
  minFee: number | null;
  maxFee: number | null;
  currency: string;
  sourceLabel: 'rule' | 'entity' | 'default';
} {
  const nowMs = Date.now();
  const effective = params.rules.filter(
    (r) => r.category === params.category && isRuleCurrentlyEffective(r, nowMs)
  );
  if (params.partnerId) {
    const specific = effective.find((r) => r.partnerId === params.partnerId);
    if (specific) {
      return {
        ratePercent: Number(specific.ratePercent) || 0,
        flatFee: specific.flatFee !== null && specific.flatFee !== undefined ? Number(specific.flatFee) : 0,
        minFee: specific.minFee !== null && specific.minFee !== undefined ? Number(specific.minFee) : null,
        maxFee: specific.maxFee !== null && specific.maxFee !== undefined ? Number(specific.maxFee) : null,
        currency: (specific.currency || 'INR').toUpperCase(),
        sourceLabel: 'rule',
      };
    }
  }
  if (params.entityRate !== null && params.entityRate !== undefined && Number.isFinite(Number(params.entityRate))) {
    return {
      ratePercent: Number(params.entityRate),
      flatFee: 0,
      minFee: null,
      maxFee: null,
      currency: 'INR',
      sourceLabel: 'entity',
    };
  }
  const globalRule = effective.find((r) => !r.partnerId);
  if (globalRule) {
    return {
      ratePercent: Number(globalRule.ratePercent) || 0,
      flatFee: globalRule.flatFee !== null && globalRule.flatFee !== undefined ? Number(globalRule.flatFee) : 0,
      minFee: globalRule.minFee !== null && globalRule.minFee !== undefined ? Number(globalRule.minFee) : null,
      maxFee: globalRule.maxFee !== null && globalRule.maxFee !== undefined ? Number(globalRule.maxFee) : null,
      currency: (globalRule.currency || 'INR').toUpperCase(),
      sourceLabel: 'rule',
    };
  }
  return {
    ratePercent: params.fallbackRate,
    flatFee: 0,
    minFee: null,
    maxFee: null,
    currency: 'INR',
    sourceLabel: 'default',
  };
}

interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  category: string;
}

const DEFAULT_TAX_RATE_PCT = 18;

function createLineItem(category = 'PROCEDURE'): LineItem {
  return {
    id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    description: '',
    quantity: 1,
    unitPrice: 0,
    category,
  };
}

export default function CreateMasterInvoicePage() {
  const router = useRouter();
  const t = useTranslations('admin.billingCreate');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const idempotencyKeyRef = useRef<string>('');

  const [cases, setCases] = useState<CaseOption[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [hotels, setHotels] = useState<HotelOption[]>([]);
  const [commissionRules, setCommissionRules] = useState<CommissionRuleOption[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [taxRatePct, setTaxRatePct] = useState<number>(DEFAULT_TAX_RATE_PCT);
  const [taxRateLoaded, setTaxRateLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  // Form State
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [selectedHotelId, setSelectedHotelId] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [isMilestoneMode, setIsMilestoneMode] = useState(false);
  const [procedureTitle, setProcedureTitle] = useState('Inpatient Surgical & Hospital Care');
  const procedureTitleId = useId();
  const lineItemsIdPrefix = useId();

  // Line items
  const [lineItems, setLineItems] = useState<LineItem[]>(() => [createLineItem('PROCEDURE')]);

  const loadData = useCallback(async () => {
    try {
      setLoadingInitial(true);
      setLoadError(null);
      const [casesRes, rulesRes] = await Promise.all([
        fetch('/api/v1/manager/cases'),
        fetch('/api/v1/finance/commission-rules'),
      ]);

      const casesData = await casesRes.json().catch(() => null);
      const rulesData = await rulesRes.json().catch(() => null);

      if (!casesRes.ok) {
        const msg = translateApiError(casesData?.error, tErrors, t('loadCasesFailed'));
        setLoadError(msg);
        toast.error(msg);
        return;
      }

      if (!rulesRes.ok) {
        const msg = translateApiError(rulesData?.error, tErrors, t('loadRulesFailed'));
        setLoadError(msg);
        toast.error(msg);
        return;
      }

      const loadedCases: CaseOption[] =
        casesData?.data?.cases ?? casesData?.cases ?? [];
      setCases(loadedCases);
      const initCaseId = loadedCases[0]?.id ?? '';
      setSelectedCaseId(initCaseId);

      if (rulesData?.success && rulesData.data?.partners) {
        setHospitals(rulesData.data.partners.hospitals || []);
        setHotels(rulesData.data.partners.hotels || []);
      }
      if (rulesData?.success && Array.isArray(rulesData.data?.rules)) {
        setCommissionRules(rulesData.data.rules);
      }

      // Leave hospital & hotel unselected by default ("None / Unspecified")
      setSelectedHospitalId('');
      setSelectedHotelId('');

      const rawTaxRate = rulesData?.data?.taxRate;
      if (rawTaxRate !== null && rawTaxRate !== undefined && rawTaxRate !== '') {
        const initialTax = Number(rawTaxRate);
        if (Number.isFinite(initialTax) && initialTax >= 0 && initialTax <= 100) {
          setTaxRatePct(initialTax);
          setTaxRateLoaded(true);
        }
      } else {
        setTaxRateLoaded(false);
      }

      setInitialSnapshot(
        JSON.stringify({
          selectedCaseId: initCaseId,
          selectedHospitalId: '',
          selectedHotelId: '',
          currency: 'USD',
          isMilestoneMode: false,
          procedureTitle: 'Inpatient Surgical & Hospital Care',
          lineItems: [{ description: '', quantity: 1, unitPrice: 0, category: 'PROCEDURE' }],
        })
      );
    } catch {
      const msg = t('loadNetworkError');
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoadingInitial(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const addLineItem = () => {
    setLineItems((prev) => [...prev, createLineItem('PROCEDURE')]);
  };

  const removeLineItem = (id: string) => {
    setLineItems((prev) => (prev.length <= 1 ? prev : prev.filter((item) => item.id !== id)));
  };

  const updateLineItem = (id: string, field: keyof Omit<LineItem, 'id'>, value: string | number) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'quantity' || field === 'unitPrice') {
          return { ...item, [field]: Number(value) };
        }
        return { ...item, [field]: String(value) };
      })
    );
  };

  // Calculations
  const round2 = (n: number) => Math.round((n + 1e-9) * 100) / 100;
  const subtotal = round2(
    lineItems.reduce((sum, item) => sum + Number(item.unitPrice || 0) * (item.quantity || 1), 0)
  );
  const taxAmount = round2(subtotal * (taxRatePct / 100));
  const grandTotal = round2(subtotal + taxAmount);

  // Split calculations synced with active CommissionRules & partner defaults (server recalculates overrides/FX)
  const selectedHospital = hospitals.find((h) => h.id === selectedHospitalId);
  const selectedHotel = hotels.find((h) => h.id === selectedHotelId);

  const hospitalRule = useMemo(
    () =>
      resolvePreviewRule({
        rules: commissionRules,
        category: 'HOSPITAL_SURGICAL',
        partnerId: selectedHospitalId || null,
        entityRate: selectedHospital?.commissionRate,
        fallbackRate: 12.5,
      }),
    [commissionRules, selectedHospitalId, selectedHospital?.commissionRate]
  );
  const hotelRule = useMemo(
    () =>
      resolvePreviewRule({
        rules: commissionRules,
        category: 'HOTEL_ACCOMMODATION',
        partnerId: selectedHotelId || null,
        entityRate: selectedHotel?.commissionPercent,
        fallbackRate: 15,
      }),
    [commissionRules, selectedHotelId, selectedHotel?.commissionPercent]
  );
  const logisticsRule = useMemo(
    () =>
      resolvePreviewRule({
        rules: commissionRules,
        category: 'LOGISTICS_TRANSFER',
        partnerId: null,
        entityRate: null,
        fallbackRate: 0,
      }),
    [commissionRules]
  );

  const hospitalRatePct = hospitalRule.ratePercent;
  const hotelRatePct = hotelRule.ratePercent;

  const computePreviewCommission = (
    gross: number,
    rule: ReturnType<typeof resolvePreviewRule>,
    active: boolean
  ): number => {
    if (!active || gross <= 0) return 0;
    let raw = gross * (rule.ratePercent / 100);
    if (rule.currency === currency.toUpperCase()) {
      raw += rule.flatFee;
      if (rule.minFee !== null && raw < rule.minFee) raw = rule.minFee;
      if (rule.maxFee !== null && raw > rule.maxFee) raw = rule.maxFee;
    }
    return round2(Math.min(gross, Math.max(0, raw)));
  };

  const hospitalGross = round2(
    lineItems.filter((i) => i.category === 'PROCEDURE').reduce((s, i) => s + Number(i.unitPrice || 0) * i.quantity, 0)
  );
  const hotelGross = round2(
    lineItems.filter((i) => i.category === 'ROOM').reduce((s, i) => s + Number(i.unitPrice || 0) * i.quantity, 0)
  );
  const logisticsGross = round2(
    lineItems.filter((i) => i.category === 'TRANSPORT').reduce((s, i) => s + Number(i.unitPrice || 0) * i.quantity, 0)
  );
  const facilitationGross = round2(
    lineItems.filter((i) => i.category === 'FEE').reduce((s, i) => s + Number(i.unitPrice || 0) * i.quantity, 0)
  );

  const hospitalComm = computePreviewCommission(hospitalGross, hospitalRule, Boolean(selectedHospitalId));
  const hotelComm = computePreviewCommission(hotelGross, hotelRule, Boolean(selectedHotelId));
  // Invoice schema does not link a logisticsPartnerId yet, so logistics commission & settlement are not accrued on invoices.
  const logisticsComm = 0;
  const totalPlatformMargin = round2(
    hospitalComm + hotelComm + logisticsComm + (isMilestoneMode ? 0 : facilitationGross)
  );

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        selectedCaseId,
        selectedHospitalId,
        selectedHotelId,
        currency,
        isMilestoneMode,
        procedureTitle,
        lineItems: lineItems.map(({ description, quantity, unitPrice, category }) => ({
          description,
          quantity,
          unitPrice,
          category,
        })),
      }),
    [selectedCaseId, selectedHospitalId, selectedHotelId, currency, isMilestoneMode, procedureTitle, lineItems]
  );

  const isDirty =
    !loadingInitial &&
    !submitting &&
    !submittedSuccessfully &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;

  useUnsavedChangesGuard(
    isDirty,
    t('unsavedWarning')
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCaseId) {
      toast.error(t('selectCaseError'));
      return;
    }
    for (let idx = 0; idx < lineItems.length; idx += 1) {
      const item = lineItems[idx];
      if (!item.description.trim()) {
        toast.error(t('lineDescRequired', { index: idx + 1 }));
        return;
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        toast.error(t('lineQtyInvalid', { index: idx + 1 }));
        return;
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice <= 0) {
        toast.error(t('linePriceInvalid', { index: idx + 1 }));
        return;
      }
    }
    if (subtotal <= 0) {
      toast.error(t('subtotalPositive'));
      return;
    }
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    setConfirmCreateOpen(true);
  };

  const executeCreateInvoice = async () => {
    try {
      setSubmitting(true);
      const idempotencyKey =
        idempotencyKeyRef.current ||
        `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      if (isMilestoneMode) {
        const res = await fetch('/api/v1/finance/invoices/milestones', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            caseId: selectedCaseId,
            hospitalId: selectedHospitalId || null,
            hotelId: selectedHotelId || null,
            totalPackageCost: subtotal,
            hotelAmount: hotelGross > 0 ? hotelGross : undefined,
            logisticsAmount: logisticsGross > 0 ? logisticsGross : undefined,
            currency,
            procedureTitle: procedureTitle.trim() || 'Inpatient Surgical & Hospital Care',
            idempotencyKey,
          }),
        });

        const d = await res.json().catch(() => null);
        if (res.ok && d?.success) {
          setSubmittedSuccessfully(true);
          toast.success(t('milestonesSuccess'));
          router.push('/admin/billing');
        } else {
          toast.error(translateApiError(d?.error, tErrors, t('milestonesFailed')));
        }
      } else {
        const res = await fetch('/api/v1/finance/invoices', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            caseId: selectedCaseId,
            hospitalId: selectedHospitalId || null,
            hotelId: selectedHotelId || null,
            invoiceType: 'TREATMENT',
            currency,
            lineItems: lineItems.map(({ description, quantity, unitPrice, category }) => ({
              description: description.trim(),
              quantity,
              unitPrice,
              category,
            })),
          }),
        });

        const d = await res.json().catch(() => null);
        if (res.ok && d?.success) {
          setSubmittedSuccessfully(true);
          toast.success(t('invoiceCreated', { number: d.data.invoice.invoiceNumber }));
          router.push('/admin/billing');
        } else {
          toast.error(translateApiError(d?.error, tErrors, t('invoiceFailed')));
        }
      }
    } catch {
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
      setConfirmCreateOpen(false);
    }
  };

  if (loadingInitial) {
    return <PageLoader />;
  }

  if (loadError) {
    return (
      <div className="space-y-6 animate-fade-in">
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          breadcrumbs={[
            { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
            { label: t('breadcrumbBilling'), href: '/admin/billing' },
            { label: t('breadcrumbCreate') },
          ]}
        />
        <Card padding="lg">
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-danger-800">{loadError}</p>
            <Button size="sm" variant="secondary" onClick={() => void loadData()}>
              Retry
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbBilling'), href: '/admin/billing' },
          { label: t('breadcrumbCreate') },
        ]}
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Top Configuration Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card padding="lg" className="space-y-4 lg:col-span-2">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('sectionAssociation')}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t('labelCaseRef')}
                searchable
                required
                value={selectedCaseId}
                onChange={(val) => setSelectedCaseId(val)}
                options={cases.map((c) => ({
                  value: c.id,
                  label: t('caseOptionLabel', {
                    name: c.patient?.user?.fullName || t('patientFallback'),
                    nationality: c.patient?.nationality || '—',
                    id: c.id.slice(0, 10),
                  }),
                }))}
              />

              <Select
                label={t('labelCurrency')}
                searchable
                value={currency}
                onChange={(val) => setCurrency(val)}
                options={Object.values(SUPPORTED_CURRENCIES).map((meta) => ({
                  value: meta.code,
                  label: t.has(`currencies.${meta.code}`)
                    ? t(`currencies.${meta.code}`)
                    : `${meta.code} (${meta.symbol}) — ${meta.name}`,
                }))}
              />

              <Select
                label={t('labelHospital')}
                searchable
                value={selectedHospitalId}
                onChange={(val) => setSelectedHospitalId(val)}
                options={[
                  { value: '', label: 'None / Unspecified' },
                  ...hospitals.map((h) => ({
                    value: h.id,
                    label: t('hospitalOption', { name: h.name, rate: h.commissionRate ?? 12.5 }),
                  })),
                ]}
              />

              <Select
                label={t('labelHotel')}
                searchable
                value={selectedHotelId}
                onChange={(val) => setSelectedHotelId(val)}
                options={[
                  { value: '', label: 'None / Unspecified' },
                  ...hotels.map((htl) => ({
                    value: htl.id,
                    label: t('hotelOption', { name: htl.name, rate: htl.commissionPercent ?? 15 }),
                  })),
                ]}
              />
            </div>

            {/* Invoicing Mode Switch */}
            <div className="p-4 bg-primary-50 rounded-md border border-primary-200/80 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <span className="font-semibold text-primary-950 block">{t('milestoneQuestion')}</span>
                  <p className="text-primary-800 text-xs">
                    {t('milestoneDesc')}
                  </p>
                </div>

                <label className="relative inline-flex items-center min-h-[44px] px-1 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    aria-label={t('milestoneAria')}
                    checked={isMilestoneMode}
                    onChange={(e) => setIsMilestoneMode(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="relative w-11 h-6 bg-surface-300 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-600 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-surface-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-transform transition-colors peer-checked:bg-primary-900"></div>
                </label>
              </div>

              {isMilestoneMode && (
                <div>
                  <label
                    htmlFor={procedureTitleId}
                    className="block text-xs font-semibold text-primary-950 mb-1"
                  >
                    {t.has('labelProcedureTitle') ? t('labelProcedureTitle') : 'Procedure / Package Title'}
                  </label>
                  <input
                    id={procedureTitleId}
                    type="text"
                    required
                    value={procedureTitle}
                    onChange={(e) => setProcedureTitle(e.target.value)}
                    placeholder={
                      t.has('placeholderProcedureTitle')
                        ? t('placeholderProcedureTitle')
                        : 'e.g. Inpatient Surgical & Hospital Care'
                    }
                    className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                  />
                </div>
              )}
            </div>
          </Card>

          {/* Live Commission Margins Widget */}
          <Card padding="lg" className="space-y-3 lg:col-span-1">
            <h2 className="text-[15px] font-semibold text-surface-900 flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('previewHeading')}
            </h2>

            <div className="space-y-2 text-xs pt-1 tabular-nums">
              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">{t('hospitalGross', { currency })}</span>
                <PriceTag amountInINR={hospitalGross} sourceCurrency={currency} size="xs" />
              </div>
              <div className="flex justify-between py-1 border-b border-surface-100 text-primary-700 font-medium">
                <span>{t('hospitalFee', { pct: hospitalRatePct })}</span>
                <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums">
                  +<PriceTag amountInINR={hospitalComm} sourceCurrency={currency} size="xs" className="text-primary-700" />
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-surface-100 text-success-700">
                <span>{t('netHospitalPayout')}</span>
                <PriceTag amountInINR={Math.max(0, hospitalGross - hospitalComm)} sourceCurrency={currency} size="xs" className="text-success-700" />
              </div>

              <div className="flex justify-between py-1 border-b border-surface-100 pt-2">
                <span className="text-surface-600">{t('hotelGross', { currency })}</span>
                <PriceTag amountInINR={hotelGross} sourceCurrency={currency} size="xs" />
              </div>
              <div className="flex justify-between py-1 border-b border-surface-100 text-primary-700 font-medium">
                <span>{t('hotelFee', { pct: hotelRatePct })}</span>
                <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums">
                  +<PriceTag amountInINR={hotelComm} sourceCurrency={currency} size="xs" className="text-primary-700" />
                </span>
              </div>
              {hotelGross > 0 && selectedHotelId && (
                <div className="flex justify-between py-1 border-b border-surface-100 text-success-700">
                  <span>Net hotel payout</span>
                  <PriceTag amountInINR={Math.max(0, hotelGross - hotelComm)} sourceCurrency={currency} size="xs" className="text-success-700" />
                </div>
              )}

              {logisticsGross > 0 && (
                <div className="py-1.5 border-b border-surface-100 space-y-1">
                  <div className="flex justify-between text-surface-600">
                    <span>
                      Logistics commission
                      {logisticsRule.sourceLabel === 'rule' ? ` (rule: ${logisticsRule.ratePercent}%)` : ''}
                    </span>
                    <PriceTag amountInINR={0} sourceCurrency={currency} size="xs" className="text-surface-600" />
                  </div>
                  <p className="text-xs text-warning-800 bg-warning-50 border border-warning-200 rounded px-2 py-1 leading-relaxed">
                    Logistics partner commissions and automated settlements are not active in the invoice schema yet; record manually via Partner Settlements if needed.
                  </p>
                </div>
              )}

              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">{t('facilitationFee')}</span>
                <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-primary-800">
                  +<PriceTag amountInINR={facilitationGross} sourceCurrency={currency} size="xs" className="text-primary-800" />
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-surface-100 pt-2">
                <span className="text-surface-600">Subtotal</span>
                <PriceTag amountInINR={subtotal} sourceCurrency={currency} size="xs" />
              </div>
              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">
                  Estimated tax ({taxRatePct}%{taxRateLoaded ? '' : ' default'})
                </span>
                <PriceTag amountInINR={taxAmount} sourceCurrency={currency} size="xs" />
              </div>
              <div className="flex justify-between py-1.5 font-semibold text-surface-900">
                <span>Grand total</span>
                <PriceTag amountInINR={grandTotal} sourceCurrency={currency} size="xs" showCode />
              </div>

              <div className="p-3.5 bg-primary-50 border border-primary-200 text-primary-950 rounded-md mt-2 space-y-1">
                <span className="text-xs font-semibold text-primary-700 block">{t('totalNetMargin')}</span>
                <PriceTag
                  amountInINR={totalPlatformMargin}
                  sourceCurrency={currency}
                  size="lg"
                  showCode
                />
                <p className="text-xs text-primary-800">
                  {t('previewBaseRatesNote')}
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Line Items Card */}
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-100">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('itemsHeading')}</h2>
              <p className="text-[13px] text-surface-500">{t('itemsSubtitle')}</p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={addLineItem}>
              <Plus className="w-3.5 h-3.5 me-1" aria-hidden="true" /> {t('addLineItemBtn')}
            </Button>
          </div>

          <div className="space-y-3">
            {lineItems.map((item, idx) => {
              const descId = `${lineItemsIdPrefix}-desc-${item.id}`;
              const qtyId = `${lineItemsIdPrefix}-qty-${item.id}`;
              const priceId = `${lineItemsIdPrefix}-price-${item.id}`;
              const lineTotal = round2(Number(item.unitPrice || 0) * (item.quantity || 1));
              return (
              <div key={item.id} className="p-3 bg-surface-50 rounded-md border border-surface-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
                <div className="md:col-span-4">
                  <label htmlFor={descId} className="block text-xs font-semibold text-surface-600 mb-1">{t('labelDescription')}</label>
                  <input
                    id={descId}
                    type="text"
                    value={item.description}
                    onChange={(e) => updateLineItem(item.id, 'description', e.target.value)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 font-medium"
                    required
                  />
                </div>

                <div className="md:col-span-3">
                  <Select
                    label={t('labelCategory')}
                    value={item.category}
                    onChange={(val) => updateLineItem(item.id, 'category', val)}
                    options={[
                      { value: 'PROCEDURE', label: t('categoryProcedure', { pct: hospitalRatePct }) },
                      { value: 'ROOM', label: t('categoryRoom') },
                      { value: 'TRANSPORT', label: t('categoryTransport') },
                      { value: 'FEE', label: t('categoryFee') },
                    ]}
                  />
                </div>

                <div className="md:col-span-1">
                  <label htmlFor={qtyId} className="block text-xs font-semibold text-surface-600 mb-1">{t('labelQty')}</label>
                  <input
                    id={qtyId}
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantity}
                    onChange={(e) => updateLineItem(item.id, 'quantity', parseInt(e.target.value, 10) || 1)}
                    className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 tabular-nums text-center"
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <label htmlFor={priceId} className="block text-xs font-semibold text-surface-600 mb-1">{t('labelUnitPrice', { currency })}</label>
                  <input
                    id={priceId}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={item.unitPrice}
                    onChange={(e) => updateLineItem(item.id, 'unitPrice', parseFloat(e.target.value) || 0)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 tabular-nums font-semibold"
                    required
                  />
                </div>

                <div className="md:col-span-1 md:text-end md:pt-5 tabular-nums font-semibold text-surface-900">
                  <PriceTag amountInINR={lineTotal} sourceCurrency={currency} size="xs" />
                </div>

                <div className="md:col-span-1 flex justify-end md:pt-5">
                  <button
                    type="button"
                    disabled={lineItems.length <= 1}
                    onClick={() => removeLineItem(item.id)}
                    aria-label={t('removeItemAria', { index: idx + 1 })}
                    className="min-h-11 min-w-11 inline-flex items-center justify-center text-danger-600 hover:bg-danger-50 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-surface-200 flex flex-col sm:items-end gap-1.5 text-sm">
            <div className="flex items-center justify-between sm:justify-end gap-6 w-full">
              <span className="text-surface-600">Subtotal</span>
              <PriceTag amountInINR={subtotal} sourceCurrency={currency} size="sm" />
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-6 w-full">
              <span className="text-surface-600">Tax ({taxRatePct}%)</span>
              <PriceTag amountInINR={taxAmount} sourceCurrency={currency} size="sm" />
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-6 w-full pt-2 border-t border-surface-200">
              <span className="font-semibold text-surface-900">{t('totalPackageAmount')}</span>
              <PriceTag
                amountInINR={grandTotal}
                sourceCurrency={currency}
                size="xl"
                showCode
              />
            </div>
          </div>
        </Card>

        {/* Action Bar */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-surface-200">
          <Link
            href="/admin/billing"
            className="inline-flex items-center justify-center min-h-11 px-4 rounded-md bg-white border border-surface-300 text-surface-700 hover:bg-surface-50 text-sm font-medium transition-colors"
          >
            {t('cancelBtn')}
          </Link>
          <Button type="submit" isLoading={submitting} disabled={submitting} size="lg">
            <Save className="w-4 h-4 me-2" aria-hidden="true" />
            {isMilestoneMode ? t('generateMilestonesBtn') : t('issueMasterBtn')}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmCreateOpen}
        title={isMilestoneMode ? t('confirmMilestonesTitle') : t('confirmMasterTitle')}
        message={isMilestoneMode ? t('confirmMilestonesMsg') : t('confirmMasterMsg')}
        details={(() => {
          const matchedCase = cases.find((c) => c.id === selectedCaseId);
          const caseLabel = matchedCase
            ? `${matchedCase.patient?.user?.fullName || t('patientFallback')} (${matchedCase.patient?.nationality || ''}) · ${matchedCase.id.slice(0, 10)}`
            : selectedCaseId;
          const intlLocale = currency === 'INR' ? 'en-IN' : LOCALE_META[normalizeLocale(locale)].intlTag;
          const fmt = (val: number) =>
            `${currency} ${val.toLocaleString(intlLocale, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;
          return [
            { label: t('detailPatientCase'), value: caseLabel },
            {
              label: t('detailInvoiceType'),
              value: isMilestoneMode
                ? t('detailTypeMilestones')
                : t('detailTypeConsolidated', { count: lineItems.length }),
            },
            { label: 'Subtotal', value: fmt(subtotal) },
            { label: `Tax (${taxRatePct}%)`, value: fmt(taxAmount) },
            { label: t('detailTotalAmount'), value: fmt(grandTotal) },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={isMilestoneMode ? t('confirmMilestonesBtn') : t('confirmMasterBtn')}
        variant="warning"
        loading={submitting}
        onConfirm={() => void executeCreateInvoice()}
        onCancel={() => setConfirmCreateOpen(false)}
      />
    </div>
  );
}
