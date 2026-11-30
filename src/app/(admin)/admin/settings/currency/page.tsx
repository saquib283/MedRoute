'use client';

/**
 * Afzal Healthcare (MediRoute India) — Admin Forex & Currency Management Page
 * Allows administrator to configure supported currencies, view/edit exchange rates, set markup buffers, and sync live rates.
 */

import { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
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

export default function CurrencySettingsPage() {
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
      toast.error('Failed to load currency rates');
    } finally {
      setLoading(false);
    }
  }, []);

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
        toast.success(data.message || 'Exchange rates synced successfully');
        await fetchRates();
      } else {
        toast.error(data.error || 'Failed to sync rates');
      }
    } catch {
      toast.error('Error contacting exchange rate service');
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
            ? `${currency.toCurrency} rate locked from auto-updates`
            : `${currency.toCurrency} rate unlocked`
        );
        await fetchRates();
      } else {
        toast.error(
          typeof data.error === 'string'
            ? data.error
            : data.error?.message || 'Failed to update lock status'
        );
      }
    } catch {
      toast.error('Failed to update rate lock status');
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
      toast.error('Enter a valid positive exchange rate.');
      return;
    }
    if (!Number.isFinite(parsedMarkup) || parsedMarkup < 0) {
      toast.error('Enter a valid non-negative markup percentage.');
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
        toast.success(`${currencyCode} configuration updated`);
        setEditingCurrency(null);
        await fetchRates();
      } else {
        toast.error(data.error || 'Failed to update currency');
      }
    } catch {
      toast.error('Error saving currency rate');
    } finally {
      setSavingEdit(false);
      setPendingForexConfirm(null);
    }
  };

  const filteredRates = ratesDetail.filter((r) => {
    const meta = supportedCurrencies[r.toCurrency];
    const q = search.toLowerCase();
    return (
      r.toCurrency.toLowerCase().includes(q) ||
      (meta?.name && meta.name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <PageHeader
        title="Multi-Currency & Forex Management"
        subtitle="Manage supported currencies, live exchange rates against INR, and conversion markup buffers"
        breadcrumbs={[
          { label: 'Admin', href: '/admin/dashboard' },
          { label: 'Settings', href: '/admin/settings' },
          { label: 'Forex & Currencies' },
        ]}
        actions={
          <Button
            onClick={() => setPendingForexConfirm({ kind: 'SYNC' })}
            isLoading={syncing}
            disabled={syncing}
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Sync Live Forex Rates
          </Button>
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Base Currency"
          value="INR (₹)"
          subtitle="All hospital/hotel catalog prices stored in INR"
          icon={<DollarSign className="w-5 h-5" />}
          variant="primary"
        />
        <StatCard
          title="Supported Currencies"
          value={Object.keys(supportedCurrencies).length}
          subtitle="20+ global patient markets"
          icon={<Globe className="w-5 h-5" />}
          variant="success"
        />
        <StatCard
          title="Locked Rates"
          value={ratesDetail.filter((r) => r.isLocked).length}
          subtitle="Manual fixed corporate rates"
          icon={<Lock className="w-5 h-5" />}
          variant="warning"
        />
        <StatCard
          title="Forex Buffer"
          value={`${globalMarkup}%`}
          subtitle="Hedging volatility spread"
          icon={<Percent className="w-5 h-5" />}
        />
      </div>

      {/* Rates Table Card */}
      <Card className="p-6 bg-white border border-surface-200 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-surface-100">
          <div>
            <h2 className="text-base font-bold text-surface-900">Exchange Rates vs INR</h2>
            <p className="text-xs text-surface-500">
              Live conversion rates used across patient portal, inquiry estimates, and treatment plans.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search currency by code or name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search currency..."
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
                  <th className="pb-3 px-3">Currency</th>
                  <th className="pb-3 px-3">Symbol</th>
                  <th className="pb-3 px-3 text-right">1 INR = (Target)</th>
                  <th className="pb-3 px-3 text-right">1 Target = (INR)</th>
                  <th className="pb-3 px-3 text-center">Markup</th>
                  <th className="pb-3 px-3 text-center">Source</th>
                  <th className="pb-3 px-3 text-center">Lock</th>
                  <th className="pb-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100">
                {filteredRates.map((r) => {
                  const meta = supportedCurrencies[r.toCurrency];
                  const isEditing = editingCurrency === r.toCurrency;

                  return (
                    <tr key={r.toCurrency} className="hover:bg-surface-50/70 transition-colors">
                      {/* Currency Name & Flag */}
                      <td className="py-3 px-3 font-semibold text-surface-900">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">{meta?.flag || 'FX'}</span>
                          <div>
                            <p className="font-bold text-surface-900">{r.toCurrency}</p>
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
                            aria-label={`${r.toCurrency} rate per 1 INR`}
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
                            aria-label={`${r.toCurrency} markup percentage`}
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
                          {r.source.replace(/_/g, ' ')}
                        </span>
                      </td>

                      {/* Lock Status */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          aria-label={r.isLocked ? `Unlock ${r.toCurrency} automatic rate updates` : `Lock ${r.toCurrency} rate from automatic updates`}
                          onClick={() => setPendingForexConfirm({ kind: 'LOCK', currency: r })}
                          disabled={togglingLockCode === r.toCurrency}
                          className={`min-h-11 min-w-11 inline-flex items-center justify-center rounded-md transition-colors ${
                            r.isLocked
                              ? 'text-warning-700 hover:bg-warning-50'
                              : 'text-surface-500 hover:text-surface-800 hover:bg-surface-100'
                          }`}
                          title={r.isLocked ? 'Rate is locked. Click to unlock.' : 'Rate updates automatically. Click to lock.'}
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
                              aria-label={`Save ${r.toCurrency} rate`}
                              onClick={() => requestSaveEdit(r)}
                              isLoading={savingEdit}
                            >
                              <Check className="w-4 h-4" aria-hidden="true" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Cancel editing ${r.toCurrency} rate`}
                              onClick={() => setEditingCurrency(null)}
                              className="text-danger-700"
                            >
                              <X className="w-4 h-4" aria-hidden="true" />
                            </Button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Edit ${r.toCurrency} exchange rate`}
                            onClick={() => startEdit(r)}
                            className="min-h-11 min-w-11 inline-flex items-center justify-center text-surface-500 hover:text-primary-700 hover:bg-primary-50 rounded-md transition-colors"
                            title="Edit exchange rate"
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
              title="Sync Live Forex Rates?"
              message="Syncing fetches live exchange rates against INR and immediately updates patient-facing currency quotes for all unlocked currencies."
              details={[
                {
                  label: 'Currency Pair / Operation',
                  value: 'INR → All Unlocked Currencies (Live Sync)',
                },
                {
                  label: 'Impact',
                  value: `${unlockedCount} unlocked rates refreshed · ${lockedCount} locked corporate rates preserved`,
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel="Sync Live Rates"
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
                  ? `Unlock ${currency.toCurrency} Exchange Rate?`
                  : `Lock ${currency.toCurrency} Exchange Rate?`
              }
              message={
                currency.isLocked
                  ? 'Unlocking resumes automated live forex sync updates for this currency pair.'
                  : 'Locking freezes this exchange rate at its current value so automated forex syncs will not overwrite it.'
              }
              details={[
                {
                  label: 'Currency Pair',
                  value: `INR → ${currency.toCurrency}`,
                },
                {
                  label: 'New Rate / Impact',
                  value: `1 INR = ${currency.rate} ${currency.toCurrency} · ${
                    currency.isLocked ? 'Unlock (Resume Auto-Updates)' : 'Lock (Freeze Rate)'
                  }`,
                },
              ] satisfies ConfirmDialogDetail[]}
              confirmLabel={currency.isLocked ? 'Unlock Rate' : 'Lock Rate'}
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
            title={`Save Manual Forex Override for ${currencyCode}?`}
            message="Saving a manual exchange rate or markup buffer immediately alters patient-portal price displays, treatment quotes, and invoice calculations."
            details={[
              {
                label: 'Currency Pair',
                value: `INR → ${currencyCode}`,
              },
              {
                label: 'New Rate / Impact',
                value: `1 INR = ${newRate || currentRate} ${currencyCode} (was ${currentRate}) · +${
                  markup || '0'
                }% markup`,
              },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel="Save Forex Override"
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
