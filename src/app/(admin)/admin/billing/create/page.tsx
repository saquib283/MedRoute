'use client';

/**
 * Afzal Healthcare (MediRoute India) — Dedicated Master Split Invoice Builder
 * Full page for creating multi-party split invoices or 3-stage milestone installments.
 */

import { useState, useEffect, useId, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import {
  Plus,
  Trash2,
  Save,
  ArrowLeft,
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

  const caseRefId = useId();
  const currencyRefId = useId();
  const hospRefId = useId();
  const hotelRefId = useId();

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
        lineItems,
      }),
    [selectedCaseId, selectedHospitalId, selectedHotelId, currency, isMilestoneMode, lineItems]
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
            procedureTitle: 'Comprehensive Surgical & Hospital Package',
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
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-7 h-7 border-3 border-primary-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-6xl mx-auto pb-12">
      <div className="flex items-start gap-3">
        <Link
          href="/admin/billing"
          aria-label={t('backAria')}
          className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-md text-surface-600 hover:text-surface-900 hover:bg-surface-100 transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div className="flex-1 min-w-0">
          <PageHeader
            title={t('title')}
            subtitle={t('subtitle')}
            breadcrumbs={[
              { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
              { label: t('breadcrumbBilling'), href: '/admin/billing' },
              { label: t('breadcrumbCreate') },
            ]}
          />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Top Configuration Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-4 lg:col-span-2">
            <h2 className="text-base font-bold text-surface-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('sectionAssociation')}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor={caseRefId} className="block font-medium text-surface-700 mb-1">{t('labelCaseRef')}</label>
                <select
                  id={caseRefId}
                  value={selectedCaseId}
                  onChange={(e) => setSelectedCaseId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 font-medium"
                  required
                >
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {t('caseOptionLabel', {
                        name: c.patient?.user?.fullName || t('patientFallback'),
                        nationality: c.patient?.nationality || '—',
                        id: c.id.slice(0, 10),
                      })}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={currencyRefId} className="block font-medium text-surface-700 mb-1">{t('labelCurrency')}</label>
                <select
                  id={currencyRefId}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 font-semibold"
                >
                  <option value="USD">{t('currencies.USD')}</option>
                  <option value="INR">{t('currencies.INR')}</option>
                  <option value="EUR">{t('currencies.EUR')}</option>
                  <option value="GBP">{t('currencies.GBP')}</option>
                  <option value="AED">{t('currencies.AED')}</option>
                </select>
              </div>

              <div>
                <label htmlFor={hospRefId} className="block font-medium text-surface-700 mb-1">{t('labelHospital')}</label>
                <select
                  id={hospRefId}
                  value={selectedHospitalId}
                  onChange={(e) => setSelectedHospitalId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                >
                  {hospitals.map((h) => (
                    <option key={h.id} value={h.id}>
                      {t('hospitalOption', { name: h.name, rate: h.commissionRate ?? 12.5 })}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={hotelRefId} className="block font-medium text-surface-700 mb-1">{t('labelHotel')}</label>
                <select
                  id={hotelRefId}
                  value={selectedHotelId}
                  onChange={(e) => setSelectedHotelId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                >
                  {hotels.map((htl) => (
                    <option key={htl.id} value={htl.id}>
                      {t('hotelOption', { name: htl.name, rate: htl.commissionPercent ?? 15 })}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Invoicing Mode Switch */}
            <div className="p-4 bg-primary-50 rounded-lg border border-primary-200/80 flex items-center justify-between gap-4 text-xs">
              <div className="space-y-0.5">
                <span className="font-bold text-primary-950 block">{t('milestoneQuestion')}</span>
                <p className="text-primary-800 text-xs">
                  {t('milestoneDesc')}
                </p>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  aria-label={t('milestoneAria')}
                  checked={isMilestoneMode}
                  onChange={(e) => setIsMilestoneMode(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-surface-300 peer-focus:ring-2 peer-focus:ring-primary-500/30 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-surface-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary-900"></div>
              </label>
            </div>
          </Card>

          {/* Live Commission Margins Widget */}
          <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-3 lg:col-span-1">
            <h2 className="text-sm font-bold text-surface-900 flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-primary-600" aria-hidden="true" /> {t('previewHeading')}
            </h2>

            <div className="space-y-2 text-xs pt-1 tabular-nums">
              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">{t('hospitalGross', { currency })}</span>
                <PriceTag amountInINR={hospitalGross} sourceCurrency={currency} size="xs" />
              </div>
              <div className="flex justify-between py-1 border-b border-surface-100 text-primary-700 font-medium">
                <span>{t('hospitalFee', { pct: hospitalRatePct })}</span>
                <span className="inline-flex items-center gap-0.5 font-mono font-semibold">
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
                <span className="inline-flex items-center gap-0.5 font-mono font-semibold">
                  +<PriceTag amountInINR={hotelComm} sourceCurrency={currency} size="xs" className="text-primary-700" />
                </span>
              </div>

              {logisticsGross > 0 && (
                <div className="flex justify-between py-1 border-b border-surface-100 text-primary-700 font-medium">
                  <span>{t('logisticsFee')}</span>
                  <span className="inline-flex items-center gap-0.5 font-mono font-semibold">
                    +<PriceTag amountInINR={logisticsComm} sourceCurrency={currency} size="xs" className="text-primary-700" />
                  </span>
                </div>
              )}

              <div className="flex justify-between py-1 border-b border-surface-100">
                <span className="text-surface-600">{t('facilitationFee')}</span>
                <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-primary-800">
                  +<PriceTag amountInINR={facilitationGross} sourceCurrency={currency} size="xs" className="text-primary-800" />
                </span>
              </div>

              <div className="p-3.5 bg-primary-50 border border-primary-200 text-primary-950 rounded-lg mt-3 space-y-1">
                <span className="text-xs uppercase font-bold text-primary-700 block">{t('totalNetMargin')}</span>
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
        <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-100">
            <div>
              <h2 className="text-base font-bold text-surface-900">{t('itemsHeading')}</h2>
              <p className="text-xs text-surface-500">{t('itemsSubtitle')}</p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={addLineItem}>
              <Plus className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> {t('addLineItemBtn')}
            </Button>
          </div>

          <div className="space-y-3">
            {lineItems.map((item, idx) => (
              <div key={idx} className="p-3 bg-surface-50 rounded-lg border border-surface-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
                <div className="md:col-span-5">
                  <label className="block text-xs font-medium text-surface-600 mb-1">{t('labelDescription')}</label>
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 outline-none focus:border-primary-600 font-medium"
                    required
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-surface-600 mb-1">{t('labelCategory')}</label>
                  <select
                    value={item.category}
                    onChange={(e) => updateLineItem(idx, 'category', e.target.value)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs outline-none focus:border-primary-600 font-semibold text-primary-800"
                  >
                    <option value="PROCEDURE">{t('categoryProcedure', { pct: hospitalRatePct })}</option>
                    <option value="ROOM">{t('categoryRoom')}</option>
                    <option value="TRANSPORT">{t('categoryTransport')}</option>
                    <option value="FEE">{t('categoryFee')}</option>
                  </select>
                </div>

                <div className="md:col-span-1">
                  <label className="block text-xs font-medium text-surface-600 mb-1">{t('labelQty')}</label>
                  <input
                    type="number"
                    min="1"
                    value={item.quantity}
                    onChange={(e) => updateLineItem(idx, 'quantity', parseInt(e.target.value, 10) || 1)}
                    className="w-full min-h-11 px-2 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 font-mono text-center"
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 mb-1">{t('labelUnitPrice', { currency })}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.unitPrice}
                    onChange={(e) => updateLineItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
                    className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-sm outline-none focus:border-primary-600 font-mono font-semibold"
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
            ))}
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-surface-800">{t('totalPackageAmount')}</span>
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
            <Save className="w-4 h-4 mr-2" aria-hidden="true" />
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
