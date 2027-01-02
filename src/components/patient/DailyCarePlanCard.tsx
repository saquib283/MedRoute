'use client';

/**
 * Afzal Healthcare — Patient Daily Care Plan Card
 * Groups upcoming ClinicalStep milestones into Today / Upcoming / Next Steps
 * so patients immediately see scheduled tests, admission, surgery, or discharge plans.
 */

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatLocalizedDate } from '@/lib/i18n/format';
import { CalendarCheck, CheckCircle2, Clock } from 'lucide-react';

export interface DailyPlanStep {
  id: string;
  title: string;
  category: string;
  status: string;
  requiredRole?: string | null;
  scheduledDate?: string | null;
  timeSlot?: string | null;
}

export function DailyCarePlanCard({ steps }: { steps: DailyPlanStep[] }) {
  const locale = useLocale();
  const t = useTranslations('patient.dailyPlan');

  const { todaySteps, upcomingSteps } = useMemo(() => {
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const active = steps.filter((s) => s.status !== 'COMPLETED');
    const today = active.filter(
      (s) => s.scheduledDate && s.scheduledDate.slice(0, 10) === todayKey
    );
    const upcoming = active
      .filter((s) => !s.scheduledDate || s.scheduledDate.slice(0, 10) !== todayKey)
      .sort((a, b) => {
        if (a.scheduledDate && b.scheduledDate) {
          return a.scheduledDate.localeCompare(b.scheduledDate);
        }
        if (a.scheduledDate) return -1;
        if (b.scheduledDate) return 1;
        return 0;
      })
      .slice(0, 4);
    return { todaySteps: today, upcomingSteps: upcoming };
  }, [steps]);

  if (steps.length === 0) return null;

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="p-5 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-primary-50 border border-primary-200 flex items-center justify-center shrink-0">
            <CalendarCheck className="w-4 h-4 text-primary-600" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-surface-900">{t('title')}</h2>
            <p className="text-xs text-surface-500 mt-0.5">{t('subtitle')}</p>
          </div>
        </div>
        <Link
          href="/patient/journey"
          className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-md text-xs font-semibold text-primary-700 hover:bg-primary-50 transition-colors"
        >
          {t('viewFullJourney')}
        </Link>
      </div>

      {todaySteps.length === 0 && upcomingSteps.length === 0 ? (
        <div className="p-5 flex items-center gap-2.5 text-sm text-success-700">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('allCompleted')}</span>
        </div>
      ) : (
        <div className="divide-y divide-surface-200">
          {todaySteps.length > 0 && (
            <div className="p-4 bg-primary-50/60 space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary-700">
                {t('todayHeading')}
              </p>
              {todaySteps.map((step) => (
                <div
                  key={step.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-white border border-primary-200 rounded-md px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-surface-900">{step.title}</p>
                    {step.timeSlot && (
                      <p className="text-xs text-primary-700 mt-0.5 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {step.timeSlot}
                      </p>
                    )}
                  </div>
                  <Badge variant="info" size="sm">
                    {t.has(`categories.${step.category}`) ? t(`categories.${step.category}`) : step.category}
                  </Badge>
                </div>
              ))}
            </div>
          )}

          {upcomingSteps.map((step) => (
            <div
              key={step.id}
              className="px-5 py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-surface-900">{step.title}</p>
                <p className="text-xs text-surface-500 mt-0.5">
                  {step.scheduledDate
                    ? `${formatLocalizedDate(step.scheduledDate, locale)}${step.timeSlot ? ` · ${step.timeSlot}` : ''}`
                    : t('unscheduledTask')}
                  {step.requiredRole ? ` · ${t('ownerLabel')}: ${step.requiredRole}` : ''}
                </p>
              </div>
              <Badge
                variant={step.status === 'IN_PROGRESS' ? 'warning' : 'default'}
                size="sm"
              >
                {t.has(`categories.${step.category}`) ? t(`categories.${step.category}`) : step.category}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
