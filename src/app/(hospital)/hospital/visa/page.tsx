'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Visa Invitation Letter (VIL) Issuance Desk
 * Generates official embassy-ready medical visa invitation letters with FRRO hospital codes.
 */

import { useState, useEffect, useCallback, useId, useMemo } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Select, type SelectOption } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  Plane,
  Send,
  PlusCircle,
  Printer,
  ShieldCheck,
} from 'lucide-react';

interface HospitalCaseSummary {
  id: string;
  status: string;
  patient: {
    nationality: string;
    medicalCondition: string | null;
    user: { fullName: string };
  };
  hospitalQuotes?: {
    title: string;
    doctor?: { fullName: string };
  }[];
}

interface VisaLetterItem {
  id: string;
  embassyLocation: string | null;
  attendantName: string | null;
  attendantPassportNo: string | null;
  letterStatus: string;
  expiryDate: string | null;
  letterDocumentUrl: string | null;
  createdAt: string;
  case: {
    id: string;
    patient: {
      nationality: string;
      user: { fullName: string; email: string; phone: string | null };
    };
  };
  hospital: {
    name: string;
    city: string;
    accreditation: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  };
}

export default function HospitalVisaDeskPage() {
  const [visaLetters, setVisaLetters] = useState<VisaLetterItem[]>([]);
  const [hospitalCases, setHospitalCases] = useState<HospitalCaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmVilOpen, setConfirmVilOpen] = useState(false);
  const [previewLetter, setPreviewLetter] = useState<VisaLetterItem | null>(null);

  const passportId = useId();
  const doctorIdField = useId();
  const procedureId = useId();
  const embassyId = useId();
  const attendantNameId = useId();
  const attendantPassId = useId();
  const durationId = useId();

  // Form Fields
  const [caseId, setCaseId] = useState('');
  const [patientPassportNo, setPatientPassportNo] = useState('');
  const [attendantName, setAttendantName] = useState('');
  const [attendantPassportNo, setAttendantPassportNo] = useState('');
  const [embassyLocation, setEmbassyLocation] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [procedureName, setProcedureName] = useState('');
  const [estimatedDurationDays, setEstimatedDurationDays] = useState('21');

  const fetchVisaLetters = useCallback(async () => {
    try {
      setLoading(true);
      const [visaRes, casesRes] = await Promise.all([
        fetch('/api/v1/hospital/visa'),
        fetch('/api/v1/hospital/cases'),
      ]);
      const visaJson = await visaRes.json();
      if (visaJson.success && visaJson.data?.visaLetters) {
        setVisaLetters(visaJson.data.visaLetters);
      }
      if (casesRes.ok) {
        const casesJson = await casesRes.json();
        if (casesJson.success && casesJson.data?.cases) {
          setHospitalCases(casesJson.data.cases);
        }
      }
    } catch {
      toast.error('Failed to load visa letters');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => fetchVisaLetters());
  }, [fetchVisaLetters]);

  const caseOptions: SelectOption[] = useMemo(() => {
    return hospitalCases.map((c) => {
      const issuedCount = visaLetters.filter((v) => v.case?.id === c.id).length;
      const suffix = issuedCount > 0 ? ` · ${issuedCount} VIL already issued` : '';
      return {
        value: c.id,
        label: `${c.patient.user.fullName} (${c.patient.nationality})`,
        description: `${c.patient.medicalCondition || 'Medical Case'}${suffix}`,
      };
    });
  }, [hospitalCases, visaLetters]);

  const handleSelectCase = (selectedId: string) => {
    setCaseId(selectedId);
    const matched = hospitalCases.find((c) => c.id === selectedId);
    if (matched) {
      const latestQuote = matched.hospitalQuotes?.[0];
      if (latestQuote?.doctor?.fullName && !doctorName.trim()) {
        setDoctorName(formatDoctorDisplayName(latestQuote.doctor.fullName));
      }
      if ((latestQuote?.title || matched.patient.medicalCondition) && !procedureName.trim()) {
        setProcedureName(latestQuote?.title || matched.patient.medicalCondition || '');
      }
    }
  };

  const handlePrintPreview = () => {
    if (typeof window === 'undefined') return;
    document.body.classList.add('printing-dialog');
    const cleanup = () => {
      document.body.classList.remove('printing-dialog');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1000);
  };

  const handleIssueVIL = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !patientPassportNo.trim() || !embassyLocation.trim() || !procedureName.trim()) {
      toast.error('Please fill required visa letter details');
      return;
    }
    setConfirmVilOpen(true);
  };

  const executeIssueVIL = async () => {
    try {
      setSubmitting(true);
      const res = await fetch('/api/v1/hospital/visa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId,
          patientPassportNo,
          attendantName,
          attendantPassportNo,
          embassyLocation,
          doctorName,
          procedureName,
          estimatedDurationDays: parseInt(estimatedDurationDays, 10),
        }),
      });

      const json = await res.json();
      if (json.success) {
        toast.success(`Official Hospital VIL Issued! Code: ${json.data.verificationCode}`);
        setShowModal(false);
        fetchVisaLetters();
      } else {
        toast.error(json.error?.message || (typeof json.error === 'string' ? json.error : 'Failed to issue VIL'));
      }
    } catch {
      toast.error('Network error issuing VIL');
    } finally {
      setSubmitting(false);
      setConfirmVilOpen(false);
    }
  };

  const selectedHospitalCase = hospitalCases.find((c) => c.id === caseId);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Visa Invitation Letters (VIL)"
        subtitle="Issue embassy-addressed Medical Visa (MED) and Medical Attendant Visa (MED-X) letters"
        breadcrumbs={[
          { label: 'Hospital IPS', href: '/hospital/dashboard' },
          { label: 'Visa Letters (VIL)' },
        ]}
        actions={
          <Button size="sm" onClick={() => setShowModal(true)}>
            <PlusCircle className="w-4 h-4" /> Issue New VIL
          </Button>
        }
      />

      <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-primary-950">FRRO / BoI Medical Visa Authorization</h2>
          <p className="text-sm text-primary-800 mt-0.5 leading-normal">
            Generated letters include the hospital registration details and a verifiable digital code.
          </p>
        </div>
      </div>

      {/* Issued Visa Letters Table */}
      <Card className="space-y-4">
        <div className="pb-3 border-b border-surface-200">
          <h2 className="text-base font-semibold text-surface-900">Issued Visa Invitation Letters</h2>
          <p className="text-sm text-surface-600 mt-0.5">
            Inspect or print consular letters issued by your International Patient Services desk
          </p>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : visaLetters.length === 0 ? (
          <EmptyState
            icon={<Plane className="w-6 h-6" />}
            title="No visa invitation letters issued"
            description="Issue an invitation letter to begin a patient's Medical Visa application."
            action={
              <Button size="sm" onClick={() => setShowModal(true)}>
                <PlusCircle className="w-4 h-4" /> Issue New VIL
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase text-surface-500 font-semibold border-b border-surface-200">
                  <th className="pb-2.5 px-3">Patient &amp; Nationality</th>
                  <th className="pb-2.5 px-3">Attendant (MED-X)</th>
                  <th className="pb-2.5 px-3">Indian Embassy / Consulate</th>
                  <th className="pb-2.5 px-3">Status</th>
                  <th className="pb-2.5 px-3">Valid Until</th>
                  <th className="pb-2.5 px-3 text-right">Document</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {visaLetters.map((v) => (
                  <tr key={v.id} className="hover:bg-surface-50">
                    <td className="py-3 px-3 font-semibold text-surface-900">
                      {v.case?.patient?.user?.fullName || 'Patient'}
                      <span className="block text-xs font-normal text-surface-500">{v.case?.patient?.nationality}</span>
                    </td>
                    <td className="py-3 px-3">
                      {v.attendantName ? (
                        <>
                          <span className="font-medium text-surface-800">{v.attendantName}</span>
                          <span className="block text-xs text-surface-500 font-mono">Passport: {v.attendantPassportNo || 'On file'}</span>
                        </>
                      ) : (
                        <span className="text-surface-500">None registered</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-surface-700 font-medium">{v.embassyLocation || 'Embassy of India'}</td>
                    <td className="py-3 px-3"><StatusBadge status={v.letterStatus} /></td>
                    <td className="py-3 px-3 text-surface-600 font-mono tabular-nums">
                      {v.expiryDate ? new Date(v.expiryDate).toLocaleDateString() : '90 Days'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setPreviewLetter(v)}>
                        <Printer className="w-3.5 h-3.5" /> View &amp; Print
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Issue VIL Modal */}
      <Modal
        open={showModal}
        onClose={() => {
          setConfirmVilOpen(false);
          setShowModal(false);
        }}
        preventClose={submitting || confirmVilOpen}
        title="Issue Visa Invitation Letter"
        subtitle="Consular authorization letter for Medical Visa (MED / MED-X)"
        maxWidth="xl"
      >
        <form onSubmit={handleIssueVIL} className="space-y-4 text-sm">
          {caseOptions.length > 0 ? (
            <Select
              label="Referred Patient Case"
              options={caseOptions}
              value={caseId}
              onChange={handleSelectCase}
              placeholder="Select patient case..."
              searchable
              required
            />
          ) : (
            <div>
              <label htmlFor="vil-case-id-fallback" className="block text-[13px] font-medium text-surface-700 mb-1">
                Case ID
              </label>
              <input
                id="vil-case-id-fallback"
                type="text"
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                placeholder="Enter referred case ID"
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
                required
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={passportId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Patient Passport Number
              </label>
              <input
                id={passportId}
                type="text"
                value={patientPassportNo}
                onChange={(e) => setPatientPassportNo(e.target.value)}
                placeholder="Passport number"
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
                required
              />
            </div>

            <div>
              <label htmlFor={doctorIdField} className="block text-[13px] font-medium text-surface-700 mb-1">
                Attending Specialist
              </label>
              <input
                id={doctorIdField}
                type="text"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="Treating doctor name"
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor={procedureId} className="block text-[13px] font-medium text-surface-700 mb-1">
              Proposed Medical / Surgical Procedure
            </label>
            <input
              id={procedureId}
              type="text"
              value={procedureName}
              onChange={(e) => setProcedureName(e.target.value)}
              placeholder="Recommended procedure"
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              required
            />
          </div>

          <div>
            <label htmlFor={embassyId} className="block text-[13px] font-medium text-surface-700 mb-1">
              Indian Embassy / Consulate
            </label>
            <input
              id={embassyId}
              type="text"
              value={embassyLocation}
              onChange={(e) => setEmbassyLocation(e.target.value)}
              placeholder="e.g. High Commission of India, Nairobi"
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={attendantNameId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Medical Attendant Name (Optional)
              </label>
              <input
                id={attendantNameId}
                type="text"
                value={attendantName}
                onChange={(e) => setAttendantName(e.target.value)}
                placeholder="Full legal name"
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div>
              <label htmlFor={attendantPassId} className="block text-[13px] font-medium text-surface-700 mb-1">
                Attendant Passport Number
              </label>
              <input
                id={attendantPassId}
                type="text"
                value={attendantPassportNo}
                onChange={(e) => setAttendantPassportNo(e.target.value)}
                placeholder="Passport number"
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor={durationId} className="block text-[13px] font-medium text-surface-700 mb-1">
              Estimated Treatment Duration (Days)
            </label>
            <input
              id={durationId}
              type="number"
              value={estimatedDurationDays}
              onChange={(e) => setEstimatedDurationDays(e.target.value)}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 font-mono tabular-nums"
              required
            />
          </div>

          <div className="pt-3 border-t border-surface-200 flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)} size="sm">
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting} disabled={submitting} size="sm">
              <Send className="w-3.5 h-3.5" aria-hidden="true" /> Generate VIL
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable VIL Letterhead Modal */}
      <Modal
        open={Boolean(previewLetter)}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter?.hospital?.name || 'Hospital Visa Invitation Letter'}
        subtitle={
          previewLetter
            ? `${previewLetter.hospital?.city || ''} ${previewLetter.hospital?.accreditation ? `· ${previewLetter.hospital.accreditation}` : ''}`
            : undefined
        }
        maxWidth="3xl"
        printSurface
      >
        {previewLetter && (
          <div className="space-y-6 text-sm py-1">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2 border-primary-900">
              <div>
                <h3 className="text-xl font-bold font-serif text-primary-950 tracking-tight">
                  {previewLetter.hospital?.name || 'Partner Hospital'}
                </h3>
                <p className="text-sm text-surface-600 mt-1">
                  {previewLetter.hospital?.city}
                  {previewLetter.hospital?.accreditation ? ` · ${previewLetter.hospital.accreditation}` : ''} · International Patient Services
                </p>
              </div>
              <div className="sm:text-right shrink-0">
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-primary-900 text-white inline-block">
                  VISA INVITATION LETTER
                </span>
                <span className="text-xs font-mono text-surface-600 block mt-1.5 tabular-nums">
                  Ref: {previewLetter.id}
                </span>
              </div>
            </div>

            <div className="text-base text-surface-900 space-y-4 leading-relaxed font-serif max-w-prose">
              <p className="tabular-nums">
                <strong>Date:</strong> {new Date(previewLetter.createdAt).toLocaleDateString()}
              </p>
              <p>
                <strong>To:</strong><br />
                The Consular Officer / Visa Section<br />
                {previewLetter.embassyLocation || 'Embassy of India'}
              </p>
              <p>
                <strong>Subject:</strong> Medical Visa Invitation Letter for Patient <u>{previewLetter.case?.patient?.user?.fullName}</u> ({previewLetter.case?.patient?.nationality})
              </p>
              <p>Dear Sir / Madam,</p>
              <p>
                This is to certify that <strong>{previewLetter.case?.patient?.user?.fullName}</strong> is registered with our hospital for specialized medical evaluation and treatment. Our clinical team has reviewed the patient records and scheduled care accordingly.
              </p>
              {previewLetter.attendantName && (
                <p>
                  The patient will be accompanied by <strong>{previewLetter.attendantName}</strong> (Passport No: <span className="font-mono">{previewLetter.attendantPassportNo || 'On file'}</span>) as their designated Medical Attendant.
                </p>
              )}
              <p>
                We respectfully request consideration of a <strong>Medical Visa (MED)</strong> for the patient and a <strong>Medical Attendant Visa (MED-X)</strong> for the accompanying caregiver for travel to India.
              </p>
              <p>Thank you for your assistance.</p>
            </div>

            <div className="pt-5 border-t border-surface-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-sm">
              <div className="space-y-0.5">
                <span className="font-semibold font-serif text-base text-surface-900 block">Authorized Signatory</span>
                <span className="text-sm text-surface-600 block">International Patient Services (IPS) Desk</span>
                <span className="text-sm font-medium text-surface-700 block">{previewLetter.hospital?.name}</span>
              </div>
              <div className="flex items-center gap-2 print:hidden no-print">
                <Button size="sm" variant="secondary" onClick={handlePrintPreview}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print VIL
                </Button>
                <Button size="sm" onClick={() => setPreviewLetter(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmVilOpen}
        title="Generate Consular Visa Invitation Letter (VIL)?"
        message="Issuing this Visa Invitation Letter creates an official embassy-addressed sponsorship document with a verifiable consular code under your hospital's FRRO registration."
        details={[
          { label: 'Case Ref', value: caseId },
          {
            label: 'Patient Name',
            value: selectedHospitalCase
              ? `${selectedHospitalCase.patient.user.fullName} (${selectedHospitalCase.patient.nationality})`
              : 'Referred Patient',
          },
          {
            label: 'Passport / Embassy',
            value: `${patientPassportNo.trim()} · ${embassyLocation.trim()}`,
          },
          {
            label: 'Procedure / Duration',
            value: `${procedureName.trim()} (${estimatedDurationDays} days)`,
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel="Confirm & Issue VIL"
        variant="warning"
        loading={submitting}
        onConfirm={() => void executeIssueVIL()}
        onCancel={() => setConfirmVilOpen(false)}
      />
    </div>
  );
}
