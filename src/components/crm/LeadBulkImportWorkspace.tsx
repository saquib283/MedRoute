'use client';

/**
 * Afzal Healthcare — Dedicated Admin Bulk CSV Leads Import Workspace
 * Parses CSV uploads/paste, previews live per-row Zod validation,
 * gates execution via ConfirmDialog, and displays per-row import outcomes.
 */

import React, { useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { LEAD_SOURCES, createLeadSchema } from '@/lib/validation/leads-crm-schemas';
import {
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  Sparkles,
  Table2,
  Upload,
} from 'lucide-react';

const SUPPORTED_CSV_HEADERS =
  'fullName,nationality,phone,whatsappNumber,email,medicalCondition,specialtyInterest,urgencyLevel,preferredLanguage,source,preferredTravelWindow,estimatedBudgetUsd,hasDiagnosticReports,passportReady';

const SAMPLE_CSV_CONTENT = [
  SUPPORTED_CSV_HEADERS,
  'Dilshod Rakhimov,Uzbekistan,+998901234567,+998901234567,dilshod.r@example.com,"Coronary artery bypass evaluation with angiogram",CARDIOLOGY,URGENT,Uzbek,WHATSAPP,IMMEDIATE_7D,14500,true,true',
  'Amina Al-Mansoor,United Arab Emirates,+971501122334,,amina.m@example.com,"Bilateral knee replacement orthopaedic opinion",ORTHOPEDICS,SEMI_URGENT,Arabic,B2B_PARTNER,WITHIN_30D,12000,true,true',
  'Samuel Ochieng,Kenya,+254712345678,+254712345678,,"Spinal decompression consultation and MRI review",NEUROSURGERY,ROUTINE,English,DOCTOR_REFERRAL,WITHIN_90D,9500,false,true',
].join('\n');

const PREVIEW_LIMIT = 15;

export function parseCsvRecords(rawCsv: string): string[][] {
  const input = rawCsv.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField.trim());
      currentField = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        records.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      records.push(currentRow);
    }
  }

  return records;
}

export function parseCsvToObjects(rawCsv: string): Record<string, string>[] {
  const records = parseCsvRecords(rawCsv);
  if (records.length < 2) return [];
  const headers = records[0];
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < records.length; i += 1) {
    const values = records[i];
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) {
        row[h] = values[idx] ?? '';
      }
    });
    rows.push(row);
  }
  return rows;
}

export function parseCsvBooleanPreview(value: unknown): unknown {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return value;
  const lower = value.trim().toLowerCase();
  if (['true', '1', 'yes'].includes(lower)) return true;
  if (['false', '0', 'no', ''].includes(lower)) return false;
  return value;
}

interface EvaluatedCsvRow {
  rowNumber: number;
  raw: Record<string, string>;
  valid: boolean;
  errorMessage: string | null;
}

export function LeadBulkImportWorkspace() {
  const t = useTranslations('clinical.crm');
  const tErrors = useTranslations('errors');

  const uploadInputId = useId();
  const pasteAreaId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [csvText, setCsvText] = useState('');
  const [csvFilename, setCsvFilename] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importResult, setImportResult] = useState<{
    createdCount: number;
    skippedCount: number;
    errors: Array<{ row: number; error: string }>;
  } | null>(null);

  const parsedRows = useMemo(() => parseCsvToObjects(csvText), [csvText]);

  const evaluatedRows: EvaluatedCsvRow[] = useMemo(
    () =>
      parsedRows.map((row, index) => {
        const normalized: Record<string, unknown> = { ...row };
        normalized.hasDiagnosticReports = parseCsvBooleanPreview(row.hasDiagnosticReports);
        normalized.passportReady = parseCsvBooleanPreview(row.passportReady);
        const parsed = createLeadSchema.safeParse(normalized);
        return {
          rowNumber: index + 1,
          raw: row,
          valid: parsed.success,
          errorMessage: parsed.success ? null : parsed.error.issues[0]?.message || null,
        };
      }),
    [parsedRows]
  );

  const validCount = useMemo(
    () => evaluatedRows.filter((item) => item.valid).length,
    [evaluatedRows]
  );
  const invalidCount = evaluatedRows.length - validCount;
  const previewRows = useMemo(
    () => evaluatedRows.slice(0, PREVIEW_LIMIT),
    [evaluatedRows]
  );

  const isDirty = Boolean(csvText.trim()) && !importing && !importResult;
  useUnsavedChangesGuard(isDirty, t('pipeline.importPage.unsavedWarning'));

  const handleLoadSample = () => {
    setCsvText(SAMPLE_CSV_CONTENT);
    setCsvFilename(null);
    setImportResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleResetCsv = () => {
    setCsvText('');
    setCsvFilename(null);
    setImportResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(typeof reader.result === 'string' ? reader.result : '');
      setImportResult(null);
    };
    reader.readAsText(file);
  };

  const handleRequestImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedRows.length === 0) {
      toast.error(t('pipeline.importModal.emptyCsvError'));
      return;
    }
    setConfirmOpen(true);
  };

  const executeBulkImport = async () => {
    setImporting(true);
    setImportResult(null);
    try {
      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'BULK_IMPORT', rows: parsedRows }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('pipeline.importModal.importFailed')));
        return;
      }

      setImportResult(json.data);
      toast.success(
        t('pipeline.importModal.importSuccess', {
          created: json.data.createdCount,
          skipped: json.data.skippedCount,
        }),
        t('pipeline.importModal.importCompleteTitle')
      );
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.importModal.importNetError')));
    } finally {
      setImporting(false);
      setConfirmOpen(false);
    }
  };

  const confirmDetails: ConfirmDialogDetail[] = [
    {
      label: t('pipeline.confirmImport.rowsDetectedLabel'),
      value:
        parsedRows.length === 1
          ? t('pipeline.confirmImport.rowsOne')
          : t('pipeline.confirmImport.rowsMany', { count: parsedRows.length }),
    },
    {
      label: t('pipeline.confirmImport.validPreviewLabel'),
      value: t('pipeline.confirmImport.validPreviewValue', {
        valid: validCount,
        total: parsedRows.length,
      }),
    },
    {
      label: t('pipeline.confirmImport.sourceFileLabel'),
      value: csvFilename || t('pipeline.importModal.pastedSource'),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pipeline.importPage.title')}
        subtitle={t('pipeline.importPage.subtitle')}
        breadcrumbs={[
          { label: t('pipeline.importPage.adminCrumb'), href: '/admin/dashboard' },
          { label: t('pipeline.importPage.directoryCrumb'), href: '/admin/leads' },
          { label: t('pipeline.importPage.title') },
        ]}
        actions={
          <Link
            href="/admin/leads"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('pipeline.importPage.backBtn')}</span>
          </Link>
        }
      />

      <form onSubmit={handleRequestImport} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Content Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Required CSV Columns & Sample Template */}
          <FormSectionCard
            icon={<FileSpreadsheet className="w-4 h-4" />}
            title={t('pipeline.importPage.templateSection')}
            description={t('pipeline.importPage.templateDesc')}
            headerActions={
              <>
                <Button type="button" variant="secondary" size="sm" onClick={handleLoadSample}>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('pipeline.importPage.downloadSampleBtn')}</span>
                </Button>
                {csvText.trim().length > 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={handleResetCsv}>
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('pipeline.importPage.resetBtn')}</span>
                  </Button>
                )}
              </>
            }
          >
            <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 text-xs text-surface-600 space-y-1.5">
              <p className="font-semibold text-surface-800">
                {t('pipeline.importModal.headersHeading')}
              </p>
              <p className="font-mono text-xs break-all text-surface-700">
                {SUPPORTED_CSV_HEADERS}
              </p>
            </div>
          </FormSectionCard>

          {/* 2. Upload CSV File or Paste Data */}
          <FormSectionCard
            icon={<Upload className="w-4 h-4" />}
            title={t('pipeline.importPage.uploadSection')}
            description={t('pipeline.importPage.uploadDesc')}
          >
            <div>
              <label
                htmlFor={uploadInputId}
                className="block text-[13px] font-medium text-surface-700 mb-1.5"
              >
                {t('pipeline.importModal.uploadLabel')}
              </label>
              <input
                ref={fileInputRef}
                id={uploadInputId}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileUpload}
                className="block w-full text-xs text-surface-600 file:me-3 file:py-2 file:px-3 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50 min-h-11"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={pasteAreaId}
                className="block text-[13px] font-medium text-surface-700"
              >
                {parsedRows.length === 1
                  ? t('pipeline.importModal.pasteLabelOne')
                  : t('pipeline.importModal.pasteLabelMany', { count: parsedRows.length })}
              </label>
              <textarea
                id={pasteAreaId}
                rows={8}
                value={csvText}
                onChange={(e) => {
                  const val = e.target.value;
                  setCsvText(val);
                  if (!val.trim()) setCsvFilename(null);
                  setImportResult(null);
                }}
                placeholder={`fullName,nationality,phone,medicalCondition,source\nDilshod Rakhimov,Uzbekistan,+998901234567,Coronary bypass evaluation,WHATSAPP`}
                className="w-full p-3 rounded-md border border-surface-400 hover:border-surface-600 bg-white font-mono text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
              />
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-surface-900">
              {t('pipeline.importPage.summaryTitle')}
            </h2>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-surface-50 border border-surface-200">
                <dt className="text-surface-600">{t('pipeline.importPage.detectedStat')}</dt>
                <dd className="font-semibold text-surface-900 tabular-nums">
                  {parsedRows.length}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-success-50/60 border border-success-200">
                <dt className="text-success-800">{t('pipeline.importPage.readyStat')}</dt>
                <dd className="font-semibold text-success-800 tabular-nums">
                  {validCount}
                </dd>
              </div>
              <div
                className={`flex items-center justify-between gap-2 p-2.5 rounded-md border ${
                  invalidCount > 0
                    ? 'bg-danger-50/60 border-danger-200'
                    : 'bg-surface-50 border-surface-200'
                }`}
              >
                <dt className={invalidCount > 0 ? 'text-danger-800' : 'text-surface-600'}>
                  {t('pipeline.importPage.invalidStat')}
                </dt>
                <dd
                  className={`font-semibold tabular-nums ${
                    invalidCount > 0 ? 'text-danger-800' : 'text-surface-900'
                  }`}
                >
                  {invalidCount}
                </dd>
              </div>
            </dl>
          </Card>

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={importing}
              disabled={importing || parsedRows.length === 0}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>
                {parsedRows.length > 0
                  ? t('pipeline.importModal.importRowsBtn', { count: parsedRows.length })
                  : t('pipeline.importModal.importCsvBtn')}
              </span>
            </Button>

            {csvText.trim().length > 0 && (
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={handleResetCsv}
                disabled={importing}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{t('pipeline.importPage.resetBtn')}</span>
              </Button>
            )}

            <Link
              href="/admin/leads"
              className="w-full min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              <span>{t('pipeline.importPage.backBtn')}</span>
            </Link>
          </Card>
        </div>

        {/* Full-Width Parsed Rows Validation Preview & Outcomes */}
        <div className="col-span-full lg:col-span-12 space-y-6">
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200 flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className="p-2 rounded-md bg-primary-50 text-primary-700 shrink-0"
                  aria-hidden="true"
                >
                  <Table2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-surface-900">
                    {t('pipeline.importPage.previewSection')}
                  </h2>
                  <p className="text-xs text-surface-500 mt-0.5 leading-relaxed">
                    {t('pipeline.importPage.previewDesc')}
                  </p>
                </div>
              </div>

              {evaluatedRows.length > 0 && (
                <Badge
                  variant={validCount === evaluatedRows.length ? 'success' : 'warning'}
                  className="tabular-nums"
                >
                  {t('pipeline.confirmImport.validPreviewValue', {
                    valid: validCount,
                    total: evaluatedRows.length,
                  })}
                </Badge>
              )}
            </div>

            {evaluatedRows.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileSpreadsheet className="w-6 h-6" aria-hidden="true" />}
                  title={t('pipeline.importPage.previewSection')}
                  description={t('pipeline.importPage.noRowsYet')}
                />
              </div>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow hover={false}>
                      <TableHead className="w-16">{t('pipeline.importPage.colRow')}</TableHead>
                      <TableHead>{t('pipeline.importPage.colName')}</TableHead>
                      <TableHead>{t('pipeline.importPage.colNationality')}</TableHead>
                      <TableHead>{t('pipeline.importPage.colPhone')}</TableHead>
                      <TableHead>{t('pipeline.importPage.colSource')}</TableHead>
                      <TableHead>{t('pipeline.importPage.colStatus')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.map((item) => {
                      const rawSource = item.raw.source || 'PHONE_CALL';
                      const sourceLabel = (LEAD_SOURCES as readonly string[]).includes(rawSource)
                        ? t(`sources.${rawSource}`)
                        : rawSource;

                      return (
                        <TableRow key={item.rowNumber} hover={false}>
                          <TableCell numeric dataLabel={t('pipeline.importPage.colRow')} className="tabular-nums text-xs text-surface-500">
                            #{item.rowNumber}
                          </TableCell>
                          <TableCell dataLabel={t('pipeline.importPage.colName')} className="text-xs font-medium text-surface-900">
                            {item.raw.fullName || '—'}
                          </TableCell>
                          <TableCell dataLabel={t('pipeline.importPage.colNationality')} className="text-xs text-surface-700">
                            {item.raw.nationality || '—'}
                          </TableCell>
                          <TableCell dataLabel={t('pipeline.importPage.colPhone')} className="text-xs tabular-nums text-surface-700">
                            {item.raw.phone || item.raw.whatsappNumber || item.raw.email || '—'}
                          </TableCell>
                          <TableCell dataLabel={t('pipeline.importPage.colSource')} className="text-xs text-surface-700">
                            {sourceLabel}
                          </TableCell>
                          <TableCell dataLabel={t('pipeline.importPage.colStatus')} className="text-xs">
                            <div className="space-y-1">
                              <Badge variant={item.valid ? 'success' : 'danger'} size="sm" dot>
                                {item.valid
                                  ? t('pipeline.importPage.rowReady')
                                  : t('pipeline.importPage.rowInvalid')}
                              </Badge>
                              {!item.valid && item.errorMessage && (
                                <p className="text-xs text-danger-700 leading-snug">
                                  {item.errorMessage}
                                </p>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>

                {evaluatedRows.length > PREVIEW_LIMIT && (
                  <div className="px-5 py-3 border-t border-surface-200 bg-surface-50 text-xs text-surface-500 tabular-nums">
                    {t('pipeline.importPage.showingLimit', {
                      shown: PREVIEW_LIMIT,
                      total: evaluatedRows.length,
                    })}
                  </div>
                )}
              </>
            )}
          </Card>

          {/* Import Summary & Row Errors */}
          {importResult && (
            <FormSectionCard
              icon={<CheckCircle2 className="w-4 h-4 text-success-600" />}
              title={t('pipeline.importPage.resultsTitle')}
              headerActions={
                <Link
                  href="/admin/leads"
                  className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 shadow-2xs transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                  <span>{t('pipeline.importPage.backBtn')}</span>
                </Link>
              }
            >
              <div className="p-4 rounded-md bg-surface-50 border border-surface-200 space-y-3 text-xs">
                <p className="font-semibold text-surface-900 tabular-nums">
                  {t('pipeline.importModal.resultSummary', {
                    created: importResult.createdCount,
                    skipped: importResult.skippedCount,
                  })}
                </p>

                {importResult.errors.length > 0 && (
                  <ul className="max-h-56 overflow-y-auto space-y-1.5 text-danger-700 pt-2 border-t border-surface-200">
                    {importResult.errors.map((errItem) => (
                      <li key={errItem.row}>
                        {t('pipeline.importModal.rowError', {
                          row: errItem.row,
                          error: errItem.error,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </FormSectionCard>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        title={t('pipeline.confirmImport.title')}
        message={t('pipeline.confirmImport.message')}
        details={confirmDetails}
        confirmLabel={t('pipeline.confirmImport.confirmBtn')}
        variant="warning"
        loading={importing}
        onConfirm={() => void executeBulkImport()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
