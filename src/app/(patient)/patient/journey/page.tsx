'use client';

/**
 * MediRoute India — Patient Journey Page
 * Full journey timeline and details for the patient portal.
 */

import { useState, useEffect, useId, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { JourneyTimeline, type JourneyTabId } from '@/components/patient/JourneyTimeline';
import { VisaAndTravelConciergeCard } from '@/components/clinical/VisaAndTravelConciergeCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PriceTag } from '@/components/ui/PriceTag';
import { GlossaryTerm } from '@/components/ui/GlossaryTerm';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  Stethoscope, MapPin, Receipt, Phone, MessageSquare,
  CheckCircle2, Clock, Plane, FileText, Heart, BedDouble,
  ArrowRight, Shield, AlertCircle, Download,
} from 'lucide-react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JourneyCase = any;

export default function PatientJourneyPage() {
  const locale = useLocale();
  const t = useTranslations('patient.journey');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const { format, convert } = useCurrency();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<JourneyTabId>('timeline');
  const [cases, setCases] = useState<JourneyCase[]>([]);
  const [activeCase, setActiveCase] = useState<JourneyCase | null>(null);

  const tabs = useMemo(
    () => [
      { id: 'timeline', label: t('tabs.timeline'), icon: <Clock className="w-4 h-4" /> },
      { id: 'treatment', label: t('tabs.treatment'), icon: <Stethoscope className="w-4 h-4" /> },
      { id: 'travel', label: t('tabs.travel'), icon: <Plane className="w-4 h-4" /> },
      { id: 'billing', label: t('tabs.billing'), icon: <Receipt className="w-4 h-4" /> },
      { id: 'discharge', label: t('tabs.discharge'), icon: <FileText className="w-4 h-4" /> },
    ],
    [t]
  );

  useEffect(() => {
    fetch('/api/v1/patient/journey')
      .then(r => r.json())
      .then(d => {
        if (typeof window !== 'undefined') {
          const urlTab = new URLSearchParams(window.location.search).get('tab');
          if (urlTab && ['timeline', 'treatment', 'travel', 'billing', 'discharge'].includes(urlTab)) {
            setActiveTab(urlTab as JourneyTabId);
          }
        }
        if (d.success && Array.isArray(d.data?.cases)) {
          setCases(d.data.cases);
          if (d.data.cases.length > 0) setActiveCase(d.data.cases[0]);
        }
      })
      .catch(err => console.error('Journey fetch failed:', err))
      .finally(() => setLoading(false));
  }, []);

  const [signingPlan, setSigningPlan] = useState<JourneyCase | null>(null);
  const [decliningPlanId, setDecliningPlanId] = useState<string | null>(null);
  const [signerFullName, setSignerFullName] = useState('');
  const [consent1, setConsent1] = useState(false);
  const [consent2, setConsent2] = useState(false);
  const [consent3, setConsent3] = useState(false);
  const [isSubmittingConsent, setIsSubmittingConsent] = useState(false);
  const [proofResult, setProofResult] = useState<{ verificationCode: string; verificationUrl: string } | null>(null);
  const signerInputId = useId();

  const formatDate = (d: string | null) => formatLocalizedDate(d, locale, 'short');
  const formatDateTime = (d: string | null) => formatLocalizedDate(d, locale, 'dateTime');

  const handlePlanResponse = async (planId: string, action: 'ACCEPTED' | 'REJECTED', name?: string) => {
    try {
      setIsSubmittingConsent(true);
      const res = await fetch('/api/v1/patient/treatment-plans', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId,
          action,
          signerFullName: name || signerFullName,
        }),
      });
      const d = await res.json();
      if (d.success) {
        if (action === 'ACCEPTED') {
          toast.success(t('planAcceptedToast'));
          if (d.data?.verificationCode) {
            setProofResult({
              verificationCode: d.data.verificationCode,
              verificationUrl: d.data.verificationUrl,
            });
          }
          setSigningPlan(null);
        } else {
          toast.success(t('planDeclinedToast'));
        }
        // Refresh journey
        const res2 = await fetch('/api/v1/patient/journey');
        const d2 = await res2.json();
        if (d2.success && Array.isArray(d2.data?.cases)) {
          setCases(d2.data.cases);
          const refreshed =
            d2.data.cases.find((c: JourneyCase) => c.id === activeCase?.id) ||
            d2.data.cases[0] ||
            null;
          setActiveCase(refreshed);
        }
      } else {
        toast.error(translateApiError(d.error, tErrors, t('planActionFailed')));
      }
    } catch {
      toast.error(t('planResponseError'));
    } finally {
      setIsSubmittingConsent(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-14 rounded-lg bg-surface-150 animate-pulse" />
        <div className="h-28 rounded-lg bg-surface-150 animate-pulse" />
        <div className="h-72 rounded-lg bg-surface-150 animate-pulse" />
      </div>
    );
  }

  if (!activeCase) {
    return (
      <div className="space-y-6 animate-fade-in">
        <PageHeader title={t('titleEmpty')} subtitle={t('subtitleEmpty')} />
        <EmptyState
          icon={<Heart className="w-8 h-8" />}
          title={t('noCasesTitle')}
          description={t('noCasesDesc')}
        />
      </div>
    );
  }

  const totalBilledInr = (activeCase.invoices || []).reduce(
    (sum: number, inv: JourneyCase) => sum + convert(Number(inv.totalAmount), 'INR', inv.currency || 'USD'),
    0
  );
  const totalPaidInr = (activeCase.invoices || []).reduce(
    (sum: number, inv: JourneyCase) => sum + convert(Number(inv.paidAmount), 'INR', inv.currency || 'USD'),
    0
  );

  const resolvePlanCurrency = (plan: JourneyCase | null | undefined) =>
    plan?.currency ||
    activeCase.estimatedCostCurrency ||
    (typeof activeCase.treatmentPlan === 'object' && activeCase.treatmentPlan?.currency) ||
    activeCase.invoices?.[0]?.currency ||
    'USD';

  const primaryPlan = activeCase.treatmentPlans?.[0];
  const primaryPlanCost = Number(primaryPlan?.totalEstimatedCost ?? 0);
  const caseEstimatedCost = Number(activeCase.totalEstimatedCost ?? 0);
  const caseEstimatedCurrency =
    activeCase.estimatedCostCurrency ||
    (typeof activeCase.treatmentPlan === 'object' && activeCase.treatmentPlan?.currency) ||
    activeCase.invoices?.[0]?.currency ||
    'USD';
  const formattedEstimate = primaryPlanCost > 0
    ? format(primaryPlanCost, undefined, { sourceCurrency: resolvePlanCurrency(primaryPlan) })
    : caseEstimatedCost > 0
    ? format(caseEstimatedCost, undefined, { sourceCurrency: caseEstimatedCurrency })
    : '—';

  const headerSubtitleParts = [
    activeCase.hospital?.name
      ? activeCase.hospital.city
        ? `${activeCase.hospital.name}, ${activeCase.hospital.city}`
        : activeCase.hospital.name
      : null,
    activeCase.primaryDoctor?.fullName
      ? formatDoctorDisplayName(activeCase.primaryDoctor.fullName)
      : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={headerSubtitleParts.length > 0 ? headerSubtitleParts.join(' · ') : t('defaultSubtitle')}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {cases.length > 1 && (
              <div className="min-w-[220px]">
                <Select
                  ariaLabel={
                    t.has('selectCaseAria') ? t('selectCaseAria') : 'Select active care case'
                  }
                  value={activeCase.id}
                  onChange={(val) => {
                    const chosen = cases.find((c: JourneyCase) => c.id === val);
                    if (chosen) setActiveCase(chosen);
                  }}
                  options={cases.map((c: JourneyCase) => ({
                    value: c.id,
                    label: `#${c.id.slice(0, 8)} · ${
                      c.hospital?.name ? `${c.hospital.name} · ` : ''
                    }${localizeEnumLabel(c.status, tEnums, 'status')}`,
                  }))}
                />
              </div>
            )}
            <StatusBadge status={activeCase.status} size="md" />
            {activeCase.manager?.fullName && (
              <Link
                href="/patient/messages"
                className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                <span>{t('messageCoordinator', { name: activeCase.manager.fullName.split(' ')[0] })}</span>
              </Link>
            )}
          </div>
        }
      />

      {/* Compact Essential Figures Strip (JourneyTimeline renders the 5-stage care progress) */}
      <section
        aria-label={t('regionSummaryAria')}
        className="bg-surface-50 border border-surface-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-surface-600"
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
          <div className="tabular-nums">
            <span>{t('summary.estimate')} </span>
            <span className="font-semibold text-surface-900">{formattedEstimate}</span>
          </div>
          <div className="tabular-nums">
            <span>{t('summary.paid')} </span>
            <span className="font-semibold text-success-700">{format(totalPaidInr)}</span>
            {totalBilledInr > 0 && (
              <span className="text-surface-500"> {t('summary.ofTotal', { amount: format(totalBilledInr) })}</span>
            )}
          </div>
        </div>
        {activeCase.manager?.fullName && (
          <div>
            <span>{t('summary.coordinator')} </span>
            <span className="font-semibold text-surface-900">{activeCase.manager.fullName}</span>
          </div>
        )}
      </section>

      <Tabs tabs={tabs} activeTab={activeTab} onChange={(next) => setActiveTab(next as JourneyTabId)} />

      <div className="mt-1">
        {activeTab === 'timeline' && (
          <TabPanel>
            <JourneyTimeline
              activeCase={activeCase}
              onSelectTab={setActiveTab}
            />
          </TabPanel>
        )}

        {activeTab === 'treatment' && (
          <TabPanel>
            <div className="space-y-4">
              {(!activeCase.treatmentPlans || activeCase.treatmentPlans.length === 0) ? (
                <EmptyState
                  icon={<Stethoscope className="w-8 h-8" />}
                  title={t('treatmentTab.pendingTitle')}
                  description={t('treatmentTab.pendingDesc')}
                />
              ) : (
                activeCase.treatmentPlans.map((plan: JourneyCase) => {
                  const planCurrency = resolvePlanCurrency(plan);
                  return (
                  <Card key={plan.id} className="p-6 bg-white border border-surface-200 space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-lg font-bold text-surface-900">{plan.title}</h3>
                        <p className="text-sm text-surface-500 mt-1">
                          {plan.estimatedDuration
                            ? t('treatmentTab.duration', { duration: plan.estimatedDuration })
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusBadge status={plan.status} size="md" />
                        {Number(plan.totalEstimatedCost ?? 0) > 0 && (
                          <PriceTag amountInINR={plan.totalEstimatedCost} sourceCurrency={planCurrency} size="xl" showOriginalINR className="text-primary-700 font-bold" />
                        )}
                      </div>
                    </div>

                    {/* Items table */}
                    <div className="border-t border-surface-100 pt-4">
                      <Table>
                        <TableHeader>
                          <TableRow hover={false}>
                            <TableHead>{t('treatmentTab.descriptionCol')}</TableHead>
                            <TableHead>{t('treatmentTab.hospitalCol')}</TableHead>
                            <TableHead>{t('treatmentTab.doctorCol')}</TableHead>
                            <TableHead align="end">{t('treatmentTab.costCol')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {plan.items?.map((item: JourneyCase, i: number) => (
                            <TableRow key={i}>
                              <TableCell dataLabel={t('treatmentTab.descriptionCol')} className="text-surface-900 font-medium">
                                {item.description}
                              </TableCell>
                              <TableCell dataLabel={t('treatmentTab.hospitalCol')} className="text-surface-600">
                                {item.hospital?.name || '—'}
                              </TableCell>
                              <TableCell dataLabel={t('treatmentTab.doctorCol')} className="text-surface-600">
                                {item.doctor?.fullName ? formatDoctorDisplayName(item.doctor.fullName) : '—'}
                              </TableCell>
                              <TableCell dataLabel={t('treatmentTab.costCol')} align="end" numeric className="font-bold">
                                <PriceTag amountInINR={item.totalCost} sourceCurrency={planCurrency} size="sm" />
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        <TableFooter>
                          <TableRow hover={false}>
                            <TableCell colSpan={3} align="end" className="text-xs font-medium text-surface-600">
                              {t('treatmentTab.totalEstimatedCost')}
                            </TableCell>
                            <TableCell align="end" numeric>
                              <PriceTag amountInINR={plan.totalEstimatedCost} sourceCurrency={planCurrency} size="xl" showOriginalINR className="text-primary-700" />
                            </TableCell>
                          </TableRow>
                        </TableFooter>
                      </Table>
                    </div>

                    {/* Action buttons for priced plans awaiting response */}
                    {plan.status === 'SENT_TO_PATIENT' && Number(plan.totalEstimatedCost ?? 0) > 0 && (
                      <div className="border-t border-surface-100 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm text-surface-600">
                          <AlertCircle className="w-4 h-4 shrink-0 text-warning-600" />
                          <span>{t('treatmentTab.acceptanceRequired')}</span>
                        </div>
                        <div className="flex gap-3">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDecliningPlanId(plan.id)}
                            className="text-danger-600 hover:bg-danger-50"
                          >
                            {t('treatmentTab.declinePlan')}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => {
                              setSigningPlan(plan);
                              setConsent1(false);
                              setConsent2(false);
                              setConsent3(false);
                            }}
                            className="font-semibold shadow-xs"
                          >
                            <CheckCircle2 className="w-4 h-4 me-1.5" aria-hidden="true" /> {t('treatmentTab.signAcceptPlan')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card>
                  );
                })
              )}

              {/* Verified Digital Proof Receipt Banner */}
              {proofResult && (
                <div className="p-5 bg-success-50 border border-success-300 rounded-lg shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-slide-up">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-success-100 text-success-700 flex items-center justify-center shrink-0">
                      <Shield className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-success-900">{t('treatmentTab.proofTitle')}</h4>
                      <p className="text-sm text-success-800 mt-1 leading-relaxed max-w-prose">
                        {t('treatmentTab.proofDesc')}
                      </p>
                      <p className="text-sm font-mono font-bold text-primary-700 mt-1.5 tabular-nums">
                        {t('treatmentTab.proofCode', { code: proofResult.verificationCode })}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <Link
                      href={proofResult.verificationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-md bg-success-700 hover:bg-success-800 text-white font-semibold text-[13px] shadow-2xs transition-colors"
                    >
                      {t('treatmentTab.viewCertificate')}
                    </Link>
                    <Button variant="ghost" size="sm" onClick={() => setProofResult(null)} className="min-h-[44px]">
                      {t('treatmentTab.dismiss')}
                    </Button>
                  </div>
                </div>
              )}

              {/* Digital E-Signature Acceptance Modal */}
              <Modal
                open={!!signingPlan}
                onClose={() => setSigningPlan(null)}
                title={t('treatmentTab.modalTitle')}
                subtitle={t('treatmentTab.modalSubtitle')}
                maxWidth="lg"
              >
                {signingPlan && (
                  <div className="space-y-5">
                    <div className="p-4 bg-surface-50 rounded-md border border-surface-200 text-sm space-y-1.5">
                      <p className="font-bold text-surface-900">
                        {t('treatmentTab.planLabel', { title: signingPlan.title })}
                      </p>
                      <div className="text-surface-600 flex items-center gap-1.5 flex-wrap">
                        <span>{t('treatmentTab.totalEstimatedCostLabel')}</span>
                        <PriceTag amountInINR={signingPlan.totalEstimatedCost} sourceCurrency={resolvePlanCurrency(signingPlan)} size="sm" showOriginalINR className="text-primary-700" />
                      </div>
                    </div>

                    <div className="space-y-4 text-base text-surface-800 leading-relaxed max-w-prose">
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={consent1}
                          onChange={(e) => setConsent1(e.target.checked)}
                          className="mt-1.5 rounded text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                        />
                        <span>{t('treatmentTab.consent1')}</span>
                      </label>

                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={consent2}
                          onChange={(e) => setConsent2(e.target.checked)}
                          className="mt-1.5 rounded text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                        />
                        <span>{t('treatmentTab.consent2')}</span>
                      </label>

                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={consent3}
                          onChange={(e) => setConsent3(e.target.checked)}
                          className="mt-1.5 rounded text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                        />
                        <span>
                          {t('treatmentTab.consent3Prefix')}
                          <Link href="/terms" target="_blank" rel="noopener noreferrer" className="text-primary-600 underline">
                            {t('treatmentTab.termsLinkText')}
                          </Link>
                          {t('treatmentTab.consent3Suffix')}
                        </span>
                      </label>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-surface-100">
                      <label htmlFor={signerInputId} className="block text-xs font-semibold text-surface-600">
                        {t('treatmentTab.signerLabel')} <span className="text-danger-600">*</span>
                      </label>
                      <input
                        id={signerInputId}
                        type="text"
                        value={signerFullName}
                        onChange={(e) => setSignerFullName(e.target.value)}
                        placeholder={t('treatmentTab.signerPlaceholder')}
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-surface-400 rounded-md text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none transition-colors"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-3">
                      <Button variant="ghost" size="sm" onClick={() => setSigningPlan(null)}>
                        {t('treatmentTab.cancelBtn')}
                      </Button>
                      <Button
                        size="sm"
                        disabled={!consent1 || !consent2 || !consent3 || !signerFullName.trim() || isSubmittingConsent}
                        isLoading={isSubmittingConsent}
                        onClick={() => handlePlanResponse(signingPlan.id, 'ACCEPTED', signerFullName)}
                        className="font-bold shadow-sm"
                      >
                        <CheckCircle2 className="w-4 h-4 me-1.5" aria-hidden="true" /> {t('treatmentTab.confirmAcceptanceBtn')}
                      </Button>
                    </div>
                  </div>
                )}
              </Modal>
            </div>
          </TabPanel>
        )}

        {activeTab === 'travel' && (
          <TabPanel>
            <div className="space-y-6">
              <VisaAndTravelConciergeCard
                caseId={activeCase.id}
                passportExpiry={activeCase.patientPassportExpiry}
                travelLogistics={activeCase.travelLogistics}
                role="PATIENT"
                onSaved={() => {
                  fetch('/api/v1/patient/journey')
                    .then((r) => r.json())
                    .then((d) => {
                      if (d.success && Array.isArray(d.data?.cases)) {
                        setCases(d.data.cases);
                        const refreshed =
                          d.data.cases.find((c: JourneyCase) => c.id === activeCase?.id) ||
                          d.data.cases[0] ||
                          null;
                        setActiveCase(refreshed);
                      }
                    })
                    .catch(() => {});
                }}
              />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Visa */}
              <div className="space-y-4">
                <h3 className="text-lg font-bold text-surface-900 flex items-center gap-2">
                  <Plane className="w-5 h-5 text-primary-600" /> {t('travelTab.visaHeading')}
                </h3>
                {(!activeCase.visaAssistances || activeCase.visaAssistances.length === 0) ? (
                  <EmptyState
                    icon={<Plane className="w-6 h-6" />}
                    title={t('travelTab.visaPendingTitle')}
                    description={t('travelTab.visaPendingDesc')}
                  />
                ) : (
                  activeCase.visaAssistances.map((v: JourneyCase) => (
                    <Card key={v.id} className="p-5 bg-white border border-surface-200 space-y-3">
                      <div className="flex justify-between items-start gap-2">
                        <h4 className="font-bold text-surface-900">
                          <GlossaryTerm glossaryKey="VIL" label={t('travelTab.vilLabel')} />
                        </h4>
                        <StatusBadge status={v.status} size="md" />
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <span className="text-surface-500 text-xs">{t('travelTab.hospitalLabel')}</span>
                          <p className="font-semibold">{v.hospital?.name || '—'}</p>
                        </div>
                        <div>
                          <span className="text-surface-500 text-xs">{t('travelTab.nationalityLabel')}</span>
                          <p>{v.nationality}</p>
                        </div>
                        <div>
                          <span className="text-surface-500 text-xs">{t('travelTab.estArrivalLabel')}</span>
                          <p className="tabular-nums">{formatDate(v.estimatedArrival)}</p>
                        </div>
                        <div>
                          <span className="text-surface-500 text-xs">{t('travelTab.estDepartureLabel')}</span>
                          <p className="tabular-nums">{formatDate(v.estimatedDeparture)}</p>
                        </div>
                      </div>
                      {v.invitationLetterUrl ? (
                        <a
                          href={v.invitationLetterUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          download
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 rounded-md text-xs font-medium shadow-2xs transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('travelTab.downloadVil')}</span>
                        </a>
                      ) : (
                        <p className="text-sm text-surface-600 leading-relaxed">
                          {t('travelTab.vilPendingNote')}
                        </p>
                      )}
                    </Card>
                  ))
                )}
              </div>

              {/* Transfers */}
              <div className="space-y-4">
                <h3 className="text-lg font-bold text-surface-900 flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-primary-600" /> {t('travelTab.transfersHeading')}
                </h3>
                {(!activeCase.transferBookings || activeCase.transferBookings.length === 0) ? (
                  <EmptyState
                    icon={<MapPin className="w-6 h-6" />}
                    title={t('travelTab.transfersEmptyTitle')}
                    description={t('travelTab.transfersEmptyDesc')}
                  />
                ) : (
                  activeCase.transferBookings.map((tr: JourneyCase) => (
                    <Card key={tr.id} className="p-4 bg-white border border-surface-200">
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-primary-600 bg-primary-50 px-2 py-0.5 rounded">
                            {localizeEnumLabel(tr.transferType, tEnums, 'label')}
                          </span>
                          {tr.isUrgent && (
                            <span className="text-xs font-semibold text-danger-700 bg-danger-50 border border-danger-200 px-2 py-0.5 rounded">
                              {t('travelTab.urgentTag')}
                            </span>
                          )}
                          {tr.destinationType === 'HOSPITAL_DIRECT' && (
                            <span className="text-xs font-medium text-warning-800 bg-warning-50 border border-warning-200 px-2 py-0.5 rounded">
                              {t('travelTab.directHospitalTag')}
                            </span>
                          )}
                        </div>
                        <StatusBadge status={tr.status} />
                      </div>
                      <div className="flex items-center gap-2 text-sm text-surface-700 mt-2">
                        <span>{tr.pickupLocation}</span>
                        <ArrowRight className="w-3 h-3 text-surface-400 rtl-flip" aria-hidden="true" />
                        <span>{tr.dropLocation}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-xs text-surface-500">
                        <span className="tabular-nums">
                          {formatDateTime(tr.scheduledAt)}
                          {tr.flightNumber ? ` · ${tr.flightNumber}` : ''}
                          {tr.terminalInfo ? ` (${tr.terminalInfo})` : ''}
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          {tr.assignedReceiver?.fullName && (
                            <span>
                              {t('travelTab.receiverLabel', {
                                name: tr.assignedReceiver.fullName,
                                phone: tr.assignedReceiver.phone || '',
                              })}
                            </span>
                          )}
                          {tr.driverName && (
                            <span>
                              {t('travelTab.driverLabel', {
                                name: tr.driverName,
                                phone: tr.driverPhone || '',
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                      {(tr.vehicleType || tr.passengerCount || tr.specialRequests || tr.appointment) && (
                        <div className="mt-2.5 pt-2.5 border-t border-surface-100 flex flex-wrap gap-2 text-xs text-surface-600">
                          {tr.vehicleType && (
                            <span className="px-2 py-0.5 rounded bg-surface-100 text-surface-700">
                              {tr.vehicleType}
                            </span>
                          )}
                          {tr.passengerCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-surface-100 text-surface-700 tabular-nums">
                              {tr.passengerCount} pax
                            </span>
                          )}
                          {tr.appointment && (
                            <span className="px-2 py-0.5 rounded bg-primary-50 text-primary-700">
                              {localizeEnumLabel(tr.appointment.appointmentType, tEnums, 'label')}
                              {tr.appointment.hospital?.name ? ` · ${tr.appointment.hospital.name}` : ''}
                            </span>
                          )}
                          {tr.specialRequests && (
                            <span className="px-2 py-0.5 rounded bg-warning-50 text-warning-800">
                              {tr.specialRequests}
                            </span>
                          )}
                        </div>
                      )}
                    </Card>
                  ))
                )}

                {activeCase.hotelBookings && activeCase.hotelBookings.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-surface-900 flex items-center gap-2">
                        <BedDouble className="w-4 h-4 text-primary-600" aria-hidden="true" />
                        <span>{t('travelTab.hotelHeading')}</span>
                      </h3>
                      <Link
                        href="/patient/accommodations"
                        className="inline-flex items-center min-h-11 px-2 rounded-md text-xs font-semibold text-primary-700 hover:underline"
                      >
                        {t('travelTab.manageStaysLink')}
                      </Link>
                    </div>
                    {activeCase.hotelBookings.map((hb: JourneyCase) => (
                      <Card key={hb.id} className="p-4 bg-white border border-surface-200">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-surface-900">
                              {hb.hotel?.name || t('travelTab.partnerHotelFallback')}
                            </p>
                            <p className="text-xs text-surface-600 mt-0.5">
                              {t('travelTab.hotelStaySummary', {
                                roomType: hb.roomType,
                                nights: hb.numNights,
                                checkIn: formatDate(hb.checkInDate),
                                checkOut: formatDate(hb.checkOutDate),
                              })}
                            </p>
                          </div>
                          <StatusBadge status={hb.status} />
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
              </div>
            </div>
          </TabPanel>
        )}

        {activeTab === 'billing' && (
          <TabPanel>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h3 className="text-lg font-bold text-surface-900">{t('billsTab.heading')}</h3>
                <Link
                  href="/patient/billing"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-md bg-white border border-surface-400 hover:bg-surface-100 text-[13px] font-semibold text-primary-700 transition-colors"
                >
                  <span>{t('billsTab.goToBilling')}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                </Link>
              </div>
              {(!activeCase.invoices || activeCase.invoices.length === 0) ? (
                <EmptyState
                  icon={<Receipt className="w-8 h-8" />}
                  title={t('billsTab.emptyTitle')}
                  description={t('billsTab.emptyDesc')}
                />
              ) : (
                activeCase.invoices.map((inv: JourneyCase) => (
                  <Card key={inv.id} className="p-5 bg-white border border-surface-200">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <p className="font-bold font-mono tabular-nums text-surface-900">{inv.invoiceNumber}</p>
                        <p className="text-xs text-surface-500">
                          {localizeEnumLabel(inv.invoiceType, tEnums, 'label')}
                        </p>
                      </div>
                      <StatusBadge status={inv.status} size="md" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-surface-100 pt-3">
                      <div>
                        <span className="text-surface-500 text-xs">{t('billsTab.total')}</span>
                        <div className="font-bold text-lg">
                          <PriceTag amountInINR={inv.totalAmount} sourceCurrency={inv.currency || 'USD'} size="lg" />
                        </div>
                      </div>
                      <div>
                        <span className="text-surface-500 text-xs">{t('billsTab.paid')}</span>
                        <div className="font-bold text-lg text-success-700">
                          <PriceTag amountInINR={inv.paidAmount} sourceCurrency={inv.currency || 'USD'} size="lg" className="text-success-700" />
                        </div>
                      </div>
                      <div>
                        <span className="text-surface-500 text-xs">{t('billsTab.balanceDue')}</span>
                        <div className="font-bold text-lg">
                          <PriceTag
                            amountInINR={inv.balanceDue}
                            sourceCurrency={inv.currency || 'USD'}
                            size="lg"
                            className={Number(inv.balanceDue) > 0 ? 'text-danger-600' : 'text-surface-500'}
                          />
                        </div>
                      </div>
                    </div>
                    {inv.payments && inv.payments.length > 0 && (
                      <div className="border-t border-surface-100 pt-3 mt-3">
                        <p className="text-xs font-semibold text-surface-600 mb-2">
                          {t('billsTab.paymentHistory')}
                        </p>
                        {inv.payments.map((p: JourneyCase) => (
                          <div key={p.id} className="flex justify-between text-sm py-1.5 border-b border-surface-50 last:border-0">
                            <span className="text-surface-700 tabular-nums">
                              {formatDate(p.paidAt)} · {localizeEnumLabel(p.paymentMethod, tEnums, 'label')}
                            </span>
                            <span className="font-bold text-success-700">
                              <PriceTag amountInINR={p.amount} sourceCurrency={inv.currency || 'USD'} size="sm" className="text-success-700" />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                ))
              )}
            </div>
          </TabPanel>
        )}

        {activeTab === 'discharge' && (
          <TabPanel>
            <div className="space-y-4">
              {(!activeCase.dischargeSummaries || activeCase.dischargeSummaries.length === 0) ? (
                <EmptyState
                  icon={<FileText className="w-8 h-8" />}
                  title={t('dischargeTab.emptyTitle')}
                  description={t('dischargeTab.emptyDesc')}
                />
              ) : (
                activeCase.dischargeSummaries.map((ds: JourneyCase) => (
                  <Card key={ds.id} className="p-6 bg-white border border-surface-200 space-y-4">
                    <div className="flex items-start justify-between flex-wrap gap-2">
                      <h3 className="text-lg font-bold text-surface-900">{t('dischargeTab.heading')}</h3>
                      <StatusBadge status={ds.conditionAtDischarge || 'STABLE'} />
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-surface-500 text-xs">{t('dischargeTab.attendingDoctor')}</span>
                        <p className="font-semibold">
                          {ds.doctor?.fullName ? formatDoctorDisplayName(ds.doctor.fullName) : '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-surface-500 text-xs">{t('dischargeTab.dischargeDate')}</span>
                        <p className="font-semibold tabular-nums">{formatDate(ds.dischargeDate)}</p>
                      </div>
                    </div>

                    <div className="border-t border-surface-100 pt-4 space-y-3">
                      <div>
                        <p className="text-xs font-semibold text-surface-500 mb-1">
                          {t('dischargeTab.diagnosis')}
                        </p>
                        <p className="text-base text-surface-800 leading-relaxed max-w-prose">{ds.diagnosis}</p>
                      </div>
                      {ds.procedurePerformed && (
                        <div>
                          <p className="text-xs font-semibold text-surface-500 mb-1">
                            {t('dischargeTab.procedure')}
                          </p>
                          <p className="text-base text-surface-800 leading-relaxed max-w-prose">{ds.procedurePerformed}</p>
                        </div>
                      )}
                      {ds.findings && (
                        <div>
                          <p className="text-xs font-semibold text-surface-500 mb-1">
                            {t.has('dischargeTab.findings') ? t('dischargeTab.findings') : 'Clinical Findings'}
                          </p>
                          <p className="text-base text-surface-800 leading-relaxed max-w-prose whitespace-pre-wrap">{ds.findings}</p>
                        </div>
                      )}
                    </div>

                    {ds.dischargeMedications && Array.isArray(ds.dischargeMedications) && ds.dischargeMedications.length > 0 && (
                      <div className="border-t border-surface-100 pt-4">
                        <p className="text-xs font-semibold text-surface-500 mb-2">
                          {t('dischargeTab.medications')}
                        </p>
                        <div className="space-y-2">
                          {ds.dischargeMedications.map((med: JourneyCase, i: number) => (
                            <div key={i} className="flex items-center justify-between p-2.5 bg-surface-50 rounded-md text-sm">
                              <span className="font-semibold text-surface-900">{med.name}</span>
                              <span className="text-surface-600">{med.dosage} · {med.frequency} · {med.duration}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="border-t border-surface-100 pt-4 grid grid-cols-1 lg:grid-cols-2 gap-3 text-base">
                      {ds.dietaryInstructions && (
                        <div className="p-3.5 bg-info-50 rounded-md border border-info-200">
                          <p className="text-xs font-semibold text-info-700 mb-1">
                            {t('dischargeTab.dietInstructions')}
                          </p>
                          <p className="text-base text-info-900 leading-relaxed max-w-prose">{ds.dietaryInstructions}</p>
                        </div>
                      )}
                      {ds.activityRestrictions && (
                        <div className="p-3.5 bg-warning-50 rounded-md border border-warning-200">
                          <p className="text-xs font-semibold text-warning-700 mb-1">
                            {t('dischargeTab.activityRestrictions')}
                          </p>
                          <p className="text-base text-warning-900 leading-relaxed max-w-prose">{ds.activityRestrictions}</p>
                        </div>
                      )}
                      {ds.woundCareInstructions && (
                        <div className="p-3.5 bg-surface-50 rounded-md border border-surface-200">
                          <p className="text-xs font-semibold text-surface-600 mb-1">
                            {t.has('dischargeTab.woundCareInstructions')
                              ? t('dischargeTab.woundCareInstructions')
                              : 'Wound Care Instructions'}
                          </p>
                          <p className="text-base text-surface-800 leading-relaxed max-w-prose whitespace-pre-wrap">{ds.woundCareInstructions}</p>
                        </div>
                      )}
                      {((Array.isArray(ds.warningSignsToWatch) && ds.warningSignsToWatch.length > 0) ||
                        (typeof ds.warningSignsToWatch === 'string' && ds.warningSignsToWatch.trim().length > 0)) && (
                        <div className="p-3.5 bg-danger-50 rounded-md border border-danger-200">
                          <p className="text-xs font-semibold text-danger-700 mb-1">
                            {t.has('dischargeTab.warningSignsToWatch')
                              ? t('dischargeTab.warningSignsToWatch')
                              : 'Warning Signs to Watch'}
                          </p>
                          {Array.isArray(ds.warningSignsToWatch) ? (
                            <ul className="list-disc list-inside space-y-1 text-base text-danger-900 leading-relaxed">
                              {ds.warningSignsToWatch.map((sign: unknown, idx: number) => (
                                <li key={idx}>{String(sign)}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-base text-danger-900 leading-relaxed max-w-prose whitespace-pre-wrap">{ds.warningSignsToWatch}</p>
                          )}
                        </div>
                      )}
                    </div>

                    {(ds.followUpInstructions || ds.nextReviewDate) && (
                      <div className="border-t border-surface-100 pt-4 space-y-2">
                        {ds.nextReviewDate && (
                          <div className="text-sm">
                            <span className="text-surface-500 text-xs font-semibold block mb-0.5">
                              {t.has('dischargeTab.nextReviewDate') ? t('dischargeTab.nextReviewDate') : 'Next Review Date'}
                            </span>
                            <p className="font-semibold text-surface-900 tabular-nums">{formatDate(ds.nextReviewDate)}</p>
                          </div>
                        )}
                        {ds.followUpInstructions && (
                          <div>
                            <p className="text-xs font-semibold text-surface-500 mb-1">
                              {t.has('dischargeTab.followUpInstructions')
                                ? t('dischargeTab.followUpInstructions')
                                : 'Follow-Up Instructions'}
                            </p>
                            <p className="text-base text-surface-800 leading-relaxed max-w-prose whitespace-pre-wrap">{ds.followUpInstructions}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {ds.fitToTravel && (
                      <div className="flex items-center gap-2 p-3 bg-success-50 border border-success-200 rounded-md">
                        <CheckCircle2 className="w-5 h-5 text-success-600" />
                        <span className="text-sm font-bold text-success-700">
                          {t('dischargeTab.clearedForTravel', {
                            date: ds.fitToTravelDate
                              ? t('dischargeTab.clearedFrom', { date: formatDate(ds.fitToTravelDate) })
                              : '',
                          }).trim()}
                        </span>
                      </div>
                    )}
                  </Card>
                ))
              )}

              {/* Follow-ups */}
              {activeCase.followUps && activeCase.followUps.length > 0 && (
                <div className="space-y-3 mt-6">
                  <h3 className="text-lg font-bold text-surface-900 flex items-center gap-2">
                    <Phone className="w-5 h-5 text-primary-600" /> {t('dischargeTab.followUpsHeading')}
                  </h3>
                  {activeCase.followUps.map((f: JourneyCase) => (
                    <Card key={f.id} className="p-4 bg-white border border-surface-200">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg bg-info-50 flex items-center justify-center text-info-600">
                            <Phone className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="font-bold text-surface-900">
                              {localizeEnumLabel(f.followUpType, tEnums, 'label')}
                            </p>
                            <p className="text-xs text-surface-500">
                              {f.doctor?.fullName
                                ? t('dischargeTab.withDoctor', {
                                    doctor: formatDoctorDisplayName(f.doctor.fullName),
                                  })
                                : t('dischargeTab.doctorTbd')}
                            </p>
                          </div>
                        </div>
                        <div className="text-end">
                          <StatusBadge status={f.status} />
                          <p className="text-xs text-surface-500 mt-1 tabular-nums">{formatDateTime(f.scheduledAt)}</p>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </TabPanel>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(decliningPlanId)}
        title={t('treatmentTab.declineConfirmTitle')}
        message={t('treatmentTab.declineConfirmMessage')}
        confirmLabel={t('treatmentTab.declineConfirmBtn')}
        cancelLabel={t('treatmentTab.keepReviewingBtn')}
        variant="warning"
        loading={isSubmittingConsent}
        onCancel={() => setDecliningPlanId(null)}
        onConfirm={() => {
          if (!decliningPlanId) return;
          const id = decliningPlanId;
          setDecliningPlanId(null);
          void handlePlanResponse(id, 'REJECTED');
        }}
      />
    </div>
  );
}
