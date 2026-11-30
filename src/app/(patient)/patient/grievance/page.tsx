'use client';

/**
 * MediRoute India — Patient Grievance & Quality Feedback Portal
 * Implements NABH Medical Value Travel Facilitator (MVTF) Statutory Grievance Redressal.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';
import {
  Scale,
  Send,
  Clock,
  CheckCircle2,
  FileText,
  ShieldCheck,
  AlertTriangle,
  PhoneCall,
} from 'lucide-react';

interface GrievanceItem {
  id: string;
  ticketNumber: string;
  category: string;
  severity: string;
  subject: string;
  description: string;
  status: string;
  acknowledgedAt: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  ackRemainingHours: number;
  resRemainingHours: number;
}

export default function PatientGrievancePage() {
  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmHighSeverityOpen, setConfirmHighSeverityOpen] = useState(false);

  // Form State
  const [category, setCategory] = useState('CLINICAL_COORDINATION');
  const [severity, setSeverity] = useState('MEDIUM');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const categoryId = useId();
  const severityId = useId();
  const subjectId = useId();
  const descId = useId();

  const fetchGrievances = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/compliance/grievances');
      const d = await res.json();
      if (d.success && d.data?.grievances) {
        setGrievances(d.data.grievances);
      }
    } catch {
      toast.error('Failed to load your support tickets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => fetchGrievances());
  }, [fetchGrievances]);

  const executeSubmit = async () => {
    try {
      setSubmitting(true);
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          severity,
          subject,
          description,
        }),
      });

      const d = await res.json();
      if (d.success) {
        toast.success(`Support ticket registered: ${d.data.grievance.ticketNumber}`);
        setSubject('');
        setDescription('');
        fetchGrievances();
      } else {
        toast.apiError(d, 'Failed to submit concern');
      }
    } catch {
      toast.error('Network error while submitting ticket. Please try again.');
    } finally {
      setSubmitting(false);
      setConfirmHighSeverityOpen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) {
      toast.error('Please enter both a summary and description before submitting.');
      return;
    }
    if (severity === 'HIGH' || severity === 'CRITICAL') {
      setConfirmHighSeverityOpen(true);
      return;
    }
    void executeSubmit();
  };

  const isEmergencySelected = severity === 'CRITICAL';

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Help, Concerns & Grievance Redressal"
        subtitle="Report clinical coordination, billing, or stay concerns tracked under NABH Patient Rights response commitments."
      />

      {/* Permanent Emergency Guidance Banner */}
      <div
        role={isEmergencySelected ? 'alert' : 'note'}
        className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isEmergencySelected
            ? 'bg-danger-50 border-2 border-danger-500 text-danger-900'
            : 'bg-primary-50 border-primary-200 text-primary-950'
        }`}
      >
        <div className="flex items-start gap-3">
          {isEmergencySelected ? (
            <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <Scale className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="space-y-1 max-w-prose">
            <h2 className="text-sm font-bold">
              {isEmergencySelected
                ? 'Medical Emergency — Do Not Wait for Ticket Review'
                : 'Non-Emergency Service SLA (48h Response · 7-Day Resolution)'}
            </h2>
            <p className={`text-xs leading-relaxed ${isEmergencySelected ? 'text-danger-800' : 'text-primary-800'}`}>
              {isEmergencySelected
                ? 'Tickets submitted here are reviewed within 48 hours and cannot triage live emergencies. If the patient has severe pain, heavy bleeding, breathing trouble, chest pain, or high fever, call emergency services or go to the nearest Emergency Room right now.'
                : 'This desk handles coordination, hotel, visa, or billing complaints within 48 hours. For urgent medical symptoms or emergencies, use the 24/7 clinical hotline instead.'}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-semibold">
              <a
                href="tel:112"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border ${
                  isEmergencySelected
                    ? 'bg-danger-600 text-white border-danger-700 hover:bg-danger-700'
                    : 'bg-white text-danger-700 border-danger-300 hover:bg-danger-50'
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                <span>India Emergency: 112</span>
              </a>
              <a
                href="tel:+911140501122"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white border border-surface-300 text-surface-900 hover:bg-surface-50"
              >
                <PhoneCall className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                <span>24/7 Clinical Desk: +91 11 4050 1122</span>
              </a>
            </div>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md bg-white border border-surface-200 text-surface-700 shrink-0 self-start sm:self-center">
          <ShieldCheck className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
          <span>Tracked SLA</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Grievance Submission Form */}
        <Card className="space-y-4 lg:col-span-1">
          <h2 className="text-base font-semibold text-surface-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" /> Submit New Concern
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor={categoryId} className="block font-semibold text-surface-700">
                Category
              </label>
              <select
                id={categoryId}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors"
              >
                <option value="CLINICAL_COORDINATION">Clinical &amp; Doctor Coordination</option>
                <option value="BILLING_TRANSPARENCY">Billing &amp; Financial Transparency</option>
                <option value="ACCOMMODATION_TRANSPORT">Accommodation &amp; Transfers</option>
                <option value="VISA_DELAYS">Visa &amp; India Stay (FRRO) Support</option>
                <option value="STAFF_CONDUCT">Staff Conduct &amp; Facilitation</option>
                <option value="PRIVACY_DATA">Data Privacy &amp; Medical Records</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={severityId} className="block font-semibold text-surface-700">
                Urgency Level
              </label>
              <select
                id={severityId}
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors"
              >
                <option value="LOW">Low — General Question</option>
                <option value="MEDIUM">Medium — Service Delay</option>
                <option value="HIGH">High — Urgent Coordination Issue</option>
                <option value="CRITICAL">Critical — Clinical Alert (Use Hotline First)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={subjectId} className="block font-semibold text-surface-700">
                Subject
              </label>
              <input
                id={subjectId}
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your concern..."
                className="w-full min-h-[44px] px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={descId} className="block font-semibold text-surface-700">
                Description
              </label>
              <textarea
                id={descId}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder="Describe what happened, relevant dates, hospital name, and how we can help..."
                className="w-full px-3 py-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                required
              />
            </div>

            <Button
              type="submit"
              fullWidth
              isLoading={submitting}
              disabled={submitting}
              variant={isEmergencySelected ? 'danger' : 'primary'}
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {isEmergencySelected
                  ? 'Submit Urgent Escalation (Non-ER Queue)'
                  : 'Submit Support Ticket'}
              </span>
            </Button>
          </form>
        </Card>

        {/* Right Column: Active Grievances Table */}
        <Card className="space-y-4 lg:col-span-2">
          <h2 className="text-base font-semibold text-surface-900">Your Registered Tickets</h2>

          {loading ? (
            <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : grievances.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-success-600" />}
              title="No active support tickets"
              description="Submitted concerns and compliance team responses will appear here."
              className="py-10"
            />
          ) : (
            <div className="space-y-3">
              {grievances.map((g) => (
                <div key={g.id} className="p-4 bg-surface-50 rounded-lg border border-surface-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-primary-700 tabular-nums">{g.ticketNumber}</span>
                      <span className="font-semibold text-xs px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200">
                        {humanizeLabel(g.category)}
                      </span>
                    </div>
                    <StatusBadge status={g.status} />
                  </div>

                  <p className="font-semibold text-surface-900 text-sm">{g.subject}</p>
                  <p className="text-surface-600 leading-relaxed max-w-prose">{g.description}</p>

                  {g.resolutionNotes && (
                    <div className="p-3 bg-success-50 rounded-lg border border-success-200 text-success-900 mt-2">
                      <span className="font-semibold block text-xs">Resolution Summary:</span>
                      <p className="mt-0.5 leading-relaxed">{g.resolutionNotes}</p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-surface-200 flex flex-wrap items-center justify-between gap-2 text-xs text-surface-600">
                    <span className="tabular-nums">Filed: {new Date(g.createdAt).toLocaleDateString()}</span>
                    <div className="flex items-center gap-3 flex-wrap">
                      {g.status !== 'RESOLVED' && typeof g.resRemainingHours === 'number' && (
                        <span className="text-surface-600 tabular-nums">
                          {g.resRemainingHours > 0
                            ? `${Math.ceil(g.resRemainingHours)}h left in 7-day target`
                            : 'Resolution SLA overdue — priority review'}
                        </span>
                      )}
                      {g.acknowledgedAt ? (
                        <span className="text-success-700 font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Acknowledged
                        </span>
                      ) : (
                        <span className="text-warning-700 font-semibold inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {g.ackRemainingHours > 0
                            ? `Ack within ${Math.ceil(g.ackRemainingHours)}h`
                            : '48h Ack Target Exceeded'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmHighSeverityOpen}
        title={
          severity === 'CRITICAL'
            ? 'Submit Critical Grievance (Non-Emergency Desk)?'
            : 'Submit High-Urgency Grievance?'
        }
        message="Non-Emergency Medical Notice: Grievances submitted here are reviewed within 48 hours and are NOT monitored for live medical emergencies. If you or the patient are experiencing severe pain, bleeding, breathing trouble, or a life-threatening emergency, contact local emergency medical services (112) or visit the nearest hospital Emergency Room (ER) immediately."
        details={[
          {
            label: 'Severity',
            value:
              severity === 'CRITICAL'
                ? 'Critical — Clinical Alert (Non-ER Queue)'
                : 'High — Urgent Coordination Issue',
          },
          {
            label: 'Category / Subject',
            value: `${humanizeLabel(category)} · ${subject.trim()}`,
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel="Confirm & Submit Grievance"
        variant="warning"
        loading={submitting}
        onConfirm={() => void executeSubmit()}
        onCancel={() => setConfirmHighSeverityOpen(false)}
      />
    </div>
  );
}
