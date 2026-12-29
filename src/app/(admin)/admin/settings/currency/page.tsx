'use client';

/**
 * Afzal Healthcare (MediRoute India) — Admin Forex & Currency Management Page
 * Allows administrator to configure supported currencies, view/edit exchange rates, set markup buffers, and sync live rates.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import {
  AlertTriangle,
  Globe,
  RefreshCw,
  Lock,
  Unlock,
  Percent,
  Edit2,
  Check,
  X,
  Search,
  DollarSign,
} from 'lucide-react';

interface RateDetail {
  toCurrency: string;
  rate: number;
  inverseRate: number;
  source: string;
  isLocked: boolean;
  markupPercent: number;
  lastFetchedAt: string;
}

const PRIORITY_CURRENCY_ORDER = ['UZS', 'RUB', 'USD', 'EUR'];

export default function CurrencySettingsPage() {
  const locale = useLocale();
  const intlLocale = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('admin.currency');
  const tErrors = useTranslations('errors');
  const { supportedCurrencies, refreshRates } = useCurrency();
  const [ratesDetail, setRatesDetail] = useState<RateDetail[]>([]);
  const [globalMarkup, setGlobalMarkup] = useState<number>(0);
  const [globalMarkupDraft, setGlobalMarkupDraft] = useState<string>('0');
  const [editingGlobalMarkup, setEditingGlobalMarkup] = useState(false);
  const [savingGlobalMarkup, setSavingGlobalMarkup] = useState(false);
  const [isFallback, setIsFallback] = useState(false);
  const [asOfDate, setAsOfDate] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Inline editing state
  const [editingCurrency, setEditingCurrency] = useState<string | null>(null);
  const [editRate, setEditRate] = useState('');
  const [editMarkup, setEditMarkup] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingForexConfirm, setPendingForexConfirm] = useState<
    | { kind: 'SYNC' }
    | { kind: 'GLOBAL_MARKUP'; nextMarkup: number }
    | { kind: 'LOCK'; currency: RateDetail }
    | {
        kind: 'OVERRIDE';
        currencyCode: string;
        currentRate: number;
        newRate: string;
        markup: string;
      }
    | null
  >(null);
  const [togglingLockCode, setTogglingLockCode] = useState<string | null>(null);

  const fetchRates = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await fetch('/api/v1/currency/rates');
      const data = await res.json().catch(() => null);
      if (!mountedRef.current) return;
      if (res.ok && data?.success && data.data?.ratesDetail) {
        setRatesDetail(data.data.ratesDetail);
        const nextMarkup = Number(data.data.globalMarkupPercent ?? 0);
        setGlobalMarkup(nextMarkup);
        setGlobalMarkupDraft(String(nextMarkup));
        setIsFallback(Boolean(data.data.isFallback));
        setAsOfDate(data.data.asOfDate || null);
      } else {
        const msg = translateApiError(data?.error, tErrors, t('loadFailed'));
        setLoadError(msg);
        toast.error(msg);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      console.error('Failed to load rates detail:', err);
      const msg = t('loadFailed');
      setLoadError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => fetchRates());
  }, [fetchRates]);

  const handleSyncLive = async () => {
    try {
      setSyncing(true);
      const res = await fetch('/api/v1/currency/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SYNC_RATES' }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const d = data.data as
          | { updatedCount?: number; skippedCount?: number; flaggedSwingCount?: number }
          | undefined;
        if (d && typeof d.updatedCount === 'number') {
          const swingSuffix =
            (d.flaggedSwingCount ?? 0) > 0
              ? ` (${d.flaggedSwingCount} flagged for >20% swing)`
              : '';
          toast.success(
            `Updated ${d.updatedCount} rates, skipped ${d.skippedCount ?? 0}${swingSuffix}.`
          );
        } else {
          toast.success(data.message || t('syncSuccess'));
        }
        await Promise.all([fetchRates(), refreshRates()]);
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('syncFailed')));
      }
    } catch {
      toast.error(t('syncServiceError'));
    } finally {
      setSyncing(false);
      setPendingForexConfirm(null);
    }
  };

  const requestSaveGlobalMarkup = () => {
    const trimmed = globalMarkupDraft.trim();
    if (!trimmed) {
      toast.error(t('invalidMarkup'));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 25) {
      toast.error('Markup buffer must be between 0% and 25%.');
      return;
    }
    setPendingForexConfirm({ kind: 'GLOBAL_MARKUP', nextMarkup: parsed });
  };

  const saveGlobalMarkup = async (nextMarkup: number) => {
    setSavingGlobalMarkup(true);
    try {
      const res = await fetch('/api/v1/currency/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_GLOBAL_MARKUP',
          markupPercent: nextMarkup,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(`Global markup buffer updated to ${nextMarkup}%.`);
        setEditingGlobalMarkup(false);
        await Promise.all([fetchRates(), refreshRates()]);
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('updateFailed')));
      }
    } catch {
      toast.error(t('saveError'));
    } finally {
      setSavingGlobalMarkup(false);
      setPendingForexConfirm(null);
    }
  };

  const handleToggleLock = async (currency: RateDetail) => {
    setTogglingLockCode(currency.toCurrency);
    try {
      const res = await fetch('/api/v1/currency/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_CURRENCY',
          currencyCode: currency.toCurrency,
          isLocked: !currency.isLocked,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(
          !currency.isLocked
            ? t('lockedToast', { code: currency.toCurrency })
            : t('unlockedToast', { code: currency.toCurrency })
        );
        await Promise.all([fetchRates(), refreshRates()]);
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('lockUpdateFailed')));
      }
    } catch {
      toast.error(t('lockUpdateFailed'));
    } finally {
      setTogglingLockCode(null);
      setPendingForexConfirm(null);
    }
  };

  const startEdit = (r: RateDetail) => {
    setEditingCurrency(r.toCurrency);
    setEditRate(String(r.rate));
    setEditMarkup(String(r.markupPercent));
  };

  const requestSaveEdit = (r: RateDetail) => {
    const trimmedRate = editRate.trim();
    if (!trimmedRate) {
      toast.error(t('invalidRate'));
      return;
    }
    const parsedRate = Number(trimmedRate);
    const trimmedMarkup = editMarkup.trim();
    const parsedMarkup = trimmedMarkup ? Number(trimmedMarkup) : 0;
    if (!Number.isFinite(parsedRate) || parsedRate < 1e-6 || parsedRate > 1e9) {
      toast.error(t('invalidRate'));
      return;
    }
    if (!Number.isFinite(parsedMarkup) || parsedMarkup < 0 || parsedMarkup > 25) {
      toast.error('Markup buffer must be between 0% and 25%.');
      return;
    }
    setPendingForexConfirm({
      kind: 'OVERRIDE',
      currencyCode: r.toCurrency,
      currentRate: r.rate,
      newRate: trimmedRate,
      markup: String(parsedMarkup),
    });
  };

  const saveEdit = async (currencyCode: string) => {
    setSavingEdit(true);
    try {
      const parsedRate = Number(editRate.trim());
      const parsedMarkup = editMarkup.trim() ? Number(editMarkup.trim()) : 0;
      const res = await fetch('/api/v1/currency/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_CURRENCY',
          currencyCode,
          manualRate: parsedRate,
          markupPercent: parsedMarkup,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        toast.success(t('updatedSuccess', { code: currencyCode }));
        setEditingCurrency(null);
        await Promise.all([fetchRates(), refreshRates()]);
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('updateFailed')));
      }
    } catch {
      toast.error(t('saveError'));
    } finally {
      setSavingEdit(false);
      setPendingForexConfirm(null);
    }
  };

  const filteredRates = ratesDetail
    .filter((r) => {
      const meta = supportedCurrencies[r.toCurrency];
      const q = search.toLowerCase();
      return (
        r.toCurrency.toLowerCase().includes(q) ||
        (meta?.name && meta.name.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      const ai = PRIORITY_CURRENCY_ORDER.indexOf(a.toCurrency);
      const bi = PRIORITY_CURRENCY_ORDER.indexOf(b.toCurrency);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.toCurrency.localeCompare(b.toCurrency);
    });

  const getSourceLabel = (source: string) =>
    t.has(`sources.${source}`) ? t(`sources.${source}`) : source.replace(/_/g, ' ');

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbSettings'), href: '/admin/settings' },
          { label: t('breadcrumbForex') },
        ]}
        actions={
          <Button
            onClick={() => setPendingForexConfirm({ kind: 'SYNC' })}
            isLoading={syncing}
            disabled={syncing}
          >
            <RefreshCw className="w-4 h-4 me-2" aria-hidden="true" /> {t('syncBtn')}
          </Button>
        }
      />

      {isFallback && (
        <div role="status" className="p-4 rounded-lg border border-warning-200 bg-warning-50 text-warning-900 flex items-start gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Using fallback exchange rates</p>
            <p className="text-xs text-warning-800 mt-0.5">
              Live database exchange rates could not be loaded{asOfDate ? ` (baseline ${formatLocalizedDate(asOfDate, locale, 'short')})` : ''}. Sync rates when connectivity is restored.
            </p>
          </div>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('statBaseTitle')}
          value="INR (₹)"
          subtitle={t('statBaseSub')}
          icon={<DollarSign className="w-5 h-5" />}
          variant="primary"
        />
        <StatCard
          title={t('statSupportedTitle')}
          value={ratesDetail.length}
          subtitle={t('statSupportedSub')}
          icon={<Globe className="w-5 h-5" />}
          variant="success"
        />
        <StatCard
          title={t('statLockedTitle')}
          value={ratesDetail.filter((r) => r.isLocked).length}
          subtitle={t('statLockedSub')}
          icon={<Lock className="w-5 h-5" />}
          variant="warning"
        />
        <Card padding="md" className="space-y-2 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('statBufferTitle')}</p>
              {editingGlobalMarkup ? (
                <div className="flex items-center gap-1.5 mt-1.5">
                  <input
                    type="number"
                    min="0"
                    max="25"
                    step="0.1"
                    aria-label="Global markup buffer percent"
                    value={globalMarkupDraft}
                    onChange={(e) => setGlobalMarkupDraft(e.target.value)}
                    className="w-20 min-h-11 px-2 py-1 text-sm font-mono font-semibold border border-primary-500 rounded-md focus:border-primary-600 outline-none tabular-nums"
                  />
                  <Button
                    size="sm"
                    onClick={requestSaveGlobalMarkup}
                    isLoading={savingGlobalMarkup}
                    aria-label="Save global markup"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingGlobalMarkup(false);
                      setGlobalMarkupDraft(String(globalMarkup));
                    }}
                    aria-label="Cancel global markup edit"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2 mt-1">
                  <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-surface-900 tabular-nums">{globalMarkup}%</p>
                  <button
                    type="button"
                    onClick={() => setEditingGlobalMarkup(true)}
                    aria-label="Edit global markup buffer"
                    className="min-h-11 min-w-11 inline-flex items-center justify-center text-surface-500 hover:text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            <div className="p-2 rounded-md bg-surface-100 text-surface-600 shrink-0" aria-hidden="true">
              <Percent className="w-5 h-5" />
            </div>
          </div>
          <p className="text-xs text-surface-500">{t('statBufferSub')}</p>
        </Card>
      </div>

      {/* Rates Table Card */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-surface-100">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('ratesHeading')}</h2>
            <p className="text-[13px] text-surface-500">
              {t('ratesSubtitle')}
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label={t('searchAria')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full min-h-11 ps-9 pe-3 py-2 text-sm rounded-md bg-white border border-surface-400 text-surface-900 placeholder:text-surface-500 focus:border-primary-600 outline-none transition-colors"
            />
          </div>
        </div>

        {loading ? (
          <PageLoader />
        ) : loadError ? (
          <div role="alert" className="p-6 flex flex-wrap items-center justify-between gap-4 bg-danger-50/50 border border-danger-200 rounded-md">
            <p className="text-sm font-medium text-danger-800">{loadError}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchRates()}>
              Retry
            </Button>
          </div>
        ) : filteredRates.length === 0 ? (
          <EmptyState
            title="No currencies match your search"
            description="Try a different currency code or name."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('thCurrency')}</TableHead>
                <TableHead>{t('thSymbol')}</TableHead>
                <TableHead align="end">{t('thOneInr')}</TableHead>
                <TableHead align="end">{t('thOneTarget')}</TableHead>
                <TableHead align="center">{t('thMarkup')}</TableHead>
                <TableHead align="center">{t('thSource')}</TableHead>
                <TableHead>Last Updated</TableHead>
                <TableHead align="center">{t('thLock')}</TableHead>
                <TableHead align="end">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-surface-100">
              {filteredRates.map((r) => {
                const meta = supportedCurrencies[r.toCurrency];
                const isEditing = editingCurrency === r.toCurrency;
                const isCisKey = r.toCurrency === 'UZS' || r.toCurrency === 'RUB';
                const inverseValue = r.rate > 0 ? 1 / r.rate : 0;
                const formattedInverse =
                  r.rate > 0
                    ? new Intl.NumberFormat(intlLocale, {
                        style: 'currency',
                        currency: 'INR',
                        minimumFractionDigits: inverseValue < 0.1 ? 4 : 2,
                        maximumFractionDigits: inverseValue < 0.1 ? 4 : 2,
                      }).format(inverseValue)
                    : '—';

                return (
                  <TableRow key={r.toCurrency} className={isCisKey ? 'bg-primary-50/25' : ''}>
                    {/* Currency Name & Flag */}
                    <TableCell dataLabel={t('thCurrency')} className="font-semibold text-surface-900">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{meta?.flag || 'FX'}</span>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-surface-900">{r.toCurrency}</p>
                            {isCisKey && (
                              <Badge variant="primary" size="sm">{t('priorityBadge')}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-surface-500">{meta?.name || r.toCurrency}</p>
                        </div>
                      </div>
                    </TableCell>

                    {/* Symbol */}
                    <TableCell dataLabel={t('thSymbol')} className="font-mono text-surface-600 font-semibold">
                      {meta?.symbol || '—'}
                    </TableCell>

                    {/* Rate (1 INR = X Target) */}
                    <TableCell dataLabel={t('thOneInr')} align="end" className="font-mono font-medium">
                      {isEditing ? (
                        <input
                          type="number"
                          step="any"
                          aria-label={t('rateAria', { code: r.toCurrency })}
                          value={editRate}
                          onChange={(e) => setEditRate(e.target.value)}
                          className="w-28 min-h-11 text-end px-2 py-1 text-xs border border-primary-500 rounded-md outline-none focus:border-primary-600"
                        />
                      ) : (
                        <span className="text-surface-900 font-semibold tabular-nums">{r.rate}</span>
                      )}
                    </TableCell>

                    {/* Inverse Rate (1 Target = Y INR) */}
                    <TableCell dataLabel={t('thOneTarget')} align="end" numeric className="font-mono font-semibold text-primary-700">
                      {formattedInverse}
                    </TableCell>

                    {/* Markup Buffer */}
                    <TableCell dataLabel={t('thMarkup')} align="center">
                      {isEditing ? (
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="25"
                          aria-label={t('markupAria', { code: r.toCurrency })}
                          value={editMarkup}
                          onChange={(e) => setEditMarkup(e.target.value)}
                          className="w-20 min-h-11 text-center px-1.5 py-1 text-xs border border-primary-500 rounded-md outline-none focus:border-primary-600"
                        />
                      ) : r.markupPercent > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-warning-50 text-warning-800 border border-warning-200 tabular-nums">
                          +{r.markupPercent}%
                        </span>
                      ) : (
                        <span className="text-surface-500 text-xs">—</span>
                      )}
                    </TableCell>

                    {/* Source */}
                    <TableCell dataLabel={t('thSource')} align="center">
                      <span className="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-surface-100 text-surface-700">
                        {getSourceLabel(r.source)}
                      </span>
                    </TableCell>

                    {/* Last Updated */}
                    <TableCell dataLabel="Last Updated" className="text-xs text-surface-500 tabular-nums whitespace-nowrap">
                      {r.lastFetchedAt ? formatLocalizedDate(r.lastFetchedAt, locale, 'short') : '—'}
                    </TableCell>

                    {/* Lock Status */}
                    <TableCell dataLabel={t('thLock')} align="center">
                      <button
                        type="button"
                        aria-label={r.isLocked ? t('unlockAria', { code: r.toCurrency }) : t('lockAria', { code: r.toCurrency })}
                        onClick={() => setPendingForexConfirm({ kind: 'LOCK', currency: r })}
                        disabled={togglingLockCode === r.toCurrency}
                        className={`min-h-11 min-w-11 inline-flex items-center justify-center rounded-md transition-colors ${
                          r.isLocked
                            ? 'text-warning-700 hover:bg-warning-50'
                            : 'text-surface-500 hover:text-surface-800 hover:bg-surface-100'
                        }`}
                        title={r.isLocked ? t('unlockTooltip') : t('lockTooltip')}
                      >
                        {r.isLocked ? <Lock className="w-4 h-4" aria-hidden="true" /> : <Unlock className="w-4 h-4" aria-hidden="true" />}
                      </button>
                    </TableCell>

                    {/* Actions */}
                    <TableCell dataLabel={t('thActions')} align="end">
                      {isEditing ? (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            aria-label={t('saveAria', { code: r.toCurrency })}
                            onClick={() => requestSaveEdit(r)}
                            isLoading={savingEdit}
                          >
                            <Check className="w-4 h-4" aria-hidden="true" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('cancelAria', { code: r.toCurrency })}
                            onClick={() => setEditingCurrency(null)}
                            className="text-danger-700"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={t('editAria', { code: r.toCurrency })}
                          onClick={() => startEdit(r)}
                          className="min-h-11 min-w-11 inline-flex items-center justify-center text-surface-500 hover:text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                          title={t('editTitle')}
                        >
                          <Edit2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {(() => {
        if (!pendingForexConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingForexConfirm(null)}
            />
          );
        }

        if (pendingForexConfirm.kind === 'SYNC') {
          const unlockedCount = ratesDetail.filter((r) => !r.isLocked).length;
          const lockedCount = ratesDetail.filter((r) => r.isLocked).length;
          return (
            <ConfirmDialog
              open
              title={t('syncTitle')}
              message={t('syncMsg')}
              details={[
                {
                  label: t('syncPairLabel'),
                  value: t('syncPairVal'),
                },
                {
                  label: t('syncImpactLabel'),
                  value: t('syncImpactVal', { unlocked: unlockedCount, locked: lockedCount }),
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel={t('syncConfirmBtn')}
              variant="warning"
              loading={syncing}
              onConfirm={() => void handleSyncLive()}
              onCancel={() => setPendingForexConfirm(null)}
            />
          );
        }

        if (pendingForexConfirm.kind === 'GLOBAL_MARKUP') {
          return (
            <ConfirmDialog
              open
              title="Update global markup buffer"
              message="Apply this default display FX buffer to currencies without a custom per-currency markup? (0% to 25%)"
              details={[
                { label: 'Current buffer', value: `${globalMarkup}%` },
                { label: 'New buffer', value: `${pendingForexConfirm.nextMarkup}%` },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel="Update Buffer"
              variant="warning"
              loading={savingGlobalMarkup}
              onConfirm={() => void saveGlobalMarkup(pendingForexConfirm.nextMarkup)}
              onCancel={() => setPendingForexConfirm(null)}
            />
          );
        }

        if (pendingForexConfirm.kind === 'LOCK') {
          const { currency } = pendingForexConfirm;
          return (
            <ConfirmDialog
              open
              title={
                currency.isLocked
                  ? t('unlockConfirmTitle', { code: currency.toCurrency })
                  : t('lockConfirmTitle', { code: currency.toCurrency })
              }
              message={currency.isLocked ? t('unlockMsg') : t('lockMsg')}
              details={[
                {
                  label: t('pairLabel'),
                  value: `INR → ${currency.toCurrency}`,
                },
                {
                  label: t('newRateImpactLabel'),
                  value: t('lockImpact', {
                    rate: currency.rate,
                    code: currency.toCurrency,
                    action: currency.isLocked ? t('actionUnlock') : t('actionLock'),
                  }),
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel={currency.isLocked ? t('unlockBtn') : t('lockBtn')}
              variant="warning"
              loading={togglingLockCode === currency.toCurrency}
              onConfirm={() => void handleToggleLock(currency)}
              onCancel={() => setPendingForexConfirm(null)}
            />
          );
        }

        const { currencyCode, currentRate, newRate, markup } = pendingForexConfirm;
        return (
          <ConfirmDialog
            open
            title={t('overrideTitle', { code: currencyCode })}
            message={t('overrideMsg')}
            details={[
              {
                label: t('pairLabel'),
                value: `INR → ${currencyCode}`,
              },
              {
                label: t('newRateImpactLabel'),
                value: t('overrideImpact', {
                  newRate: newRate || currentRate,
                  code: currencyCode,
                  currentRate,
                  markup: markup || '0',
                }),
              },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel={t('overrideBtn')}
            variant="warning"
            loading={savingEdit}
            onConfirm={() => void saveEdit(currencyCode)}
            onCancel={() => setPendingForexConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
