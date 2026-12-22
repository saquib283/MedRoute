'use client';

/**
 * Afzal Healthcare (MediRoute India) — Dedicated Master Split Invoice Builder
 * Full page for creating multi-party split invoices or 3-stage milestone installments.
 */

import { useState, useEffect, useMemo, useId } from 'react';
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

interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  category: string;
}

export default function CreateMasterInvoicePage() {
  const router = useRouter();
  const t = useTranslations('admin.billingCreate');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [cases, setCases] = useState<CaseOption[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [hotels, setHotels] = useState<HotelOption[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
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
  const [lineItems, setLineItems] = useState<LineItem[]>([
    { description: '', quantity: 1, unitPrice: 0, category: 'PROCEDURE' },
  ]);

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoadingInitial(true);
        const [casesRes, rulesRes] = await Promise.all([
          fetch('/api/v1/manager/cases'),
          fetch('/api/v1/finance/commission-rules'),
        ]);

        const casesData = await casesRes.json();
        const rulesData = await rulesRes.json();

        let initCaseId = '';
        let initHospitalId = '';
        let initHotelId = '';

        if (casesData.success && casesData.data?.cases) {
          setCases(casesData.data.cases);
          if (casesData.data.cases.length > 0) {
            initCaseId = casesData.data.cases[0].id;
            setSelectedCaseId(initCaseId);
          }
        }

        if (rulesData.success && rulesData.data?.partners) {
          setHospitals(rulesData.data.partners.hospitals || []);
          setHotels(rulesData.data.partners.hotels || []);
          if (rulesData.data.partners.hospitals?.length > 0) {
            initHospitalId = rulesData.data.partners.hospitals[0].id;
            setSelectedHospitalId(initHospitalId);
          }
          if (rulesData.data.partners.hotels?.length > 0) {
            initHotelId = rulesData.data.partners.hotels[0].id;
            setSelectedHotelId(initHotelId);
          }
        }

        setInitialSnapshot(
          JSON.stringify({
            selectedCaseId: initCaseId,
            selectedHospitalId: initHospitalId,
            selectedHotelId: initHotelId,
            currency: 'USD',
            isMilestoneMode: false,
            procedureTitle: 'Inpatient Surgical & Hospital Care',
            lineItems: [{ description: '', quantity: 1, unitPrice: 0, category: 'PROCEDURE' }],
          })
        );
      } catch {
        toast.error(t('loadFailed'));
      } finally {
        setLoadingInitial(false);
      }
    };
    loadData();
  }, [t]);

  const addLineItem = () => {
    setLineItems([...lineItems, { description: '', quantity: 1, unitPrice: 0, category: 'PROCEDURE' }]);
  };

  const removeLineItem = (index: number) => {
    if (lineItems.length <= 1) return;
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const updateLineItem = (index: number, field: keyof LineItem, value: string | number) => {
    setLineItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        if (field === 'quantity' || field === 'unitPrice') {
          return { ...item, [field]: Number(value) };
        }
        return { ...item, [field]: String(value) };
      })
    );
  };

  // Calculations
  const subtotal = lineItems.reduce((sum, item) => sum + Number(item.unitPrice) * (item.quantity || 1), 0);

  // Split calculations synced dynamically with the selected hospital's commission rate
  const selectedHospital = hospitals.find((h) => h.id === selectedHospitalId);
  const hospitalRatePct =
    selectedHospital?.commissionRate !== null && selectedHospital?.commissionRate !== undefined
      ? Number(selectedHospital.commissionRate)
      : 12.5;
  const selectedHotel = hotels.find((h) => h.id === selectedHotelId);
  const hotelRatePct =
    selectedHotel?.commissionPercent !== null && selectedHotel?.commissionPercent !== undefined
      ? Number(selectedHotel.commissionPercent)
      : 15;

  const hospitalGross = lineItems.filter((i) => i.category === 'PROCEDURE').reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
  const hotelGross = lineItems.filter((i) => i.category === 'ROOM').reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
  const logisticsGross = lineItems.filter((i) => i.category === 'TRANSPORT').reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
  const facilitationGross = lineItems.filter((i) => i.category === 'FEE').reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);

  const hospitalComm = hospitalGross * (hospitalRatePct / 100);
  const hotelComm = hotelGross * (hotelRatePct / 100);
  const logisticsComm = logisticsGross * 0.20; // 20%
  const totalPlatformMargin = hospitalComm + hotelComm + logisticsComm + facilitationGross;

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        selectedCaseId,
        selectedHospitalId,
        selectedHotelId,
        currency,
        isMilestoneMode,
        procedureTitle,
        lineItems,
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
    setConfirmCreateOpen(true);
  };

  const executeCreateInvoice = async () => {
    try {
      setSubmitting(true);

      if (isMilestoneMode) {
        // Generate 3-Stage Milestone Installments
        const res = await fetch('/api/v1/finance/invoices/milestones', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caseId: selectedCaseId,
            hospitalId: selectedHospitalId || null,
            hotelId: selectedHotelId || null,
            totalPackageCost: subtotal,
            currency,
            procedureTitle: procedureTitle.trim() || 'Inpatient Surgical & Hospital Care',
          }),
        });

        const d = await res.json();
        if (d.success) {
          setSubmittedSuccessfully(true);
          toast.success(t('milestonesSuccess'));
          router.push('/admin/billing');
        } else {
          toast.error(translateApiError(d.error, tErrors, t('milestonesFailed')));
        }
      } else {
        // Generate Single Consolidated Master Invoice
        const res = await fetch('/api/v1/finance/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caseId: selectedCaseId,
            hospitalId: selectedHospitalId || null,
            hotelId: selectedHotelId || null,
            invoiceType: 'TREATMENT',
            currency,
            lineItems,
          }),
        });

        const d = await res.json();
        if (d.success) {
          setSubmittedSuccessfully(true);
          toast.success(t('invoiceCreated', { number: d.data.invoice.invoiceNumber }));
          router.push('/admin/billing');
        } else {
          toast.error(translateApiError(d.error, tErrors, t('invoiceFailed')));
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
            <h2 className="text-base font-semibold text-surface-900 flex items-center gap-2">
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
                options={hospitals.map((h) => ({
                  value: h.id,
                  label: t('hospitalOption', { name: h.name, rate: h.commissionRate ?? 12.5 }),
                }))}
              />

              <Select
                label={t('labelHotel')}
                searchable
                value={selectedHotelId}
                onChange={(val) => setSelectedHotelId(val)}
                options={hotels.map((htl) => ({
                  value: htl.id,
                  label: t('hotelOption', { name: htl.name, rate: htl.commissionPercent ?? 15 }),
                }))}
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
                    className="block text-[13px] font-medium text-primary-950 mb-1"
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
            <h2 className="text-sm font-semibold text-surface-900 flex items-center gap-1.5">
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

              {logisticsGross > 0 && (
                <div className="flex justify-between py-1 border-b border-surface-100 text-primary-700 font-medium">
                  <span>{t('logisticsFee')}</span>
                  <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums">
                    +<PriceTag amountInINR={logisticsComm} sourceCurrency={currency} size="xs" className="text-primary-700" />
                  </span>
                </div>
              )}

              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">{t('facilitationFee')}</span>
                <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-primary-800">
                  +<PriceTag amountInINR={facilitationGross} sourceCurrency={currency} size="xs" className="text-primary-800" />
                </span>
              </div>

              <div className="p-3.5 bg-primary-50 border border-primary-200 text-primary-950 rounded-md mt-3 space-y-1">
                <span className="text-xs font-semibold text-primary-700 block">{t('totalNetMargin')}</span>
                <PriceTag
                  amountInINR={totalPlatformMargin}
                  sourceCurrency={currency}
                  size="lg"
                  showCode
                />
              </div>
            </div>
          </Card>
        </div>

        {/* Line Items Card */}
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-100">
            <div>
              <h2 className="text-base font-semibold text-surface-900">{t('itemsHeading')}</h2>
              <p className="text-xs text-surface-500">{t('itemsSubtitle')}</p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={addLineItem}>
              <Plus className="w-3.5 h-3.5 me-1" aria-hidden="true" /> {t('addLineItemBtn')}
            </Button>
          </div>

          <div className="space-y-3">
            {lineItems.map((item, idx) => {
              const descId = `${lineItemsIdPrefix}-desc-${idx}`;
              const qtyId = `${lineItemsIdPrefix}-qty-${idx}`;
              const priceId = `${lineItemsIdPrefix}-price-${idx}`;
              return (
              <div key={idx} className="p-3 bg-surface-50 rounded-md border border-surface-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
                <div className="md:col-span-5">
                  <label htmlFor={descId} className="block text-[13px] font-medium text-surface-600 mb-1">{t('labelDescription')}</label>
                  <input
                    id={descId}
                    type="text"
                    value={item.description}
                    onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 font-medium"
                    required
                  />
                </div>

                <div className="md:col-span-3">
                  <Select
                    label={t('labelCategory')}
                    value={item.category}
                    onChange={(val) => updateLineItem(idx, 'category', val)}
                    options={[
                      { value: 'PROCEDURE', label: t('categoryProcedure', { pct: hospitalRatePct }) },
                      { value: 'ROOM', label: t('categoryRoom') },
                      { value: 'TRANSPORT', label: t('categoryTransport') },
                      { value: 'FEE', label: t('categoryFee') },
                    ]}
                  />
                </div>

                <div className="md:col-span-1">
                  <label htmlFor={qtyId} className="block text-[13px] font-medium text-surface-600 mb-1">{t('labelQty')}</label>
                  <input
                    id={qtyId}
                    type="number"
                    min="1"
                    value={item.quantity}
                    onChange={(e) => updateLineItem(idx, 'quantity', parseInt(e.target.value, 10) || 1)}
                    className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 tabular-nums text-center"
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <label htmlFor={priceId} className="block text-[13px] font-medium text-surface-600 mb-1">{t('labelUnitPrice', { currency })}</label>
                  <input
                    id={priceId}
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.unitPrice}
                    onChange={(e) => updateLineItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 tabular-nums font-semibold"
                    required
                  />
                </div>

                <div className="md:col-span-1 flex justify-end md:pt-5">
                  <button
                    type="button"
                    onClick={() => removeLineItem(idx)}
                    aria-label={t('removeItemAria', { index: idx + 1 })}
                    className="min-h-11 min-w-11 inline-flex items-center justify-center text-danger-600 hover:bg-danger-50 rounded-md transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-surface-800">{t('totalPackageAmount')}</span>
            <PriceTag
              amountInINR={subtotal}
              sourceCurrency={currency}
              size="xl"
              showCode
            />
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
          const formattedTotal = `${currency} ${subtotal.toLocaleString(intlLocale, {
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
            { label: t('detailTotalAmount'), value: formattedTotal },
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
