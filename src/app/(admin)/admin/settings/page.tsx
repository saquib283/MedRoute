'use client';

/**
 * Afzal Healthcare — Platform Settings
 * Global system configurations, restricted to Admin only.
 */

import { useState, useEffect, useId, useCallback } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';

interface SystemSettings {
  maxPatientsPerManager: number;
  defaultCommissionRate: number;
  maintenanceMode: boolean;
  sessionTimeoutMinutes: number;
  maintenanceStart: string;
  maintenanceEnd: string;
  alertBannerText: string;
}

function formatIsoAsIstDateTimeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function parseIstDateTimeInputToIso(istDateTime: string): string | null {
  const trimmed = istDateTime.trim();
  if (!trimmed) return '';
  const parsed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}:00+05:30`)
    : new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export default function AdminSettingsPage() {
  const t = useTranslations('admin.settings');
  const tStates = useTranslations('common.states');
  const tErrors = useTranslations('errors');

  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userRole, setUserRole] = useState('');
  const [maintenanceConfirmOpen, setMaintenanceConfirmOpen] = useState(false);
  const [confirmSaveSettingsOpen, setConfirmSaveSettingsOpen] = useState(false);

  const maxPatientsId = useId();
  const defaultCommId = useId();
  const sessionTimeoutId = useId();
  const maintenanceId = useId();
  const alertBannerId = useId();

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/settings');
      const data = await res.json();
      if (data.success) {
        setSettings(data.data.settings);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Check permission
    fetch('/api/v1/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          const role = d.data?.user?.role;
          setUserRole(role);
          if (role === 'ADMIN') {
            void fetchSettings();
          } else {
            setLoading(false);
          }
        }
      })
      .catch(() => setLoading(false));
  }, [fetchSettings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setConfirmSaveSettingsOpen(true);
  };

  const executeSaveSettings = async () => {
    if (!settings) return;
    const maintenanceStartIso = parseIstDateTimeInputToIso(settings.maintenanceStart);
    const maintenanceEndIso = parseIstDateTimeInputToIso(settings.maintenanceEnd);
    if (maintenanceStartIso === null || maintenanceEndIso === null) {
      toast.error(t('saveFailed'));
      setConfirmSaveSettingsOpen(false);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/v1/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...settings,
          maintenanceStart: maintenanceStartIso,
          maintenanceEnd: maintenanceEndIso,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data, tErrors, t('saveFailed')));
        return;
      }
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              maintenanceStart: maintenanceStartIso,
              maintenanceEnd: maintenanceEndIso,
            }
          : prev
      );
      toast.success(t('saveSuccess'));
    } catch {
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
      setConfirmSaveSettingsOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (userRole !== 'ADMIN') {
    return (
      <div className="max-w-md mx-auto text-center py-16 animate-fade-in">
        <div className="w-12 h-12 rounded-md bg-danger-50 border border-danger-200 text-danger-600 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('accessDeniedTitle')}</h2>
        <p className="text-sm text-surface-500 mt-1.5">{t('accessDeniedDesc')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
      </div>

      {/* Platform Configuration & Communications Hub */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
            {t('hubHeading')}
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            href="/admin/settings/currency"
            className="flex flex-col justify-center min-h-11 px-3.5 py-2.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-white hover:border-primary-400 transition-colors"
          >
            <span className="text-xs font-semibold text-surface-900">{t('cardExchangeTitle')}</span>
            <span className="text-xs text-surface-500 mt-0.5">{t('cardExchangeDesc')}</span>
          </Link>
          <Link
            href="/admin/notifications"
            className="flex flex-col justify-center min-h-11 px-3.5 py-2.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-white hover:border-primary-400 transition-colors"
          >
            <span className="text-xs font-semibold text-surface-900">{t('cardNotificationsTitle')}</span>
            <span className="text-xs text-surface-500 mt-0.5">{t('cardNotificationsDesc')}</span>
          </Link>
          <Link
            href="/admin/email-campaigns"
            className="flex flex-col justify-center min-h-11 px-3.5 py-2.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-white hover:border-primary-400 transition-colors"
          >
            <span className="text-xs font-semibold text-surface-900">{t('cardCampaignsTitle')}</span>
            <span className="text-xs text-surface-500 mt-0.5">{t('cardCampaignsDesc')}</span>
          </Link>
          <Link
            href="/admin/email-templates"
            className="flex flex-col justify-center min-h-11 px-3.5 py-2.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-white hover:border-primary-400 transition-colors"
          >
            <span className="text-xs font-semibold text-surface-900">{t('cardTemplatesTitle')}</span>
            <span className="text-xs text-surface-500 mt-0.5">{t('cardTemplatesDesc')}</span>
          </Link>
        </div>
      </Card>

      {settings && (
        <form onSubmit={handleSave} className="space-y-6">
          <Card padding="lg" className="space-y-6">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 border-b border-surface-200 pb-3">{t('sectionThresholds')}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label htmlFor={maxPatientsId} className="block text-xs font-semibold text-surface-600">{t('maxPatientsLabel')}</label>
                <input
                  id={maxPatientsId}
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  required
                  value={settings.maxPatientsPerManager}
                  onChange={(e) => {
                    const parsed = e.target.value === '' ? 0 : parseInt(e.target.value, 10);
                    setSettings({
                      ...settings,
                      maxPatientsPerManager: Number.isFinite(parsed) ? parsed : 0,
                    });
                  }}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                />
                <p className="text-xs text-surface-500">{t('maxPatientsHint')}</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={defaultCommId} className="block text-xs font-semibold text-surface-600">{t('defaultCommLabel')}</label>
                <input
                  id={defaultCommId}
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  value={settings.defaultCommissionRate}
                  onChange={(e) => {
                    const parsed = e.target.value === '' ? 0 : parseFloat(e.target.value);
                    setSettings({
                      ...settings,
                      defaultCommissionRate: Number.isFinite(parsed) ? parsed : 0,
                    });
                  }}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                />
                <p className="text-xs text-surface-500">{t('defaultCommHint')}</p>
              </div>
            </div>
          </Card>

          <Card padding="lg" className="space-y-6">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 border-b border-surface-200 pb-3">{t('sectionSecurity')}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label htmlFor={sessionTimeoutId} className="block text-xs font-semibold text-surface-600">{t('sessionTimeoutLabel')}</label>
                <input
                  id={sessionTimeoutId}
                  type="number"
                  min={5}
                  max={1440}
                  step={1}
                  required
                  value={settings.sessionTimeoutMinutes}
                  onChange={(e) => {
                    const parsed = e.target.value === '' ? 0 : parseInt(e.target.value, 10);
                    setSettings({
                      ...settings,
                      sessionTimeoutMinutes: Number.isFinite(parsed) ? parsed : 0,
                    });
                  }}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                />
                <p className="text-xs text-surface-500">{t('sessionTimeoutHint')}</p>
              </div>

              <label
                htmlFor={maintenanceId}
                className={`flex items-center justify-between p-4 border rounded-md cursor-pointer transition-colors ${
                  settings.maintenanceMode
                    ? 'bg-warning-50 border-warning-300'
                    : 'bg-surface-100 border-surface-200'
                }`}
              >
                <div className="space-y-0.5 pe-4">
                  <p className="text-sm font-medium text-surface-900">{t('maintenanceTitle')}</p>
                  <p className="text-xs text-surface-600">
                    {settings.maintenanceMode
                      ? t('maintenanceActiveDesc')
                      : t('maintenanceInactiveDesc')}
                  </p>
                </div>
                <input
                  id={maintenanceId}
                  type="checkbox"
                  checked={settings.maintenanceMode}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setMaintenanceConfirmOpen(true);
                    } else {
                      setSettings({ ...settings, maintenanceMode: false });
                    }
                  }}
                  className="w-4 h-4 accent-primary-600 rounded shrink-0"
                />
              </label>
            </div>
          </Card>

          <Card padding="lg" className="space-y-6">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 border-b border-surface-200 pb-3">{t('sectionSchedule')}</h2>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor={alertBannerId} className="block text-xs font-semibold text-surface-600">{t('alertBannerLabel')}</label>
                <input
                  id={alertBannerId}
                  type="text"
                  value={settings.alertBannerText}
                  onChange={(e) => setSettings({ ...settings, alertBannerText: e.target.value })}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                  placeholder={t('alertBannerPlaceholder')}
                />
                <p className="text-xs text-surface-500">{t('alertBannerHint')}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <DatePicker
                  label={t('startTimeLabel')}
                  value={settings.maintenanceStart ? formatIsoAsIstDateTimeInput(settings.maintenanceStart) : ''}
                  onChange={(val) => setSettings({ ...settings, maintenanceStart: val })}
                  showTimePicker={true}
                  placeholder={t('startTimePlaceholder')}
                  helperText={t('startTimeHint')}
                />

                <DatePicker
                  label={t('endTimeLabel')}
                  value={settings.maintenanceEnd ? formatIsoAsIstDateTimeInput(settings.maintenanceEnd) : ''}
                  onChange={(val) => setSettings({ ...settings, maintenanceEnd: val })}
                  showTimePicker={true}
                  placeholder={t('endTimePlaceholder')}
                  helperText={t('endTimeHint')}
                />
              </div>
            </div>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" isLoading={saving} className="px-6">
              {t('saveBtn')}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={maintenanceConfirmOpen}
        title={t('confirmMaintenanceTitle')}
        message={t('confirmMaintenanceMsg')}
        confirmLabel={t('confirmMaintenanceBtn')}
        variant="danger"
        onConfirm={() => {
          setSettings((prev) => (prev ? { ...prev, maintenanceMode: true } : prev));
          setMaintenanceConfirmOpen(false);
        }}
        onCancel={() => setMaintenanceConfirmOpen(false)}
      />

      <ConfirmDialog
        open={confirmSaveSettingsOpen && Boolean(settings)}
        title={t('saveBtn')}
        message={t('subtitle')}
        details={
          settings
            ? [
                { label: t('maxPatientsLabel'), value: String(settings.maxPatientsPerManager) },
                { label: t('defaultCommLabel'), value: `${settings.defaultCommissionRate}%` },
                { label: t('sessionTimeoutLabel'), value: `${settings.sessionTimeoutMinutes}` },
                {
                  label: t('maintenanceTitle'),
                  value: settings.maintenanceMode ? tStates('active') : tStates('inactive'),
                },
              ]
            : undefined
        }
        confirmLabel={t('saveBtn')}
        variant={settings?.maintenanceMode ? 'danger' : 'warning'}
        loading={saving}
        onConfirm={() => void executeSaveSettings()}
        onCancel={() => setConfirmSaveSettingsOpen(false)}
      />
    </div>
  );
}
