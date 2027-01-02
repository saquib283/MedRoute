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
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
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
  Plus,
  ChevronLeft,
  ChevronRight,
  FileText,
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
  visaType?: string;
  arrivalDate: string;
  departureDate?: string | null;
  deadline: string;
  status: string;
  submittedAt?: string | null;
  submittedBy?: string | null;
  remainingHours: number;
  isOverdue: boolean;
  urgency: string;
  formCApplicationNumber?: string | null;
  acknowledgementDocUrl?: string | null;
  notes?: string | null;
}

interface TransplantRecord {
  id: string;
  caseId: string;
  organType: string;
  donorFullName: string;
  donorNationality: string;
  donorPassport: string;
  donorRelation: string;
  donorAge?: number | null;
  approvalStatus: string;
  form21EmbassyNocUrl?: string | null;
  form11JointApplicationUrl?: string | null;
  dnaTissueTypingReportUrl?: string | null;
  notarizedAffidavitUrl?: string | null;
  committeeMeetingDate?: string | null;
  committeeNocNumber?: string | null;
  committeeDecisionNotes?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  case?: { id?: string; status?: string; patient?: { nationality: string; user?: { fullName: string } } };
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
  invoiceId: string;
  swiftReference: string;
  fircNumber: string | null;
  remittingBank: string;
  remittingCountry: string;
  foreignCurrency: string;
  foreignAmount: number;
  inrRealizedAmount: number;
  exchangeRateApplied: number;
  isLutExportCovered?: boolean;
  fircCertificateUrl?: string | null;
  realizedAt: string;
  invoice?: {
    invoiceNumber: string;
    totalAmount?: number;
    status?: string;
    case?: {
      id: string;
      patient?: { nationality: string; user?: { fullName: string } };
    };
  };
}

interface FemaSummary {
  totalRemittances: number;
  totalRealizedInr: number;
  fircIssuedCount: number;
  fircPendingCount: number;
}

interface CaseOption {
  id: string;
  status: string;
  patient?: {
    nationality?: string;
    user?: { fullName?: string };
  };
}

interface InvoiceOption {
  id: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  totalAmount: number;
  case?: {
    id: string;
    patient?: {
      nationality?: string;
      user?: { fullName?: string };
    };
  };
}

interface VerificationReport {
  isValid: boolean;
  totalChecked: number;
  unbrokenCount: number;
  tamperedCount: number;
  tamperedLogs: { id: string; action: string; expectedHash: string; actualHash: string; createdAt: string }[];
  verifiedAt: string;
}

const CONSENT_TYPE_OPTIONS = [
  'TREATMENT_PLAN_ACCEPTANCE',
  'MEDICAL_TRAVEL_AGREEMENT',
  'PHI_DISCLOSURE_AUTHORIZATION',
  'FINANCIAL_TERMS_AGREEMENT',
  'VISA_LETTER_REQUEST',
  'DISCHARGE_ACKNOWLEDGEMENT',
] as const;

const VISA_TYPE_OPTIONS = ['MEDICAL', 'MEDICAL_ATTENDANT', 'E_MEDICAL', 'OTHER'] as const;

const THOTA_ORGAN_OPTIONS = [
  'KIDNEY',
  'LIVER',
  'HEART',
  'LUNG',
  'PANCREAS',
  'CORNEA',
  'BONE_MARROW',
] as const;

const THOTA_RELATION_OPTIONS = [
  'SPOUSE',
  'PARENT',
  'SIBLING',
  'CHILD',
  'GRANDPARENT',
  'GRANDCHILD',
  'OTHER_NEAR_RELATIVE',
] as const;

const THOTA_NEXT_STATUSES: Record<string, readonly string[]> = {
  DOCS_PENDING: ['EMBASSY_VERIFIED', 'REJECTED'],
  EMBASSY_VERIFIED: ['COMMITTEE_SCHEDULED', 'REJECTED'],
  COMMITTEE_SCHEDULED: ['APPROVED_NOC_ISSUED', 'REJECTED'],
  APPROVED_NOC_ISSUED: [],
  REJECTED: [],
};

const TERMINAL_THOTA_STATUSES = new Set<string>(['APPROVED_NOC_ISSUED', 'REJECTED']);

const FEMA_CURRENCY_OPTIONS = [
  'USD',
  'EUR',
  'GBP',
  'AED',
  'UZS',
  'RUB',
  'SAR',
  'KZT',
  'OMR',
  'QAR',
  'KWD',
  'BHD',
  'BDT',
  'TRY',
  'SGD',
  'CAD',
  'AUD',
  'INR',
] as const;

const FIELD_CLASS =
  'w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 disabled:bg-surface-100 disabled:text-surface-500';
const LABEL_CLASS = 'block text-xs font-semibold text-surface-600';

const IST_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function toIstIsoString(dateTimeLocal: string): string {
  const trimmed = dateTimeLocal.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+05:30`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+05:30`;
  }
  return trimmed;
}

function isoToIstDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = Object.fromEntries(
    IST_PARTS_FORMATTER.formatToParts(d).map((p) => [p.type, p.value])
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

function formatIstDateTime(iso: string | null | undefined, localeRaw: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const tag = LOCALE_META[normalizeLocale(localeRaw)].intlTag;
  return new Intl.DateTimeFormat(tag, {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function countThotaDocs(tx: TransplantRecord): number {
  return [
    tx.form21EmbassyNocUrl,
    tx.form11JointApplicationUrl,
    tx.dnaTissueTypingReportUrl,
    tx.notarizedAffidavitUrl,
  ].filter((url) => Boolean(url && url.trim())).length;
}

const EMPTY_FORM_C_CREATE = {
  caseId: '',
  hotelName: '',
  guestFullName: '',
  nationality: '',
  passportNumber: '',
  visaNumber: '',
  visaType: 'MEDICAL',
  arrivalDate: '',
  departureDate: '',
  formCApplicationNumber: '',
  acknowledgementDocUrl: '',
  notes: '',
};

const EMPTY_THOTA_FORM = {
  isEdit: false,
  caseId: '',
  organType: 'KIDNEY',
  donorFullName: '',
  donorAge: '',
  donorRelation: 'SIBLING',
  donorNationality: '',
  donorPassport: '',
  form21EmbassyNocUrl: '',
  form11JointApplicationUrl: '',
  dnaTissueTypingReportUrl: '',
  notarizedAffidavitUrl: '',
};

const EMPTY_FEMA_CREATE = {
  invoiceId: '',
  swiftReference: '',
  remittingBank: '',
  remittingCountry: '',
  foreignCurrency: 'USD',
  foreignAmount: '',
  inrRealizedAmount: '',
  exchangeRateApplied: '',
  realizedAt: '',
  fircNumber: '',
  fircCertificateUrl: '',
  isLutExportCovered: true,
};

export default function ComprehensiveComplianceHub() {
  const t = useTranslations('admin.compliance');
  const tCommon = useTranslations('common');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [activeTab, setActiveTab] = useState('audit');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchInputId = useId();
  const consentTypeFilterId = useId();
  const resolveNotesId = useId();
  const escalateNotesId = useId();
  const formCAppNoId = useId();
  const formCAckDocId = useId();
  const formCNotesId = useId();
  const idPrefix = useId();

  // Audit State
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [verificationReport, setVerificationReport] = useState<VerificationReport | null>(null);
  const [auditVerifyError, setAuditVerifyError] = useState<string | null>(null);

  // Consents State (server-side search, filter, pagination)
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [consentsTotalCount, setConsentsTotalCount] = useState<number>(0);
  const [consentsPage, setConsentsPage] = useState<number>(1);
  const [consentsTotalPages, setConsentsTotalPages] = useState<number>(1);
  const [consentsConsentType, setConsentsConsentType] = useState<string>('');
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
  const [femaSummary, setFemaSummary] = useState<FemaSummary>({
    totalRemittances: 0,
    totalRealizedInr: 0,
    fircIssuedCount: 0,
    fircPendingCount: 0,
  });
  const [loadingFema, setLoadingFema] = useState(false);

  // Shared lazy-loaded options for create/edit modals
  const [caseOptions, setCaseOptions] = useState<CaseOption[]>([]);
  const [loadingCaseOptions, setLoadingCaseOptions] = useState(false);
  const [invoiceOptions, setInvoiceOptions] = useState<InvoiceOption[]>([]);
  const [loadingInvoiceOptions, setLoadingInvoiceOptions] = useState(false);

  // Debounce search input for server-side Consents queries
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch Consents
  const fetchConsents = useCallback(
    async (opts?: { search?: string; consentType?: string; page?: number }) => {
      const q = opts?.search ?? debouncedSearch;
      const type = opts?.consentType ?? consentsConsentType;
      const page = opts?.page ?? consentsPage;
      try {
        setLoadingConsents(true);
        const params = new URLSearchParams();
        if (q) params.set('search', q);
        if (type) params.set('consentType', type);
        params.set('page', String(page));
        params.set('limit', '50');
        const res = await fetch(`/api/v1/admin/compliance/consents?${params.toString()}`);
        const d = await res.json().catch(() => null);
        if (res.ok && d?.success) {
          const rows = d.data?.consents || [];
          const total =
            typeof d.data?.pagination?.total === 'number'
              ? d.data.pagination.total
              : typeof d.data?.totalCount === 'number'
                ? d.data.totalCount
                : rows.length;
          const totalPages =
            typeof d.data?.pagination?.totalPages === 'number'
              ? Math.max(1, d.data.pagination.totalPages)
              : Math.max(1, Math.ceil(total / 50));
          setConsents(rows);
          setConsentsTotalCount(total);
          setConsentsTotalPages(totalPages);
        } else {
          toast.error(translateApiError(d?.error, tErrors, t('loadConsentsFailed')));
        }
      } catch {
        toast.error(t('loadConsentsFailed'));
      } finally {
        setLoadingConsents(false);
      }
    },
    [debouncedSearch, consentsConsentType, consentsPage, t, tErrors]
  );

  // Fetch Form C Records
  const fetchFormC = useCallback(async () => {
    try {
      setLoadingFormC(true);
      const res = await fetch('/api/v1/compliance/form-c');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        setFormCRecords(d.data?.formCRecords || []);
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('loadFormCFailed')));
      }
    } catch {
      toast.error(t('loadFormCFailed'));
    } finally {
      setLoadingFormC(false);
    }
  }, [t, tErrors]);

  // Fetch THOTA Transplants
  const fetchTransplants = useCallback(async () => {
    try {
      setLoadingTransplants(true);
      const res = await fetch('/api/v1/compliance/thota');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        setTransplants(d.data?.transplantRecords || []);
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('loadThotaFailed')));
      }
    } catch {
      toast.error(t('loadThotaFailed'));
    } finally {
      setLoadingTransplants(false);
    }
  }, [t, tErrors]);

  // Fetch Grievances
  const fetchGrievances = useCallback(async () => {
    try {
      setLoadingGrievances(true);
      const res = await fetch('/api/v1/compliance/grievances');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        setGrievances(d.data?.grievances || []);
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('loadGrievancesFailed')));
      }
    } catch {
      toast.error(t('loadGrievancesFailed'));
    } finally {
      setLoadingGrievances(false);
    }
  }, [t, tErrors]);

  // Fetch FEMA
  const fetchFema = useCallback(async () => {
    try {
      setLoadingFema(true);
      const res = await fetch('/api/v1/compliance/fema');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        const list: FemaItem[] = d.data?.remittances || [];
        setFemaList(list);
        if (d.data?.summary) {
          setFemaSummary({
            totalRemittances: Number(d.data.summary.totalRemittances ?? list.length),
            totalRealizedInr: Number(d.data.summary.totalRealizedInr ?? 0),
            fircIssuedCount: Number(d.data.summary.fircIssuedCount ?? 0),
            fircPendingCount: Number(d.data.summary.fircPendingCount ?? 0),
          });
        } else {
          const fircIssued = list.filter((item) => Boolean(item.fircNumber)).length;
          setFemaSummary({
            totalRemittances: list.length,
            totalRealizedInr: list.reduce((sum, item) => sum + Number(item.inrRealizedAmount || 0), 0),
            fircIssuedCount: fircIssued,
            fircPendingCount: list.length - fircIssued,
          });
        }
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('loadFemaFailed')));
      }
    } catch {
      toast.error(t('loadFemaFailed'));
    } finally {
      setLoadingFema(false);
    }
  }, [t, tErrors]);

  const loadCaseOptions = useCallback(async () => {
    if (caseOptions.length > 0) return;
    try {
      setLoadingCaseOptions(true);
      const res = await fetch('/api/v1/admin/cases?limit=100');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        setCaseOptions((d.data?.cases || []).filter((c: CaseOption) => c.status !== 'CLOSED'));
      }
    } catch {
      // Errors surface as empty list hint inside modal
    } finally {
      setLoadingCaseOptions(false);
    }
  }, [caseOptions.length]);

  const loadInvoiceOptions = useCallback(async () => {
    if (invoiceOptions.length > 0) return;
    try {
      setLoadingInvoiceOptions(true);
      const res = await fetch('/api/v1/finance/invoices');
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        const eligible = (d.data?.invoices || []).filter(
          (inv: InvoiceOption) => inv.status !== 'DRAFT' && inv.status !== 'CANCELLED'
        );
        setInvoiceOptions(eligible);
      }
    } catch {
      // Errors surface as empty list hint inside modal
    } finally {
      setLoadingInvoiceOptions(false);
    }
  }, [invoiceOptions.length]);

  // Modal & Action States — Grievances
  const [resolveGrievanceModal, setResolveGrievanceModal] = useState<{ open: boolean; id: string; notes: string }>({
    open: false,
    id: '',
    notes: '',
  });
  const [confirmResolveOpen, setConfirmResolveOpen] = useState(false);
  const [resolvingGrievance, setResolvingGrievance] = useState(false);
  const [pendingAckGrievance, setPendingAckGrievance] = useState<GrievanceItem | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [escalateModal, setEscalateModal] = useState<{ open: boolean; grievance: GrievanceItem | null; notes: string }>({
    open: false,
    grievance: null,
    notes: '',
  });
  const [confirmEscalateOpen, setConfirmEscalateOpen] = useState(false);
  const [escalatingId, setEscalatingId] = useState<string | null>(null);

  // Modal & Action States — Form 'C'
  const [formCModal, setFormCModal] = useState<{
    open: boolean;
    id: string;
    targetStatus: 'SUBMITTED_TO_BOI' | 'ACKNOWLEDGED';
    appNo: string;
    acknowledgementDocUrl: string;
    notes: string;
  }>({
    open: false,
    id: '',
    targetStatus: 'SUBMITTED_TO_BOI',
    appNo: '',
    acknowledgementDocUrl: '',
    notes: '',
  });
  const [confirmFormCOpen, setConfirmFormCOpen] = useState(false);
  const [submittingFormC, setSubmittingFormC] = useState(false);

  const [formCCreateOpen, setFormCCreateOpen] = useState(false);
  const [formCCreateData, setFormCCreateData] = useState(EMPTY_FORM_C_CREATE);
  const [formCCreateError, setFormCCreateError] = useState<string | null>(null);
  const [confirmFormCCreateOpen, setConfirmFormCCreateOpen] = useState(false);
  const [creatingFormC, setCreatingFormC] = useState(false);

  // Modal & Action States — THOTA
  const [thotaModalOpen, setThotaModalOpen] = useState(false);
  const [thotaForm, setThotaForm] = useState(EMPTY_THOTA_FORM);
  const [thotaFormError, setThotaFormError] = useState<string | null>(null);
  const [savingThota, setSavingThota] = useState(false);

  const [thotaStatusModal, setThotaStatusModal] = useState<{
    open: boolean;
    record: TransplantRecord | null;
    nextStatus: string;
    committeeMeetingDate: string;
    committeeNocNumber: string;
    committeeDecisionNotes: string;
  }>({
    open: false,
    record: null,
    nextStatus: '',
    committeeMeetingDate: '',
    committeeNocNumber: '',
    committeeDecisionNotes: '',
  });
  const [thotaStatusError, setThotaStatusError] = useState<string | null>(null);
  const [confirmThotaStatusOpen, setConfirmThotaStatusOpen] = useState(false);
  const [updatingThotaStatus, setUpdatingThotaStatus] = useState(false);

  // Modal & Action States — FEMA
  const [femaCreateOpen, setFemaCreateOpen] = useState(false);
  const [femaCreateForm, setFemaCreateForm] = useState(EMPTY_FEMA_CREATE);
  const [femaCreateError, setFemaCreateError] = useState<string | null>(null);
  const [confirmFemaCreateOpen, setConfirmFemaCreateOpen] = useState(false);
  const [creatingFema, setCreatingFema] = useState(false);

  const [femaEditModal, setFemaEditModal] = useState<{
    open: boolean;
    item: FemaItem | null;
    fircNumber: string;
    fircCertificateUrl: string;
    isLutExportCovered: boolean;
    realizedAt: string;
  }>({
    open: false,
    item: null,
    fircNumber: '',
    fircCertificateUrl: '',
    isLutExportCovered: true,
    realizedAt: '',
  });
  const [femaEditError, setFemaEditError] = useState<string | null>(null);
  const [confirmFemaEditOpen, setConfirmFemaEditOpen] = useState(false);
  const [updatingFema, setUpdatingFema] = useState(false);

  // Initial load for tab counts
  useEffect(() => {
    const timer = setTimeout(() => {
      void Promise.all([
        fetchConsents({ search: '', consentType: '', page: 1 }),
        fetchFormC(),
        fetchTransplants(),
        fetchGrievances(),
        fetchFema(),
      ]);
    }, 0);
    // Run only once on mount to populate initial tab badge counts
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch active tab on tab change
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

  // ─── Audit Chain Verification ──────────────────────────────────
  const handleVerifyChain = async () => {
    try {
      setAuditVerifyError(null);
      setVerifyingChain(true);
      const res = await fetch('/api/v1/admin/compliance/audit-verify', { method: 'POST' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.data?.verification) {
        setVerificationReport(json.data.verification);
        if (json.data.verification.isValid) {
          toast.success(t('chainVerifiedToast', { count: json.data.verification.totalChecked }));
        } else {
          toast.error(t('chainTamperedToast', { count: json.data.verification.tamperedCount }));
        }
        return;
      }

      let message = translateApiError(json?.error, tErrors, t('verifyChainError'));
      if (res.status === 429) {
        const retryAfterRaw = res.headers.get('Retry-After');
        const retrySeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
        if (Number.isFinite(retrySeconds) && retrySeconds > 0) {
          message = t('auditVerify.rateLimitedRetry', { seconds: retrySeconds });
        } else {
          message = translateApiError(json?.error, tErrors, t('auditVerify.rateLimited'));
        }
      } else if (res.status === 409) {
        message = translateApiError(json?.error, tErrors, t('auditVerify.inProgress'));
      }

      setAuditVerifyError(message);
      toast.error(message);
    } catch {
      const msg = t('verifyChainError');
      setAuditVerifyError(msg);
      toast.error(msg);
    } finally {
      setVerifyingChain(false);
    }
  };

  // ─── Grievances Actions ────────────────────────────────────────
  const handleAcknowledgeGrievance = async (id: string) => {
    setAcknowledgingId(id);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, actionType: 'ACKNOWLEDGE' }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('ackSuccessToast'));
        void fetchGrievances();
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('ackFailed')));
      }
    } catch {
      toast.error(t('ackFailed'));
    } finally {
      setAcknowledgingId(null);
      setPendingAckGrievance(null);
    }
  };

  const openEscalateGrievance = (grievance: GrievanceItem) => {
    setConfirmEscalateOpen(false);
    setEscalateModal({ open: true, grievance, notes: '' });
  };

  const submitEscalateGrievance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!escalateModal.grievance) return;
    setConfirmEscalateOpen(true);
  };

  const executeEscalateGrievance = async () => {
    const target = escalateModal.grievance;
    if (!target) return;
    setEscalatingId(target.id);
    try {
      const trimmedNotes = escalateModal.notes.trim();
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: target.id,
          status: 'ESCALATED_TO_NABH',
          ...(trimmedNotes ? { resolutionNotes: trimmedNotes } : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('grievances.escalateSuccessToast'));
        setEscalateModal({ open: false, grievance: null, notes: '' });
        void fetchGrievances();
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('grievances.escalateFailed')));
      }
    } catch {
      toast.error(t('grievances.escalateFailed'));
    } finally {
      setEscalatingId(null);
      setConfirmEscalateOpen(false);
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
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('resolveSuccessToast'));
        setResolveGrievanceModal({ open: false, id: '', notes: '' });
        void fetchGrievances();
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('resolveFailed')));
      }
    } catch {
      toast.error(t('resolveFailed'));
    } finally {
      setResolvingGrievance(false);
      setConfirmResolveOpen(false);
    }
  };

  // ─── Form 'C' Actions ──────────────────────────────────────────
  const openFormCUpdateModal = (
    record: FormCRecord,
    targetStatus: 'SUBMITTED_TO_BOI' | 'ACKNOWLEDGED'
  ) => {
    setConfirmFormCOpen(false);
    setFormCModal({
      open: true,
      id: record.id,
      targetStatus,
      appNo: record.formCApplicationNumber || '',
      acknowledgementDocUrl: record.acknowledgementDocUrl || '',
      notes: record.notes || '',
    });
  };

  const submitFormC = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCModal.appNo.trim()) return;
    const trimmedUrl = formCModal.acknowledgementDocUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      toast.error(t('formC.invalidUrl'));
      return;
    }
    setConfirmFormCOpen(true);
  };

  const executeFormC = async () => {
    if (!formCModal.appNo.trim()) return;
    setSubmittingFormC(true);
    try {
      const trimmedUrl = formCModal.acknowledgementDocUrl.trim();
      const trimmedNotes = formCModal.notes.trim();
      const res = await fetch('/api/v1/compliance/form-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: formCModal.id,
          status: formCModal.targetStatus,
          formCApplicationNumber: formCModal.appNo.trim(),
          ...(trimmedUrl ? { acknowledgementDocUrl: trimmedUrl } : {}),
          notes: trimmedNotes || null,
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackSuccess')
            : t('formCSuccessToast')
        );
        setFormCModal({
          open: false,
          id: '',
          targetStatus: 'SUBMITTED_TO_BOI',
          appNo: '',
          acknowledgementDocUrl: '',
          notes: '',
        });
        void fetchFormC();
      } else {
        toast.error(translateApiError(d?.error, tErrors, t('formCFailed')));
      }
    } catch {
      toast.error(t('formCFailed'));
    } finally {
      setSubmittingFormC(false);
      setConfirmFormCOpen(false);
    }
  };

  const openCreateFormCModal = () => {
    setFormCCreateError(null);
    setConfirmFormCCreateOpen(false);
    setFormCCreateData({
      ...EMPTY_FORM_C_CREATE,
      arrivalDate: isoToIstDateTimeLocal(new Date().toISOString()),
    });
    setFormCCreateOpen(true);
    void loadCaseOptions();
  };

  const submitCreateFormC = (e: React.FormEvent) => {
    e.preventDefault();
    setFormCCreateError(null);
    if (
      !formCCreateData.caseId ||
      !formCCreateData.hotelName.trim() ||
      !formCCreateData.guestFullName.trim() ||
      !formCCreateData.nationality.trim() ||
      !formCCreateData.passportNumber.trim() ||
      !formCCreateData.visaNumber.trim() ||
      !formCCreateData.arrivalDate.trim()
    ) {
      return;
    }
    const trimmedUrl = formCCreateData.acknowledgementDocUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setFormCCreateError(t('formC.invalidUrl'));
      return;
    }
    setConfirmFormCCreateOpen(true);
  };

  const executeCreateFormC = async () => {
    setCreatingFormC(true);
    try {
      const trimmedUrl = formCCreateData.acknowledgementDocUrl.trim();
      const trimmedAppNo = formCCreateData.formCApplicationNumber.trim();
      const trimmedNotes = formCCreateData.notes.trim();
      const res = await fetch('/api/v1/compliance/form-c', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: formCCreateData.caseId,
          hotelName: formCCreateData.hotelName.trim(),
          guestFullName: formCCreateData.guestFullName.trim(),
          nationality: formCCreateData.nationality.trim(),
          passportNumber: formCCreateData.passportNumber.trim(),
          visaNumber: formCCreateData.visaNumber.trim(),
          visaType: formCCreateData.visaType,
          arrivalDate: toIstIsoString(formCCreateData.arrivalDate),
          ...(formCCreateData.departureDate
            ? { departureDate: `${formCCreateData.departureDate}T00:00:00+05:30` }
            : {}),
          ...(trimmedAppNo ? { formCApplicationNumber: trimmedAppNo } : {}),
          ...(trimmedUrl ? { acknowledgementDocUrl: trimmedUrl } : {}),
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('formC.createSuccess'));
        setFormCCreateOpen(false);
        setFormCCreateData(EMPTY_FORM_C_CREATE);
        void fetchFormC();
      } else {
        const msg = translateApiError(d?.error, tErrors, t('formC.createFailed'));
        setFormCCreateError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('formC.createFailed');
      setFormCCreateError(msg);
      toast.error(msg);
    } finally {
      setCreatingFormC(false);
      setConfirmFormCCreateOpen(false);
    }
  };

  // ─── THOTA Actions ─────────────────────────────────────────────
  const openCreateThotaModal = () => {
    setThotaFormError(null);
    setThotaForm(EMPTY_THOTA_FORM);
    setThotaModalOpen(true);
    void loadCaseOptions();
  };

  const openEditThotaModal = (tx: TransplantRecord) => {
    setThotaFormError(null);
    setThotaForm({
      isEdit: true,
      caseId: tx.caseId,
      organType: tx.organType || 'KIDNEY',
      donorFullName: tx.donorFullName || '',
      donorAge: tx.donorAge ? String(tx.donorAge) : '',
      donorRelation: tx.donorRelation || 'SIBLING',
      donorNationality: tx.donorNationality || '',
      donorPassport: '',
      form21EmbassyNocUrl: tx.form21EmbassyNocUrl || '',
      form11JointApplicationUrl: tx.form11JointApplicationUrl || '',
      dnaTissueTypingReportUrl: tx.dnaTissueTypingReportUrl || '',
      notarizedAffidavitUrl: tx.notarizedAffidavitUrl || '',
    });
    setThotaModalOpen(true);
    void loadCaseOptions();
  };

  const submitThotaForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setThotaFormError(null);

    if (
      !thotaForm.caseId ||
      !thotaForm.organType.trim() ||
      !thotaForm.donorFullName.trim() ||
      !thotaForm.donorRelation.trim() ||
      !thotaForm.donorNationality.trim() ||
      thotaForm.donorPassport.trim().length < 3
    ) {
      return;
    }

    let parsedAge: number | null = null;
    if (thotaForm.donorAge.trim()) {
      if (!/^\d+$/.test(thotaForm.donorAge.trim())) {
        setThotaFormError(t('thota.invalidAge'));
        return;
      }
      parsedAge = Number.parseInt(thotaForm.donorAge.trim(), 10);
      if (parsedAge < 18 || parsedAge > 120) {
        setThotaFormError(t('thota.invalidAge'));
        return;
      }
    }

    const docUrls = [
      thotaForm.form21EmbassyNocUrl.trim(),
      thotaForm.form11JointApplicationUrl.trim(),
      thotaForm.dnaTissueTypingReportUrl.trim(),
      thotaForm.notarizedAffidavitUrl.trim(),
    ];
    if (docUrls.some((url) => url && !isSafeHttpUrl(url))) {
      setThotaFormError(t('thota.invalidUrl'));
      return;
    }

    setSavingThota(true);
    try {
      const res = await fetch('/api/v1/compliance/thota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: thotaForm.caseId,
          organType: thotaForm.organType.trim(),
          donorFullName: thotaForm.donorFullName.trim(),
          donorNationality: thotaForm.donorNationality.trim(),
          donorPassport: thotaForm.donorPassport.trim(),
          donorRelation: thotaForm.donorRelation.trim(),
          donorAge: parsedAge,
          form21EmbassyNocUrl: thotaForm.form21EmbassyNocUrl.trim() || null,
          form11JointApplicationUrl: thotaForm.form11JointApplicationUrl.trim() || null,
          dnaTissueTypingReportUrl: thotaForm.dnaTissueTypingReportUrl.trim() || null,
          notarizedAffidavitUrl: thotaForm.notarizedAffidavitUrl.trim() || null,
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('thota.saveSuccess'));
        setThotaModalOpen(false);
        setThotaForm(EMPTY_THOTA_FORM);
        void fetchTransplants();
      } else {
        const msg = translateApiError(d?.error, tErrors, t('thota.saveFailed'));
        setThotaFormError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('thota.saveFailed');
      setThotaFormError(msg);
      toast.error(msg);
    } finally {
      setSavingThota(false);
    }
  };

  const openThotaStatusModal = (tx: TransplantRecord) => {
    const allowed = THOTA_NEXT_STATUSES[tx.approvalStatus] || [];
    setThotaStatusError(null);
    setConfirmThotaStatusOpen(false);
    setThotaStatusModal({
      open: true,
      record: tx,
      nextStatus: allowed[0] || '',
      committeeMeetingDate: isoToIstDateTimeLocal(tx.committeeMeetingDate),
      committeeNocNumber: tx.committeeNocNumber || '',
      committeeDecisionNotes: tx.committeeDecisionNotes || '',
    });
  };

  const getMissingThotaDocs = (tx: TransplantRecord): string[] => {
    const missing: string[] = [];
    if (!tx.form21EmbassyNocUrl?.trim()) missing.push(t('thota.docForm21Short'));
    if (!tx.form11JointApplicationUrl?.trim()) missing.push(t('thota.docForm11Short'));
    if (!tx.dnaTissueTypingReportUrl?.trim()) missing.push(t('thota.docDnaShort'));
    if (!tx.notarizedAffidavitUrl?.trim()) missing.push(t('thota.docAffidavitShort'));
    return missing;
  };

  const submitThotaStatus = (e: React.FormEvent) => {
    e.preventDefault();
    setThotaStatusError(null);
    const rec = thotaStatusModal.record;
    if (!rec || !thotaStatusModal.nextStatus) return;

    if (thotaStatusModal.nextStatus === 'APPROVED_NOC_ISSUED') {
      const missingDocs = getMissingThotaDocs(rec);
      if (missingDocs.length > 0) {
        setThotaStatusError(t('thota.docsMissingWarning', { docs: missingDocs.join(', ') }));
        return;
      }
      if (!thotaStatusModal.committeeNocNumber.trim()) {
        setThotaStatusError(t('thota.nocRequiredHint'));
        return;
      }
    }

    setConfirmThotaStatusOpen(true);
  };

  const executeThotaStatus = async () => {
    const rec = thotaStatusModal.record;
    if (!rec || !thotaStatusModal.nextStatus) return;
    setUpdatingThotaStatus(true);
    try {
      const trimmedMeeting = thotaStatusModal.committeeMeetingDate.trim();
      const trimmedNoc = thotaStatusModal.committeeNocNumber.trim();
      const trimmedNotes = thotaStatusModal.committeeDecisionNotes.trim();
      const res = await fetch('/api/v1/compliance/thota', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rec.id,
          approvalStatus: thotaStatusModal.nextStatus,
          ...(trimmedMeeting ? { committeeMeetingDate: toIstIsoString(trimmedMeeting) } : {}),
          ...(trimmedNoc ? { committeeNocNumber: trimmedNoc } : {}),
          ...(trimmedNotes ? { committeeDecisionNotes: trimmedNotes } : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('thota.statusSuccess'));
        setThotaStatusModal({
          open: false,
          record: null,
          nextStatus: '',
          committeeMeetingDate: '',
          committeeNocNumber: '',
          committeeDecisionNotes: '',
        });
        void fetchTransplants();
      } else {
        const msg = translateApiError(d?.error, tErrors, t('thota.statusFailed'));
        setThotaStatusError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('thota.statusFailed');
      setThotaStatusError(msg);
      toast.error(msg);
    } finally {
      setUpdatingThotaStatus(false);
      setConfirmThotaStatusOpen(false);
    }
  };

  // ─── FEMA Actions ──────────────────────────────────────────────
  const openFemaCreateModal = () => {
    setFemaCreateError(null);
    setConfirmFemaCreateOpen(false);
    setFemaCreateForm({
      ...EMPTY_FEMA_CREATE,
      realizedAt: isoToIstDateTimeLocal(new Date().toISOString()),
    });
    setFemaCreateOpen(true);
    void loadInvoiceOptions();
  };

  const submitFemaCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFemaCreateError(null);
    const foreignNum = Number(femaCreateForm.foreignAmount);
    const inrNum = Number(femaCreateForm.inrRealizedAmount);
    if (!Number.isFinite(foreignNum) || foreignNum <= 0 || !Number.isFinite(inrNum) || inrNum <= 0) {
      setFemaCreateError(t('fema.invalidAmounts'));
      return;
    }
    if (femaCreateForm.exchangeRateApplied.trim()) {
      const rateNum = Number(femaCreateForm.exchangeRateApplied);
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        setFemaCreateError(t('fema.invalidRate'));
        return;
      }
    }
    const trimmedUrl = femaCreateForm.fircCertificateUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setFemaCreateError(t('fema.invalidUrl'));
      return;
    }
    setConfirmFemaCreateOpen(true);
  };

  const executeFemaCreate = async () => {
    setCreatingFema(true);
    try {
      const trimmedFircNo = femaCreateForm.fircNumber.trim();
      const trimmedFircUrl = femaCreateForm.fircCertificateUrl.trim();
      const trimmedRate = femaCreateForm.exchangeRateApplied.trim();
      const trimmedRealized = femaCreateForm.realizedAt.trim();
      const res = await fetch('/api/v1/compliance/fema', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: femaCreateForm.invoiceId,
          swiftReference: femaCreateForm.swiftReference.trim(),
          remittingBank: femaCreateForm.remittingBank.trim(),
          remittingCountry: femaCreateForm.remittingCountry.trim(),
          foreignCurrency: femaCreateForm.foreignCurrency.trim().toUpperCase(),
          foreignAmount: Number(femaCreateForm.foreignAmount),
          inrRealizedAmount: Number(femaCreateForm.inrRealizedAmount),
          ...(trimmedRate ? { exchangeRateApplied: Number(trimmedRate) } : {}),
          isLutExportCovered: femaCreateForm.isLutExportCovered,
          ...(trimmedFircNo ? { fircNumber: trimmedFircNo } : {}),
          ...(trimmedFircUrl ? { fircCertificateUrl: trimmedFircUrl } : {}),
          ...(trimmedRealized ? { realizedAt: toIstIsoString(trimmedRealized) } : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('fema.createSuccess'));
        setFemaCreateOpen(false);
        setFemaCreateForm(EMPTY_FEMA_CREATE);
        void fetchFema();
      } else {
        const msg = translateApiError(d?.error, tErrors, t('fema.createFailed'));
        setFemaCreateError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('fema.createFailed');
      setFemaCreateError(msg);
      toast.error(msg);
    } finally {
      setCreatingFema(false);
      setConfirmFemaCreateOpen(false);
    }
  };

  const openFemaEditModal = (item: FemaItem) => {
    setFemaEditError(null);
    setConfirmFemaEditOpen(false);
    setFemaEditModal({
      open: true,
      item,
      fircNumber: item.fircNumber || '',
      fircCertificateUrl: item.fircCertificateUrl || '',
      isLutExportCovered: item.isLutExportCovered !== false,
      realizedAt: isoToIstDateTimeLocal(item.realizedAt),
    });
  };

  const submitFemaEdit = (e: React.FormEvent) => {
    e.preventDefault();
    setFemaEditError(null);
    const trimmedUrl = femaEditModal.fircCertificateUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setFemaEditError(t('fema.invalidUrl'));
      return;
    }
    setConfirmFemaEditOpen(true);
  };

  const executeFemaEdit = async () => {
    const item = femaEditModal.item;
    if (!item) return;
    setUpdatingFema(true);
    try {
      const trimmedRealized = femaEditModal.realizedAt.trim();
      const res = await fetch('/api/v1/compliance/fema', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: item.id,
          fircNumber: femaEditModal.fircNumber.trim(),
          fircCertificateUrl: femaEditModal.fircCertificateUrl.trim(),
          isLutExportCovered: femaEditModal.isLutExportCovered,
          ...(trimmedRealized ? { realizedAt: toIstIsoString(trimmedRealized) } : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        toast.success(t('fema.updateSuccess'));
        setFemaEditModal({
          open: false,
          item: null,
          fircNumber: '',
          fircCertificateUrl: '',
          isLutExportCovered: true,
          realizedAt: '',
        });
        void fetchFema();
      } else {
        const msg = translateApiError(d?.error, tErrors, t('fema.updateFailed'));
        setFemaEditError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('fema.updateFailed');
      setFemaEditError(msg);
      toast.error(msg);
    } finally {
      setUpdatingFema(false);
      setConfirmFemaEditOpen(false);
    }
  };

  // Auto-calculated FX rate hint for FEMA create modal
  const femaComputedFxHint = useMemo(() => {
    const foreignNum = Number(femaCreateForm.foreignAmount);
    const inrNum = Number(femaCreateForm.inrRealizedAmount);
    if (!Number.isFinite(foreignNum) || foreignNum <= 0 || !Number.isFinite(inrNum) || inrNum <= 0) {
      return null;
    }
    return (inrNum / foreignNum).toFixed(4);
  }, [femaCreateForm.foreignAmount, femaCreateForm.inrRealizedAmount]);

  const normalizedSearch = searchQuery.trim().toLowerCase();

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
        f.foreignCurrency.toLowerCase().includes(normalizedSearch) ||
        (f.invoice?.invoiceNumber || '').toLowerCase().includes(normalizedSearch)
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

  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;

  const thotaOrganList = useMemo(() => {
    const base = [...THOTA_ORGAN_OPTIONS] as string[];
    if (thotaForm.organType && !base.includes(thotaForm.organType)) {
      base.push(thotaForm.organType);
    }
    return base;
  }, [thotaForm.organType]);

  const thotaRelationList = useMemo(() => {
    const base = [...THOTA_RELATION_OPTIONS] as string[];
    if (thotaForm.donorRelation && !base.includes(thotaForm.donorRelation)) {
      base.push(thotaForm.donorRelation);
    }
    return base;
  }, [thotaForm.donorRelation]);

  const femaCurrencyList = useMemo(() => {
    const base = [...FEMA_CURRENCY_OPTIONS] as string[];
    if (femaCreateForm.foreignCurrency && !base.includes(femaCreateForm.foreignCurrency)) {
      base.push(femaCreateForm.foreignCurrency);
    }
    return base;
  }, [femaCreateForm.foreignCurrency]);

  const labelThotaStatus = (status: string): string => {
    if (t.has(`thota.statusOptions.${status}`)) {
      return t(`thota.statusOptions.${status}`);
    }
    return localizeEnumLabel(status, tEnums, 'status');
  };

  const labelThotaOrgan = (organ: string): string => {
    if (t.has(`thota.organOptions.${organ}`)) {
      return t(`thota.organOptions.${organ}`);
    }
    return localizeEnumLabel(organ, tEnums, 'label');
  };

  const labelThotaRelation = (rel: string): string => {
    if (t.has(`thota.relationOptions.${rel}`)) {
      return t(`thota.relationOptions.${rel}`);
    }
    return localizeEnumLabel(rel, tEnums, 'label');
  };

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
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-surface-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                id={searchInputId}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeTab === 'consents') {
                    setConsentsPage(1);
                  }
                }}
                aria-label={t('searchAria')}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-11 ps-10 pe-3.5 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            {activeTab === 'consents' && (
              <div className="sm:w-64">
                <select
                  id={consentTypeFilterId}
                  value={consentsConsentType}
                  onChange={(e) => {
                    setConsentsConsentType(e.target.value);
                    setConsentsPage(1);
                  }}
                  aria-label={t('consents.typeFilterAria')}
                  className={FIELD_CLASS}
                >
                  <option value="">{t('consents.allTypes')}</option>
                  {CONSENT_TYPE_OPTIONS.map((type) => (
                    <option key={type} value={type}>
                      {localizeEnumLabel(type, tEnums, 'label')}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {(normalizedSearch || (activeTab === 'consents' && consentsConsentType)) && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setDebouncedSearch('');
                if (activeTab === 'consents') {
                  setConsentsConsentType('');
                  setConsentsPage(1);
                }
              }}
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

              {auditVerifyError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{auditVerifyError}</span>
                </div>
              )}

              {verificationReport ? (
                <div className={`p-5 rounded-md border-2 ${verificationReport.isValid ? 'bg-success-50/60 border-success-400' : 'bg-danger-50 border-danger-400'} space-y-3`}>
                  <div className="flex items-center gap-3">
                    {verificationReport.isValid ? (
                      <CheckCircle2 className="w-6 h-6 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-6 h-6 text-danger-600 shrink-0" aria-hidden="true" />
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
                  <Lock className="w-8 h-8 mx-auto text-surface-500" aria-hidden="true" />
                  <p className="text-sm font-medium">{t('auditIdleHint')}</p>
                </div>
              )}
            </Card>
          </div>
        </TabPanel>
      )}

      {/* Tab 2: Signed Consents (Server-side search, consentType filter, pagination) */}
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
              <span className="text-xs font-medium text-surface-700 bg-surface-50 border border-surface-200 px-2.5 py-1 rounded-md tabular-nums">
                {consents.length} / {consentsTotalCount}
              </span>
            </div>

            {loadingConsents ? (
              <div className="p-6">
                <PageLoader compact />
              </div>
            ) : consents.length === 0 ? (
              <div className="py-12 text-center text-sm text-surface-600">
                {debouncedSearch || consentsConsentType ? t('consentsEmptySearch') : t('consentsEmpty')}
              </div>
            ) : (
              <>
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
                    {consents.map((c) => (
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
                        <TableCell dataLabel={t('thType')} className="px-5 py-3.5 font-medium text-surface-800">
                          {localizeEnumLabel(c.consentType, tEnums, 'label')}
                        </TableCell>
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

                {consentsTotalPages > 1 && (
                  <div className="px-5 py-3 border-t border-surface-200 bg-surface-50 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-medium text-surface-600 tabular-nums">
                      {t('consents.pageOf', {
                        page: consentsPage,
                        totalPages: consentsTotalPages,
                        total: consentsTotalCount,
                      })}
                    </span>
                    <div className="inline-flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        disabled={consentsPage <= 1 || loadingConsents}
                        onClick={() => setConsentsPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="w-4 h-4 me-1" aria-hidden="true" />
                        {t('consents.prevBtn')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        disabled={consentsPage >= consentsTotalPages || loadingConsents}
                        onClick={() => setConsentsPage((p) => Math.min(consentsTotalPages, p + 1))}
                      >
                        {t('consents.nextBtn')}
                        <ChevronRight className="w-4 h-4 ms-1" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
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
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-warning-50 text-warning-800 text-xs font-semibold border border-warning-200">
                  <Clock className="w-3.5 h-3.5 text-warning-700" aria-hidden="true" />
                  <span>{t('formCSlaBadge')}</span>
                </div>
                <Button type="button" size="sm" className="min-h-11" onClick={openCreateFormCModal}>
                  <Plus className="w-4 h-4 me-1.5" aria-hidden="true" />
                  {t('formC.createBtn').replace(/^\+\s*/, '')}
                </Button>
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
                          {r.notes && (
                            <span className="block text-xs text-surface-500 truncate max-w-[240px]" title={r.notes}>
                              {r.notes}
                            </span>
                          )}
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
                        <div className="space-y-1 min-w-0">
                          <StatusBadge status={r.status} />
                          {r.formCApplicationNumber && (
                            <span className="block text-xs font-mono text-surface-600">{t('refPrefix', { ref: r.formCApplicationNumber })}</span>
                          )}
                          {r.acknowledgementDocUrl && isSafeHttpUrl(r.acknowledgementDocUrl) && (
                            <a
                              href={r.acknowledgementDocUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                            >
                              <FileText className="w-3 h-3" aria-hidden="true" />
                              {t('formC.ackDocLink')}
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                            </a>
                          )}
                        </div>
                      </TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                        {(() => {
                          const items: RowActionItem[] = [];
                          if (r.status === 'PENDING_SUBMISSION' || r.status === 'OVERDUE') {
                            items.push({
                              key: 'record-boi',
                              label: t('recordBoiRefBtn'),
                              icon: <FileCheck2 className="w-4 h-4 text-primary-600" />,
                              variant: 'primary',
                              onClick: () => openFormCUpdateModal(r, 'SUBMITTED_TO_BOI'),
                            });
                          }
                          if (r.status === 'SUBMITTED_TO_BOI') {
                            items.push({
                              key: 'acknowledge',
                              label: t('formC.ackBtn'),
                              icon: <CheckCircle2 className="w-4 h-4 text-primary-600" />,
                              variant: 'primary',
                              onClick: () => openFormCUpdateModal(r, 'ACKNOWLEDGED'),
                            });
                          }
                          if (r.caseId) {
                            items.push({
                              key: 'open-case',
                              label: t('openCaseBtn'),
                              href: `/admin/cases/${r.caseId}`,
                              icon: <ExternalLink className="w-4 h-4 text-surface-500" />,
                            });
                          }
                          return (
                            <RowActionsMenu
                              items={items}
                              ariaLabel={`${t('thActions')} — ${r.guestFullName || r.id}`}
                            />
                          );
                        })()}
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
            <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('thotaTitle')}</h3>
                <p className="text-xs text-surface-600 mt-0.5">
                  {t('thotaDescBefore')}<strong>{t('thotaDescBold')}</strong>{t('thotaDescAfter')}
                </p>
              </div>
              <Button type="button" size="sm" className="min-h-11 shrink-0" onClick={openCreateThotaModal}>
                <Plus className="w-4 h-4 me-1.5" aria-hidden="true" />
                {t('thota.fileBtn').replace(/^\+\s*/, '')}
              </Button>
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
                  {filteredTransplants.map((tx) => {
                    const docsCount = countThotaDocs(tx);
                    const isTerminal = TERMINAL_THOTA_STATUSES.has(tx.approvalStatus);
                    return (
                      <TableRow key={tx.id}>
                        <TableCell dataLabel={t('thPatient')} className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-900 block">
                              {tx.case?.patient?.user?.fullName || t('patientFallback')}
                            </span>
                            <span className="text-xs font-semibold text-primary-700 block">
                              {labelThotaOrgan(tx.organType)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thDonorRelation')} className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-900 block">
                              {tx.donorFullName}
                              {tx.donorAge ? (
                                <span className="text-xs font-normal text-surface-500 ms-1.5 tabular-nums">
                                  ({t('thota.ageYears', { age: tx.donorAge })})
                                </span>
                              ) : null}
                            </span>
                            <span className="block text-xs text-surface-500">
                              {t('relationLine', {
                                relation: labelThotaRelation(tx.donorRelation),
                                nationality: tx.donorNationality,
                              })}
                            </span>
                            {tx.donorPassport && (
                              <span className="block text-xs font-mono text-surface-500">
                                {t('thota.passportMaskedPrefix', { passport: tx.donorPassport })}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thEmbassyNoc')} className="px-5 py-3.5">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {tx.form21EmbassyNocUrl ? (
                                <span className="inline-flex items-center gap-1 text-success-700 font-semibold text-xs">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {t('form21Uploaded')}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-warning-700 font-semibold text-xs">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {t('form21Pending')}
                                </span>
                              )}
                              <span className="text-xs font-medium text-surface-600 tabular-nums px-1.5 py-0.5 rounded bg-surface-100 border border-surface-200">
                                {t('thota.docsCount', { count: docsCount })}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {tx.form21EmbassyNocUrl && isSafeHttpUrl(tx.form21EmbassyNocUrl) && (
                                <a
                                  href={tx.form21EmbassyNocUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                                >
                                  {t('thota.docForm21Short')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                                </a>
                              )}
                              {tx.form11JointApplicationUrl && isSafeHttpUrl(tx.form11JointApplicationUrl) && (
                                <a
                                  href={tx.form11JointApplicationUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                                >
                                  {t('thota.docForm11Short')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                                </a>
                              )}
                              {tx.dnaTissueTypingReportUrl && isSafeHttpUrl(tx.dnaTissueTypingReportUrl) && (
                                <a
                                  href={tx.dnaTissueTypingReportUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                                >
                                  {t('thota.docDnaShort')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                                </a>
                              )}
                              {tx.notarizedAffidavitUrl && isSafeHttpUrl(tx.notarizedAffidavitUrl) && (
                                <a
                                  href={tx.notarizedAffidavitUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline"
                                >
                                  {t('thota.docAffidavitShort')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                                </a>
                              )}
                            </div>
                            <span className={`block text-xs ${tx.committeeNocNumber ? 'font-mono text-surface-700' : 'text-surface-500'}`}>
                              {tx.committeeNocNumber || t('awaitingCommittee')}
                            </span>
                            {tx.committeeMeetingDate && (
                              <span className="block text-xs text-surface-500 tabular-nums">
                                {t('thota.committeeMeetingLabel', {
                                  date: formatIstDateTime(tx.committeeMeetingDate, locale),
                                })}
                              </span>
                            )}
                            {tx.committeeDecisionNotes && (
                              <span
                                className="block text-xs text-surface-500 truncate max-w-[260px]"
                                title={tx.committeeDecisionNotes}
                              >
                                {tx.committeeDecisionNotes}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thStatutoryStatus')} className="px-5 py-3.5">
                          <div className="space-y-1 min-w-0">
                            <StatusBadge status={tx.approvalStatus} label={labelThotaStatus(tx.approvalStatus)} />
                            {isTerminal && (
                              <span className="block text-xs text-surface-500">{t('thota.terminalBadge')}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                          {(() => {
                            const items: RowActionItem[] = [];
                            if (!isTerminal) {
                              items.push({
                                key: 'review',
                                label: t('thota.reviewBtn'),
                                icon: <Heart className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                onClick: () => openThotaStatusModal(tx),
                              });
                              items.push({
                                key: 'edit-docs',
                                label: t('thota.editDocsBtn'),
                                icon: <FileText className="w-4 h-4 text-surface-500" />,
                                onClick: () => openEditThotaModal(tx),
                              });
                            }
                            if (tx.caseId) {
                              items.push({
                                key: 'open-case',
                                label: t('openCaseBtn'),
                                href: `/admin/cases/${tx.caseId}`,
                                icon: <ExternalLink className="w-4 h-4 text-surface-500" />,
                              });
                            }
                            return (
                              <RowActionsMenu
                                items={items}
                                ariaLabel={`${t('thActions')} — ${tx.id}`}
                              />
                            );
                          })()}
                        </TableCell>
                      </TableRow>
                    );
                  })}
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
                        {(() => {
                          const items: RowActionItem[] = [];
                          if (g.status !== 'RESOLVED') {
                            items.push({
                              key: 'resolve',
                              label: t('resolveBtn'),
                              icon: <CheckCircle2 className="w-4 h-4 text-primary-600" />,
                              variant: 'primary',
                              onClick: () => handleResolveGrievance(g.id),
                            });
                          }
                          if (!g.acknowledgedAt && g.status !== 'RESOLVED') {
                            items.push({
                              key: 'acknowledge',
                              label: t('acknowledgeBtn'),
                              icon: <Clock className="w-4 h-4 text-surface-600" />,
                              disabled: acknowledgingId === g.id,
                              onClick: () => setPendingAckGrievance(g),
                            });
                          }
                          if (g.status !== 'RESOLVED' && g.status !== 'ESCALATED_TO_NABH') {
                            items.push({
                              key: 'escalate',
                              label: t('grievances.escalateBtn'),
                              icon: <AlertTriangle className="w-4 h-4 text-danger-600" />,
                              variant: 'danger',
                              dividerBefore: items.length > 0,
                              disabled: escalatingId === g.id,
                              onClick: () => openEscalateGrievance(g),
                            });
                          }
                          return (
                            <RowActionsMenu
                              items={items}
                              ariaLabel={`${t('thActions')} — ${g.ticketNumber}`}
                              disabled={acknowledgingId === g.id || escalatingId === g.id}
                            />
                          );
                        })()}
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
          <div className="space-y-4">
            {/* Hairline Summary KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-surface-200 rounded-lg border border-surface-200 overflow-hidden">
              <div className="bg-white px-5 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('fema.statTotal')}
                </span>
                <span className="text-2xl font-bold text-surface-900 tabular-nums mt-1 block">
                  {femaSummary.totalRemittances}
                </span>
              </div>
              <div className="bg-white px-5 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('fema.statRealizedInr')}
                </span>
                <div className="mt-1">
                  <PriceTag amountInINR={femaSummary.totalRealizedInr} size="md" />
                </div>
              </div>
              <div className="bg-white px-5 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('fema.statFircIssued')}
                </span>
                <span className="text-2xl font-bold text-success-700 tabular-nums mt-1 block">
                  {femaSummary.fircIssuedCount}
                </span>
              </div>
              <div className="bg-white px-5 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('fema.statFircPending')}
                </span>
                <span className={`text-2xl font-bold tabular-nums mt-1 block ${femaSummary.fircPendingCount > 0 ? 'text-warning-700' : 'text-surface-700'}`}>
                  {femaSummary.fircPendingCount}
                </span>
              </div>
            </div>

            <Card padding="none" className="overflow-hidden">
              <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('femaTitle')}</h3>
                  <p className="text-xs text-surface-600 mt-0.5">
                    {t('femaDesc')}
                  </p>
                </div>
                <Button type="button" size="sm" className="min-h-11 shrink-0" onClick={openFemaCreateModal}>
                  <Plus className="w-4 h-4 me-1.5" aria-hidden="true" />
                  {t('fema.recordBtn').replace(/^\+\s*/, '')}
                </Button>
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
                      <TableHead className="px-5">{t('fema.thInvoiceCase')}</TableHead>
                      <TableHead className="px-5">{t('thRemittingBankCountry')}</TableHead>
                      <TableHead align="end" className="px-5">{t('fema.thForeignFx')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thInrRealized')}</TableHead>
                      <TableHead className="px-5">{t('thGstLut')}</TableHead>
                      <TableHead align="end" className="px-5">{t('fema.thActions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-surface-100">
                    {filteredFemaList.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell dataLabel={t('thSwiftUtr')} className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-mono font-semibold text-primary-700 block">{f.swiftReference}</span>
                            <span className={`text-xs block ${f.fircNumber ? 'font-mono text-surface-600' : 'text-surface-500'}`}>
                              {t('thFircNo')}: {f.fircNumber || t('pendingIssuance')}
                            </span>
                            {f.fircCertificateUrl && isSafeHttpUrl(f.fircCertificateUrl) && (
                              <a
                                href={f.fircCertificateUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline mt-0.5"
                              >
                                <FileText className="w-3 h-3" aria-hidden="true" />
                                {t('fema.fircCertLink')}
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                <span className="sr-only"> ({tCommon('opensInNewTab')})</span>
                              </a>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('fema.thInvoiceCase')} className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            {f.invoice?.case?.id ? (
                              <Link
                                href={`/admin/cases/${f.invoice.case.id}`}
                                className="font-mono font-semibold text-primary-700 hover:underline inline-flex items-center gap-1"
                              >
                                {f.invoice.invoiceNumber}
                              </Link>
                            ) : (
                              <span className="font-mono text-surface-700 block">
                                {f.invoice?.invoiceNumber || t('fema.noCaseLink')}
                              </span>
                            )}
                            {f.invoice?.case?.patient?.user?.fullName && (
                              <span className="block text-xs text-surface-500">
                                {f.invoice.case.patient.user.fullName}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('thRemittingBankCountry')} className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-medium text-surface-900 block">{f.remittingBank}</span>
                            <span className="block text-xs text-surface-500">{f.remittingCountry}</span>
                            <span className="block text-xs text-surface-500 tabular-nums">
                              {t('fema.realizedPrefix', { date: formatLocalizedDate(f.realizedAt, locale, 'short') })}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell dataLabel={t('fema.thForeignFx')} align="end" numeric className="px-5 py-3.5">
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-semibold text-surface-900 block tabular-nums">
                              {f.foreignCurrency} {Number(f.foreignAmount).toLocaleString(intlTag)}
                            </span>
                            {Number.isFinite(Number(f.exchangeRateApplied)) && Number(f.exchangeRateApplied) > 0 && (
                              <span className="block text-xs text-surface-500 font-mono tabular-nums">
                                {t('fema.fxRatePrefix', {
                                  currency: f.foreignCurrency,
                                  rate: Number(f.exchangeRateApplied).toFixed(4),
                                })}
                              </span>
                            )}
                          </div>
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
                        <TableCell dataLabel={t('fema.thActions')} align="end" className="px-5 py-3.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="min-h-11 whitespace-nowrap"
                            onClick={() => openFemaEditModal(f)}
                          >
                            {t('fema.editFircBtn')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </TabPanel>
      )}

      {/* ─── Modal: Escalate Grievance ──────────────────────────── */}
      <Modal
        open={escalateModal.open}
        onClose={() => {
          setConfirmEscalateOpen(false);
          setEscalateModal({ open: false, grievance: null, notes: '' });
        }}
        preventClose={Boolean(escalatingId) || confirmEscalateOpen}
        title={t('grievances.escalateModalTitle')}
        subtitle={t('grievances.escalateModalSubtitle')}
        maxWidth="md"
      >
        <form onSubmit={submitEscalateGrievance} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={escalateNotesId} className={LABEL_CLASS}>
              {t('grievances.escalateNotesLabel')}
            </label>
            <textarea
              id={escalateNotesId}
              rows={4}
              value={escalateModal.notes}
              onChange={(e) => setEscalateModal((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder={t('grievances.escalateNotesPlaceholder')}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={Boolean(escalatingId)}
              onClick={() => {
                setConfirmEscalateOpen(false);
                setEscalateModal({ open: false, grievance: null, notes: '' });
              }}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" variant="danger" className="min-h-11" isLoading={Boolean(escalatingId)}>
              {t('grievances.escalateBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Modal: Resolve Grievance ───────────────────────────── */}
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
            <label htmlFor={resolveNotesId} className={LABEL_CLASS}>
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

      {/* ─── Modal: Update / Acknowledge Form 'C' ───────────────── */}
      <Modal
        open={formCModal.open}
        onClose={() => {
          setConfirmFormCOpen(false);
          setFormCModal({
            open: false,
            id: '',
            targetStatus: 'SUBMITTED_TO_BOI',
            appNo: '',
            acknowledgementDocUrl: '',
            notes: '',
          });
        }}
        preventClose={submittingFormC || confirmFormCOpen}
        title={
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackModalTitle')
            : t('formCModalTitle')
        }
        subtitle={
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackModalSubtitle')
            : t('formCModalSubtitle')
        }
        maxWidth="md"
      >
        <form onSubmit={submitFormC} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={formCAppNoId} className={LABEL_CLASS}>
              {t('formCRefLabel')}
            </label>
            <input
              id={formCAppNoId}
              type="text"
              required
              value={formCModal.appNo}
              onChange={(e) => setFormCModal((prev) => ({ ...prev, appNo: e.target.value }))}
              placeholder={t('formCRefPlaceholder')}
              className={`${FIELD_CLASS} font-mono`}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={formCAckDocId} className={LABEL_CLASS}>
              {t('formC.ackDocUrlLabel')}
            </label>
            <input
              id={formCAckDocId}
              type="url"
              value={formCModal.acknowledgementDocUrl}
              onChange={(e) =>
                setFormCModal((prev) => ({ ...prev, acknowledgementDocUrl: e.target.value }))
              }
              placeholder={t('formC.ackDocUrlPlaceholder')}
              className={FIELD_CLASS}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={formCNotesId} className={LABEL_CLASS}>
              {t('formC.notesLabel')}
            </label>
            <textarea
              id={formCNotesId}
              rows={3}
              value={formCModal.notes}
              onChange={(e) => setFormCModal((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder={t('formC.notesPlaceholder')}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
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
                setFormCModal({
                  open: false,
                  id: '',
                  targetStatus: 'SUBMITTED_TO_BOI',
                  appNo: '',
                  acknowledgementDocUrl: '',
                  notes: '',
                });
              }}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={submittingFormC}>
              {formCModal.targetStatus === 'ACKNOWLEDGED'
                ? t('formC.ackConfirmBtn')
                : t('confirmSubmissionBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Modal: Create Form 'C' ─────────────────────────────── */}
      <Modal
        open={formCCreateOpen}
        onClose={() => {
          setConfirmFormCCreateOpen(false);
          setFormCCreateOpen(false);
        }}
        preventClose={creatingFormC || confirmFormCCreateOpen}
        title={t('formC.createTitle')}
        subtitle={t('formC.createSubtitle')}
        maxWidth="2xl"
      >
        <form onSubmit={submitCreateFormC} className="space-y-4">
          {formCCreateError && (
            <div role="alert" className="p-3 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm">
              {formCCreateError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fc-case`} className={LABEL_CLASS}>
                {t('formC.caseLabel')}
              </label>
              <select
                id={`${idPrefix}-fc-case`}
                required
                value={formCCreateData.caseId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const picked = caseOptions.find((c) => c.id === nextId);
                  setFormCCreateData((prev) => ({
                    ...prev,
                    caseId: nextId,
                    guestFullName: prev.guestFullName || picked?.patient?.user?.fullName || '',
                    nationality: prev.nationality || picked?.patient?.nationality || '',
                  }));
                }}
                className={FIELD_CLASS}
                disabled={loadingCaseOptions}
              >
                <option value="">
                  {loadingCaseOptions
                    ? t('formC.loadingCases')
                    : caseOptions.length === 0
                      ? t('formC.noCasesFound')
                      : t('formC.selectCase')}
                </option>
                {caseOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.patient?.user?.fullName || t('patientFallback')} · {c.id.slice(-8)} ({localizeEnumLabel(c.status, tEnums, 'status')})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fc-hotel`} className={LABEL_CLASS}>
                {t('formC.hotelNameLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-hotel`}
                type="text"
                required
                value={formCCreateData.hotelName}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, hotelName: e.target.value }))}
                placeholder={t('formC.hotelNamePlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-guest`} className={LABEL_CLASS}>
                {t('formC.guestNameLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-guest`}
                type="text"
                required
                value={formCCreateData.guestFullName}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, guestFullName: e.target.value }))}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-nat`} className={LABEL_CLASS}>
                {t('formC.nationalityLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-nat`}
                type="text"
                required
                value={formCCreateData.nationality}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, nationality: e.target.value }))}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-passport`} className={LABEL_CLASS}>
                {t('formC.passportLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-passport`}
                type="text"
                required
                value={formCCreateData.passportNumber}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, passportNumber: e.target.value }))}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-visa`} className={LABEL_CLASS}>
                {t('formC.visaLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-visa`}
                type="text"
                required
                value={formCCreateData.visaNumber}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, visaNumber: e.target.value }))}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-visatype`} className={LABEL_CLASS}>
                {t('formC.visaTypeLabel')}
              </label>
              <select
                id={`${idPrefix}-fc-visatype`}
                value={formCCreateData.visaType}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, visaType: e.target.value }))}
                className={FIELD_CLASS}
              >
                {VISA_TYPE_OPTIONS.map((vt) => (
                  <option key={vt} value={vt}>
                    {localizeEnumLabel(vt, tEnums, 'label')}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-dep`} className={LABEL_CLASS}>
                {t('formC.departureDateLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-dep`}
                type="date"
                value={formCCreateData.departureDate}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, departureDate: e.target.value }))}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fc-arr`} className={LABEL_CLASS}>
                {t('formC.arrivalDateLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-arr`}
                type="datetime-local"
                required
                value={formCCreateData.arrivalDate}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, arrivalDate: e.target.value }))}
                className={FIELD_CLASS}
              />
              <p className="text-xs text-surface-500">{t('formC.arrivalDateHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-appno`} className={LABEL_CLASS}>
                {t('formC.appNoOptionalLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-appno`}
                type="text"
                value={formCCreateData.formCApplicationNumber}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, formCApplicationNumber: e.target.value }))}
                placeholder={t('formCRefPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fc-ackurl`} className={LABEL_CLASS}>
                {t('formC.ackDocUrlLabel')}
              </label>
              <input
                id={`${idPrefix}-fc-ackurl`}
                type="url"
                value={formCCreateData.acknowledgementDocUrl}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, acknowledgementDocUrl: e.target.value }))}
                placeholder={t('formC.ackDocUrlPlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fc-notes`} className={LABEL_CLASS}>
                {t('formC.notesLabel')}
              </label>
              <textarea
                id={`${idPrefix}-fc-notes`}
                rows={2}
                value={formCCreateData.notes}
                onChange={(e) => setFormCCreateData((p) => ({ ...p, notes: e.target.value }))}
                placeholder={t('formC.notesPlaceholder')}
                className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-100">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={creatingFormC}
              onClick={() => setFormCCreateOpen(false)}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={creatingFormC}>
              {t('formC.saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Modal: Create / Edit THOTA Record ──────────────────── */}
      <Modal
        open={thotaModalOpen}
        onClose={() => setThotaModalOpen(false)}
        preventClose={savingThota}
        title={thotaForm.isEdit ? t('thota.editTitle') : t('thota.createTitle')}
        subtitle={t('thota.modalSubtitle')}
        maxWidth="2xl"
      >
        <form onSubmit={submitThotaForm} className="space-y-4">
          {thotaFormError && (
            <div role="alert" className="p-3 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm">
              {thotaFormError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-th-case`} className={LABEL_CLASS}>
                {t('thota.caseLabel')}
              </label>
              <select
                id={`${idPrefix}-th-case`}
                required
                disabled={thotaForm.isEdit || loadingCaseOptions}
                value={thotaForm.caseId}
                onChange={(e) => setThotaForm((p) => ({ ...p, caseId: e.target.value }))}
                className={FIELD_CLASS}
              >
                <option value="">
                  {loadingCaseOptions
                    ? t('formC.loadingCases')
                    : caseOptions.length === 0
                      ? t('formC.noCasesFound')
                      : t('thota.selectCase')}
                </option>
                {thotaForm.isEdit &&
                  thotaForm.caseId &&
                  !caseOptions.some((c) => c.id === thotaForm.caseId) && (
                    <option value={thotaForm.caseId}>{thotaForm.caseId}</option>
                  )}
                {caseOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.patient?.user?.fullName || t('patientFallback')} · {c.id.slice(-8)} ({localizeEnumLabel(c.status, tEnums, 'status')})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-organ`} className={LABEL_CLASS}>
                {t('thota.organTypeLabel')}
              </label>
              <select
                id={`${idPrefix}-th-organ`}
                required
                value={thotaForm.organType}
                onChange={(e) => setThotaForm((p) => ({ ...p, organType: e.target.value }))}
                className={FIELD_CLASS}
              >
                {thotaOrganList.map((org) => (
                  <option key={org} value={org}>
                    {labelThotaOrgan(org)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-rel`} className={LABEL_CLASS}>
                {t('thota.donorRelationLabel')}
              </label>
              <select
                id={`${idPrefix}-th-rel`}
                required
                value={thotaForm.donorRelation}
                onChange={(e) => setThotaForm((p) => ({ ...p, donorRelation: e.target.value }))}
                className={FIELD_CLASS}
              >
                {thotaRelationList.map((rel) => (
                  <option key={rel} value={rel}>
                    {labelThotaRelation(rel)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-name`} className={LABEL_CLASS}>
                {t('thota.donorNameLabel')}
              </label>
              <input
                id={`${idPrefix}-th-name`}
                type="text"
                required
                value={thotaForm.donorFullName}
                onChange={(e) => setThotaForm((p) => ({ ...p, donorFullName: e.target.value }))}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-age`} className={LABEL_CLASS}>
                {t('thota.donorAgeLabel')}
              </label>
              <input
                id={`${idPrefix}-th-age`}
                type="number"
                min={18}
                max={120}
                step={1}
                value={thotaForm.donorAge}
                onChange={(e) => setThotaForm((p) => ({ ...p, donorAge: e.target.value }))}
                className={`${FIELD_CLASS} tabular-nums`}
              />
              <p className="text-xs text-surface-500">{t('thota.donorAgeHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-nat`} className={LABEL_CLASS}>
                {t('thota.donorNationalityLabel')}
              </label>
              <input
                id={`${idPrefix}-th-nat`}
                type="text"
                required
                value={thotaForm.donorNationality}
                onChange={(e) => setThotaForm((p) => ({ ...p, donorNationality: e.target.value }))}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-th-pass`} className={LABEL_CLASS}>
                {t('thota.donorPassportLabel')}
              </label>
              <input
                id={`${idPrefix}-th-pass`}
                type="text"
                required
                minLength={3}
                value={thotaForm.donorPassport}
                onChange={(e) => setThotaForm((p) => ({ ...p, donorPassport: e.target.value }))}
                placeholder={t('thota.donorPassportPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
              {thotaForm.isEdit && (
                <p className="text-xs text-warning-800">{t('thota.donorPassportEditHint')}</p>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-surface-200 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-surface-900">{t('thota.docsSectionTitle')}</h4>
              <p className="text-xs text-surface-500 mt-0.5">{t('thota.docsSectionHint')}</p>
              {!thotaForm.isEdit && (
                <p className="text-xs text-primary-700 mt-1">{t('thota.form21AutoVerifyHint')}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-th-f21`} className={LABEL_CLASS}>
                  {t('thota.form21Label')}
                </label>
                <input
                  id={`${idPrefix}-th-f21`}
                  type="url"
                  value={thotaForm.form21EmbassyNocUrl}
                  onChange={(e) => setThotaForm((p) => ({ ...p, form21EmbassyNocUrl: e.target.value }))}
                  placeholder="https://..."
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-th-f11`} className={LABEL_CLASS}>
                  {t('thota.form11Label')}
                </label>
                <input
                  id={`${idPrefix}-th-f11`}
                  type="url"
                  value={thotaForm.form11JointApplicationUrl}
                  onChange={(e) => setThotaForm((p) => ({ ...p, form11JointApplicationUrl: e.target.value }))}
                  placeholder="https://..."
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-th-dna`} className={LABEL_CLASS}>
                  {t('thota.dnaLabel')}
                </label>
                <input
                  id={`${idPrefix}-th-dna`}
                  type="url"
                  value={thotaForm.dnaTissueTypingReportUrl}
                  onChange={(e) => setThotaForm((p) => ({ ...p, dnaTissueTypingReportUrl: e.target.value }))}
                  placeholder="https://..."
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-th-aff`} className={LABEL_CLASS}>
                  {t('thota.affidavitLabel')}
                </label>
                <input
                  id={`${idPrefix}-th-aff`}
                  type="url"
                  value={thotaForm.notarizedAffidavitUrl}
                  onChange={(e) => setThotaForm((p) => ({ ...p, notarizedAffidavitUrl: e.target.value }))}
                  placeholder="https://..."
                  className={FIELD_CLASS}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-100">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={savingThota}
              onClick={() => setThotaModalOpen(false)}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={savingThota}>
              {t('thota.saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Modal: THOTA Sequential Status Progression ─────────── */}
      <Modal
        open={thotaStatusModal.open}
        onClose={() => {
          setConfirmThotaStatusOpen(false);
          setThotaStatusModal({
            open: false,
            record: null,
            nextStatus: '',
            committeeMeetingDate: '',
            committeeNocNumber: '',
            committeeDecisionNotes: '',
          });
        }}
        preventClose={updatingThotaStatus || confirmThotaStatusOpen}
        title={t('thota.statusModalTitle')}
        subtitle={t('thota.statusModalSubtitle')}
        maxWidth="lg"
      >
        {thotaStatusModal.record && (
          <form onSubmit={submitThotaStatus} className="space-y-4">
            {thotaStatusError && (
              <div role="alert" className="p-3 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm">
                {thotaStatusError}
              </div>
            )}

            <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('thota.currentStatusLabel')}
                </span>
                <span className="text-sm font-medium text-surface-900">
                  {thotaStatusModal.record.case?.patient?.user?.fullName || t('patientFallback')} ·{' '}
                  {labelThotaOrgan(thotaStatusModal.record.organType)} ({thotaStatusModal.record.donorFullName})
                </span>
              </div>
              <StatusBadge
                status={thotaStatusModal.record.approvalStatus}
                label={labelThotaStatus(thotaStatusModal.record.approvalStatus)}
              />
            </div>

            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('thota.docsChecklistLabel')}</span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: t('thota.docForm21Short'), ok: Boolean(thotaStatusModal.record.form21EmbassyNocUrl?.trim()) },
                  { label: t('thota.docForm11Short'), ok: Boolean(thotaStatusModal.record.form11JointApplicationUrl?.trim()) },
                  { label: t('thota.docDnaShort'), ok: Boolean(thotaStatusModal.record.dnaTissueTypingReportUrl?.trim()) },
                  { label: t('thota.docAffidavitShort'), ok: Boolean(thotaStatusModal.record.notarizedAffidavitUrl?.trim()) },
                ].map((doc) => (
                  <div
                    key={doc.label}
                    className={`px-3 py-2 rounded-md border flex items-center justify-between gap-2 ${
                      doc.ok
                        ? 'bg-success-50 border-success-200 text-success-800'
                        : 'bg-warning-50 border-warning-200 text-warning-900'
                    }`}
                  >
                    <span className="font-medium">{doc.label}</span>
                    <span className="font-semibold">{doc.ok ? t('thota.docPresent') : t('thota.docMissing')}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-ths-status`} className={LABEL_CLASS}>
                {t('thota.nextStatusLabel')}
              </label>
              <select
                id={`${idPrefix}-ths-status`}
                required
                value={thotaStatusModal.nextStatus}
                onChange={(e) => {
                  setThotaStatusError(null);
                  setThotaStatusModal((p) => ({ ...p, nextStatus: e.target.value }));
                }}
                className={FIELD_CLASS}
              >
                <option value="">{t('thota.selectNextStatus')}</option>
                {(THOTA_NEXT_STATUSES[thotaStatusModal.record.approvalStatus] || []).map((st) => (
                  <option key={st} value={st}>
                    {labelThotaStatus(st)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-ths-date`} className={LABEL_CLASS}>
                {t('thota.meetingDateLabel')}
              </label>
              <input
                id={`${idPrefix}-ths-date`}
                type="datetime-local"
                value={thotaStatusModal.committeeMeetingDate}
                onChange={(e) =>
                  setThotaStatusModal((p) => ({ ...p, committeeMeetingDate: e.target.value }))
                }
                className={FIELD_CLASS}
              />
              <p className="text-xs text-surface-500">{t('thota.meetingDateHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-ths-noc`} className={LABEL_CLASS}>
                {t('thota.nocNumberLabel')}
                {thotaStatusModal.nextStatus === 'APPROVED_NOC_ISSUED' ? ' *' : ''}
              </label>
              <input
                id={`${idPrefix}-ths-noc`}
                type="text"
                required={thotaStatusModal.nextStatus === 'APPROVED_NOC_ISSUED'}
                value={thotaStatusModal.committeeNocNumber}
                onChange={(e) =>
                  setThotaStatusModal((p) => ({ ...p, committeeNocNumber: e.target.value }))
                }
                placeholder={t('thota.nocNumberPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
              <p className="text-xs text-surface-500">{t('thota.nocRequiredHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-ths-notes`} className={LABEL_CLASS}>
                {t('thota.decisionNotesLabel')}
              </label>
              <textarea
                id={`${idPrefix}-ths-notes`}
                rows={3}
                value={thotaStatusModal.committeeDecisionNotes}
                onChange={(e) =>
                  setThotaStatusModal((p) => ({ ...p, committeeDecisionNotes: e.target.value }))
                }
                placeholder={t('thota.decisionNotesPlaceholder')}
                className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-surface-100">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                disabled={updatingThotaStatus}
                onClick={() => setThotaStatusModal((p) => ({ ...p, open: false }))}
              >
                {t('cancelBtn')}
              </Button>
              <Button
                type="submit"
                variant={thotaStatusModal.nextStatus === 'REJECTED' ? 'danger' : 'primary'}
                className="min-h-11"
                isLoading={updatingThotaStatus}
              >
                {t('thota.statusConfirmBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ─── Modal: Record FEMA Remittance ──────────────────────── */}
      <Modal
        open={femaCreateOpen}
        onClose={() => {
          setConfirmFemaCreateOpen(false);
          setFemaCreateOpen(false);
        }}
        preventClose={creatingFema || confirmFemaCreateOpen}
        title={t('fema.createTitle')}
        subtitle={t('fema.createSubtitle')}
        maxWidth="2xl"
      >
        <form onSubmit={submitFemaCreate} className="space-y-4">
          {femaCreateError && (
            <div role="alert" className="p-3 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm">
              {femaCreateError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fm-inv`} className={LABEL_CLASS}>
                {t('fema.invoiceLabel')}
              </label>
              <select
                id={`${idPrefix}-fm-inv`}
                required
                disabled={loadingInvoiceOptions}
                value={femaCreateForm.invoiceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const picked = invoiceOptions.find((inv) => inv.id === nextId);
                  setFemaCreateForm((p) => ({
                    ...p,
                    invoiceId: nextId,
                    foreignCurrency: picked?.currency || p.foreignCurrency,
                  }));
                }}
                className={FIELD_CLASS}
              >
                <option value="">
                  {loadingInvoiceOptions
                    ? t('fema.loadingInvoices')
                    : invoiceOptions.length === 0
                      ? t('fema.noInvoicesFound')
                      : t('fema.selectInvoice')}
                </option>
                {invoiceOptions.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} · {inv.case?.patient?.user?.fullName || t('patientFallback')} · {inv.currency}{' '}
                    {Number(inv.totalAmount).toLocaleString(intlTag)} ({localizeEnumLabel(inv.status, tEnums, 'status')})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fm-swift`} className={LABEL_CLASS}>
                {t('fema.swiftLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-swift`}
                type="text"
                required
                value={femaCreateForm.swiftReference}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, swiftReference: e.target.value }))}
                placeholder={t('fema.swiftPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-bank`} className={LABEL_CLASS}>
                {t('fema.bankLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-bank`}
                type="text"
                required
                value={femaCreateForm.remittingBank}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, remittingBank: e.target.value }))}
                placeholder={t('fema.bankPlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-country`} className={LABEL_CLASS}>
                {t('fema.countryLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-country`}
                type="text"
                required
                value={femaCreateForm.remittingCountry}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, remittingCountry: e.target.value }))}
                placeholder={t('fema.countryPlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-cur`} className={LABEL_CLASS}>
                {t('fema.currencyLabel')}
              </label>
              <select
                id={`${idPrefix}-fm-cur`}
                required
                value={femaCreateForm.foreignCurrency}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, foreignCurrency: e.target.value }))}
                className={FIELD_CLASS}
              >
                {femaCurrencyList.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-famt`} className={LABEL_CLASS}>
                {t('fema.foreignAmountLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-famt`}
                type="number"
                required
                min="0.01"
                step="0.01"
                value={femaCreateForm.foreignAmount}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, foreignAmount: e.target.value }))}
                className={`${FIELD_CLASS} tabular-nums`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-inr`} className={LABEL_CLASS}>
                {t('fema.inrAmountLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-inr`}
                type="number"
                required
                min="0.01"
                step="0.01"
                value={femaCreateForm.inrRealizedAmount}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, inrRealizedAmount: e.target.value }))}
                className={`${FIELD_CLASS} tabular-nums`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-fx`} className={LABEL_CLASS}>
                {t('fema.exchangeRateLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-fx`}
                type="number"
                min="0.0001"
                step="0.0001"
                value={femaCreateForm.exchangeRateApplied}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, exchangeRateApplied: e.target.value }))}
                className={`${FIELD_CLASS} tabular-nums font-mono`}
              />
              {femaComputedFxHint && (
                <p className="text-xs text-surface-500 tabular-nums">
                  {t('fema.exchangeRateHint', { rate: femaComputedFxHint })}
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor={`${idPrefix}-fm-realized`} className={LABEL_CLASS}>
                {t('fema.realizedAtLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-realized`}
                type="datetime-local"
                value={femaCreateForm.realizedAt}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, realizedAt: e.target.value }))}
                className={FIELD_CLASS}
              />
              <p className="text-xs text-surface-500">{t('fema.realizedAtHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-firc`} className={LABEL_CLASS}>
                {t('fema.fircNumberLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-firc`}
                type="text"
                value={femaCreateForm.fircNumber}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, fircNumber: e.target.value }))}
                placeholder={t('fema.fircNumberPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fm-fircurl`} className={LABEL_CLASS}>
                {t('fema.fircUrlLabel')}
              </label>
              <input
                id={`${idPrefix}-fm-fircurl`}
                type="url"
                value={femaCreateForm.fircCertificateUrl}
                onChange={(e) => setFemaCreateForm((p) => ({ ...p, fircCertificateUrl: e.target.value }))}
                placeholder={t('fema.fircUrlPlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="sm:col-span-2 p-3 rounded-md bg-surface-50 border border-surface-200">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={femaCreateForm.isLutExportCovered}
                  onChange={(e) =>
                    setFemaCreateForm((p) => ({ ...p, isLutExportCovered: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
                />
                <span>
                  <span className="block text-sm font-medium text-surface-900">{t('fema.lutLabel')}</span>
                  <span className="block text-xs text-surface-500 mt-0.5">{t('fema.lutHint')}</span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-100">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={creatingFema}
              onClick={() => setFemaCreateOpen(false)}
            >
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={creatingFema}>
              {t('fema.createConfirmBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Modal: Update FEMA / FIRC ──────────────────────────── */}
      <Modal
        open={femaEditModal.open}
        onClose={() => {
          setConfirmFemaEditOpen(false);
          setFemaEditModal({
            open: false,
            item: null,
            fircNumber: '',
            fircCertificateUrl: '',
            isLutExportCovered: true,
            realizedAt: '',
          });
        }}
        preventClose={updatingFema || confirmFemaEditOpen}
        title={t('fema.editTitle')}
        subtitle={t('fema.editSubtitle')}
        maxWidth="lg"
      >
        {femaEditModal.item && (
          <form onSubmit={submitFemaEdit} className="space-y-4">
            {femaEditError && (
              <div role="alert" className="p-3 rounded-md border border-danger-300 bg-danger-50 text-danger-800 text-sm">
                {femaEditError}
              </div>
            )}

            <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 text-sm space-y-1">
              <div className="font-mono font-semibold text-primary-700">
                {femaEditModal.item.swiftReference}
              </div>
              <div className="text-xs text-surface-600 tabular-nums">
                {femaEditModal.item.invoice?.invoiceNumber ? `${femaEditModal.item.invoice.invoiceNumber} · ` : ''}
                {femaEditModal.item.foreignCurrency}{' '}
                {Number(femaEditModal.item.foreignAmount).toLocaleString(intlTag)} → ₹
                {Number(femaEditModal.item.inrRealizedAmount).toLocaleString(intlTag)}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fe-firc`} className={LABEL_CLASS}>
                {t('fema.fircNumberLabel')}
              </label>
              <input
                id={`${idPrefix}-fe-firc`}
                type="text"
                value={femaEditModal.fircNumber}
                onChange={(e) => setFemaEditModal((p) => ({ ...p, fircNumber: e.target.value }))}
                placeholder={t('fema.fircNumberPlaceholder')}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fe-url`} className={LABEL_CLASS}>
                {t('fema.fircUrlLabel')}
              </label>
              <input
                id={`${idPrefix}-fe-url`}
                type="url"
                value={femaEditModal.fircCertificateUrl}
                onChange={(e) => setFemaEditModal((p) => ({ ...p, fircCertificateUrl: e.target.value }))}
                placeholder={t('fema.fircUrlPlaceholder')}
                className={FIELD_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-fe-realized`} className={LABEL_CLASS}>
                {t('fema.realizedAtLabel')}
              </label>
              <input
                id={`${idPrefix}-fe-realized`}
                type="datetime-local"
                value={femaEditModal.realizedAt}
                onChange={(e) => setFemaEditModal((p) => ({ ...p, realizedAt: e.target.value }))}
                className={FIELD_CLASS}
              />
              <p className="text-xs text-surface-500">{t('fema.realizedAtHint')}</p>
            </div>

            <div className="p-3 rounded-md bg-surface-50 border border-surface-200">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={femaEditModal.isLutExportCovered}
                  onChange={(e) =>
                    setFemaEditModal((p) => ({ ...p, isLutExportCovered: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
                />
                <span>
                  <span className="block text-sm font-medium text-surface-900">{t('fema.lutLabel')}</span>
                  <span className="block text-xs text-surface-500 mt-0.5">{t('fema.lutHint')}</span>
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-surface-100">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                disabled={updatingFema}
                onClick={() => setFemaEditModal((p) => ({ ...p, open: false }))}
              >
                {t('cancelBtn')}
              </Button>
              <Button type="submit" className="min-h-11" isLoading={updatingFema}>
                {t('fema.saveBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ─── Confirm Dialogs ────────────────────────────────────── */}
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
        open={confirmEscalateOpen}
        title={t('grievances.escalateConfirmTitle')}
        message={t('grievances.escalateConfirmMsg')}
        details={
          escalateModal.grievance
            ? ([
                {
                  label: t('detailRecordRef'),
                  value: escalateModal.grievance.patient?.user?.fullName
                    ? `${escalateModal.grievance.ticketNumber} · ${escalateModal.grievance.patient.user.fullName}`
                    : escalateModal.grievance.ticketNumber,
                },
                {
                  label: t('detailComplianceType'),
                  value: `${localizeEnumLabel(escalateModal.grievance.category, tEnums, 'label')} (${localizeEnumLabel(escalateModal.grievance.severity, tEnums, 'label')})`,
                },
                ...(escalateModal.notes.trim()
                  ? [
                      {
                        label: t('grievances.escalateNotesLabel'),
                        value: escalateModal.notes.trim(),
                      },
                    ]
                  : []),
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('grievances.escalateConfirmBtn')}
        variant="danger"
        loading={Boolean(escalateModal.grievance) && escalatingId === escalateModal.grievance?.id}
        onConfirm={() => void executeEscalateGrievance()}
        onCancel={() => setConfirmEscalateOpen(false)}
      />

      <ConfirmDialog
        open={confirmFormCOpen}
        title={
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackModalTitle')
            : t('formCModalTitle')
        }
        message={
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackModalSubtitle')
            : t('formCModalSubtitle')
        }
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
            ...(formCModal.acknowledgementDocUrl.trim()
              ? [
                  {
                    label: t('formC.ackDocLink'),
                    value: formCModal.acknowledgementDocUrl.trim(),
                  },
                ]
              : []),
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={
          formCModal.targetStatus === 'ACKNOWLEDGED'
            ? t('formC.ackConfirmBtn')
            : t('confirmSubmissionBtn')
        }
        variant="warning"
        loading={submittingFormC}
        onConfirm={() => void executeFormC()}
        onCancel={() => setConfirmFormCOpen(false)}
      />

      <ConfirmDialog
        open={confirmFormCCreateOpen}
        title={t('formC.confirmCreateTitle')}
        message={t('formC.confirmCreateMsg')}
        details={[
          { label: t('formC.guestNameLabel').replace(/\s*\*$/, ''), value: formCCreateData.guestFullName.trim() },
          { label: t('formC.hotelNameLabel').replace(/\s*\*$/, ''), value: formCCreateData.hotelName.trim() },
          {
            label: t('formC.arrivalDateLabel').replace(/\s*\*$/, ''),
            value: toIstIsoString(formCCreateData.arrivalDate),
          },
        ]}
        confirmLabel={t('formC.saveBtn')}
        variant="primary"
        loading={creatingFormC}
        onConfirm={() => void executeCreateFormC()}
        onCancel={() => setConfirmFormCCreateOpen(false)}
      />

      <ConfirmDialog
        open={confirmThotaStatusOpen}
        title={
          thotaStatusModal.nextStatus === 'REJECTED'
            ? t('thota.statusConfirmRejectTitle')
            : t('thota.statusConfirmTitle')
        }
        message={
          thotaStatusModal.nextStatus === 'APPROVED_NOC_ISSUED'
            ? t('thota.statusConfirmApproveMsg')
            : thotaStatusModal.nextStatus === 'REJECTED'
              ? t('thota.statusConfirmRejectMsg')
              : t('thota.statusConfirmAdvanceMsg')
        }
        details={
          thotaStatusModal.record
            ? ([
                {
                  label: t('thPatient'),
                  value: `${thotaStatusModal.record.case?.patient?.user?.fullName || t('patientFallback')} (${labelThotaOrgan(thotaStatusModal.record.organType)})`,
                },
                {
                  label: t('detailAction'),
                  value: `${labelThotaStatus(thotaStatusModal.record.approvalStatus)} → ${labelThotaStatus(thotaStatusModal.nextStatus)}`,
                },
                ...(thotaStatusModal.committeeNocNumber.trim()
                  ? [
                      {
                        label: t('thota.nocNumberLabel'),
                        value: thotaStatusModal.committeeNocNumber.trim(),
                      },
                    ]
                  : []),
                ...(thotaStatusModal.committeeMeetingDate.trim()
                  ? [
                      {
                        label: t('thota.meetingDateLabel'),
                        value: toIstIsoString(thotaStatusModal.committeeMeetingDate),
                      },
                    ]
                  : []),
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('thota.statusConfirmBtn')}
        variant={
          thotaStatusModal.nextStatus === 'REJECTED'
            ? 'danger'
            : thotaStatusModal.nextStatus === 'APPROVED_NOC_ISSUED'
              ? 'warning'
              : 'primary'
        }
        loading={updatingThotaStatus}
        onConfirm={() => void executeThotaStatus()}
        onCancel={() => setConfirmThotaStatusOpen(false)}
      />

      <ConfirmDialog
        open={confirmFemaCreateOpen}
        title={t('fema.createConfirmTitle')}
        message={t('fema.createConfirmMsg')}
        details={[
          { label: t('fema.swiftLabel').replace(/\s*\*$/, ''), value: femaCreateForm.swiftReference.trim() },
          {
            label: t('fema.foreignAmountLabel').replace(/\s*\*$/, ''),
            value: `${femaCreateForm.foreignCurrency} ${femaCreateForm.foreignAmount}`,
          },
          {
            label: t('fema.inrAmountLabel').replace(/\s*\*$/, ''),
            value: `₹${femaCreateForm.inrRealizedAmount}`,
          },
        ]}
        confirmLabel={t('fema.createConfirmBtn')}
        variant="primary"
        loading={creatingFema}
        onConfirm={() => void executeFemaCreate()}
        onCancel={() => setConfirmFemaCreateOpen(false)}
      />

      <ConfirmDialog
        open={confirmFemaEditOpen}
        title={t('fema.editConfirmTitle')}
        message={t('fema.editConfirmMsg')}
        details={
          femaEditModal.item
            ? [
                { label: t('thSwiftUtr'), value: femaEditModal.item.swiftReference },
                {
                  label: t('fema.fircNumberLabel'),
                  value: femaEditModal.fircNumber.trim() || t('pendingIssuance'),
                },
                {
                  label: t('thGstLut'),
                  value: femaEditModal.isLutExportCovered ? t('zeroRatedLut') : t('nonLutBadge'),
                },
              ]
            : undefined
        }
        confirmLabel={t('fema.editConfirmBtn')}
        variant="warning"
        loading={updatingFema}
        onConfirm={() => void executeFemaEdit()}
        onCancel={() => setConfirmFemaEditOpen(false)}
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
