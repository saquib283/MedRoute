'use client';

/**
 * Afzal Healthcare (MediRoute India) — Global & Indian Statutory Compliance Hub
 * Unified compliance command center covering NABH MVTF, e-FRRO Form 'C', THOTA Transplants,
 * DPDP/HIPAA Cryptographic Audit Chains, and FEMA Remittances.
 */

import { useState, useEffect, useCallback, useId, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { TabPanel } from '@/components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PageLoader } from '@/components/ui/PageLoader';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';
import {
  Lock,
  FileCheck2,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Heart,
  Scale,
  Receipt,
  Clock,
  AlertCircle,
  Search,
} from 'lucide-react';

interface ConsentRecord {
  id: string;
  verificationCode: string;
  consentType: string;
  signerFullName: string;
  signerEmail: string;
  signerRole: string;
  documentHash: string;
  statement: string;
  ipAddress: string | null;
  geoCountry: string | null;
  signedAt: string;
}

interface FormCRecord {
  id: string;
  caseId: string;
  hotelName: string;
  guestFullName: string;
  nationality: string;
  passportNumber: string;
  visaNumber: string;
  arrivalDate: string;
  deadline: string;
  status: string;
  submittedAt?: string | null;
  remainingHours: number;
  isOverdue: boolean;
  urgency: string;
  formCApplicationNumber?: string;
}

interface TransplantRecord {
  id: string;
  caseId: string;
  organType: string;
  donorFullName: string;
  donorNationality: string;
  donorRelation: string;
  approvalStatus: string;
  form21EmbassyNocUrl?: string;
  form11JointApplicationUrl?: string;
  dnaTissueTypingReportUrl?: string;
  notarizedAffidavitUrl?: string;
  committeeNocNumber?: string;
  case?: { patient?: { nationality: string; user?: { fullName: string } } };
}

interface GrievanceItem {
  id: string;
  ticketNumber: string;
  category: string;
  severity: string;
  subject: string;
  description: string;
  status: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  slaStatus: string;
  ackRemainingHours: number;
  resRemainingHours: number;
  patient?: { user?: { fullName: string; email: string } };
  createdAt: string;
}

interface FemaItem {
  id: string;
  swiftReference: string;
  fircNumber: string | null;
  remittingBank: string;
  remittingCountry: string;
  foreignCurrency: string;
  foreignAmount: number;
  inrRealizedAmount: number;
  isLutExportCovered?: boolean;
  realizedAt: string;
  invoice?: { invoiceNumber: string };
}

interface VerificationReport {
  isValid: boolean;
  totalChecked: number;
  unbrokenCount: number;
  tamperedCount: number;
  tamperedLogs: { id: string; action: string; expectedHash: string; actualHash: string; createdAt: string }[];
  verifiedAt: string;
}

export default function ComprehensiveComplianceHub() {
  const t = useTranslations('admin.compliance');
  const tCommon = useTranslations('common');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [activeTab, setActiveTab] = useState('audit');
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputId = useId();
  const resolveNotesId = useId();
  const formCAppNoId = useId();

  // Audit State
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [verificationReport, setVerificationReport] = useState<VerificationReport | null>(null);

  // Consents State
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [consentsTotalCount, setConsentsTotalCount] = useState<number>(0);
  const [loadingConsents, setLoadingConsents] = useState(false);

  // Form C State
  const [formCRecords, setFormCRecords] = useState<FormCRecord[]>([]);
  const [loadingFormC, setLoadingFormC] = useState(false);

  // THOTA State
  const [transplants, setTransplants] = useState<TransplantRecord[]>([]);
  const [loadingTransplants, setLoadingTransplants] = useState(false);

  // Grievances State
  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [loadingGrievances, setLoadingGrievances] = useState(false);

  // FEMA State
  const [femaList, setFemaList] = useState<FemaItem[]>([]);
  const [loadingFema, setLoadingFema] = useState(false);

  // Fetch Consents
  const fetchConsents = useCallback(async () => {
    try {
      setLoadingConsents(true);
      const res = await fetch('/api/v1/admin/compliance/consents');
      const d = await res.json();
      if (d.success) {
        setConsents(d.data.consents || []);
        setConsentsTotalCount(
          typeof d.data.totalCount === 'number'
            ? d.data.totalCount
            : (d.data.consents || []).length
        );
      }
    } catch {
      toast.error(t('loadConsentsFailed'));
    } finally {
      setLoadingConsents(false);
    }
  }, [t]);

  // Fetch Form C Records
  const fetchFormC = useCallback(async () => {
    try {
      setLoadingFormC(true);
      const res = await fetch('/api/v1/compliance/form-c');
      const d = await res.json();
      if (d.success) setFormCRecords(d.data.formCRecords);
    } catch {
      toast.error(t('loadFormCFailed'));
    } finally {
      setLoadingFormC(false);
    }
  }, [t]);

  // Fetch THOTA Transplants
  const fetchTransplants = useCallback(async () => {
    try {
      setLoadingTransplants(true);
      const res = await fetch('/api/v1/compliance/thota');
      const d = await res.json();
      if (d.success) setTransplants(d.data.transplantRecords);
    } catch {
      toast.error(t('loadThotaFailed'));
    } finally {
      setLoadingTransplants(false);
    }
  }, [t]);

  // Fetch Grievances
  const fetchGrievances = useCallback(async () => {
    try {
      setLoadingGrievances(true);
      const res = await fetch('/api/v1/compliance/grievances');
      const d = await res.json();
      if (d.success) setGrievances(d.data.grievances);
    } catch {
      toast.error(t('loadGrievancesFailed'));
    } finally {
      setLoadingGrievances(false);
    }
  }, [t]);

  // Fetch FEMA
  const fetchFema = useCallback(async () => {
    try {
      setLoadingFema(true);
      const res = await fetch('/api/v1/compliance/fema');
      const d = await res.json();
      if (d.success) setFemaList(d.data.remittances);
    } catch {
      toast.error(t('loadFemaFailed'));
    } finally {
      setLoadingFema(false);
    }
  }, [t]);

  const [resolveGrievanceModal, setResolveGrievanceModal] = useState<{ open: boolean; id: string; notes: string }>({
    open: false,
    id: '',
    notes: '',
  });
  const [confirmResolveOpen, setConfirmResolveOpen] = useState(false);
  const [resolvingGrievance, setResolvingGrievance] = useState(false);
  const [formCModal, setFormCModal] = useState<{ open: boolean; id: string; appNo: string }>({
    open: false,
    id: '',
    appNo: '',
  });
  const [confirmFormCOpen, setConfirmFormCOpen] = useState(false);
  const [submittingFormC, setSubmittingFormC] = useState(false);
  const [pendingAckGrievance, setPendingAckGrievance] =
    useState<GrievanceItem | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [escalatingId, setEscalatingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      void Promise.all([
        fetchConsents(),
        fetchFormC(),
        fetchTransplants(),
        fetchGrievances(),
        fetchFema(),
      ]);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchConsents, fetchFormC, fetchTransplants, fetchGrievances, fetchFema]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (activeTab === 'consents') {
        void fetchConsents();
      } else if (activeTab === 'form-c') {
        void fetchFormC();
      } else if (activeTab === 'thota') {
        void fetchTransplants();
      } else if (activeTab === 'grievances') {
        void fetchGrievances();
      } else if (activeTab === 'fema') {
        void fetchFema();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [activeTab, fetchConsents, fetchFormC, fetchTransplants, fetchGrievances, fetchFema]);

  const handleVerifyChain = async () => {
    try {
      setVerifyingChain(true);
      const res = await fetch('/api/v1/admin/compliance/audit-verify', { method: 'POST' });
      const json = await res.json();
      if (json.success && json.data?.verification) {
        setVerificationReport(json.data.verification);
        if (json.data.verification.isValid) {
          toast.success(t('chainVerifiedToast', { count: json.data.verification.totalChecked }));
        } else {
          toast.error(t('chainTamperedToast', { count: json.data.verification.tamperedCount }));
        }
      }
    } catch {
      toast.error(t('verifyChainError'));
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleAcknowledgeGrievance = async (id: string) => {
    setAcknowledgingId(id);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, actionType: 'ACKNOWLEDGE' }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(t('ackSuccessToast'));
        fetchGrievances();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('ackFailed')));
      }
    } catch {
      toast.error(t('ackFailed'));
    } finally {
      setAcknowledgingId(null);
      setPendingAckGrievance(null);
    }
  };

  const handleEscalateGrievance = async (id: string) => {
    setEscalatingId(id);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'ESCALATED_TO_NABH' }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(localizeEnumLabel('ESCALATED_TO_NABH', tEnums, 'label'));
        fetchGrievances();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('resolveFailed')));
      }
    } catch {
      toast.error(t('resolveFailed'));
    } finally {
      setEscalatingId(null);
    }
  };

  const handleResolveGrievance = (id: string) => {
    setConfirmResolveOpen(false);
    setResolveGrievanceModal({ open: true, id, notes: '' });
  };

  const submitResolveGrievance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveGrievanceModal.notes.trim()) return;
    setConfirmResolveOpen(true);
  };

  const executeResolveGrievance = async () => {
    if (!resolveGrievanceModal.notes.trim()) return;
    setResolvingGrievance(true);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: resolveGrievanceModal.id,
          status: 'RESOLVED',
          resolutionNotes: resolveGrievanceModal.notes.trim(),
        }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(t('resolveSuccessToast'));
        setResolveGrievanceModal({ open: false, id: '', notes: '' });
        fetchGrievances();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('resolveFailed')));
      }
    } catch {
      toast.error(t('resolveFailed'));
    } finally {
      setResolvingGrievance(false);
      setConfirmResolveOpen(false);
    }
  };

  const handleMarkFormCSubmitted = (id: string) => {
    setConfirmFormCOpen(false);
    setFormCModal({ open: true, id, appNo: '' });
  };

  const submitFormC = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCModal.appNo.trim()) return;
    setConfirmFormCOpen(true);
  };

  const executeFormC = async () => {
    if (!formCModal.appNo.trim()) return;
    setSubmittingFormC(true);
    try {
      const res = await fetch('/api/v1/compliance/form-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: formCModal.id,
          status: 'SUBMITTED_TO_BOI',
          formCApplicationNumber: formCModal.appNo.trim(),
        }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(t('formCSuccessToast'));
        setFormCModal({ open: false, id: '', appNo: '' });
        fetchFormC();
      } else {
        toast.error(translateApiError(d.error, tErrors, t('formCFailed')));
      }
    } catch {
      toast.error(t('formCFailed'));
    } finally {
      setSubmittingFormC(false);
      setConfirmFormCOpen(false);
    }
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredConsents = useMemo(() => {
    if (!normalizedSearch) return consents;
    return consents.filter(
      (c) =>
        c.verificationCode.toLowerCase().includes(normalizedSearch) ||
        c.signerFullName.toLowerCase().includes(normalizedSearch) ||
        c.consentType.toLowerCase().includes(normalizedSearch) ||
        localizeEnumLabel(c.consentType, tEnums, 'label').toLowerCase().includes(normalizedSearch) ||
        (c.signerEmail || '').toLowerCase().includes(normalizedSearch)
    );
  }, [consents, normalizedSearch, tEnums]);

  const filteredFormCRecords = useMemo(() => {
    if (!normalizedSearch) return formCRecords;
    return formCRecords.filter(
      (r) =>
        r.guestFullName.toLowerCase().includes(normalizedSearch) ||
        r.nationality.toLowerCase().includes(normalizedSearch) ||
        r.passportNumber.toLowerCase().includes(normalizedSearch) ||
        r.visaNumber.toLowerCase().includes(normalizedSearch) ||
        r.hotelName.toLowerCase().includes(normalizedSearch) ||
        (r.formCApplicationNumber || '').toLowerCase().includes(normalizedSearch)
    );
  }, [formCRecords, normalizedSearch]);

  const filteredTransplants = useMemo(() => {
    if (!normalizedSearch) return transplants;
    return transplants.filter(
      (tx) =>
        tx.organType.toLowerCase().includes(normalizedSearch) ||
        (tx.case?.patient?.user?.fullName || '').toLowerCase().includes(normalizedSearch) ||
        tx.donorFullName.toLowerCase().includes(normalizedSearch) ||
        tx.donorRelation.toLowerCase().includes(normalizedSearch) ||
        (tx.committeeNocNumber || '').toLowerCase().includes(normalizedSearch)
    );
  }, [transplants, normalizedSearch]);

  const filteredGrievances = useMemo(() => {
    if (!normalizedSearch) return grievances;
    return grievances.filter(
      (g) =>
        g.ticketNumber.toLowerCase().includes(normalizedSearch) ||
        g.subject.toLowerCase().includes(normalizedSearch) ||
        g.category.toLowerCase().includes(normalizedSearch) ||
        g.description.toLowerCase().includes(normalizedSearch) ||
        (g.patient?.user?.fullName || '').toLowerCase().includes(normalizedSearch)
    );
  }, [grievances, normalizedSearch]);

  const filteredFemaList = useMemo(() => {
    if (!normalizedSearch) return femaList;
    return femaList.filter(
      (f) =>
        f.swiftReference.toLowerCase().includes(normalizedSearch) ||
        (f.fircNumber || '').toLowerCase().includes(normalizedSearch) ||
        f.remittingBank.toLowerCase().includes(normalizedSearch) ||
        f.remittingCountry.toLowerCase().includes(normalizedSearch) ||
        f.foreignCurrency.toLowerCase().includes(normalizedSearch)
    );
  }, [femaList, normalizedSearch]);

  const complianceTabs = useMemo(() => {
    const overdueFormC = formCRecords.filter(
      (r) =>
        r.status === 'OVERDUE' ||
        (r.isOverdue && r.status === 'PENDING_SUBMISSION')
    ).length;
    const pendingFormC = formCRecords.filter(
      (r) => r.status === 'PENDING_SUBMISSION' || r.status === 'OVERDUE'
    ).length;
    const unresolvedGrievances = grievances.filter((g) => g.status !== 'RESOLVED').length;

    return [
      {
        id: 'audit',
        label: t('tabAudit'),
        icon: <Lock className="w-4 h-4" aria-hidden="true" />,
        countText: verificationReport
          ? verificationReport.tamperedCount > 0
            ? t('tabAuditTampered', { count: verificationReport.tamperedCount })
            : t('tabAuditVerified', { count: verificationReport.totalChecked })
          : 'SHA-256',
        tone: verificationReport
          ? verificationReport.isValid
            ? ('success' as const)
            : ('danger' as const)
          : ('neutral' as const),
      },
      {
        id: 'consents',
        label: t('tabConsents'),
        icon: <FileCheck2 className="w-4 h-4" aria-hidden="true" />,
        countText: String(consentsTotalCount || consents.length),
        tone: 'neutral' as const,
      },
      {
        id: 'form-c',
        label: t('tabFormC'),
        icon: <Building2 className="w-4 h-4" aria-hidden="true" />,
        countText: pendingFormC > 0 ? t('tabFormCDue', { count: pendingFormC }) : String(formCRecords.length),
        tone:
          overdueFormC > 0
            ? ('danger' as const)
            : pendingFormC > 0
              ? ('warning' as const)
              : ('neutral' as const),
      },
      {
        id: 'thota',
        label: t('tabThota'),
        icon: <Heart className="w-4 h-4" aria-hidden="true" />,
        countText: String(transplants.length),
        tone: 'neutral' as const,
      },
      {
        id: 'grievances',
        label: t('tabGrievances'),
        icon: <Scale className="w-4 h-4" aria-hidden="true" />,
        countText:
          unresolvedGrievances > 0 ? t('tabGrievancesOpen', { count: unresolvedGrievances }) : String(grievances.length),
        tone: unresolvedGrievances > 0 ? ('warning' as const) : ('neutral' as const),
      },
      {
        id: 'fema',
        label: t('tabFema'),
        icon: <Receipt className="w-4 h-4" aria-hidden="true" />,
        countText: String(femaList.length),
        tone: 'neutral' as const,
      },
    ];
  }, [
    verificationReport,
    consents.length,
    consentsTotalCount,
    formCRecords,
    transplants.length,
    grievances,
    femaList.length,
    t,
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbCompliance') },
        ]}
        actions={
          <Link
            href="/admin/audit-logs"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('viewAuditLogsBtn')}
          </Link>
        }
      />

      {/* Compliance Navigation Tabs with Inline Count Badges */}
      <div className="border-b border-surface-200">
        <nav
          className="flex gap-1 -mb-px overflow-x-auto edge-fade-scroller no-scrollbar"
          role="tablist"
          aria-label={t('tabsAria')}
        >
          {complianceTabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            const badgeToneClass =
              tab.tone === 'danger'
                ? 'bg-danger-100 text-danger-800 border-danger-200'
                : tab.tone === 'warning'
                  ? 'bg-warning-100 text-warning-900 border-warning-200'
                  : tab.tone === 'success'
                    ? 'bg-success-100 text-success-800 border-success-200'
                    : isSelected
                      ? 'bg-primary-50 text-primary-800 border-primary-200'
                      : 'bg-surface-100 text-surface-600 border-surface-200';
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`clinical-tab inline-flex items-center gap-2 px-3.5 py-2.5 min-h-11 text-sm font-medium rounded-t-md border transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'text-surface-900'
                    : 'border-transparent text-surface-600 hover:text-surface-900 hover:bg-surface-50'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-xs font-medium tabular-nums ${badgeToneClass}`}
                >
                  {tab.countText}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab !== 'audit' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-surface-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={searchInputId}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={t('searchAria')}
              placeholder={t('searchPlaceholder')}
              className="w-full min-h-11 ps-10 pe-3.5 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          {normalizedSearch && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSearchQuery('')}
              className="min-h-11"
            >
              {t('clearSearchBtn')}
            </Button>
          )}
        </div>
      )}

      {/* Tab 1: Cryptographic Audit Chain */}
      {activeTab === 'audit' && (
        <TabPanel>
          <div className="space-y-6">
            <Card padding="lg" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-100">
                <div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('auditCardTitle')}</h3>
                  <p className="text-sm text-surface-600 mt-0.5">
                    {t('auditCardDesc')}
                  </p>
                </div>
                <Button onClick={handleVerifyChain} isLoading={verifyingChain} disabled={verifyingChain} className="min-h-11">
                  <RefreshCw className="w-4 h-4 me-2" aria-hidden="true" /> {t('validateChainBtn')}
                </Button>
              </div>

              {verificationReport ? (
                <div className={`p-5 rounded-md border-2 ${verificationReport.isValid ? 'bg-success-50/60 border-success-400' : 'bg-danger-50 border-danger-400'} space-y-3`}>
                  <div className="flex items-center gap-3">
                    {verificationReport.isValid ? (
                      <CheckCircle2 className="w-6 h-6 text-success-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-6 h-6 text-danger-600 shrink-0" />
                    )}
                    <div>
                      <h4 className="text-sm font-semibold text-surface-900">
                        {verificationReport.isValid ? t('integrityConfirmed') : t('tamperingDetected')}
                      </h4>
                      <p className="text-sm text-surface-700">
                        {t('validatedBlocksSummary', { count: verificationReport.totalChecked })}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 rounded-md border border-surface-200 overflow-hidden text-xs font-semibold">
                    <div className="bg-white p-3">
                      <span className="text-xs font-medium text-surface-600 block">{t('statTotalEvaluated')}</span>
                      <span className="text-base font-semibold text-surface-900 tabular-nums">{verificationReport.totalChecked}</span>
                    </div>
                    <div className="bg-white p-3">
                      <span className="text-xs font-medium text-surface-600 block">{t('statUnbrokenBlocks')}</span>
                      <span className="text-base font-semibold text-success-700 tabular-nums">{verificationReport.unbrokenCount}</span>
                    </div>
                    <div className="bg-white p-3">
                      <span className="text-xs font-medium text-surface-600 block">{t('statTamperedBlocks')}</span>
                      <span className={`text-base font-semibold tabular-nums ${verificationReport.tamperedCount > 0 ? 'text-danger-700' : 'text-surface-600'}`}>
                        {verificationReport.tamperedCount}
                      </span>
                    </div>
                  </div>

                  {!verificationReport.isValid && verificationReport.tamperedLogs?.length > 0 && (
                    <div className="mt-3 rounded-md border border-danger-300 bg-white overflow-hidden">
                      <div className="px-4 py-2 bg-danger-100/70 border-b border-danger-200 text-xs font-semibold text-danger-900">
                        {t('tamperingDetected')} ({verificationReport.tamperedLogs.length})
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow hover={false}>
                            <TableHead className="px-3 py-2">{t('thLogId')}</TableHead>
                            <TableHead className="px-3 py-2">{t('detailAction')}</TableHead>
                            <TableHead className="px-3 py-2">{t('thTimestampIp')}</TableHead>
                            <TableHead className="px-3 py-2">{t('thShaDigest')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-surface-100">
                          {verificationReport.tamperedLogs.map((log) => (
                            <TableRow key={log.id} hover={false}>
                              <TableCell dataLabel={t('thLogId')} className="px-3 py-2 font-mono text-xs text-surface-800 whitespace-nowrap">
                                {log.id.slice(-10)}
                              </TableCell>
                              <TableCell dataLabel={t('detailAction')} className="px-3 py-2 text-xs font-medium text-danger-800 whitespace-nowrap">
                                {log.action}
                              </TableCell>
                              <TableCell dataLabel={t('thTimestampIp')} numeric className="px-3 py-2 text-xs text-surface-600 whitespace-nowrap">
                                {formatLocalizedDate(log.createdAt, locale, 'short')}
                              </TableCell>
                              <TableCell dataLabel={t('thShaDigest')} className="px-3 py-2 font-mono text-xs text-surface-600">
                                <div className="space-y-0.5 min-w-0">
                                  <span className="block truncate max-w-[260px]" title={log.expectedHash}>
                                    {t('hashExpectedPrefix', { hash: log.expectedHash.slice(0, 14) })}
                                  </span>
                                  <span className="block truncate max-w-[260px] text-danger-700" title={log.actualHash}>
                                    {t('hashActualPrefix', { hash: log.actualHash.slice(0, 14) })}
                                  </span>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center bg-surface-50 rounded-md border border-surface-200 text-surface-600 space-y-2">
                  <Lock className="w-8 h-8 mx-auto text-surface-500" />
                  <p className="text-sm font-medium">{t('auditIdleHint')}</p>
                </div>
              )}
            </Card>
          </div>
        </TabPanel>
      )}

      {/* Tab 2: Signed Consents */}
      {activeTab === 'consents' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('consentsTitle')}</h3>
                <p className="text-xs text-surface-600 mt-0.5">
                  {t('consentsDesc')}
                </p>
              </div>
              {consentsTotalCount > consents.length && (
                <span className="text-xs font-medium text-warning-900 bg-warning-50 border border-warning-200 px-2.5 py-1 rounded-md tabular-nums">
                  {consents.length} / {consentsTotalCount}
                </span>
              )}
            </div>

            {loadingConsents ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : filteredConsents.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {normalizedSearch ? t('consentsEmptySearch') : t('consentsEmpty')}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-5">{t('thVerificationCode')}</TableHead>
                    <TableHead className="px-5">{t('thType')}</TableHead>
                    <TableHead className="px-5">{t('thSigner')}</TableHead>
                    <TableHead className="px-5">{t('thTimestampIp')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thCertificate')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {filteredConsents.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell dataLabel={t('thVerificationCode')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <Link href={`/verify/${c.verificationCode}`} target="_blank" rel="noopener noreferrer" className="font-mono font-semibold text-primary-700 hover:underline inline-flex items-center gap-1 min-h-11">
                            {c.verificationCode}
                            <ExternalLink className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                            <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                          </Link>
                          <span className="block font-mono text-xs text-surface-500 truncate max-w-[200px]" title={c.documentHash}>
                            {t('thShaDigest')}: {c.documentHash.slice(0, 14)}…
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thType')} className="px-5 py-3.5 font-medium text-surface-800">{localizeEnumLabel(c.consentType, tEnums, 'label')}</TableCell>
                      <TableCell dataLabel={t('thSigner')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-medium text-surface-900 block">{c.signerFullName}</span>
                          {c.signerEmail && (
                            <span className="text-xs text-surface-500 block">{c.signerEmail}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thTimestampIp')} numeric className="px-5 py-3.5 text-surface-600">
                        <div className="space-y-0.5 min-w-0">
                          <span className="block">{formatLocalizedDate(c.signedAt, locale, 'short')}</span>
                          <span className="block text-xs font-mono text-surface-500">{c.ipAddress || '—'}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thCertificate')} align="end" className="px-5 py-3.5">
                        <Link
                          href={`/verify/${c.verificationCode}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-md border border-surface-300 bg-white text-[13px] font-medium text-surface-700 hover:bg-surface-50 transition-colors whitespace-nowrap"
                        >
                          {t('viewProofBtn')}
                          <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Tab 3: e-FRRO Form 'C' Desk */}
      {activeTab === 'form-c' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('formCTitle')}</h3>
                <p className="text-xs text-surface-600 mt-0.5">
                  {t('formCDescBefore')}<strong>{t('formCDescBold')}</strong>{t('formCDescAfter')}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-warning-50 text-warning-800 text-xs font-semibold border border-warning-200 shrink-0">
                <Clock className="w-3.5 h-3.5 text-warning-700" />
                <span>{t('formCSlaBadge')}</span>
              </div>
            </div>

            {loadingFormC ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : filteredFormCRecords.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {normalizedSearch ? t('formCEmptySearch') : t('formCEmpty')}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-5">{t('thGuestPatient')}</TableHead>
                    <TableHead className="px-5">{t('thPassportVisa')}</TableHead>
                    <TableHead className="px-5">{t('thDeadlineUrgency')}</TableHead>
                    <TableHead className="px-5">{t('thBoiStatus')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {filteredFormCRecords.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell dataLabel={t('thGuestPatient')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-medium text-surface-900 block">{r.guestFullName}</span>
                          <span className="block text-xs text-surface-500">{r.nationality} · {r.hotelName}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thPassportVisa')} numeric className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-mono text-surface-800 block">{r.passportNumber}</span>
                          <span className="block text-xs font-mono text-surface-500">{t('visaPrefix', { visa: r.visaNumber })}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thDeadlineUrgency')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          {r.status === 'SUBMITTED_TO_BOI' || r.status === 'ACKNOWLEDGED' ? (
                            r.submittedAt &&
                            new Date(r.submittedAt).getTime() > new Date(r.deadline).getTime() ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-xs px-2 py-0.5 rounded bg-danger-100 text-danger-800">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> {t('overdueLabel')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-success-700 font-semibold text-xs">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> {t('filedInTime')}
                              </span>
                            )
                          ) : (
                            <span className={`inline-flex items-center gap-1 font-semibold text-xs px-2 py-0.5 rounded ${
                              r.status === 'OVERDUE' || r.urgency === 'OVERDUE' ? 'bg-danger-100 text-danger-800' :
                              r.urgency === 'CRITICAL_URGENT' ? 'bg-warning-100 text-warning-900' :
                              'bg-primary-50 text-primary-800'
                            }`}>
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              {r.status === 'OVERDUE' || r.isOverdue ? t('overdueLabel') : t('hoursRemaining', { hours: r.remainingHours })}
                            </span>
                          )}
                          <span className="block text-xs text-surface-500 tabular-nums mt-0.5">
                            {t('thArrivalDate')}: {formatLocalizedDate(r.arrivalDate, locale, 'short')}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thBoiStatus')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <StatusBadge status={r.status} />
                          {r.formCApplicationNumber && (
                            <span className="block text-xs font-mono text-surface-500 mt-0.5">{t('refPrefix', { ref: r.formCApplicationNumber })}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                        <div className="inline-flex items-center justify-end gap-2">
                          {r.caseId && (
                            <Link
                              href={`/admin/cases/${r.caseId}`}
                              className="inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-md border border-surface-300 bg-white text-[13px] font-medium text-surface-700 hover:bg-surface-50 transition-colors whitespace-nowrap"
                            >
                              {t('openCaseBtn')}
                            </Link>
                          )}
                          {(r.status === 'PENDING_SUBMISSION' || r.status === 'OVERDUE') && (
                            <Button size="sm" onClick={() => handleMarkFormCSubmitted(r.id)}>
                              {t('recordBoiRefBtn')}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Tab 4: THOTA Organ Transplants */}
      {activeTab === 'thota' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('thotaTitle')}</h3>
              <p className="text-xs text-surface-600 mt-0.5">
                {t('thotaDescBefore')}<strong>{t('thotaDescBold')}</strong>{t('thotaDescAfter')}
              </p>
            </div>

            {loadingTransplants ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : filteredTransplants.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {normalizedSearch ? t('thotaEmptySearch') : t('thotaEmpty')}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-5">{t('thPatient')}</TableHead>
                    <TableHead className="px-5">{t('thDonorRelation')}</TableHead>
                    <TableHead className="px-5">{t('thEmbassyNoc')}</TableHead>
                    <TableHead className="px-5">{t('thStatutoryStatus')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {filteredTransplants.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell dataLabel={t('thPatient')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-medium text-surface-900 block">{tx.case?.patient?.user?.fullName || t('patientFallback')}</span>
                          <span className="text-xs font-semibold text-primary-700 block mt-0.5">{localizeEnumLabel(tx.organType, tEnums, 'label')}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thDonorRelation')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-medium text-surface-900 block">{tx.donorFullName}</span>
                          <span className="block text-xs text-surface-500">
                            {t('relationLine', { relation: localizeEnumLabel(tx.donorRelation, tEnums, 'label'), nationality: tx.donorNationality })}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thEmbassyNoc')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          {tx.form21EmbassyNocUrl ? (
                            <span className="inline-flex items-center gap-1.5 text-success-700 font-semibold text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {t('form21Uploaded')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-warning-700 font-semibold text-xs">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {t('form21Pending')}
                            </span>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {tx.form21EmbassyNocUrl && isSafeHttpUrl(tx.form21EmbassyNocUrl) && (
                              <a
                                href={tx.form21EmbassyNocUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                              >
                                Form 21 <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {tx.form11JointApplicationUrl && isSafeHttpUrl(tx.form11JointApplicationUrl) && (
                              <a
                                href={tx.form11JointApplicationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                              >
                                Form 11 <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {tx.dnaTissueTypingReportUrl && isSafeHttpUrl(tx.dnaTissueTypingReportUrl) && (
                              <a
                                href={tx.dnaTissueTypingReportUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                              >
                                DNA <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {tx.notarizedAffidavitUrl && isSafeHttpUrl(tx.notarizedAffidavitUrl) && (
                              <a
                                href={tx.notarizedAffidavitUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                              >
                                Affidavit <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                          <span className={`block text-xs mt-0.5 ${tx.committeeNocNumber ? 'font-mono text-surface-700' : 'text-surface-500'}`}>
                            {tx.committeeNocNumber || t('awaitingCommittee')}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thStatutoryStatus')} className="px-5 py-3.5">
                        <StatusBadge status={tx.approvalStatus} />
                      </TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                        {tx.caseId && (
                          <Link
                            href={`/admin/cases/${tx.caseId}`}
                            className="inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-md border border-surface-300 bg-white text-[13px] font-medium text-surface-700 hover:bg-surface-50 transition-colors whitespace-nowrap"
                          >
                            {t('openCaseBtn')}
                          </Link>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Tab 5: NABH Grievance Desk */}
      {activeTab === 'grievances' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('grievancesTitle')}</h3>
                <p className="text-xs text-surface-600 mt-0.5">
                  {t('grievancesSla')}
                </p>
              </div>
              <div className="inline-flex items-center gap-2 shrink-0">
                <span className="text-xs px-2.5 py-1 rounded-md bg-primary-50 text-primary-800 font-semibold border border-primary-200">
                  {t('nabhStandardBadge')}
                </span>
              </div>
            </div>

            {loadingGrievances ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : filteredGrievances.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {normalizedSearch ? t('grievancesEmptySearch') : t('grievancesEmpty')}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-5">{t('thTicketNo')}</TableHead>
                    <TableHead className="px-5">{t('thPatientSubject')}</TableHead>
                    <TableHead className="px-5">{t('thNabhTimeline')}</TableHead>
                    <TableHead className="px-5">{t('thStatus')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {filteredGrievances.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell dataLabel={t('thTicketNo')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-mono font-semibold text-primary-700 block">{g.ticketNumber}</span>
                          <span className="text-xs text-surface-600 block mt-0.5">
                            {localizeEnumLabel(g.category, tEnums, 'label')} ·{' '}
                            <span className={g.severity === 'CRITICAL' ? 'text-danger-700 font-semibold' : 'text-surface-500'}>
                              {localizeEnumLabel(g.severity, tEnums, 'label')}
                            </span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thPatientSubject')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          {g.patient?.user?.fullName && (
                            <span className="text-xs font-medium text-surface-500 block">{g.patient.user.fullName}</span>
                          )}
                          <span className="font-medium text-surface-900 block">{g.subject}</span>
                          <span className="block text-xs text-surface-500 truncate max-w-xs">{g.description}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thNabhTimeline')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          {g.status === 'RESOLVED' ? (
                            <span className="inline-flex items-center gap-1 text-success-700 font-semibold text-xs tabular-nums">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              {g.resolvedAt
                                ? formatLocalizedDate(g.resolvedAt, locale, 'short')
                                : localizeEnumLabel('RESOLVED', tEnums, 'status')}
                            </span>
                          ) : (
                            <>
                              {!g.acknowledgedAt ? (
                                <span className="text-warning-700 font-semibold text-xs block tabular-nums">
                                  {g.ackRemainingHours > 0 ? t('ackSlaHours', { hours: g.ackRemainingHours }) : t('ackSlaBreached')}
                                </span>
                              ) : (
                                <span className="text-success-700 font-semibold text-xs block">
                                  {t('acknowledgedLabel')}
                                </span>
                              )}
                              <span className="text-xs text-surface-600 tabular-nums">
                                {g.resRemainingHours > 0 ? t('resSlaHours', { hours: g.resRemainingHours }) : t('resSlaBreached')}
                              </span>
                            </>
                          )}
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5">
                        <StatusBadge status={g.status} />
                      </TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                        <div className="inline-flex items-center justify-end gap-2">
                          {!g.acknowledgedAt && g.status !== 'RESOLVED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={acknowledgingId === g.id}
                              onClick={() => setPendingAckGrievance(g)}
                            >
                              {t('acknowledgeBtn')}
                            </Button>
                          )}
                          {g.status !== 'RESOLVED' && g.status !== 'ESCALATED_TO_NABH' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={escalatingId === g.id}
                              onClick={() => void handleEscalateGrievance(g.id)}
                              className="text-danger-700 border-danger-200 hover:bg-danger-50"
                            >
                              {localizeEnumLabel('ESCALATED_TO_NABH', tEnums, 'label')}
                            </Button>
                          )}
                          {g.status !== 'RESOLVED' && (
                            <Button size="sm" onClick={() => handleResolveGrievance(g.id)}>
                              {t('resolveBtn')}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      {/* Tab 6: FEMA & Remittances */}
      {activeTab === 'fema' && (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('femaTitle')}</h3>
              <p className="text-xs text-surface-600 mt-0.5">
                {t('femaDesc')}
              </p>
            </div>

            {loadingFema ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : filteredFemaList.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {normalizedSearch ? t('femaEmptySearch') : t('femaEmpty')}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow hover={false}>
                    <TableHead className="px-5">{t('thSwiftUtr')}</TableHead>
                    <TableHead className="px-5">{t('thRemittingBankCountry')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thForeignAmount')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thInrRealized')}</TableHead>
                    <TableHead className="px-5">{t('thGstLut')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-surface-100">
                  {filteredFemaList.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell dataLabel={t('thSwiftUtr')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-mono font-semibold text-primary-700 block">{f.swiftReference}</span>
                          <span className={`text-xs block mt-0.5 ${f.fircNumber ? 'font-mono text-surface-600' : 'text-surface-500'}`}>
                            {t('thFircNo')}: {f.fircNumber || t('pendingIssuance')}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thRemittingBankCountry')} className="px-5 py-3.5">
                        <div className="space-y-0.5 min-w-0">
                          <span className="font-medium text-surface-900 block">{f.remittingBank}</span>
                          <span className="block text-xs text-surface-500">{f.remittingCountry}</span>
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thForeignAmount')} align="end" numeric className="px-5 py-3.5 font-semibold text-surface-900">
                        {f.foreignCurrency} {Number(f.foreignAmount).toLocaleString(LOCALE_META[normalizeLocale(locale)].intlTag)}
                      </TableCell>
                      <TableCell dataLabel={t('thInrRealized')} align="end" numeric className="px-5 py-3.5 font-semibold text-success-700">
                        <PriceTag amountInINR={Number(f.inrRealizedAmount)} size="sm" />
                      </TableCell>
                      <TableCell dataLabel={t('thGstLut')} className="px-5 py-3.5">
                        {f.isLutExportCovered === false ? (
                          <span className="inline-flex items-center gap-1 text-surface-700 font-semibold text-xs px-2 py-0.5 rounded bg-surface-100 border border-surface-200 whitespace-nowrap">
                            {t('nonLutBadge')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-success-700 font-semibold text-xs px-2 py-0.5 rounded bg-success-50 border border-success-200 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {t('zeroRatedLut')}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabPanel>
      )}

      <Modal
        open={resolveGrievanceModal.open}
        onClose={() => {
          setConfirmResolveOpen(false);
          setResolveGrievanceModal({ open: false, id: '', notes: '' });
        }}
        preventClose={resolvingGrievance || confirmResolveOpen}
        title={t('resolveModalTitle')}
        subtitle={t('resolveModalSubtitle')}
        maxWidth="md"
      >
        <form onSubmit={submitResolveGrievance} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={resolveNotesId} className="block text-xs font-semibold text-surface-600">
              {t('resolveSummaryLabel')}
            </label>
            <textarea
              id={resolveNotesId}
              rows={4}
              required
              value={resolveGrievanceModal.notes}
              onChange={(e) =>
                setResolveGrievanceModal((prev) => ({ ...prev, notes: e.target.value }))
              }
              placeholder={t('resolveSummaryPlaceholder')}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={resolvingGrievance}
              onClick={() => {
                setConfirmResolveOpen(false);
                setResolveGrievanceModal({ open: false, id: '', notes: '' });
              }}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={resolvingGrievance}>
              {t('markResolvedBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={formCModal.open}
        onClose={() => {
          setConfirmFormCOpen(false);
          setFormCModal({ open: false, id: '', appNo: '' });
        }}
        preventClose={submittingFormC || confirmFormCOpen}
        title={t('formCModalTitle')}
        subtitle={t('formCModalSubtitle')}
        maxWidth="md"
      >
        <form onSubmit={submitFormC} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={formCAppNoId} className="block text-xs font-semibold text-surface-600">
              {t('formCRefLabel')}
            </label>
            <input
              id={formCAppNoId}
              type="text"
              required
              value={formCModal.appNo}
              onChange={(e) => setFormCModal((prev) => ({ ...prev, appNo: e.target.value }))}
              placeholder={t('formCRefPlaceholder')}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm font-mono text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={submittingFormC}
              onClick={() => {
                setConfirmFormCOpen(false);
                setFormCModal({ open: false, id: '', appNo: '' });
              }}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={submittingFormC}>
              {t('confirmSubmissionBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmResolveOpen}
        title={t('resolveModalTitle')}
        message={t('grievancesSla')}
        details={(() => {
          const g = grievances.find((item) => item.id === resolveGrievanceModal.id);
          return [
            {
              label: t('detailRecordRef'),
              value: g?.ticketNumber || resolveGrievanceModal.id,
            },
            ...(g
              ? [
                  {
                    label: t('detailComplianceType'),
                    value: `${localizeEnumLabel(g.category, tEnums, 'label')} (${localizeEnumLabel(g.severity, tEnums, 'label')})`,
                  },
                ]
              : []),
            {
              label: t('resolveSummaryLabel').replace(/\s*\*$/, ''),
              value: resolveGrievanceModal.notes.trim(),
            },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={t('markResolvedBtn')}
        variant="warning"
        loading={resolvingGrievance}
        onConfirm={() => void executeResolveGrievance()}
        onCancel={() => setConfirmResolveOpen(false)}
      />

      <ConfirmDialog
        open={confirmFormCOpen}
        title={t('formCModalTitle')}
        message={t('formCModalSubtitle')}
        details={(() => {
          const rec = formCRecords.find((item) => item.id === formCModal.id);
          return [
            ...(rec
              ? [
                  {
                    label: t('thGuestPatient'),
                    value: `${rec.guestFullName} (${rec.nationality})`,
                  },
                  {
                    label: t('thPassportVisa'),
                    value: `${rec.passportNumber} · ${rec.visaNumber}`,
                  },
                ]
              : []),
            {
              label: t('formCRefLabel').replace(/\s*\*$/, ''),
              value: formCModal.appNo.trim(),
            },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={t('confirmSubmissionBtn')}
        variant="warning"
        loading={submittingFormC}
        onConfirm={() => void executeFormC()}
        onCancel={() => setConfirmFormCOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingAckGrievance)}
        title={t('ackConfirmTitle')}
        message={t('ackConfirmMsg')}
        details={
          pendingAckGrievance
            ? ([
                {
                  label: t('detailRecordRef'),
                  value: pendingAckGrievance.patient?.user?.fullName
                    ? `${pendingAckGrievance.ticketNumber} · ${pendingAckGrievance.patient.user.fullName}`
                    : pendingAckGrievance.ticketNumber,
                },
                {
                  label: t('detailComplianceType'),
                  value: t('ackComplianceValue', {
                    category: localizeEnumLabel(pendingAckGrievance.category, tEnums, 'label'),
                    severity: localizeEnumLabel(pendingAckGrievance.severity, tEnums, 'label'),
                  }),
                },
                {
                  label: t('detailAction'),
                  value: t('ackActionValue'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('confirmAckBtn')}
        variant="warning"
        loading={
          Boolean(pendingAckGrievance) &&
          acknowledgingId === pendingAckGrievance?.id
        }
        onConfirm={() => {
          if (!pendingAckGrievance) return;
          void handleAcknowledgeGrievance(pendingAckGrievance.id);
        }}
        onCancel={() => setPendingAckGrievance(null)}
      />
    </div>
  );
}
