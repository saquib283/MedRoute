'use client';

/**
 * Afzal Healthcare — Case Documents Verification & Official Certificate Issuance Panel
 * Reusable across Manager, Admin, and Doctor case workspaces.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef, useId } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  FileText,
  Download,
  CheckCircle2,
  XCircle,
  Clock,
  Building2,
  FilePlus2,
  ChevronDown,
  ChevronUp,
  Upload,
  X,
} from 'lucide-react';

export interface IssueCategoryOption {
  value: string;
  label: string;
}

export interface CaseDocumentsManagerPanelProps {
  caseId: string;
  canVerify?: boolean;
  patientName?: string;
  issueCategories?: IssueCategoryOption[];
  onDocumentIssued?: () => void;
  onOpenFitToFly?: () => void;
}

interface CaseDocumentItem {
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

const DEFAULT_ISSUE_CATEGORY_VALUES = [
  'VISA_INVITATION_LETTER',
  'PROFORMA_INVOICE',
  'MEDICAL_OPINION',
  'FRRO_REGISTRATION',
] as const;

type PendingDocConfirm =
  | { kind: 'APPROVE'; doc: CaseDocumentItem }
  | { kind: 'REJECT'; doc: CaseDocumentItem; reason: string }
  | { kind: 'ISSUE'; category: string; notes: string; file: File | null };

const REGULATORY_APPROVAL_CATEGORIES = new Set([
  'PASSPORT',
  'VISA',
  'VISA_LETTER',
  'FRRO_REGISTRATION',
  'FIT_TO_FLY_CERTIFICATE',
  'DISCHARGE_SUMMARY',
  'INSURANCE',
]);

const REGULATORY_ISSUE_CATEGORIES = new Set([
  'VISA_INVITATION_LETTER',
  'FRRO_REGISTRATION',
  'DISCHARGE_SUMMARY',
]);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CaseDocumentsManagerPanel({
  caseId,
  canVerify = false,
  patientName,
  issueCategories,
  onDocumentIssued,
  onOpenFitToFly,
}: CaseDocumentsManagerPanelProps) {
  const t = useTranslations('clinical.documentsPanel');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [documents, setDocuments] = useState<CaseDocumentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadErrorState, setLoadErrorState] = useState<{
    raw?: unknown;
    fallbackKey: 'loadFailed' | 'networkError';
  } | null>(null);

  // Verification actions
  const [verifyingDocId, setVerifyingDocId] = useState<string | null>(null);
  const [rejectingDocId, setRejectingDocId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Official document issuance form
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('VISA_INVITATION_LETTER');
  const [issueNotes, setIssueNotes] = useState('');
  const [issueFile, setIssueFile] = useState<File | null>(null);
  const [isIssuing, setIsIssuing] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDocConfirm | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeCaseIdRef = useRef(caseId);
  const notesInputId = useId();
  const attachmentInputId = useId();

  const hasFitToFlyOptionRemoved = useMemo(
    () => Boolean(issueCategories?.some((opt) => opt.value === 'FIT_TO_FLY_CERTIFICATE')),
    [issueCategories]
  );

  const resolvedIssueCategories = useMemo(() => {
    const base =
      issueCategories && issueCategories.length > 0
        ? issueCategories.filter((opt) => opt.value !== 'FIT_TO_FLY_CERTIFICATE')
        : DEFAULT_ISSUE_CATEGORY_VALUES.map((value) => ({
            value,
            label: localizeEnumLabel(value, tEnums, 'label'),
          }));
    return base.length > 0
      ? base
      : DEFAULT_ISSUE_CATEGORY_VALUES.map((value) => ({
          value,
          label: localizeEnumLabel(value, tEnums, 'label'),
        }));
  }, [issueCategories, tEnums]);

  const effectiveCategory = useMemo(() => {
    if (resolvedIssueCategories.some((opt) => opt.value === selectedCategory)) {
      return selectedCategory;
    }
    return resolvedIssueCategories[0]?.value || 'VISA_INVITATION_LETTER';
  }, [resolvedIssueCategories, selectedCategory]);

  const fetchDocuments = useCallback(async (targetCaseId: string, isCancelled?: () => boolean) => {
    try {
      setLoadErrorState(null);
      setIsLoading(true);
      const res = await fetch(`/api/v1/cases/${targetCaseId}/documents`);
      const data = await res.json();
      if (isCancelled?.() || activeCaseIdRef.current !== targetCaseId) return;

      if (!res.ok || !data.success) {
        setLoadErrorState({ raw: data, fallbackKey: 'loadFailed' });
        setDocuments([]);
        return;
      }

      setDocuments(data.data?.documents || []);
    } catch (err) {
      if (isCancelled?.() || activeCaseIdRef.current !== targetCaseId) return;
      console.error('Failed to fetch case documents:', err);
      setLoadErrorState({ raw: err, fallbackKey: 'networkError' });
    } finally {
      if (!isCancelled?.() && activeCaseIdRef.current === targetCaseId) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    activeCaseIdRef.current = caseId;
    let cancelled = false;
    const timer = setTimeout(() => {
      setRejectingDocId(null);
      setRejectReason('');
      setShowIssueForm(false);
      setIssueNotes('');
      setIssueFile(null);
      setPendingConfirm(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      void fetchDocuments(caseId, () => cancelled);
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [caseId, fetchDocuments]);

  const handleVerify = async (
    docId: string,
    verificationStatus: 'VERIFIED' | 'REJECTED',
    verificationNotes?: string
  ) => {
    const trimmedNotes = verificationNotes?.trim() || '';
    if (verificationStatus === 'REJECTED' && !trimmedNotes) {
      toast.error(t('toasts.reasonRequired'), t('toasts.reasonRequiredTitle'));
      return;
    }

    const targetCaseId = caseId;
    setVerifyingDocId(docId);
    try {
      const res = await fetch(`/api/v1/documents/${docId}/verify`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verificationStatus,
          verificationNotes: trimmedNotes || null,
        }),
      });

      const data = await res.json();
      if (activeCaseIdRef.current !== targetCaseId) return;
      if (!res.ok || !data.success) {
        toast.error(
          translateApiError(data, tErrors, t('toasts.verifyFailed')),
          t('toasts.verifyFailedTitle')
        );
        return;
      }

      const updatedDoc = data.data?.document as CaseDocumentItem | undefined;
      if (updatedDoc) {
        setDocuments((prev) => prev.map((d) => (d.id === docId ? updatedDoc : d)));
      } else {
        await fetchDocuments(targetCaseId, () => activeCaseIdRef.current !== targetCaseId);
      }

      if (verificationStatus === 'REJECTED') {
        setRejectingDocId(null);
        setRejectReason('');
        toast.success(t('toasts.rejected'), t('toasts.rejectedTitle'));
      } else {
        toast.success(t('toasts.verified'), t('toasts.verifiedTitle'));
      }
    } catch (err) {
      if (activeCaseIdRef.current === targetCaseId) {
        toast.error(
          translateApiError(err, tErrors, t('toasts.verifyNetError')),
          t('toasts.connectionErrorTitle')
        );
      }
    } finally {
      if (activeCaseIdRef.current === targetCaseId) {
        setVerifyingDocId(null);
        setPendingConfirm(null);
      }
    }
  };

  const executeIssueDocument = async (params: {
    category: string;
    notes: string;
    file: File | null;
  }) => {
    const targetCaseId = caseId;
    setIsIssuing(true);
    try {
      const formData = new FormData();
      formData.append('category', params.category);
      if (params.notes.trim()) {
        formData.append('notes', params.notes.trim());
      }
      if (params.file) {
        formData.append('file', params.file);
      }

      const res = await fetch(`/api/v1/cases/${targetCaseId}/documents`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (activeCaseIdRef.current !== targetCaseId) return;
      if (!res.ok || !data.success) {
        toast.error(
          translateApiError(data, tErrors, t('toasts.issueFailed')),
          t('toasts.issueFailedTitle')
        );
        return;
      }

      const docTypeLabel = localizeEnumLabel(params.category, tEnums, 'label');
      toast.success(
        t('toasts.issued', { docType: docTypeLabel }),
        t('toasts.issuedTitle')
      );
      setIssueNotes('');
      setIssueFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setShowIssueForm(false);
      await fetchDocuments(targetCaseId, () => activeCaseIdRef.current !== targetCaseId);
      if (activeCaseIdRef.current === targetCaseId) {
        onDocumentIssued?.();
      }
    } catch (err) {
      if (activeCaseIdRef.current === targetCaseId) {
        toast.error(
          translateApiError(err, tErrors, t('toasts.issueNetError')),
          t('toasts.connectionErrorTitle')
        );
      }
    } finally {
      if (activeCaseIdRef.current === targetCaseId) {
        setIsIssuing(false);
        setPendingConfirm(null);
      }
    }
  };

  const handleIssueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPendingConfirm({
      kind: 'ISSUE',
      category: effectiveCategory,
      notes: issueNotes,
      file: issueFile,
    });
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'ISSUED_BY_HOSPITAL':
        return (
          <span className="inline-flex items-center gap-1 bg-info-50 text-info-700 border border-info-200 px-2 py-0.5 rounded-md text-xs font-medium">
            <Building2 className="w-3 h-3 text-info-700" aria-hidden="true" /> {t('status.ISSUED_BY_HOSPITAL')}
          </span>
        );
      case 'VERIFIED':
        return (
          <span className="inline-flex items-center gap-1 bg-success-50 text-success-700 border border-success-200 px-2 py-0.5 rounded-md text-xs font-medium">
            <CheckCircle2 className="w-3 h-3 text-success-700" aria-hidden="true" /> {t('status.VERIFIED')}
          </span>
        );
      case 'REJECTED':
        return (
          <span className="inline-flex items-center gap-1 bg-danger-50 text-danger-700 border border-danger-200 px-2 py-0.5 rounded-md text-xs font-medium">
            <XCircle className="w-3 h-3 text-danger-700" aria-hidden="true" /> {t('status.REJECTED')}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 bg-warning-50 text-warning-800 border border-warning-200 px-2 py-0.5 rounded-md text-xs font-medium">
            <Clock className="w-3 h-3 text-warning-700" aria-hidden="true" /> {t('status.PENDING')}
          </span>
        );
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-200">
        <div>
          <h3 className="font-semibold text-surface-900 text-sm sm:text-base flex items-center gap-2">
            <FileText className="w-4 h-4 text-surface-500" />
            <span>{t('title')}</span>
          </h3>
          <p className="text-xs text-surface-500 mt-0.5 tabular-nums">
            {documents.length === 1
              ? t('documentsCountOne')
              : t('documentsCountMany', { count: documents.length })}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant={showIssueForm ? 'secondary' : 'primary'}
          onClick={() => setShowIssueForm((prev) => !prev)}
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>{t('issueOfficialBtn')}</span>
          {showIssueForm ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </Button>
      </div>

      {showIssueForm && (
        <form
          onSubmit={handleIssueSubmit}
          className="p-4 rounded-md bg-surface-50 space-y-3 text-xs"
        >
          <Select
            label={t('categoryLabel')}
            value={effectiveCategory}
            onChange={(val) => setSelectedCategory(val)}
            options={resolvedIssueCategories}
            required
          />

          <div
            className={`p-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
              hasFitToFlyOptionRemoved
                ? 'bg-warning-50 border-warning-200 text-warning-900'
                : 'bg-white border-surface-200 text-surface-600'
            }`}
          >
            <span>{t('fitToFlyChecklistRedirect')}</span>
            {onOpenFitToFly && (
              <button
                type="button"
                onClick={() => {
                  setShowIssueForm(false);
                  onOpenFitToFly();
                }}
                className="inline-flex items-center min-h-9 px-2.5 rounded-md border border-surface-300 bg-white text-primary-700 hover:bg-surface-50 font-medium shrink-0"
              >
                {t('openFitToFlyBtn')}
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={notesInputId} className="block text-xs font-semibold text-surface-600">
                {effectiveCategory === 'DISCHARGE_SUMMARY'
                  ? t('dischargeDetailsLabel')
                  : t('notesOptionalLabel')}
              </label>
              {effectiveCategory === 'DISCHARGE_SUMMARY' && (
                <button
                  type="button"
                  onClick={() => setIssueNotes(t('dischargeTemplateLines'))}
                  className="inline-flex items-center min-h-11 px-2 text-xs font-medium text-primary-700 hover:text-primary-800 underline"
                >
                  {t('insertTemplateBtn')}
                </button>
              )}
            </div>
            {effectiveCategory === 'DISCHARGE_SUMMARY' && (
              <p className="text-xs text-surface-500">
                {t('dischargeGuidance')}
              </p>
            )}
            <textarea
              id={notesInputId}
              rows={effectiveCategory === 'DISCHARGE_SUMMARY' ? 5 : 2}
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
              placeholder={
                effectiveCategory === 'DISCHARGE_SUMMARY'
                  ? t('dischargePlaceholder')
                  : t('notesPlaceholder')
              }
              className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={attachmentInputId} className="block text-xs font-semibold text-surface-600">
              {t('attachmentLabel')}
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                id={attachmentInputId}
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => setIssueFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-surface-600 file:me-3 file:py-2 file:px-3 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50"
              />
              {issueFile && (
                <button
                  type="button"
                  onClick={() => {
                    setIssueFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="inline-flex items-center gap-1 min-h-11 px-2 text-xs font-medium text-surface-600 hover:text-danger-700"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" /> {t('clearFile')}
                </button>
              )}
            </div>
            <p className="text-xs text-surface-500 flex items-center gap-1">
              <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
              {t('autoGenerateHint')}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowIssueForm(false)}
              disabled={isIssuing}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" isLoading={isIssuing}>
              {isIssuing ? t('issuing') : t('issueBtn')}
            </Button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-surface-500">
          <div
            role="status"
            className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
          >
            <span className="sr-only">{t('loading')}</span>
          </div>
          <span>{t('loading')}</span>
        </div>
      ) : loadErrorState ? (
        <div className="p-3 rounded-md bg-danger-50 border border-danger-200 text-xs text-danger-800 flex items-center justify-between gap-2">
          <span>
            {translateApiError(loadErrorState.raw, tErrors, t(loadErrorState.fallbackKey))}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void fetchDocuments(caseId)}
          >
            {t('retry')}
          </Button>
        </div>
      ) : documents.length === 0 ? (
        <div className="p-6 text-center rounded-md bg-surface-50 border border-dashed border-surface-300 text-xs text-surface-500">
          {t('empty')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {documents.map((doc) => {
            const isVerifyingThis = verifyingDocId === doc.id;
            const isRejectingThis = rejectingDocId === doc.id;
            const canModerate = canVerify && doc.verificationStatus !== 'ISSUED_BY_HOSPITAL';

            return (
              <div
                key={doc.id}
                className="p-3.5 rounded-md border border-surface-200 bg-surface-50/50 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-surface-100 text-surface-700 border border-surface-200">
                        {localizeEnumLabel(doc.category, tEnums, 'label')}
                      </span>
                      {renderStatusBadge(doc.verificationStatus)}
                    </div>
                    <p className="text-xs font-semibold text-surface-900 truncate" title={doc.fileName}>
                      {doc.fileName}
                    </p>
                    <p className="text-xs text-surface-500 tabular-nums">
                      {formatFileSize(doc.fileSize)} • {formatLocalizedDate(doc.createdAt, locale, 'short')}
                    </p>
                  </div>

                  <a
                    href={doc.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md text-xs font-medium text-surface-700 bg-white border border-surface-400 hover:bg-surface-50 transition-colors shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('download')}</span>
                  </a>
                </div>

                {doc.verificationNotes && (
                  <div className="p-2.5 rounded-md bg-white border border-surface-200 text-xs text-surface-600">
                    <span className="font-medium text-surface-700">{t('notePrefix')}</span>{' '}
                    {doc.verificationNotes}
                  </div>
                )}

                {canModerate && (
                  <div className="pt-2 border-t border-surface-200 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isVerifyingThis || doc.verificationStatus === 'VERIFIED'}
                        onClick={() => setPendingConfirm({ kind: 'APPROVE', doc })}
                        className="text-success-700 border-success-200 hover:bg-success-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('approve')}</span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isVerifyingThis}
                        onClick={() => {
                          if (isRejectingThis) {
                            setRejectingDocId(null);
                            setRejectReason('');
                          } else {
                            setRejectingDocId(doc.id);
                            setRejectReason('');
                          }
                        }}
                        className="text-danger-700 border-danger-200 hover:bg-danger-50"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('reject')}</span>
                      </Button>
                    </div>

                    {isRejectingThis && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          aria-label={t('rejectReasonAria', { fileName: doc.fileName })}
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder={t('rejectReasonPlaceholder')}
                          className="flex-1 min-h-11 px-3 py-1.5 text-xs rounded-md border border-danger-400 bg-white text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-danger-600"
                        />
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            isLoading={isVerifyingThis}
                            disabled={!rejectReason.trim() || isVerifyingThis}
                            onClick={() => {
                              const trimmed = rejectReason.trim();
                              if (!trimmed) {
                                toast.error(t('toasts.reasonRequired'), t('toasts.reasonRequiredTitle'));
                                return;
                              }
                              setPendingConfirm({ kind: 'REJECT', doc, reason: trimmed });
                            }}
                          >
                            {t('confirmReject')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isVerifyingThis}
                            onClick={() => {
                              setRejectingDocId(null);
                              setRejectReason('');
                            }}
                          >
                            {t('cancel')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(() => {
        if (!pendingConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'APPROVE') {
          const doc = pendingConfirm.doc;
          const docTypeLabel = localizeEnumLabel(doc.category, tEnums, 'label');
          const isRegulatory = REGULATORY_APPROVAL_CATEGORIES.has(doc.category);
          const details: ConfirmDialogDetail[] = [
            { label: t('confirmApprove.docTypeLabel'), value: docTypeLabel },
            { label: t('confirmApprove.fileLabel'), value: doc.fileName },
            {
              label: patientName
                ? t('confirmApprove.patientCaseLabel')
                : t('confirmApprove.caseRefLabel'),
              value: patientName ? `${patientName} (${caseId})` : caseId,
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmApprove.title', { docType: docTypeLabel })}
              message={
                doc.category === 'PASSPORT'
                  ? t('confirmApprove.msgPassport')
                  : isRegulatory
                  ? t('confirmApprove.msgRegulatory')
                  : t('confirmApprove.msgGeneral')
              }
              details={details}
              confirmLabel={t('confirmApprove.confirmLabel')}
              variant={isRegulatory ? 'warning' : 'primary'}
              loading={verifyingDocId === doc.id}
              onConfirm={() => void handleVerify(doc.id, 'VERIFIED')}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'REJECT') {
          const doc = pendingConfirm.doc;
          const docTypeLabel = localizeEnumLabel(doc.category, tEnums, 'label');
          const details: ConfirmDialogDetail[] = [
            { label: t('confirmApprove.docTypeLabel'), value: docTypeLabel },
            { label: t('confirmApprove.fileLabel'), value: doc.fileName },
            {
              label: patientName
                ? t('confirmApprove.patientCaseLabel')
                : t('confirmApprove.caseRefLabel'),
              value: patientName ? `${patientName} (${caseId})` : caseId,
            },
            { label: t('confirmRejectModal.reasonLabel'), value: pendingConfirm.reason },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmRejectModal.title', { docType: docTypeLabel })}
              message={t('confirmRejectModal.message')}
              details={details}
              confirmLabel={t('confirmRejectModal.confirmLabel')}
              variant="danger"
              loading={verifyingDocId === doc.id}
              onConfirm={() => void handleVerify(doc.id, 'REJECTED', pendingConfirm.reason)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const docTypeLabel = localizeEnumLabel(pendingConfirm.category, tEnums, 'label');
        const isRegulatoryIssue = REGULATORY_ISSUE_CATEGORIES.has(pendingConfirm.category);
        const details: ConfirmDialogDetail[] = [
          { label: t('confirmIssue.docTypeLabel'), value: docTypeLabel },
          {
            label: t('confirmIssue.attachmentLabel'),
            value: pendingConfirm.file
              ? pendingConfirm.file.name
              : t('confirmIssue.autoGenerated'),
          },
          {
            label: t('confirmIssue.recipientCaseLabel'),
            value: patientName
              ? t('confirmIssue.recipientWithCase', { patientName, caseId })
              : t('confirmIssue.casePrefix', { caseId }),
          },
        ];

        return (
          <ConfirmDialog
            open
            title={t('confirmIssue.title')}
            message={t('confirmIssue.message')}
            details={details}
            confirmLabel={t('confirmIssue.confirmLabel')}
            variant={isRegulatoryIssue ? 'warning' : 'primary'}
            loading={isIssuing}
            onConfirm={() =>
              void executeIssueDocument({
                category: pendingConfirm.category,
                notes: pendingConfirm.notes,
                file: pendingConfirm.file,
              })
            }
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </Card>
  );
}
