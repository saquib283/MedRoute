'use client';

/**
 * Afzal Healthcare (MediRoute India) — Master Billing & Commission Engine Command Center
 * Comprehensive financial management with dynamic commission rules and partner settlements.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { PriceTag } from '@/components/ui/PriceTag';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  Receipt,
  PlusCircle,
  Settings,
  Scale,
} from 'lucide-react';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  milestoneName: string | null;
  installmentNumber: number | null;
  totalInstallments: number | null;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  currency: string;
  status: string;
  issuedAt: string | null;
  case?: { patient?: { nationality: string; user?: { fullName: string } } };
  hospital?: { name: string };
  commissionAmount: number | null;
}

interface CommissionRuleItem {
  id: string;
  ruleName: string;
  category: string;
  partnerName: string | null;
  ratePercent: number;
  flatFee: number | null;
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
  invoice?: { invoiceNumber: string; case?: { patient?: { user?: { fullName: string } } } };
}

export default function AdminBillingMasterPage() {
  const t = useTranslations('admin.billing');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const getRuleCategoryLabel = (cat: string) =>
    t.has(`ruleCategories.${cat}`) ? t(`ruleCategories.${cat}`) : localizeEnumLabel(cat, tEnums, 'label');
  const getPartnerTypeLabel = (pt: string) =>
    t.has(`partnerTypes.${pt}`) ? t(`partnerTypes.${pt}`) : localizeEnumLabel(pt, tEnums, 'label');
  const getInvoiceTypeLabel = (it: string) =>
    localizeEnumLabel(it, tEnums, 'label');

  const [activeTab, setActiveTab] = useState('overview');

  // Invoices State
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoiceSummary, setInvoiceSummary] = useState<{ totalBilled: number; totalPaid: number; totalOutstanding: number; totalCommission: number } | null>(null);

  // Commission Rules State
  const [rules, setRules] = useState<CommissionRuleItem[]>([]);
  const [partners, setPartners] = useState<{ hospitals: { id: string; name: string }[]; hotels: { id: string; name: string }[] }>({ hospitals: [], hotels: [] });
  const [, setLoadingRules] = useState(false);

  // New Rule Form State
  const [showAddRule, setShowAddRule] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState('HOSPITAL_SURGICAL');
  const [ruleRate, setRuleRate] = useState('12.5');
  const [rulePartnerId, setRulePartnerId] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  // Settlements State
  const [settlements, setSettlements] = useState<SettlementItem[]>([]);
  const [loadingSettlements, setLoadingSettlements] = useState(false);

  // Fetch Invoices
  const fetchInvoices = useCallback(async () => {
    try {
      setLoadingInvoices(true);
      const res = await fetch('/api/v1/finance/invoices');
      const d = await res.json();
      if (d.success && d.data) {
        setInvoices(d.data.invoices);
        setInvoiceSummary(d.data.summary);
      }
    } catch {
      toast.error(t('loadInvoicesFailed'));
    } finally {
      setLoadingInvoices(false);
    }
  }, [t]);

  // Fetch Rules
  const fetchRules = useCallback(async () => {
    try {
      setLoadingRules(true);
      const res = await fetch('/api/v1/finance/commission-rules');
      const d = await res.json();
      if (d.success && d.data) {
        setRules(d.data.rules);
        setPartners(d.data.partners);
      }
    } catch {
      toast.error(t('loadRulesFailed'));
    } finally {
      setLoadingRules(false);
    }
  }, [t]);

  // Fetch Settlements
  const fetchSettlements = useCallback(async () => {
    try {
      setLoadingSettlements(true);
      const res = await fetch('/api/v1/finance/settlements');
      const d = await res.json();
      if (d.success && d.data) {
        setSettlements(d.data.settlements);
      }
    } catch {
      toast.error(t('loadSettlementsFailed'));
    } finally {
      setLoadingSettlements(false);
    }
  }, [t]);

  const [settlementModalId, setSettlementModalId] = useState<string | null>(null);
  const [utrReference, setUtrReference] = useState('');
  const [processingSettlement, setProcessingSettlement] = useState(false);
  const [confirmSettlementOpen, setConfirmSettlementOpen] = useState(false);

  const ruleNameId = useId();
  const ruleCatId = useId();
  const rulePartnerIdInput = useId();
  const ruleRateId = useId();
  const utrRefId = useId();

  useEffect(() => {
    queueMicrotask(() => {
      fetchInvoices();
      fetchRules();
      fetchSettlements();
    });
  }, [fetchInvoices, fetchRules, fetchSettlements]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName || !ruleRate) {
      toast.error(t('fillRuleFields'));
      return;
    }

    try {
      setSavingRule(true);
      let selectedPartnerName: string | undefined;
      if (rulePartnerId) {
        const h = partners.hospitals.find((p) => p.id === rulePartnerId);
        const htl = partners.hotels.find((p) => p.id === rulePartnerId);
        selectedPartnerName = h?.name || htl?.name;
      }

      const res = await fetch('/api/v1/finance/commission-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ruleName,
          category: ruleCategory,
          partnerId: rulePartnerId || null,
          partnerName: selectedPartnerName || null,
          ratePercent: parseFloat(ruleRate),
        }),
      });

      const d = await res.json();
      if (d.success) {
        toast.success(t('ruleSaved'));
        setShowAddRule(false);
        setRuleName('');
        fetchRules();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('ruleSaveFailed')));
      }
    } catch {
      toast.error(t('ruleNetworkError'));
    } finally {
      setSavingRule(false);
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
        body: JSON.stringify({ id: settlementModalId, status: 'PROCESSED', paymentReference: utrReference.trim() }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(t('payoutProcessed'));
        setSettlementModalId(null);
        setUtrReference('');
        fetchSettlements();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('settlementFailed')));
      }
    } catch {
      toast.error(t('settlementFailed'));
    } finally {
      setProcessingSettlement(false);
      setConfirmSettlementOpen(false);
    }
  };

  const selectedSettlement = settlements.find((s) => s.id === settlementModalId) ?? null;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbBilling') },
        ]}
      />

      {/* High-Level Revenue Header */}
      {invoiceSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4 space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-surface-600 block">{t('summaryBilledTitle')}</span>
            <PriceTag
              amountInINR={invoiceSummary.totalBilled}
              sourceCurrency={invoices[0]?.currency || 'USD'}
              size="2xl"
              showCode
            />
            <span className="text-xs text-surface-500 block">{t('summaryBilledSub', { currency: invoices[0]?.currency || 'USD' })}</span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-surface-600 block">{t('summaryCommissionTitle')}</span>
            <PriceTag
              amountInINR={invoiceSummary.totalCommission}
              sourceCurrency={invoices[0]?.currency || 'USD'}
              size="2xl"
              showCode
              className="text-primary-800"
            />
            <span className="text-xs text-surface-500 block">{t('summaryCommissionSub')}</span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-surface-600 block">{t('summaryCollectedTitle')}</span>
            <PriceTag
              amountInINR={invoiceSummary.totalPaid}
              sourceCurrency={invoices[0]?.currency || 'USD'}
              size="2xl"
              showCode
              className="text-success-700"
            />
            <span className="text-xs text-surface-500 block">{t('summaryCollectedSub')}</span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-surface-600 block">{t('summaryOutstandingTitle')}</span>
            <PriceTag
              amountInINR={invoiceSummary.totalOutstanding}
              sourceCurrency={invoices[0]?.currency || 'USD'}
              size="2xl"
              showCode
              className="text-warning-700"
            />
            <span className="text-xs text-surface-500 block">{t('summaryOutstandingSub')}</span>
          </Card>
        </div>
      )}

      {/* Main Tabs Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Tabs
          tabs={[
            { id: 'overview', label: t('tabOverview'), icon: <Receipt className="w-4 h-4" aria-hidden="true" /> },
            { id: 'rules', label: t('tabRules'), icon: <Settings className="w-4 h-4" aria-hidden="true" /> },
            { id: 'settlements', label: t('tabSettlements'), icon: <Scale className="w-4 h-4" aria-hidden="true" /> },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />

        <Link
          href="/admin/billing/create"
          className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-medium border border-primary-700/20 shadow-2xs transition-colors shrink-0"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>{t('createInvoiceBtn')}</span>
        </Link>
      </div>

      {/* Tab 1: All Invoices & Milestones */}
      {activeTab === 'overview' && (
        <TabPanel>
          <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-4">
            <div className="pb-3 border-b border-surface-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-surface-900">{t('overviewHeading')}</h2>
                <p className="text-sm text-surface-500 mt-0.5">{t('overviewSub')}</p>
              </div>
            </div>

            {loadingInvoices ? (
              <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
            ) : invoices.length === 0 ? (
              <div className="py-16 text-center text-sm text-surface-500">{t('noInvoices')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase text-surface-600 font-semibold border-b border-surface-200">
                      <th className="pb-2.5 px-3">{t('thInvoiceNo')}</th>
                      <th className="pb-2.5 px-3">{t('thPatientCountry')}</th>
                      <th className="pb-2.5 px-3">{t('thMilestoneType')}</th>
                      <th className="pb-2.5 px-3">{t('thTotalAmount')}</th>
                      <th className="pb-2.5 px-3">{t('thPlatformFee')}</th>
                      <th className="pb-2.5 px-3">{t('thStatus')}</th>
                      <th className="pb-2.5 px-3 text-right">{t('thIssuedDate')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100">
                    {invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-surface-50">
                        <td className="py-3 px-3 font-mono font-bold text-primary-700 text-sm tabular-nums">{inv.invoiceNumber}</td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-surface-900 text-sm block">{inv.case?.patient?.user?.fullName || t('patientFallback')}</span>
                          <span className="text-xs text-surface-500">{inv.case?.patient?.nationality}</span>
                        </td>
                        <td className="py-3 px-3">
                          {inv.milestoneName ? (
                            <span className="font-semibold text-primary-800 text-sm block">{inv.milestoneName}</span>
                          ) : (
                            <span className="text-sm font-semibold text-surface-700 block">{getInvoiceTypeLabel(inv.invoiceType)}</span>
                          )}
                          <span className="text-xs text-surface-500 font-mono">{t('hospitalLinePrefix', { name: inv.hospital?.name || t('networkFallback') })}</span>
                        </td>
                        <td className="py-3 px-3">
                          <PriceTag
                            amountInINR={Number(inv.totalAmount)}
                            sourceCurrency={inv.currency || 'USD'}
                            size="sm"
                            showCode
                          />
                        </td>
                        <td className="py-3 px-3">
                          <PriceTag
                            amountInINR={Number(inv.commissionAmount || 0)}
                            sourceCurrency={inv.currency || 'USD'}
                            size="sm"
                            showCode
                            className="text-primary-700"
                          />
                        </td>
                        <td className="py-3 px-3"><StatusBadge status={inv.status} /></td>
                        <td className="py-3 px-3 text-right text-xs text-surface-600 tabular-nums">
                          {inv.issuedAt ? formatLocalizedDate(inv.issuedAt, locale, 'short') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Tab 2: Commission Rules Configurator */}
      {activeTab === 'rules' && (
        <TabPanel>
          <div className="space-y-6">
            <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-surface-100">
                <div>
                  <h2 className="text-base font-bold text-surface-900">{t('rulesHeading')}</h2>
                  <p className="text-sm text-surface-500 mt-0.5">
                    {t('rulesSub')}
                  </p>
                </div>

                <Button size="sm" onClick={() => setShowAddRule(!showAddRule)}>
                  <PlusCircle className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> {showAddRule ? t('closeFormBtn') : t('addRuleBtn')}
                </Button>
              </div>

              {/* Add Rule Inline Form */}
              {showAddRule && (
                <form onSubmit={handleCreateRule} className="p-4 bg-surface-50 rounded-lg border border-surface-200 space-y-3 text-sm animate-scale-in">
                  <span className="font-bold text-surface-900 text-sm block">{t('newRuleHeading')}</span>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label htmlFor={ruleNameId} className="block text-[13px] font-medium text-surface-700 mb-1">{t('labelRuleName')}</label>
                      <input
                        id={ruleNameId}
                        type="text"
                        value={ruleName}
                        onChange={(e) => setRuleName(e.target.value)}
                        placeholder={t('placeholderRuleName')}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor={ruleCatId} className="block text-[13px] font-medium text-surface-700 mb-1">{t('labelCategory')}</label>
                      <select
                        id={ruleCatId}
                        value={ruleCategory}
                        onChange={(e) => setRuleCategory(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                      >
                        <option value="HOSPITAL_SURGICAL">{t('ruleCategories.HOSPITAL_SURGICAL')}</option>
                        <option value="HOTEL_ACCOMMODATION">{t('ruleCategories.HOTEL_ACCOMMODATION')}</option>
                        <option value="LOGISTICS_TRANSFER">{t('ruleCategories.LOGISTICS_TRANSFER')}</option>
                        <option value="FACILITATION_FEE">{t('ruleCategories.FACILITATION_FEE')}</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor={rulePartnerIdInput} className="block text-[13px] font-medium text-surface-700 mb-1">{t('labelSpecificPartner')}</label>
                      <select
                        id={rulePartnerIdInput}
                        value={rulePartnerId}
                        onChange={(e) => setRulePartnerId(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
                      >
                        <option value="">{t('globalDefaultOption')}</option>
                        <optgroup label={t('optgroupHospitals')}>
                          {partners.hospitals.map((h) => (
                            <option key={h.id} value={h.id}>{h.name}</option>
                          ))}
                        </optgroup>
                        <optgroup label={t('optgroupHotels')}>
                          {partners.hotels.map((h) => (
                            <option key={h.id} value={h.id}>{h.name}</option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <div>
                      <label htmlFor={ruleRateId} className="block text-[13px] font-medium text-surface-700 mb-1">{t('labelCommissionRate')}</label>
                      <input
                        id={ruleRateId}
                        type="number"
                        step="0.1"
                        value={ruleRate}
                        onChange={(e) => setRuleRate(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-mono font-semibold text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 tabular-nums"
                        required
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddRule(false)}>{t('cancelBtn')}</Button>
                    <Button type="submit" size="sm" isLoading={savingRule} disabled={savingRule}>{t('saveRuleBtn')}</Button>
                  </div>
                </form>
              )}

              {/* Rules Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase text-surface-600 font-semibold border-b border-surface-200">
                      <th className="pb-2.5 px-3">{t('thRuleName')}</th>
                      <th className="pb-2.5 px-3">{t('labelCategory')}</th>
                      <th className="pb-2.5 px-3">{t('thScopePartner')}</th>
                      <th className="pb-2.5 px-3">{t('thPlatformFeePct')}</th>
                      <th className="pb-2.5 px-3">{t('thStatus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100">
                    {rules.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-50">
                        <td className="py-3 px-3 font-bold text-surface-900 text-sm">{r.ruleName}</td>
                        <td className="py-3 px-3 text-sm font-semibold text-primary-800">{getRuleCategoryLabel(r.category)}</td>
                        <td className="py-3 px-3 font-medium text-surface-700 text-sm">
                          {r.partnerName ? (
                            <span className="font-bold text-surface-900">{r.partnerName}</span>
                          ) : (
                            <span className="text-surface-500 italic">{t('globalDefaultBadge')}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-primary-700 text-sm tabular-nums">{r.ratePercent}%</td>
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center gap-1 text-success-800 font-semibold text-xs px-2 py-0.5 rounded bg-success-50 border border-success-200">
                            {t('ruleActive')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </TabPanel>
      )}

      {/* Tab 3: Partner Settlements & Payouts */}
      {activeTab === 'settlements' && (
        <TabPanel>
          <Card className="p-6 bg-white border border-surface-200 shadow-sm space-y-4">
            <div className="pb-3 border-b border-surface-100">
              <h2 className="text-base font-bold text-surface-900">{t('settlementsHeading')}</h2>
              <p className="text-sm text-surface-500 mt-0.5">
                {t('settlementsSub')}
              </p>
            </div>

            {loadingSettlements ? (
              <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
            ) : settlements.length === 0 ? (
              <div className="py-16 text-center text-sm text-surface-500">{t('noSettlements')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase text-surface-600 font-semibold border-b border-surface-200">
                      <th className="pb-2.5 px-3">{t('thVoucherNo')}</th>
                      <th className="pb-2.5 px-3">{t('thPartnerType')}</th>
                      <th className="pb-2.5 px-3">{t('thGrossBilled')}</th>
                      <th className="pb-2.5 px-3">{t('thPlatformFee')}</th>
                      <th className="pb-2.5 px-3">{t('thNetPayout')}</th>
                      <th className="pb-2.5 px-3">{t('thStatus')}</th>
                      <th className="pb-2.5 px-3 text-right">{t('thActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100">
                    {settlements.map((s) => {
                      const rowCurrency = s.currency || 'INR';
                      return (
                        <tr key={s.id} className="hover:bg-surface-50">
                          <td className="py-3 px-3 font-mono font-bold text-primary-700 text-sm tabular-nums">{s.settlementNumber}</td>
                          <td className="py-3 px-3">
                            <span className="font-bold text-surface-900 text-sm block">{s.partnerName}</span>
                            <span className="text-xs text-surface-500">{getPartnerTypeLabel(s.partnerType)}</span>
                          </td>
                          <td className="py-3 px-3">
                            <PriceTag
                              amountInINR={Number(s.grossAmount)}
                              sourceCurrency={rowCurrency}
                              size="sm"
                              showCode
                            />
                          </td>
                          <td className="py-3 px-3 font-mono font-semibold text-primary-800">
                            <span className="inline-flex items-center gap-1 flex-wrap">
                              <PriceTag
                                amountInINR={Number(s.commissionAmount)}
                                sourceCurrency={rowCurrency}
                                size="sm"
                              />
                              <span className="text-xs text-surface-600 tabular-nums">({s.commissionRate}%)</span>
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <PriceTag
                              amountInINR={Number(s.netPayable)}
                              sourceCurrency={rowCurrency}
                              size="sm"
                              showCode
                              className="text-success-700"
                            />
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge status={s.status} />
                            {s.paymentReference && (
                              <span className="block text-xs font-mono text-surface-500 mt-0.5">{t('refPrefix', { ref: s.paymentReference })}</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right">
                            {s.status !== 'PROCESSED' && (
                              <Button size="sm" onClick={() => handleProcessSettlement(s.id)}>
                                {t('recordUtrBtn')}
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabPanel>
      )}

      <Modal
        open={!!settlementModalId}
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
            <label htmlFor={utrRefId} className="block text-[13px] font-semibold text-surface-700">
              {t('utrLabel')}
            </label>
            <input
              id={utrRefId}
              type="text"
              required
              value={utrReference}
              onChange={(e) => setUtrReference(e.target.value)}
              placeholder={t('utrPlaceholder')}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-mono text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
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

      <ConfirmDialog
        open={confirmSettlementOpen && Boolean(selectedSettlement)}
        title={t('confirmPayoutTitle')}
        message={t('confirmPayoutMsg')}
        details={
          selectedSettlement
            ? (() => {
                const rowCurr = (selectedSettlement.currency || 'INR').toUpperCase();
                const intlLocale = rowCurr === 'INR' ? 'en-IN' : LOCALE_META[normalizeLocale(locale)].intlTag;
                const formattedNet = `${rowCurr} ${Number(
                  selectedSettlement.netPayable
                ).toLocaleString(intlLocale, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                return [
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
                    value: `${selectedSettlement.partnerName} (${getPartnerTypeLabel(
                      selectedSettlement.partnerType
                    )})`,
                  },
                  {
                    label: t('detailAmountUtr'),
                    value: `${formattedNet} · UTR ${utrReference.trim()}`,
                  },
                ] satisfies ConfirmDialogDetail[];
              })()
            : undefined
        }
        confirmLabel={t('confirmRecordPayoutBtn')}
        variant="warning"
        loading={processingSettlement}
        onConfirm={() => void executeSettlement()}
        onCancel={() => setConfirmSettlementOpen(false)}
      />
    </div>
  );
}
