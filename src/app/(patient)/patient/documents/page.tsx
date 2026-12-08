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
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Select, SelectOption } from '@/components/ui/Select';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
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
  Table,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileCheck,
  FolderLock,
  Plane,
  RefreshCw,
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

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [activeCategoryFilter, setActiveCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadCardRef = useRef<HTMLDivElement>(null);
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
    setSelectedCategory(categoryKey);
    setTimeout(() => {
      uploadCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      dropzoneBtnRef.current?.focus();
    }, 100);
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
      {/* ─── Clean Flat Page Header with Compact Readiness Meter ────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold text-surface-900 tracking-tight">
            {t('title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>

        <div className="bg-white border border-surface-200 rounded-lg px-4 py-3 shadow-2xs shrink-0 sm:min-w-[230px]">
          <div className="flex items-center justify-between text-xs mb-1.5 gap-3">
            <span className="font-medium text-surface-600">{t('travelClearanceLabel')}</span>
            <span className="font-semibold text-surface-900 tabular-nums">
              {t('verifiedProgress', {
                count: readinessMetrics.count,
                total: readinessMetrics.total,
              })}
              {readinessMetrics.pendingCount > 0
                ? t('pendingSuffix', { pendingCount: readinessMetrics.pendingCount })
                : ''}
            </span>
          </div>
          <div className="w-full h-1.5 bg-surface-150 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary-600 rounded-full transition-[width] duration-300"
              style={{ width: `${readinessMetrics.percent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Error Recovery Banner */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold">{t('loadErrorHeading')}</h2>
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
                  <h2 className="text-sm font-semibold">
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

          {/* Phase-Adaptive Document Checklist */}
          <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-surface-900">
              {checklistTab === 'PRE_TRAVEL' ? t('preTravelTitle') : t('dischargePackTitle')}
            </h2>
            <span className="text-xs text-surface-500">
              {checklistTab === 'PRE_TRAVEL' ? t('preTravelSubtitle') : t('dischargePackSubtitle')}
            </span>
          </div>

          <div
            role="tablist"
            aria-label={t('checklistAria')}
            className="inline-flex p-1 bg-surface-100 border border-surface-200 rounded-md self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={checklistTab === 'PRE_TRAVEL'}
              onClick={() => setChecklistTab('PRE_TRAVEL')}
              className={`min-h-11 px-3 rounded-md text-xs font-medium transition-colors ${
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
              className={`min-h-11 px-3 rounded-md text-xs font-medium transition-colors ${
                checklistTab === 'DISCHARGE_RETURN'
                  ? 'bg-white text-surface-900 shadow-2xs'
                  : 'text-surface-600 hover:text-surface-900'
              }`}
            >
              {t('dischargeTabBtn')}
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            checklistTab === 'PRE_TRAVEL' ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          } gap-3`}
        >
          {activeChecklistDocs.map((doc) => {
            const isVerified = readinessMetrics.uploadedCategories.has(doc.key);
            const isPending = !isVerified && readinessMetrics.pendingCategories.has(doc.key);
            const canQuickSelect = !isVerified && doc.uploadable;
            const roleLabel = t(`roles.${doc.roleKey}`);
            const docLabel = localizeEnumLabel(doc.key, tEnums, 'label');

            if (canQuickSelect) {
              return (
                <button
                  key={doc.key}
                  type="button"
                  onClick={() => handleSelectChecklistCategory(doc.key)}
                  className={`p-3.5 rounded-md border text-left flex flex-col justify-between space-y-2.5 transition-colors min-h-[96px] ${
                    isPending
                      ? 'border-info-200 bg-info-50/40 hover:bg-info-50/80'
                      : 'border-warning-200 bg-warning-50/40 hover:bg-warning-50/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <span className="text-xs text-surface-500">{roleLabel}</span>
                    {isPending ? (
                      <Clock className="w-3.5 h-3.5 text-info-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-warning-600 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-xs font-medium text-surface-900 leading-snug">
                      {docLabel}
                    </h3>
                    <p
                      className={`text-xs font-medium mt-0.5 ${
                        isPending ? 'text-info-800' : 'text-primary-700'
                      }`}
                    >
                      {isPending
                        ? t('awaitingReviewStatus')
                        : doc.key === 'FRRO_REGISTRATION'
                          ? t('optionalManualUpload')
                          : t('selectToUpload')}
                    </p>
                  </div>
                </button>
              );
            }

            return (
              <div
                key={doc.key}
                className={`p-3.5 rounded-md border flex flex-col justify-between space-y-2.5 min-h-[96px] ${
                  isVerified
                    ? 'bg-surface-50 border-surface-200'
                    : 'bg-white border-surface-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-surface-500">{roleLabel}</span>
                  {isVerified ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-medium text-surface-900 leading-snug">
                    {docLabel}
                  </h3>
                  <p className="text-xs text-surface-500 mt-0.5">
                    {isVerified
                      ? t('verifiedStatus')
                      : isPending
                      ? t('awaitingReviewStatus')
                      : t('issuedByHospitalStatus')}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Keyboard-Accessible Document Upload Card */}
      <div ref={uploadCardRef} id="document-upload-section">
        <Card className="p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-surface-900">{t('uploadCardTitle')}</h2>
            <p className="text-xs text-surface-500 mt-0.5">
              {t('uploadCardSubtitle')}
            </p>
          </div>

          <form onSubmit={handleUploadSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="md:col-span-1">
                <Select
                  label={t('documentTypeLabel')}
                  options={uploadCategoryOptions}
                  value={selectedCategory}
                  onChange={setSelectedCategory}
                  helperText={t('documentTypeHelper')}
                />
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <span className="text-xs font-medium text-surface-700 block">{t('documentFileLabel')}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileChange}
                  accept=".jpg,.jpeg,.png,.pdf"
                  className="sr-only"
                  tabIndex={-1}
                />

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
            </div>

            <div className="flex justify-end pt-1">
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
        </Card>
      </div>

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
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-56 min-h-11 pl-9 pr-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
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
                <Table className="w-4 h-4" aria-hidden="true" />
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
            <div
              tabIndex={0}
              role="region"
              aria-label={t('tableAria')}
              className="overflow-x-auto"
            >
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-50 border-b border-surface-200 text-xs font-medium uppercase tracking-wide text-surface-500">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('colDocName')}</th>
                    <th scope="col" className="px-4 py-3">{t('colCategory')}</th>
                    <th scope="col" className="px-4 py-3">{t('colStatus')}</th>
                    <th scope="col" className="px-4 py-3">{t('colSize')}</th>
                    <th scope="col" className="px-4 py-3">{t('colUploaded')}</th>
                    <th scope="col" className="px-4 py-3 text-right">{t('colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100">
                  {filteredDocuments.map((doc) => (
                    <tr key={doc.id} className="hover:bg-surface-50/70 transition-colors">
                      <td className="px-4 py-3.5 font-medium text-surface-900">
                        <div className="flex items-center gap-2">
                          <FileText
                            className="w-4 h-4 text-surface-400 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate max-w-xs">{doc.fileName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-surface-600">
                        {localizeEnumLabel(doc.category, tEnums, 'label')}
                      </td>
                      <td className="px-4 py-3.5">{renderStatusBadge(doc.verificationStatus)}</td>
                      <td className="px-4 py-3.5 text-surface-500 tabular-nums">
                        {formatFileSize(doc.fileSize)}
                      </td>
                      <td className="px-4 py-3.5 text-surface-500 tabular-nums">
                        {formatLocalizedDate(doc.createdAt, locale, 'short')}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <a
                            href={doc.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center w-11 h-11 text-surface-600 hover:text-primary-700 hover:bg-surface-100 rounded-md transition-colors"
                            aria-label={t('downloadDocAria', { name: doc.fileName })}
                          >
                            <Download className="w-4 h-4" aria-hidden="true" />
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
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
