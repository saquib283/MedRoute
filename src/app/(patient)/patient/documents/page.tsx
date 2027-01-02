'use client';

/**
 * Afzal Healthcare — Travel & Medical Document Vault
 * Flat institutional header, crisp 8px/6px document cards, keyboard-accessible dropzone,
 * and ConfirmDialog deletion guardrail.
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Select, SelectOption } from '@/components/ui/Select';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { toast } from '@/components/ui/Toast';
import { DOCUMENT_CATEGORY_LABELS } from '@/lib/constants';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  matchesPatientDocumentCategoryFilter,
  canPatientDeleteDocument,
} from '@/lib/validation/document-vault-helpers';
import { VisaAndTravelConciergeCard } from '@/components/clinical/VisaAndTravelConciergeCard';
import type { TravelLogisticsPayload } from '@/lib/validation/lifecycle-schemas';
import {
  UploadCloud,
  FileText,
  Search,
  LayoutGrid,
  Table as TableIcon,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileCheck,
  FolderLock,
  Plane,
  RefreshCw,
  ChevronDown,
} from 'lucide-react';

interface DocumentItem {
  id: string;
  category: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileUrl: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'ISSUED_BY_HOSPITAL' | string;
  verificationNotes?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

const CATEGORY_FILTER_IDS = [
  'ALL',
  'TRAVEL_VERIFICATION',
  'HOSPITAL_OFFICIAL',
  'DIAGNOSTICS',
  'PRESCRIPTION',
  'INSURANCE',
] as const;

const UPLOAD_CATEGORY_CODES = [
  'PASSPORT',
  'VISA',
  'MEDICAL_REPORT',
  'PRESCRIPTION',
  'INSURANCE',
  'FRRO_REGISTRATION',
] as const;

const PRE_TRAVEL_DOCS = [
  { key: 'PASSPORT', roleKey: 'patientUpload', uploadable: true },
  { key: 'VISA_INVITATION_LETTER', roleKey: 'hospitalIssued', uploadable: false },
  { key: 'PROFORMA_INVOICE', roleKey: 'hospitalIssued', uploadable: false },
  { key: 'MEDICAL_REPORT', roleKey: 'patientUpload', uploadable: true },
  { key: 'VISA', roleKey: 'patientUpload', uploadable: true },
] as const;

const DISCHARGE_RETURN_DOCS = [
  { key: 'DISCHARGE_SUMMARY', roleKey: 'hospitalIssued', uploadable: false },
  { key: 'PRESCRIPTION', roleKey: 'patientOrHospital', uploadable: true },
  { key: 'FIT_TO_FLY_CERTIFICATE', roleKey: 'hospitalIssued', uploadable: false },
  { key: 'FRRO_REGISTRATION', roleKey: 'coordinatorOrHospital', uploadable: true },
] as const;

const DISCHARGE_PHASE_STATUSES = new Set([
  'POST_TREATMENT',
  'OUTPATIENT_RECUPERATION',
  'FIT_TO_FLY_CLEARED',
  'REMOTE_REHAB',
  'CLOSED',
]);

export default function DocumentVaultPage() {
  const locale = useLocale();
  const t = useTranslations('patient.documents');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const categoryFilters = useMemo(
    () => CATEGORY_FILTER_IDS.map((id) => ({ id, label: t(`filters.${id}`) })),
    [t]
  );

  const uploadCategoryOptions: SelectOption[] = useMemo(
    () =>
      UPLOAD_CATEGORY_CODES.map((code) => ({
        value: code,
        label: t(`uploadOptions.${code}.label`),
        description: t(`uploadOptions.${code}.desc`),
      })),
    [t]
  );

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [passportExpiry, setPassportExpiry] = useState<string | null>(null);
  const [travelLogistics, setTravelLogistics] = useState<TravelLogisticsPayload | null>(null);
  const [activeVaultTab, setActiveVaultTab] = useState<'documents' | 'travel'>('documents');
  const [checklistTab, setChecklistTab] = useState<'PRE_TRAVEL' | 'DISCHARGE_RETURN'>('PRE_TRAVEL');
  const hasAutoSelectedTabRef = useRef(false);

  const [selectedCategory, setSelectedCategory] = useState('PASSPORT');
  const [fileToUpload, setFileToUpload] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isChecklistOpen, setIsChecklistOpen] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [activeCategoryFilter, setActiveCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropzoneBtnRef = useRef<HTMLButtonElement>(null);

  const fetchDocuments = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [docsRes, casesRes] = await Promise.all([
        fetch('/api/v1/patient/documents'),
        fetch('/api/v1/patient/cases'),
      ]);
      const data = await docsRes.json();
      if (docsRes.ok && data.success && data.data) {
        setDocuments(data.data.documents || []);
      } else {
        setLoadError(data?.error?.message || '__LOAD_FAILED__');
      }

      if (casesRes.ok) {
        const casesJson = await casesRes.json();
        const casesList = Array.isArray(casesJson?.data?.cases) ? casesJson.data.cases : [];
        const targetCase =
          casesList.find((c: { status: string }) => c.status !== 'CLOSED') || casesList[0];

        if (targetCase?.id) {
          setActiveCaseId(targetCase.id);
          if (!hasAutoSelectedTabRef.current) {
            hasAutoSelectedTabRef.current = true;
            if (DISCHARGE_PHASE_STATUSES.has(targetCase.status)) {
              setChecklistTab('DISCHARGE_RETURN');
            }
          }

          const lifecycleRes = await fetch(`/api/v1/cases/${targetCase.id}/lifecycle`);
          if (lifecycleRes.ok) {
            const lifecycleJson = await lifecycleRes.json();
            const snapshot = lifecycleJson?.data;
            if (snapshot) {
              setTravelLogistics(snapshot.travelLogistics ?? null);
              setPassportExpiry(snapshot.case?.patient?.passportExpiry ?? null);
            }
          } else if (targetCase.travelLogistics) {
            setTravelLogistics(targetCase.travelLogistics);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load documents list', err);
      setLoadError('__LOAD_NET__');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchDocuments();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchDocuments]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const syncFromHash = () => {
      if (window.location.hash === '#travel-concierge') {
        setActiveVaultTab('travel');
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          document.getElementById('travel-concierge')?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 60);
      }
    };

    const initTimer = setTimeout(syncFromHash, 0);
    window.addEventListener('hashchange', syncFromHash);
    return () => {
      clearTimeout(initTimer);
      if (scrollTimer) clearTimeout(scrollTimer);
      window.removeEventListener('hashchange', syncFromHash);
    };
  }, []);

  useEffect(() => {
    if (isLoading || activeVaultTab !== 'travel' || typeof window === 'undefined') return;
    if (window.location.hash === '#travel-concierge') {
      const timer = setTimeout(() => {
        document.getElementById('travel-concierge')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 50);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isLoading, activeVaultTab]);

  const handleSelectChecklistCategory = (categoryKey: string) => {
    setActiveVaultTab('documents');
    if ((UPLOAD_CATEGORY_CODES as readonly string[]).includes(categoryKey)) {
      setSelectedCategory(categoryKey);
    }
    setIsUploadModalOpen(true);
    setTimeout(() => {
      dropzoneBtnRef.current?.focus();
    }, 80);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFileToUpload(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFileToUpload(e.target.files[0]);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileToUpload) {
      toast.error(t('validationNoFile'), t('validationErrorTitle'));
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', fileToUpload);
      formData.append('category', selectedCategory);

      const res = await fetch('/api/v1/patient/documents', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          t('uploadSuccessToast', { name: fileToUpload.name }),
          t('uploadSuccessTitle')
        );
        setFileToUpload(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIsUploadModalOpen(false);
        void fetchDocuments();
      } else {
        toast.error(
          translateApiError(data.error, tErrors, t('uploadFailed')),
          t('uploadFailedTitle')
        );
      }
    } catch {
      toast.error(t('uploadNetworkError'), t('connectionErrorTitle'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/v1/patient/documents?id=${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        toast.success(
          t('deleteSuccessToast', { name: deleteTarget.name }),
          t('deleteSuccessTitle')
        );
        setDocuments((prev) => prev.filter((d) => d.id !== deleteTarget.id));
        setDeleteTarget(null);
      } else {
        toast.error(
          translateApiError(data.error, tErrors, t('deleteFailed')),
          t('deleteFailedTitle')
        );
      }
    } catch {
      toast.error(t('deleteNetworkError'), t('connectionErrorTitle'));
    } finally {
      setIsDeleting(false);
    }
  };

  const activeChecklistDocs = useMemo(
    () => (checklistTab === 'DISCHARGE_RETURN' ? DISCHARGE_RETURN_DOCS : PRE_TRAVEL_DOCS),
    [checklistTab]
  );

  const readinessMetrics = useMemo(() => {
    const verifiedOrIssued = documents.filter(
      (d) => d.verificationStatus === 'VERIFIED' || d.verificationStatus === 'ISSUED_BY_HOSPITAL'
    );
    const pendingReview = documents.filter((d) => d.verificationStatus === 'PENDING');
    const uploadedCategories = new Set(verifiedOrIssued.map((d) => d.category));
    const pendingCategories = new Set(pendingReview.map((d) => d.category));

    let count = 0;
    let pendingCount = 0;
    activeChecklistDocs.forEach((req) => {
      if (uploadedCategories.has(req.key)) count++;
      else if (pendingCategories.has(req.key)) pendingCount++;
    });

    const percent = Math.round((count / activeChecklistDocs.length) * 100);
    return { count, pendingCount, total: activeChecklistDocs.length, percent, uploadedCategories, pendingCategories };
  }, [documents, activeChecklistDocs]);

  const rejectedDocuments = useMemo(
    () => documents.filter((d) => d.verificationStatus === 'REJECTED'),
    [documents]
  );

  const filteredDocuments = useMemo(() => {
    return documents.filter((doc) => {
      if (!matchesPatientDocumentCategoryFilter(doc.category, activeCategoryFilter)) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const catLabel = localizeEnumLabel(doc.category, tEnums, 'label').toLowerCase();
        const fallbackLabel = (DOCUMENT_CATEGORY_LABELS[doc.category] || '').toLowerCase();
        return doc.fileName.toLowerCase().includes(q) || catLabel.includes(q) || fallbackLabel.includes(q);
      }

      return true;
    });
  }, [documents, activeCategoryFilter, searchQuery, tEnums]);

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'ISSUED_BY_HOSPITAL':
        return <Badge variant="info" dot>{t('statusBadges.ISSUED_BY_HOSPITAL')}</Badge>;
      case 'VERIFIED':
        return <Badge variant="success" dot>{t('statusBadges.VERIFIED')}</Badge>;
      case 'REJECTED':
        return <Badge variant="danger" dot>{t('statusBadges.REJECTED')}</Badge>;
      default:
        return <Badge variant="warning" dot>{t('statusBadges.PENDING')}</Badge>;
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-16 rounded-lg bg-surface-200/70 animate-pulse" />
        <div className="h-36 rounded-lg bg-white border border-surface-200 animate-pulse" />
        <div className="h-64 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10 animate-fade-in">
      {/* ─── Clean Flat Page Header with Upload Action ────────── */}
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setIsUploadModalOpen(true);
            }}
          >
            <UploadCloud className="w-4 h-4" aria-hidden="true" />
            <span>{tActions('upload')}</span>
          </Button>
        }
      />

      {/* Error Recovery Banner */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold">{t('loadErrorHeading')}</h2>
              <p className="text-xs text-danger-800 mt-0.5">
                {loadError === '__LOAD_NET__'
                  ? t('loadNetworkError')
                  : loadError === '__LOAD_FAILED__'
                  ? t('loadErrorFallback')
                  : translateApiError(loadError, tErrors, t('loadErrorFallback'))}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchDocuments()}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retryBtn')}</span>
          </Button>
        </div>
      )}

      {/* 2-Tab Progressive Disclosure */}
      <Tabs
        tabs={[
          {
            id: 'documents',
            label: t('tabDocuments'),
            icon: <FolderLock className="w-4 h-4" aria-hidden="true" />,
            badge: rejectedDocuments.length > 0 ? rejectedDocuments.length : undefined,
          },
          {
            id: 'travel',
            label: t('tabTravel'),
            icon: <Plane className="w-4 h-4" aria-hidden="true" />,
          },
        ]}
        activeTab={activeVaultTab}
        onChange={(tabId) => setActiveVaultTab(tabId as 'documents' | 'travel')}
      />

      {activeVaultTab === 'documents' && (
        <TabPanel className="space-y-6">
          {/* Rejected Document Action Banner */}
          {rejectedDocuments.length > 0 && (
            <div
              role="alert"
              className="p-4 rounded-lg border border-danger-200 bg-danger-50 text-danger-900 space-y-3"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-[15px] font-semibold">
                    {t('rejectedBannerTitle', { count: rejectedDocuments.length })}
                  </h2>
                  <p className="text-xs font-normal text-danger-800 mt-0.5">
                    {t('rejectedBannerDesc', { count: rejectedDocuments.length })}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {rejectedDocuments.map((rej) => (
                  <div
                    key={rej.id}
                    className="p-3 rounded-md bg-white border border-danger-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-surface-900">
                          {localizeEnumLabel(rej.category, tEnums, 'label')}
                        </span>
                        <span className="text-xs text-surface-500 truncate">{rej.fileName}</span>
                      </div>
                      <p className="text-xs font-normal text-danger-800 mt-0.5">
                        {rej.verificationNotes
                          ? rej.verificationNotes
                          : t('rejectedDefaultNote')}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => handleSelectChecklistCategory(rej.category)}
                      className="self-start sm:self-auto shrink-0"
                    >
                      {t('replaceDocumentBtn')}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Compact Collapsible Readiness Summary Bar */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                  {checklistTab === 'PRE_TRAVEL' ? t('preTravelTitle') : t('dischargePackTitle')}
                </h2>
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-surface-50 border border-surface-200 text-xs">
                  <span className="font-semibold text-surface-900 tabular-nums">
                    {t('verifiedProgress', {
                      count: readinessMetrics.count,
                      total: readinessMetrics.total,
                    })}
                    {readinessMetrics.pendingCount > 0
                      ? t('pendingSuffix', { pendingCount: readinessMetrics.pendingCount })
                      : ''}
                  </span>
                  <div className="w-16 h-1.5 bg-surface-200 rounded-full overflow-hidden hidden sm:block">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-300"
                      style={{ width: `${readinessMetrics.percent}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="tablist"
                  aria-label={t('checklistAria')}
                  className="inline-flex p-0.5 bg-surface-100 border border-surface-200 rounded-md"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={checklistTab === 'PRE_TRAVEL'}
                    onClick={() => setChecklistTab('PRE_TRAVEL')}
                    className={`min-h-11 px-2.5 rounded-md text-xs font-medium transition-colors ${
                      checklistTab === 'PRE_TRAVEL'
                        ? 'bg-white text-surface-900 shadow-2xs'
                        : 'text-surface-600 hover:text-surface-900'
                    }`}
                  >
                    {t('preTravelTabBtn')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={checklistTab === 'DISCHARGE_RETURN'}
                    onClick={() => setChecklistTab('DISCHARGE_RETURN')}
                    className={`min-h-11 px-2.5 rounded-md text-xs font-medium transition-colors ${
                      checklistTab === 'DISCHARGE_RETURN'
                        ? 'bg-white text-surface-900 shadow-2xs'
                        : 'text-surface-600 hover:text-surface-900'
                    }`}
                  >
                    {t('dischargeTabBtn')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsChecklistOpen((prev) => !prev)}
                  aria-expanded={isChecklistOpen}
                  aria-controls="readiness-checklist-strip"
                  aria-label={
                    isChecklistOpen
                      ? t.has('collapseChecklistAria')
                        ? t('collapseChecklistAria')
                        : 'Collapse readiness checklist'
                      : t.has('expandChecklistAria')
                      ? t('expandChecklistAria')
                      : 'Expand readiness checklist'
                  }
                  className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-md border border-surface-200 bg-white hover:bg-surface-50 text-surface-600 hover:text-surface-900 transition-colors"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-150 ${
                      isChecklistOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            {isChecklistOpen && (
              <div
                id="readiness-checklist-strip"
                className={`px-4 py-3 bg-surface-50/60 border-t border-surface-200 grid grid-cols-1 sm:grid-cols-2 ${
                  checklistTab === 'PRE_TRAVEL' ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
                } gap-2`}
              >
                {activeChecklistDocs.map((doc) => {
                  const isVerified = readinessMetrics.uploadedCategories.has(doc.key);
                  const isPending = !isVerified && readinessMetrics.pendingCategories.has(doc.key);
                  const canQuickSelect = !isVerified && doc.uploadable;
                  const docLabel = localizeEnumLabel(doc.key, tEnums, 'label');

                  if (canQuickSelect) {
                    return (
                      <button
                        key={doc.key}
                        type="button"
                        onClick={() => handleSelectChecklistCategory(doc.key)}
                        className={`min-h-11 px-3 py-2 rounded-md border text-start flex items-center justify-between gap-2 transition-colors ${
                          isPending
                            ? 'border-info-200 bg-white hover:bg-info-50/60'
                            : 'border-warning-200 bg-white hover:bg-warning-50/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isPending ? (
                            <Clock className="w-3.5 h-3.5 text-info-700 shrink-0" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-warning-600 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <span className="text-xs font-medium text-surface-900 block truncate">
                              {docLabel}
                            </span>
                            <span className="text-xs text-surface-500 block truncate">
                              {isPending ? t('awaitingReviewStatus') : t(`roles.${doc.roleKey}`)}
                            </span>
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-primary-700 shrink-0">
                          {tActions('upload')}
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={doc.key}
                      className={`min-h-11 px-3 py-2 rounded-md border flex items-center justify-between gap-2 ${
                        isVerified
                          ? 'bg-white/80 border-surface-200'
                          : 'bg-white border-surface-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isVerified ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <span className="text-xs font-medium text-surface-900 block truncate">
                            {docLabel}
                          </span>
                          <span className="text-xs text-surface-500 block truncate">
                            {isVerified
                              ? t('verifiedStatus')
                              : isPending
                              ? t('awaitingReviewStatus')
                              : t('issuedByHospitalStatus')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

      {/* Vault Explorer & Filters */}
      <div className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div
            role="group"
            aria-label={t('filterAria')}
            className="edge-fade-scroller flex items-center gap-1.5"
          >
            {categoryFilters.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={activeCategoryFilter === cat.id}
                onClick={() => setActiveCategoryFilter(cat.id)}
                className={`min-h-11 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
                  activeCategoryFilter === cat.id
                    ? 'bg-primary-50 text-primary-900 border-primary-300'
                    : 'bg-white text-surface-600 hover:bg-surface-50 border-surface-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative flex-1 sm:flex-initial">
              <Search
                className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-56 min-h-11 ps-9 pe-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div
              role="group"
              aria-label={t('layoutAria')}
              className="flex items-center bg-surface-100 p-0.5 rounded-md border border-surface-200 shrink-0"
            >
              <button
                type="button"
                aria-label={t('gridViewAria')}
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`w-11 h-11 rounded flex items-center justify-center transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-surface-900 shadow-2xs'
                    : 'text-surface-500 hover:text-surface-900'
                }`}
              >
                <LayoutGrid className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t('tableViewAria')}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`w-11 h-11 rounded flex items-center justify-center transition-colors ${
                  viewMode === 'table'
                    ? 'bg-white text-surface-900 shadow-2xs'
                    : 'text-surface-500 hover:text-surface-900'
                }`}
              >
                <TableIcon className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Files Grid / Table */}
        {filteredDocuments.length === 0 ? (
          <Card className="p-10 text-center space-y-2.5">
            <div className="w-10 h-10 rounded-md bg-surface-100 text-surface-500 border border-surface-200 flex items-center justify-center mx-auto">
              <FolderLock className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-surface-900">{t('emptyTitle')}</h3>
            <p className="text-xs text-surface-500 max-w-sm mx-auto">
              {searchQuery ? t('emptySearchDesc') : t('emptyNoSearchDesc')}
            </p>
          </Card>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredDocuments.map((doc) => (
              <Card
                key={doc.id}
                hover
                className="p-4 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-9 h-9 bg-surface-100 rounded-md text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" aria-hidden="true" />
                    </div>
                    {renderStatusBadge(doc.verificationStatus)}
                  </div>

                  <div>
                    <span className="text-xs font-medium text-surface-500">
                      {localizeEnumLabel(doc.category, tEnums, 'label')}
                    </span>
                    <h3
                      className="text-sm font-medium text-surface-900 truncate mt-0.5"
                      title={doc.fileName}
                    >
                      {doc.fileName}
                    </h3>
                    <p className="text-xs text-surface-500 mt-0.5 tabular-nums">
                      {formatFileSize(doc.fileSize)} • {formatLocalizedDate(doc.createdAt, locale, 'short')}
                    </p>
                  </div>

                  {doc.verificationNotes && (
                    <div className="p-2.5 bg-surface-50 rounded-md border border-surface-200 text-xs text-surface-600">
                      <span className="font-medium text-surface-800">{t('noteLabel')}</span>{' '}
                      {doc.verificationNotes}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-surface-100 flex items-center justify-between gap-2">
                  <a
                    href={doc.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 text-xs font-medium transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('downloadBtn')}</span>
                  </a>

                  {canPatientDeleteDocument(doc.verificationStatus) && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ id: doc.id, name: doc.fileName })}
                      className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md transition-colors"
                      aria-label={t('deleteDocAria', { name: doc.fileName })}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <Card padding="none" className="overflow-hidden">
            <Table tabIndex={0} role="region" aria-label={t('tableAria')}>
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead>{t('colDocName')}</TableHead>
                  <TableHead>{t('colCategory')}</TableHead>
                  <TableHead>{t('colStatus')}</TableHead>
                  <TableHead>{t('colSize')}</TableHead>
                  <TableHead>{t('colUploaded')}</TableHead>
                  <TableHead align="end">{t('colActions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-surface-100">
                {filteredDocuments.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell dataLabel={t('colDocName')} className="py-3.5 font-medium text-surface-900">
                      <div className="flex items-center gap-2">
                        <FileText
                          className="w-4 h-4 text-surface-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate max-w-xs">{doc.fileName}</span>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colCategory')} className="py-3.5 text-surface-600">
                      {localizeEnumLabel(doc.category, tEnums, 'label')}
                    </TableCell>
                    <TableCell dataLabel={t('colStatus')} className="py-3.5">
                      {renderStatusBadge(doc.verificationStatus)}
                    </TableCell>
                    <TableCell dataLabel={t('colSize')} numeric className="py-3.5 text-surface-500">
                      {formatFileSize(doc.fileSize)}
                    </TableCell>
                    <TableCell dataLabel={t('colUploaded')} numeric className="py-3.5 text-surface-500">
                      {formatLocalizedDate(doc.createdAt, locale, 'short')}
                    </TableCell>
                    <TableCell dataLabel={t('colActions')} align="end" className="py-3.5">
                      <RowActionsMenu
                        ariaLabel={`${t('colActions')} — ${doc.fileName}`}
                        items={[
                          {
                            key: 'download',
                            label: t('downloadDocAria', { name: doc.fileName }),
                            href: doc.fileUrl,
                            external: true,
                            icon: <Download className="w-4 h-4 text-primary-600" />,
                            variant: 'primary',
                          },
                          ...(canPatientDeleteDocument(doc.verificationStatus)
                            ? [
                                {
                                  key: 'delete',
                                  label: t('deleteDocAria', { name: doc.fileName }),
                                  icon: <Trash2 className="w-4 h-4 text-danger-600" />,
                                  variant: 'danger' as const,
                                  dividerBefore: true,
                                  onClick: () => setDeleteTarget({ id: doc.id, name: doc.fileName }),
                                } satisfies RowActionItem,
                              ]
                            : []),
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </div>
        </TabPanel>
      )}

      {activeVaultTab === 'travel' && (
        <TabPanel>
          {/* Visa, MED-X Attendant & Travel Concierge Vault */}
          <VisaAndTravelConciergeCard
            caseId={activeCaseId}
            passportExpiry={passportExpiry}
            travelLogistics={travelLogistics}
            role="PATIENT"
            onSaved={(snapshot) => {
              const updatedLogistics = snapshot.travelLogistics as TravelLogisticsPayload | undefined;
              const updatedCase = snapshot.case as { patient?: { passportExpiry?: string | null } } | undefined;
              if (updatedLogistics !== undefined) {
                setTravelLogistics(updatedLogistics);
              }
              if (updatedCase?.patient?.passportExpiry !== undefined) {
                setPassportExpiry(updatedCase.patient.passportExpiry);
              }
            }}
          />
        </TabPanel>
      )}

      {/* Progressive Disclosure Upload Document Modal */}
      <Modal
        open={isUploadModalOpen}
        onClose={() => {
          if (!isUploading) {
            setIsUploadModalOpen(false);
          }
        }}
        preventClose={isUploading}
        title={t('uploadCardTitle')}
        subtitle={t('uploadCardSubtitle')}
        icon={<UploadCloud className="w-4 h-4" />}
        maxWidth="lg"
      >
        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <Select
            label={t('documentTypeLabel')}
            options={uploadCategoryOptions}
            value={selectedCategory}
            onChange={setSelectedCategory}
            helperText={t('documentTypeHelper')}
          />

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-surface-700 block">
              {t('documentFileLabel')}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              aria-label={t('documentFileLabel')}
              onChange={handleFileChange}
              accept=".jpg,.jpeg,.png,.pdf"
              className="sr-only"
              tabIndex={-1}
            />
            <p role="status" aria-live="polite" className="sr-only">
              {isUploading
                ? t('uploadingBtn')
                : fileToUpload
                ? t('readyToUpload', {
                    size: `${fileToUpload.name} (${formatFileSize(fileToUpload.size)})`,
                  })
                : ''}
            </p>

            {fileToUpload ? (
              <div
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                className="border border-primary-300 bg-primary-50/40 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-md bg-white border border-surface-200 text-primary-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-surface-900 truncate">
                      {fileToUpload.name}
                    </p>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {t('readyToUpload', { size: formatFileSize(fileToUpload.size) })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {t('changeFileBtn')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setFileToUpload(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-danger-700 hover:bg-danger-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('removeBtn')}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <button
                ref={dropzoneBtnRef}
                type="button"
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`
                  w-full min-h-[124px] border border-dashed rounded-md p-5 text-center cursor-pointer
                  transition-colors flex flex-col items-center justify-center gap-2
                  ${
                    dragActive
                      ? 'border-primary-600 bg-primary-50/50'
                      : 'border-surface-400 hover:border-surface-500 bg-surface-50/50 hover:bg-surface-50'
                  }
                `}
              >
                <div className="w-9 h-9 rounded-md bg-white text-surface-600 border border-surface-200 flex items-center justify-center">
                  <UploadCloud className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <span className="text-xs sm:text-sm font-medium text-surface-900 block">
                    {t('dropzoneTitle')}
                  </span>
                  <span className="text-xs text-surface-500 mt-0.5 block">
                    {t('dropzoneSubtitle')}
                  </span>
                </div>
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsUploadModalOpen(false)}
              disabled={isUploading}
            >
              {tActions('cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={isUploading}
              disabled={isUploading || !fileToUpload}
            >
              <FileCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isUploading ? t('uploadingBtn') : t('uploadBtn')}</span>
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('deleteConfirmTitle')}
        message={
          deleteTarget
            ? t('deleteConfirmMessage', { name: deleteTarget.name })
            : ''
        }
        cancelLabel={t('keepDocBtn')}
        confirmLabel={t('removeDocBtn')}
        variant="danger"
        loading={isDeleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
