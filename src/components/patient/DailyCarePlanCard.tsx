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

function humanizeStepTitle(raw: string): string {
  return raw
    .replace(/\bDICOM\s+Review\b/gi, 'Scans Review')
    .replace(/\bMulti-Disciplinary Team\s*\(MDT\)\s*Board\b/gi, 'Specialist Team')
    .replace(/\b\(MDT\)\b/gi, '')
    .replace(/\bMDT\b/gi, 'Specialist Team')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function DailyCarePlanCard({ steps }: { steps: DailyPlanStep[] }) {
  const locale = useLocale();
  const t = useTranslations('patient.dailyPlan');

  const resolveOwner = (role: string) =>
    t.has(`roles.${role}`) ? t(`roles.${role}`) : role;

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
      <div className="px-6 py-4 border-b border-surface-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md bg-primary-50 border border-primary-200 flex items-center justify-center shrink-0">
            <CalendarCheck className="w-4 h-4 text-primary-600" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-surface-900">{t('title')}</h2>
            <p className="text-[13px] text-surface-500 mt-0.5">{t('subtitle')}</p>
          </div>
        </div>
        <Link
          href="/patient/journey"
          className="inline-flex items-center justify-center min-h-9 px-3 rounded-md text-xs font-semibold text-primary-700 hover:bg-primary-50 transition-colors shrink-0"
        >
          {t('viewFullJourney')}
        </Link>
      </div>

      {todaySteps.length === 0 && upcomingSteps.length === 0 ? (
        <div className="px-6 py-5 flex items-center gap-2.5 text-sm text-success-700">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('allCompleted')}</span>
        </div>
      ) : (
        <div className="divide-y divide-surface-200">
          {todaySteps.length > 0 && (
            <div className="px-6 py-4 bg-primary-50/50 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-700">
                {t('todayHeading')}
              </p>
              {todaySteps.map((step) => (
                <div
                  key={step.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-white border border-primary-200 rounded-md px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-surface-900">{humanizeStepTitle(step.title)}</p>
                    {step.timeSlot && (
                      <p className="text-xs text-primary-700 mt-0.5 inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {step.timeSlot}
                      </p>
                    )}
                  </div>
                  <Badge variant="info" size="sm" dot>
                    {t.has(`categories.${step.category}`) ? t(`categories.${step.category}`) : step.category}
                  </Badge>
                </div>
              ))}
            </div>
          )}

          {upcomingSteps.map((step, idx) => (
            <div
              key={step.id}
              className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-surface-50/60 transition-colors"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    step.status === 'IN_PROGRESS'
                      ? 'bg-primary-600 ring-4 ring-primary-100'
                      : idx === 0
                      ? 'bg-surface-400'
                      : 'bg-surface-300'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-surface-900">{humanizeStepTitle(step.title)}</p>
                  <p className="text-xs text-surface-500 mt-0.5">
                    {step.scheduledDate
                      ? `${formatLocalizedDate(step.scheduledDate, locale)}${step.timeSlot ? ` · ${step.timeSlot}` : ''}`
                      : t('unscheduledTask')}
                    {step.requiredRole ? ` · ${t('ownerLabel')}: ${resolveOwner(step.requiredRole)}` : ''}
                  </p>
                </div>
              </div>
              <Badge
                variant={step.status === 'IN_PROGRESS' ? 'primary' : 'default'}
                size="sm"
                dot={step.status === 'IN_PROGRESS'}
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
