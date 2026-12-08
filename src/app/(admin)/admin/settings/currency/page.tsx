'use client';

/**
 * Afzal Healthcare (MediRoute India) — Admin Forex & Currency Management Page
 * Allows administrator to configure supported currencies, view/edit exchange rates, set markup buffers, and sync live rates.
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { translateApiError } from '@/lib/i18n/format';
import {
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
  const t = useTranslations('admin.currency');
  const tErrors = useTranslations('errors');
  const { supportedCurrencies } = useCurrency();
  const [ratesDetail, setRatesDetail] = useState<RateDetail[]>([]);
  const [globalMarkup, setGlobalMarkup] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');

  // Inline editing state
  const [editingCurrency, setEditingCurrency] = useState<string | null>(null);
  const [editRate, setEditRate] = useState('');
  const [editMarkup, setEditMarkup] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingForexConfirm, setPendingForexConfirm] = useState<
    | { kind: 'SYNC' }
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
      const res = await fetch('/api/v1/currency/rates');
      const data = await res.json();
      if (data.success && data.data?.ratesDetail) {
        setRatesDetail(data.data.ratesDetail);
        setGlobalMarkup(data.data.globalMarkupPercent || 0);
      }
    } catch (err) {
      console.error('Failed to load rates detail:', err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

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
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || t('syncSuccess'));
        await fetchRates();
      } else {
        toast.error(translateApiError(data.error, tErrors, t('syncFailed')));
      }
    } catch {
      toast.error(t('syncServiceError'));
    } finally {
      setSyncing(false);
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
      const data = await res.json();
      if (data.success) {
        toast.success(
          !currency.isLocked
            ? t('lockedToast', { code: currency.toCurrency })
            : t('unlockedToast', { code: currency.toCurrency })
        );
        await fetchRates();
      } else {
        toast.error(translateApiError(data.error, tErrors, t('lockUpdateFailed')));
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
    const parsedRate = editRate ? parseFloat(editRate) : r.rate;
    const parsedMarkup = editMarkup ? parseFloat(editMarkup) : 0;
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      toast.error(t('invalidRate'));
      return;
    }
    if (!Number.isFinite(parsedMarkup) || parsedMarkup < 0) {
      toast.error(t('invalidMarkup'));
      return;
    }
    setPendingForexConfirm({
      kind: 'OVERRIDE',
      currencyCode: r.toCurrency,
      currentRate: r.rate,
      newRate: editRate,
      markup: editMarkup,
    });
  };

  const saveEdit = async (currencyCode: string) => {
    setSavingEdit(true);
    try {
      const res = await fetch('/api/v1/currency/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_CURRENCY',
          currencyCode,
          manualRate: editRate ? parseFloat(editRate) : undefined,
          markupPercent: editMarkup ? parseFloat(editMarkup) : 0,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('updatedSuccess', { code: currencyCode }));
        setEditingCurrency(null);
        await fetchRates();
      } else {
        toast.error(translateApiError(data.error, tErrors, t('updateFailed')));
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
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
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
            <RefreshCw className="w-4 h-4 mr-2" /> {t('syncBtn')}
          </Button>
        }
      />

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
          value={Object.keys(supportedCurrencies).length}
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
        <StatCard
          title={t('statBufferTitle')}
          value={`${globalMarkup}%`}
          subtitle={t('statBufferSub')}
          icon={<Percent className="w-5 h-5" />}
        />
      </div>

      {/* Rates Table Card */}
      <Card className="p-6 bg-white border border-surface-200 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-surface-100">
          <div>
            <h2 className="text-base font-bold text-surface-900">{t('ratesHeading')}</h2>
            <p className="text-xs text-surface-500">
              {t('ratesSubtitle')}
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label={t('searchAria')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full min-h-11 pl-9 pr-3 py-2 text-sm rounded-md bg-white border border-surface-400 text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 outline-none transition-colors"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-surface-600 font-semibold border-b border-surface-200">
                  <th className="pb-3 px-3">{t('thCurrency')}</th>
                  <th className="pb-3 px-3">{t('thSymbol')}</th>
                  <th className="pb-3 px-3 text-right">{t('thOneInr')}</th>
                  <th className="pb-3 px-3 text-right">{t('thOneTarget')}</th>
                  <th className="pb-3 px-3 text-center">{t('thMarkup')}</th>
                  <th className="pb-3 px-3 text-center">{t('thSource')}</th>
                  <th className="pb-3 px-3 text-center">{t('thLock')}</th>
                  <th className="pb-3 px-3 text-right">{t('thActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100">
                {filteredRates.map((r) => {
                  const meta = supportedCurrencies[r.toCurrency];
                  const isEditing = editingCurrency === r.toCurrency;
                  const isCisKey = r.toCurrency === 'UZS' || r.toCurrency === 'RUB';

                  return (
                    <tr key={r.toCurrency} className={`hover:bg-surface-50/70 transition-colors ${isCisKey ? 'bg-primary-50/25' : ''}`}>
                      {/* Currency Name & Flag */}
                      <td className="py-3 px-3 font-semibold text-surface-900">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">{meta?.flag || 'FX'}</span>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-surface-900">{r.toCurrency}</p>
                              {isCisKey && (
                                <Badge variant="primary" size="sm">{t('priorityBadge')}</Badge>
                              )}
                            </div>
                            <p className="text-xs text-surface-500">{meta?.name || r.toCurrency}</p>
                          </div>
                        </div>
                      </td>

                      {/* Symbol */}
                      <td className="py-3 px-3 font-mono text-surface-600 font-bold">
                        {meta?.symbol || '—'}
                      </td>

                      {/* Rate (1 INR = X Target) */}
                      <td className="py-3 px-3 text-right font-mono font-medium">
                        {isEditing ? (
                          <input
                            type="number"
                            step="any"
                            aria-label={t('rateAria', { code: r.toCurrency })}
                            value={editRate}
                            onChange={(e) => setEditRate(e.target.value)}
                            className="w-28 min-h-11 text-right px-2 py-1 text-xs border border-primary-500 rounded-md focus:ring-2 focus:ring-primary-500/20 outline-none"
                          />
                        ) : (
                          <span className="text-surface-900 font-semibold tabular-nums">{r.rate}</span>
                        )}
                      </td>

                      {/* Inverse Rate (1 Target = Y INR) */}
                      <td className="py-3 px-3 text-right font-mono font-bold text-primary-700 tabular-nums">
                        {r.rate > 0 ? `₹${(1 / r.rate).toFixed(2)}` : '—'}
                      </td>

                      {/* Markup Buffer */}
                      <td className="py-3 px-3 text-center">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.1"
                            aria-label={t('markupAria', { code: r.toCurrency })}
                            value={editMarkup}
                            onChange={(e) => setEditMarkup(e.target.value)}
                            className="w-20 min-h-11 text-center px-1.5 py-1 text-xs border border-primary-500 rounded-md focus:ring-2 focus:ring-primary-500/20 outline-none"
                          />
                        ) : r.markupPercent > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-warning-50 text-warning-800 border border-warning-200 tabular-nums">
                            +{r.markupPercent}%
                          </span>
                        ) : (
                          <span className="text-surface-500 text-xs">—</span>
                        )}
                      </td>

                      {/* Source */}
                      <td className="py-3 px-3 text-center">
                        <span className="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-surface-100 text-surface-700">
                          {getSourceLabel(r.source)}
                        </span>
                      </td>

                      {/* Lock Status */}
                      <td className="py-3 px-3 text-center">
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
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-right">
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
