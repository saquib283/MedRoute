'use client';

/**
 * Afzal Healthcare — Manager Dashboard Overview
 * Clinical light-mode layout showing critical queue statistics.
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/PageLoader';
import { FollowUpRemindersPanel } from '@/components/reminders/FollowUpRemindersPanel';
import {
  Users,
  ClipboardList,
  Calendar,
  UserPlus,
  Clock,
  Plus,
  MessageSquare,
  Info,
  AlertCircle,
} from 'lucide-react';
import Link from 'next/link';

interface DashboardMetrics {
  totalPatients: number;
  activeCases: number;
  upcomingAppointments: number;
  openLeads?: number;
  slaBreachedLeads?: number;
}

export default function ManagerDashboard() {
  const t = useTranslations('portals.manager.dashboard');
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchMetrics = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/manager/dashboard');
      if (res.ok) {
        const data = await res.json();
        setMetrics(data.metrics ?? null);
      } else {
        setLoadError(t('loadError'));
      }
    } catch (err) {
      console.error('Failed to load dashboard metrics:', err);
      setLoadError(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMetrics();
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [fetchMetrics]);

  if (loading) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-md bg-danger-50 border border-danger-200 flex flex-wrap items-center justify-between gap-3 text-sm text-danger-800"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={() => void fetchMetrics()}>
            {t('retryBtn')}
          </Button>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiAssignedCohort')}</p>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics ? metrics.totalPatients : '—'}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiActiveCases')}</p>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics ? metrics.activeCases : '—'}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiUpcomingAppts')}</p>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {metrics ? metrics.upcomingAppointments : '—'}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiActiveLeads')}</p>
              <p className="text-2xl font-bold tracking-tight tabular-nums text-surface-900 mt-1.5">
                {metrics ? (metrics.openLeads ?? 0) : '—'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-md bg-primary-50 text-primary-700 border border-primary-200 flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <Link
            href="/manager/leads"
            className="inline-flex items-center min-h-11 mt-2 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
          >
            {t('openLeadsCrm')}
          </Link>
        </Card>

        <Card className="p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiSlaAttention')}</p>
              <p
                className={`text-2xl font-bold tracking-tight tabular-nums mt-1.5 ${
                  (metrics?.slaBreachedLeads ?? 0) > 0 ? 'text-danger-700' : 'text-surface-900'
                }`}
              >
                {metrics ? (metrics.slaBreachedLeads ?? 0) : '—'}
              </p>
            </div>
            <div
              className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                (metrics?.slaBreachedLeads ?? 0) > 0
                  ? 'bg-danger-50 text-danger-700 border-danger-200'
                  : 'bg-surface-100 text-surface-600 border-surface-200'
              }`}
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <Link
            href="/manager/leads"
            className="inline-flex items-center min-h-11 mt-2 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
          >
            {(metrics?.slaBreachedLeads ?? 0) > 0 ? t('respondOverdue') : t('viewSlaQueue')}
          </Link>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Core Actions Card */}
        <Card className="p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('quickActionsTitle')}</h2>
            <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
              {t('quickActionsSubtitle')}
            </p>
          </div>
          <div className="space-y-2.5 mt-5">
            <Link
              href="/manager/leads"
              className="w-full min-h-[44px] px-3.5 py-2 inline-flex items-center justify-start gap-2.5 text-xs font-medium rounded-md bg-white hover:bg-surface-50 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs transition-colors"
            >
              <UserPlus className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
              {t('actionLeads')}
            </Link>
            <Link
              href="/manager/appointments"
              className="w-full min-h-[44px] px-3.5 py-2 inline-flex items-center justify-start gap-2.5 text-xs font-medium rounded-md bg-white hover:bg-surface-50 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs transition-colors"
            >
              <Plus className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
              {t('actionAppointments')}
            </Link>
            <Link
              href="/manager/chat"
              className="w-full min-h-[44px] px-3.5 py-2 inline-flex items-center justify-start gap-2.5 text-xs font-medium rounded-md bg-white hover:bg-surface-50 text-surface-700 border border-surface-400 hover:border-surface-600 shadow-2xs transition-colors"
            >
              <MessageSquare className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
              {t('actionChat')}
            </Link>
          </div>
        </Card>

        {/* Operational Overview description */}
        <Card className="lg:col-span-2 p-5">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 mb-3">{t('guidelinesTitle')}</h2>
          <div className="space-y-3 text-xs sm:text-sm text-surface-600 leading-relaxed">
            <p>
              {t('guidelinesIntroPrefix')}
              <span className="font-semibold text-surface-800">{t('guidelinesIntroBold')}</span>
              {t('guidelinesIntroSuffix')}
            </p>
            <ul className="list-disc ps-5 space-y-1.5 text-xs sm:text-sm text-surface-600">
              <li>{t('guideline1')}</li>
              <li>{t('guideline2')}</li>
              <li>{t('guideline3')}</li>
            </ul>
            <div className="p-3 bg-surface-50 rounded-md flex items-start gap-2.5 mt-4">
              <Info className="w-4 h-4 text-surface-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs text-surface-600">
                {t('guidelinesNote')}
              </p>
            </div>
          </div>
        </Card>
      </div>

      <FollowUpRemindersPanel role="MANAGER" />
    </div>
  );
}
