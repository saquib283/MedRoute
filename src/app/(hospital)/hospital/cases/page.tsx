'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Referral Inbox & Medical Opinion / Quotation Builder
 */

import { useState, useEffect, useCallback, useMemo, useId } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import { humanizeLabel } from '@/lib/labels';
import {
  FileSpreadsheet,
  PlusCircle,
  FileText,
  CheckCircle2,
  Send,
  Search,
} from 'lucide-react';

interface CaseItem {
  id: string;
  status: string;
  createdAt: string;
  patient: {
    id: string;
    nationality: string;
    bloodGroup: string | null;
    medicalCondition: string | null;
    urgencyLevel: string;
    user: { fullName: string; email: string; phone: string | null };
    medicalProfile?: {
      diagnosisSummary?: string;
      allergies?: string[];
      medications?: string[];
      currentMedications?: string[];
    } | null;
    documents?: {
      id: string;
      category: string;
      fileName: string;
      fileUrl: string;
      createdAt: string;
    }[];
  };
  hospitalQuotes: {
    id: string;
    title: string;
    estimatedCost: number;
    currency: string;
    estimatedStayDays: number;
    status: string;
    doctor?: { fullName: string; specialisation?: { name: string } };
  }[];
}

interface DoctorItem {
  id: string;
  fullName: string;
  specialisation?: { name: string };
}

export default function HospitalCasesPage() {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [quoteFilter, setQuoteFilter] = useState<'ALL' | 'NEEDS_QUOTE' | 'QUOTED'>('ALL');

  const titleId = useId();
  const specialistId = useId();
  const stayDaysId = useId();
  const icuDaysId = useId();
  const roomCatId = useId();
  const costId = useId();
  const currencyId = useId();
  const descId = useId();
  const inclusionsId = useId();
  const exclusionsId = useId();

  // Quote Modal State
  const [selectedCase, setSelectedCase] = useState<CaseItem | null>(null);
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [confirmQuoteOpen, setConfirmQuoteOpen] = useState(false);

  // Form Fields
  const [title, setTitle] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedStayDays, setEstimatedStayDays] = useState('5');
  const [icuDays, setIcuDays] = useState('1');
  const [roomCategory, setRoomCategory] = useState('DELUXE_SINGLE');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [inclusionsText, setInclusionsText] = useState('');
  const [exclusionsText, setExclusionsText] = useState('');

  const fetchCases = useCallback(async () => {
    try {
      setLoading(true);
      const [caseRes, docRes] = await Promise.all([
        fetch('/api/v1/hospital/cases'),
        fetch('/api/v1/hospital/doctors'),
      ]);

      const caseJson = await caseRes.json();
      const docJson = await docRes.json();

      if (caseJson.success && caseJson.data?.cases) {
        setCases(caseJson.data.cases);
      }
      if (docJson.success && docJson.data?.doctors) {
        setDoctors(docJson.data.doctors);
        if (docJson.data.doctors.length > 0) {
          setDoctorId((prev) => prev || docJson.data.doctors[0].id);
        }
      }
    } catch {
      toast.error('Failed to load referred cases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => fetchCases());
  }, [fetchCases]);

  const handleOpenQuoteModal = (caseItem: CaseItem) => {
    setSelectedCase(caseItem);
    setTitle(`Treatment Package — ${caseItem.patient.user.fullName}`);
    setDescription('');
    setEstimatedCost('');
    setInclusionsText('');
    setExclusionsText('');
  };

  const handleCloseQuoteModal = () => {
    setConfirmQuoteOpen(false);
    setSelectedCase(null);
  };

  const handleSubmitQuote = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCost = parseFloat(estimatedCost);
    if (!selectedCase || !title.trim() || !estimatedCost || !Number.isFinite(parsedCost) || parsedCost < 0) {
      toast.error('Please fill required quotation fields');
      return;
    }
    setConfirmQuoteOpen(true);
  };

  const executeSubmitQuote = async () => {
    if (!selectedCase) return;
    try {
      setSubmittingQuote(true);
      const inclusions = inclusionsText.split(',').map((s) => s.trim()).filter(Boolean);
      const exclusions = exclusionsText.split(',').map((s) => s.trim()).filter(Boolean);

      const res = await fetch('/api/v1/hospital/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: selectedCase.id,
          doctorId: doctorId || null,
          title,
          description,
          estimatedStayDays: parseInt(estimatedStayDays, 10),
          icuDays: parseInt(icuDays, 10),
          roomCategory,
          estimatedCost: parseFloat(estimatedCost),
          currency,
          inclusions,
          exclusions,
        }),
      });

      const json = await res.json();
      if (json.success) {
        toast.success('Official hospital medical opinion & quote submitted successfully!');
        handleCloseQuoteModal();
        fetchCases();
      } else {
        toast.error(json.error || 'Failed to submit quotation');
      }
    } catch {
      toast.error('Network error submitting quotation');
    } finally {
      setSubmittingQuote(false);
      setConfirmQuoteOpen(false);
    }
  };

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      const hasQuote = c.hospitalQuotes.length > 0;
      if (quoteFilter === 'NEEDS_QUOTE' && hasQuote) return false;
      if (quoteFilter === 'QUOTED' && !hasQuote) return false;
      if (!q) return true;
      return (
        c.patient.user.fullName.toLowerCase().includes(q) ||
        c.patient.nationality.toLowerCase().includes(q) ||
        (c.patient.medicalCondition || '').toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
      );
    });
  }, [cases, searchQuery, quoteFilter]);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Referrals &amp; Medical Opinions"
        subtitle="Review patient referrals, inspect uploaded reports, and submit itemized treatment estimates"
        breadcrumbs={[
          { label: 'Hospital IPS', href: '/hospital/dashboard' },
          { label: 'Referrals & Opinions' },
        ]}
      />

      {!loading && cases.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-surface-100 p-1 text-[13px] font-medium border border-surface-200 self-start">
            {(
              [
                { id: 'ALL', label: 'All Referrals' },
                { id: 'NEEDS_QUOTE', label: 'Pending Quote' },
                { id: 'QUOTED', label: 'Quote Submitted' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQuoteFilter(tab.id)}
                className={`min-h-10 px-3 py-1.5 rounded-md transition-colors ${
                  quoteFilter === tab.id
                    ? 'bg-white text-surface-900 shadow-xs font-semibold'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search referred cases"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient, condition, ref..."
              className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredCases.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileSpreadsheet className="w-6 h-6" />}
            title={cases.length === 0 ? 'No pending referrals' : 'No matching referrals'}
            description={
              cases.length === 0
                ? 'Patient cases referred to your hospital will appear here.'
                : 'Try adjusting your search query or quote status filter.'
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredCases.map((c) => {
            const hasQuote = c.hospitalQuotes.length > 0;
            return (
              <Card key={c.id} className="space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-surface-200">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-base text-surface-900">{c.patient.user.fullName}</span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary-50 text-primary-700 border border-primary-200">
                        {c.patient.nationality}
                      </span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-surface-100 text-surface-700">
                        Urgency: {humanizeLabel(c.patient.urgencyLevel)}
                      </span>
                    </div>
                    <p className="text-xs text-surface-500">
                      Referred: {new Date(c.createdAt).toLocaleDateString()} · Ref: <span className="font-mono">{c.id}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasQuote && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success-50 text-success-700 border border-success-200 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4 text-success-600" aria-hidden="true" /> Quote Submitted
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant={hasQuote ? 'secondary' : 'primary'}
                      onClick={() => handleOpenQuoteModal(c)}
                    >
                      <PlusCircle className="w-4 h-4" aria-hidden="true" />{' '}
                      {hasQuote ? 'Submit Updated Quote' : 'Submit Opinion & Quote'}
                    </Button>
                  </div>
                </div>

                {/* Patient Clinical Presentation */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">Condition / Complaint</span>
                    <p className="text-surface-800 font-medium leading-relaxed">{c.patient.medicalCondition || 'Not specified'}</p>
                  </div>

                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">Allergies &amp; Medications</span>
                    <p className="text-surface-800 font-medium leading-relaxed">
                      Allergies: {c.patient.medicalProfile?.allergies?.length ? c.patient.medicalProfile.allergies.join(', ') : 'None reported'} · Meds:{' '}
                      {(c.patient.medicalProfile?.medications?.length ? c.patient.medicalProfile.medications : c.patient.medicalProfile?.currentMedications)?.length
                        ? (c.patient.medicalProfile?.medications?.length ? c.patient.medicalProfile.medications : c.patient.medicalProfile?.currentMedications)!.join(', ')
                        : 'None reported'}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-50 rounded-lg border border-surface-200 space-y-1">
                    <span className="font-semibold text-surface-500 text-xs uppercase block">Diagnostic Documents</span>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {c.patient.documents && c.patient.documents.length > 0 ? (
                        c.patient.documents.map((d) => (
                          <a
                            key={d.id}
                            href={d.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 min-h-9 text-[13px] font-medium text-primary-700 bg-primary-50 px-2.5 py-1 rounded border border-primary-200 hover:bg-primary-100 transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" /> {d.fileName}
                          </a>
                        ))
                      ) : (
                        <span className="text-surface-500">No documents attached</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Submitted Quotes by this hospital for this case */}
                {c.hospitalQuotes.length > 0 && (
                  <div className="p-3.5 bg-surface-50 rounded-lg border border-surface-200 space-y-2 text-sm">
                    <span className="font-semibold text-surface-700 block">Submitted Quotations</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {c.hospitalQuotes.map((q) => (
                        <div key={q.id} className="p-3 bg-white rounded-lg border border-surface-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-surface-900 block truncate">{q.title}</span>
                            <span className="text-[13px] text-surface-500 tabular-nums">
                              {q.doctor?.fullName ? `${formatDoctorDisplayName(q.doctor.fullName)} · ` : ''}{q.estimatedStayDays} days stay
                            </span>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <span className="font-mono font-semibold text-primary-800 text-sm block tabular-nums">
                              <PriceTag amountInINR={q.estimatedCost} sourceCurrency={q.currency || 'USD'} showCode />
                            </span>
                            <StatusBadge status={q.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Medical Opinion & Quotation Modal */}
      <Modal
        open={Boolean(selectedCase)}
        onClose={handleCloseQuoteModal}
        preventClose={submittingQuote || confirmQuoteOpen}
        title="Submit Hospital Estimate"
        subtitle={
          selectedCase
            ? `${selectedCase.patient.user.fullName} (${selectedCase.patient.nationality})`
            : undefined
        }
        maxWidth="2xl"
      >
        {selectedCase && (
          <form onSubmit={handleSubmitQuote} className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={titleId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Package Title
                </label>
                <input
                  id={titleId}
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
                  required
                />
              </div>

              <div>
                <label htmlFor={specialistId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Attending Specialist
                </label>
                <select
                  id={specialistId}
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatDoctorDisplayName(d.fullName)} ({d.specialisation?.name || 'Specialist'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor={stayDaysId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Total Stay (Days)
                </label>
                <input
                  id={stayDaysId}
                  type="number"
                  value={estimatedStayDays}
                  onChange={(e) => setEstimatedStayDays(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 font-mono tabular-nums"
                  required
                />
              </div>

              <div>
                <label htmlFor={icuDaysId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  ICU Days
                </label>
                <input
                  id={icuDaysId}
                  type="number"
                  value={icuDays}
                  onChange={(e) => setIcuDays(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 font-mono tabular-nums"
                  required
                />
              </div>

              <div>
                <label htmlFor={roomCatId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Room Category
                </label>
                <select
                  id={roomCatId}
                  value={roomCategory}
                  onChange={(e) => setRoomCategory(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
                >
                  <option value="DELUXE_SINGLE">Deluxe Single Room</option>
                  <option value="EXECUTIVE_SUITE">Executive Suite</option>
                  <option value="TWIN_SHARING">Twin Sharing Room</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={costId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Estimated Cost
                </label>
                <input
                  id={costId}
                  type="number"
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                  placeholder="Enter estimated total"
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono font-semibold tabular-nums"
                  required
                />
              </div>

              <div>
                <label htmlFor={currencyId} className="block text-[13px] font-medium text-surface-700 mb-1">
                  Quotation Currency
                </label>
                <select
                  id={currencyId}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 font-semibold"
                >
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="AED">AED (د.إ)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor={descId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Clinical Opinion &amp; Notes
              </label>
              <textarea
                id={descId}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize recommended procedure, pre-op workup, and expected recovery timeline..."
                className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none focus:border-primary-600 resize-none"
                required
              />
            </div>

            <div>
              <label htmlFor={inclusionsId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Inclusions (comma-separated)
              </label>
              <textarea
                id={inclusionsId}
                rows={2}
                value={inclusionsText}
                onChange={(e) => setInclusionsText(e.target.value)}
                placeholder="Surgeon fees, theatre charges, ward stay, routine investigations..."
                className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none focus:border-primary-600 resize-none"
              />
            </div>

            <div>
              <label htmlFor={exclusionsId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Exclusions (comma-separated)
              </label>
              <textarea
                id={exclusionsId}
                rows={2}
                value={exclusionsText}
                onChange={(e) => setExclusionsText(e.target.value)}
                placeholder="Specialized implants, blood products, extended ICU stay..."
                className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none focus:border-primary-600 resize-none"
              />
            </div>

            <div className="pt-3 border-t border-surface-200 flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" onClick={handleCloseQuoteModal} size="sm">
                Cancel
              </Button>
              <Button type="submit" isLoading={submittingQuote} disabled={submittingQuote} size="sm">
                <Send className="w-3.5 h-3.5" aria-hidden="true" /> Submit Quote
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmQuoteOpen && Boolean(selectedCase)}
        title="Submit Hospital Clinical Opinion & Cost Quote?"
        message="Submitting this medical opinion and cost quotation sends an official package estimate to the patient's case coordinator for clinical planning and patient consent."
        details={
          selectedCase
            ? ([
                {
                  label: 'Case Ref',
                  value: `${selectedCase.patient.user.fullName} · ${selectedCase.id}`,
                },
                {
                  label: 'Estimated Cost',
                  value: `${currency} ${Number(estimatedCost || 0).toLocaleString(
                    currency === 'INR' ? 'en-IN' : 'en-US',
                    { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                  )}`,
                },
                {
                  label: 'Proposed Procedure / Stay',
                  value: `${title.trim()} · ${estimatedStayDays}d total (${icuDays}d ICU)`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel="Confirm & Submit Quote"
        variant="warning"
        loading={submittingQuote}
        onConfirm={() => void executeSubmitQuote()}
        onCancel={() => setConfirmQuoteOpen(false)}
      />
    </div>
  );
}
