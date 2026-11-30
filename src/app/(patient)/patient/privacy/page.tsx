'use client';

/**
 * MediRoute India — Patient Privacy, Consent & DSAR Data Portability Hub
 * Implements DPDP Act 2023, HIPAA § 164.524 Right of Access, and GDPR Article 15 DSAR Export.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { GlossaryTerm } from '@/components/ui/GlossaryTerm';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeLabel } from '@/lib/labels';
import {
  ShieldCheck,
  Lock,
  Download,
  ExternalLink,
  Eye,
  Database,
} from 'lucide-react';

interface ConsentRecord {
  id: string;
  verificationCode: string;
  consentType: string;
  statement: string;
  documentHash: string;
  signedAt: string;
  ipAddress: string | null;
}

export default function PatientPrivacyPage() {
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [confirmExportOpen, setConfirmExportOpen] = useState(false);

  const fetchConsents = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/legal/consents');
      const d = await res.json();
      if (d.success && d.data?.consents) {
        setConsents(d.data.consents);
      }
    } catch {
      toast.error('Failed to load your privacy consents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => fetchConsents());
  }, [fetchConsents]);

  const handleDownloadDsar = async () => {
    try {
      setDownloading(true);
      const res = await fetch('/api/v1/patient/privacy/export');
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        toast.apiError(errJson, 'Unable to generate your personal data export right now.');
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `afzal-healthcare-health-records-export-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Your health and privacy records packet has been downloaded.');
    } catch {
      toast.error('Network error while preparing your privacy data export. Please retry.');
    } finally {
      setDownloading(false);
      setConfirmExportOpen(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Privacy, Consents &amp; Data Exports"
        subtitle="Review signed agreements and download a full copy of your personal and medical records at any time."
        actions={
          <Button
            onClick={() => setConfirmExportOpen(true)}
            isLoading={downloading}
            disabled={downloading}
            size="sm"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export My Health Data</span>
          </Button>
        }
      />

      <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-primary-50 border-primary-200">
        <div className="space-y-1 max-w-prose">
          <div className="inline-flex items-center gap-1.5 text-primary-900 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Protected under Indian DPDP Act &amp; HIPAA{' '}
              <GlossaryTerm glossaryKey="DSAR" label="(Right of Access)" />
            </span>
          </div>
          <p className="text-xs text-primary-900 leading-relaxed">
            You have the full right to review, download, correct, or withdraw consent for your personal and medical records. Sensitive identity fields such as passport details are encrypted at rest (AES-256).
          </p>
        </div>
      </Card>

      {/* Privacy Safeguards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Lock className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">AES-256 Encryption</h3>
          <p className="text-surface-600 leading-relaxed">
            Passport records and sensitive fields are encrypted at rest with per-record initialization vectors.
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Eye className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">Access Audit Trail</h3>
          <p className="text-surface-600 leading-relaxed">
            Clinical views, consultations, and file downloads are recorded in an audit log per HIPAA § 164.312(b).
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 border border-primary-100 flex items-center justify-center">
            <Database className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-surface-900">Hospital-Scoped Sharing</h3>
          <p className="text-surface-600 leading-relaxed">
            Medical records are shared only with partner hospitals and coordinators assigned to your care.
          </p>
        </Card>
      </div>

      {/* Signed Consent History */}
      <Card className="space-y-4">
        <div className="pb-3 border-b border-surface-200">
          <h2 className="text-base font-semibold text-surface-900">Signed Consents &amp; Proofs</h2>
          <p className="text-xs text-surface-500">
            Electronic authorizations attested during your care journey
          </p>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : consents.length === 0 ? (
          <EmptyState
            title="No signed consents on file"
            description="Digital consent records will appear here once signed."
            className="py-8"
          />
        ) : (
          <div className="divide-y divide-surface-200">
            {consents.map((c) => (
              <div key={c.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1 max-w-prose">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold text-primary-700 tabular-nums">{c.verificationCode}</span>
                    <span className="font-semibold text-xs px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200">
                      {humanizeLabel(c.consentType)}
                    </span>
                  </div>
                  <p className="text-surface-700 font-serif">&ldquo;{c.statement}&rdquo;</p>
                  <p className="text-xs text-surface-500 font-mono tabular-nums">
                    Signed: {new Date(c.signedAt).toLocaleDateString()} · Verification Hash: {c.documentHash.slice(0, 16)}…
                  </p>
                </div>

                <Link
                  href={`/verify/${c.verificationCode}`}
                  target="_blank"
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Verify Proof
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* DPO Contact Card */}
      <Card className="bg-surface-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <h3 className="font-semibold text-surface-900 text-sm">Consent Revocation &amp; Privacy Requests</h3>
          <p className="text-surface-600">
            Contact our Data Protection Officer at <a href="mailto:privacy@afzalhealthcare.in" className="text-primary-700 underline font-semibold">privacy@afzalhealthcare.in</a> or message your assigned care coordinator.
          </p>
        </div>
        <Link
          href="/privacy"
          className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-md text-surface-700 hover:bg-surface-100 hover:text-surface-900 text-xs font-medium transition-colors shrink-0"
        >
          Privacy Policy
        </Link>
      </Card>

      <ConfirmDialog
        open={confirmExportOpen}
        title="Download Unencrypted PHI Data Export?"
        message="Important Privacy Notice: The downloaded DSAR file contains unencrypted personal health information (PHI), clinical history, and signed consent records. Store this file securely in an encrypted or private folder and avoid saving it on shared devices."
        details={[
          {
            label: 'Export Type',
            value: 'Personal Health & Consent DSAR Export (Unencrypted PHI)',
          },
          {
            label: 'Format',
            value: 'JSON (.json)',
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel="Download Unencrypted JSON"
        variant="warning"
        loading={downloading}
        onConfirm={() => void handleDownloadDsar()}
        onCancel={() => setConfirmExportOpen(false)}
      />
    </div>
  );
}
