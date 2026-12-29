'use client';

/**
 * Afzal Healthcare — Admin Audit Logs
 * Enhanced with date range, action filter, actor search, and CSV export.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';

interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue: unknown;
  newValue: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor: { fullName: string; role: string; email: string };
}

const KNOWN_ACTIONS = new Set([
  'CREATE',
  'UPDATE',
  'DELETE',
  'DEACTIVATE',
  'ACTIVATE',
  'RESET_PASSWORD',
  'STATUS_CHANGE',
  'REASSIGN',
  'RESOLVE_ESCALATION',
]);
const ACTION_OPTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'DEACTIVATE',
  'ACTIVATE',
  'RESET_PASSWORD',
  'STATUS_CHANGE',
  'REASSIGN',
  'RESOLVE_ESCALATION',
  'EXPORT',
  'BROADCAST_NOTIFICATION',
  'SETTINGS_UPDATE',
  'CAMPAIGN_SEND',
  'TEMPLATE_CREATE',
  'TEMPLATE_UPDATE',
  'TEMPLATE_DELETE',
  'VIEW_PATIENT',
  'VIEW_PATIENT_PROFILE',
  'VIEW_CLINICAL_NOTES',
  'DOWNLOAD_DOCUMENT',
  'EXPORT_PATIENTS',
  'EXPORT_CASES',
  'EXPORT_APPOINTMENTS',
  'EXPORT_LEADS',
  'CONFIGURE_PATHWAY',
  'UPDATE_PATHWAY_STEP',
  'VERIFY_DOCUMENT',
  'ISSUE_DOCUMENT',
  'SIGN_FIT_TO_FLY',
  'SETTLE_BILL',
  'UPDATE_BILL',
  'UPDATE_BOOKING',
  'CREATE_LEAD',
  'UPDATE_LEAD',
  'CONVERT_LEAD',
];
const KNOWN_ENTITIES = new Set([
  'User',
  'Patient',
  'Case',
  'Appointment',
  'Hospital',
  'Doctor',
  'Specialisation',
]);
const ENTITY_OPTIONS = [
  'User',
  'Patient',
  'Case',
  'Appointment',
  'Hospital',
  'Doctor',
  'Specialisation',
  'Hotel',
  'HotelBooking',
  'Lead',
  'ReferralPartner',
  'Invoice',
  'MedicalBill',
  'Payment',
  'PaymentClaim',
  'Document',
  'EmailTemplate',
  'EmailCampaign',
  'Notification',
  'SystemConfig',
  'ExchangeRate',
  'CommissionOverride',
  'CommissionRule',
  'AuditLog',
];

function AuditLogDiff({ oldVal, newVal }: { oldVal: unknown; newVal: unknown }) {
  const t = useTranslations('admin.auditLogs');
  const isObject = (val: unknown): val is Record<string, unknown> =>
    Boolean(val) && typeof val === 'object' && !Array.isArray(val);

  if (!oldVal && !newVal) return <span className="text-surface-500 text-xs">—</span>;

  // Handle primitive values diff
  if (!isObject(oldVal) || !isObject(newVal)) {
    return (
      <div className="text-xs space-y-1">
        {oldVal !== undefined && oldVal !== null && (
          <div className="text-danger-700 bg-danger-50 px-2.5 py-1 rounded-md border border-danger-200 line-through break-words">
            - {String(oldVal)}
          </div>
        )}
        {newVal !== undefined && newVal !== null && (
          <div className="text-success-700 bg-success-50 px-2.5 py-1 rounded-md border border-success-200 font-medium break-words">
            + {String(newVal)}
          </div>
        )}
      </div>
    );
  }

  const oldObj = isObject(oldVal) ? oldVal : {};
  const newObj = isObject(newVal) ? newVal : {};
  // Handle object keys diff
  const allKeys = Array.from(new Set([...Object.keys(oldObj), ...Object.keys(newObj)]));
  const changes = allKeys.map((key) => {
    const o = oldObj[key];
    const n = newObj[key];

    if (JSON.stringify(o) === JSON.stringify(n)) {
      return { key, type: 'unchanged', oldValue: o, newValue: n };
    }
    if (o !== undefined && n === undefined) {
      return { key, type: 'removed', oldValue: o };
    }
    if (o === undefined && n !== undefined) {
      return { key, type: 'added', newValue: n };
    }
    return { key, type: 'modified', oldValue: o, newValue: n };
  });

  return (
    <div className="border border-surface-200 rounded-md overflow-hidden text-xs bg-white divide-y divide-surface-200 w-full">
      <div className="hidden sm:grid sm:grid-cols-3 gap-4 px-3 py-2 bg-surface-100 font-semibold text-surface-600 text-xs">
        <span>{t('diffField')}</span>
        <span>{t('diffBefore')}</span>
        <span>{t('diffAfter')}</span>
      </div>
      {changes.map((c) => {
        if (c.type === 'unchanged') return null;
        return (
          <div key={c.key} className="px-3 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4 items-start">
            <span className="font-mono font-medium text-surface-800 break-words">{c.key}</span>
            <div className="min-w-0 break-words">
              <span className="sm:hidden text-xs font-medium text-surface-500 me-1.5">{t('diffBefore')}:</span>
              {c.oldValue !== undefined ? (
                <span className="inline-block max-w-full break-words px-1.5 py-0.5 rounded bg-danger-50 text-danger-700 border border-danger-200 line-through font-mono">
                  {typeof c.oldValue === 'object' ? JSON.stringify(c.oldValue) : String(c.oldValue)}
                </span>
              ) : (
                <span className="text-surface-300">—</span>
              )}
            </div>
            <div className="min-w-0 break-words">
              <span className="sm:hidden text-xs font-medium text-surface-500 me-1.5">{t('diffAfter')}:</span>
              {c.newValue !== undefined ? (
                <span className="inline-block max-w-full break-words px-1.5 py-0.5 rounded bg-success-50 text-success-700 border border-success-200 font-medium font-mono">
                  {typeof c.newValue === 'object' ? JSON.stringify(c.newValue) : String(c.newValue)}
                </span>
              ) : (
                <span className="text-surface-300">—</span>
              )}
            </div>
          </div>
        );
      })}
      {changes.every(c => c.type === 'unchanged') && (
        <div className="p-3 text-center text-surface-500">{t('diffNoChanges')}</div>
      )}
    </div>
  );
}

export default function AdminAuditLogsPage() {
  const locale = useLocale();
  const t = useTranslations('admin.auditLogs');
  const tEnums = useTranslations('enums');

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [actorSearch, setActorSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    fetch('/api/v1/auth/me').then(r => r.json()).then(d => {
      if (d.success) setIsSuperAdmin(d.data?.user?.role === 'ADMIN');
    }).catch(() => {});
  }, []);

  const fetchLogs = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (entityFilter) params.set('entityType', entityFilter);
      if (actionFilter) params.set('action', actionFilter);
      if (actorSearch) params.set('actorSearch', actorSearch);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      const res = await fetch(`/api/v1/admin/audit-logs?${params}`);
      const data = await res.json();
      if (data.success) { setLogs(data.data.logs); setPagination(data.data.pagination); }
    } catch (err) { console.error(err); } finally { setLoading(false); }
  }, [entityFilter, actionFilter, actorSearch, dateFrom, dateTo]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  const handleExport = () => {
    const params = new URLSearchParams();
    if (entityFilter) params.set('entityType', entityFilter);
    if (actionFilter) params.set('action', actionFilter);
    if (actorSearch) params.set('actorSearch', actorSearch);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    window.open(`/api/v1/admin/audit-logs/export?${params}`, '_blank');
    toast.success(t('exportStartedToast'));
  };

  const clearFilters = () => {
    setEntityFilter('');
    setActionFilter('');
    setActorSearch('');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters = entityFilter || actionFilter || actorSearch || dateFrom || dateTo;

  const getActionLabel = (a: string) =>
    KNOWN_ACTIONS.has(a) ? t(`actions.${a}`) : localizeEnumLabel(a, tEnums, 'label');
  const getEntityLabel = (e: string) =>
    KNOWN_ENTITIES.has(e) ? t(`entities.${e}`) : e.replace(/([a-z])([A-Z])/g, '$1 $2');

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-600 mt-1">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/compliance"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('backComplianceBtn')}
          </Link>
          {isSuperAdmin && (
            <Button variant="secondary" onClick={handleExport} className="min-h-11">{t('exportCsvBtn')}</Button>
          )}
        </div>
      </div>

      <Card padding="sm" className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            aria-label={t('searchAria')}
            placeholder={t('searchPlaceholder')}
            value={actorSearch}
            onChange={(e) => setActorSearch(e.target.value)}
            className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
          />
          <Select
            value={entityFilter}
            onChange={setEntityFilter}
            options={[
              { value: '', label: t('allEntities') },
              ...ENTITY_OPTIONS.map((e) => ({ value: e, label: getEntityLabel(e) }))
            ]}
            placeholder={t('allEntities')}
            className="w-full sm:w-48"
          />
          <Select
            value={actionFilter}
            onChange={setActionFilter}
            options={[
              { value: '', label: t('allActions') },
              ...ACTION_OPTIONS.map((a) => ({ value: a, label: getActionLabel(a) }))
            ]}
            placeholder={t('allActions')}
            className="w-full sm:w-48"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3 items-center">
          <div className="w-full sm:w-48">
            <DatePicker label={t('fromDateLabel')} value={dateFrom} onChange={setDateFrom} placeholder={t('fromDatePlaceholder')} />
          </div>
          <div className="w-full sm:w-48">
            <DatePicker label={t('toDateLabel')} value={dateTo} onChange={setDateTo} placeholder={t('toDatePlaceholder')} />
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="text-surface-500 sm:mt-5">{t('clearFiltersBtn')}</Button>
          )}
        </div>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16"><div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : (
          <div className="divide-y divide-surface-200">
            {logs.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-surface-500">
                {t('emptyText')} {hasFilters ? t('emptyFilteredHint') : t('emptyDefaultHint')}
              </div>
            ) : (
              logs.map((log) => (
                <div key={log.id}>
                  <button
                    type="button"
                    className="w-full px-5 py-4 flex items-center gap-3.5 hover:bg-surface-100/60 transition-colors text-start"
                    onClick={() => setExpandedId(expandedId === log.id ? null : log.id)}
                  >
                    <div className="w-8 h-8 rounded-full bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 font-semibold text-xs shrink-0">
                      {log.actor.fullName.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-surface-800">
                        <span className="font-medium text-surface-900">{log.actor.fullName}</span>{' '}
                        <Badge variant="default" size="sm" className="mx-1">{getActionLabel(log.action)}</Badge>{' '}
                        <span className="font-medium text-surface-700">{getEntityLabel(log.entityType)}</span>{' '}
                        <span className="text-surface-500 text-xs tabular-nums">({log.entityId.substring(0, 8)}…)</span>
                      </p>
                      <p className="text-xs text-surface-500 tabular-nums mt-0.5">
                        {formatLocalizedDate(log.createdAt, locale, 'dateTime')}{' '}
                        {log.ipAddress && `· ${t('ipPrefix', { ip: log.ipAddress })}`}
                      </p>
                    </div>
                    <Badge variant="default" size="sm">{localizeEnumLabel(log.actor.role, tEnums, 'role')}</Badge>
                    <ChevronDown className={`w-4 h-4 text-surface-400 transition-transform shrink-0 ${expandedId === log.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {expandedId === log.id && (
                    <div className="px-5 pb-5">
                      <p className="text-xs font-medium text-surface-500 mb-2">{t('changeDetailsLabel')}</p>
                      <AuditLogDiff oldVal={log.oldValue} newVal={log.newValue} />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">
              {t('paginationSummary', {
                page: pagination.page,
                totalPages: pagination.totalPages,
                total: pagination.total,
              })}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchLogs(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchLogs(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
