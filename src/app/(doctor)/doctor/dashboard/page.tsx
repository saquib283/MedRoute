'use client';

/**
 * Afzal Healthcare — Doctor Portal Dashboard
 * Displays specialist clinical header, 4 clinical KPIs, upcoming encounters,
 * and active cases requiring physician review or Fit-to-Fly sign-off.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  Calendar,
  ClipboardCheck,
  Activity,
  BriefcaseMedical,
  Building2,
  Stethoscope,
  ArrowRight,
  Plane,
  AlertTriangle,
} from 'lucide-react';

interface DoctorProfile {
  id: string;
  fullName: string;
  qualification: string | null;
  hospital?: { name: string; city: string } | null;
  specialisation?: { name: string } | null;
}

interface DashboardMetrics {
  todayAppointments: number;
  pendingAssessments: number;
  upcomingSurgeries: number;
  activeCases: number;
}

interface UpcomingAppointment {
  id: string;
  caseId: string;
  appointmentType: string;
  scheduledAt: string;
  status: string;
  patient: {
    user: { fullName: string };
    nationality: string;
  };
  case?: {
    id: string;
    status: string;
    isUrgent: boolean;
  } | null;
}

interface PendingClinicalCase {
  id: string;
  status: string;
  isUrgent: boolean;
  treatmentPlan?: {
    procedureName?: string;
    consentAcceptedAt?: string | null;
  } | null;
  patient: {
    nationality: string;
    user: { fullName: string };
  };
  clinicalSteps: Array<{
    id: string;
    title: string;
    status: string;
    requiredRole: string | null;
  }>;
  fitToFlyClearance?: {
    isCleared: boolean;
  } | null;
}

export default function DoctorDashboardPage() {
  const t = useTranslations('portals.doctor.dashboard');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [doctorProfile, setDoctorProfile] = useState<DoctorProfile | null>(null);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [upcomingSchedule, setUpcomingSchedule] = useState<UpcomingAppointment[]>([]);
  const [pendingCases, setPendingCases] = useState<PendingClinicalCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    raw?: unknown;
    fallbackKey: 'loadFailed' | 'loadNetworkError';
  } | null>(null);

  const loadDashboard = useCallback(async (isCancelled?: () => boolean) => {
    try {
      setErrorState(null);
      const res = await fetch('/api/v1/doctor/dashboard');
      const json = await res.json();
      if (isCancelled?.()) return;

      if (!res.ok || !json.success) {
        setErrorState({ raw: json, fallbackKey: 'loadFailed' });
        return;
      }

      setDoctorProfile(json.data?.doctorProfile ?? null);
      setMetrics(json.data?.metrics ?? null);
      setUpcomingSchedule(json.data?.upcomingSchedule ?? []);
      setPendingCases(json.data?.pendingClinicalCases ?? []);
    } catch (err) {
      console.error('Failed to load doctor dashboard:', err);
      if (!isCancelled?.()) {
        setErrorState({ raw: err, fallbackKey: 'loadNetworkError' });
      }
    } finally {
      if (!isCancelled?.()) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadDashboard(() => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadDashboard]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium text-surface-500">{t('loading')}</span>
        </div>
      </div>
    );
  }

  if (errorState) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-danger-800">
            {translateApiError(errorState.raw, tErrors, t(errorState.fallbackKey))}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void loadDashboard()}>
            {t('retry')}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Flat Institutional Specialist Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-surface-200">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-semibold text-surface-900 tracking-tight">
            {t('welcome', { name: formatDoctorDisplayName(doctorProfile?.fullName || '') })}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-surface-500">
            {doctorProfile?.specialisation?.name && (
              <span className="inline-flex items-center gap-1.5">
                <Stethoscope className="w-4 h-4 text-surface-400" />
                {doctorProfile.specialisation.name}
              </span>
            )}
            {doctorProfile?.hospital?.name && (
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-surface-400" />
                {doctorProfile.hospital.name}
                {doctorProfile.hospital.city ? `, ${doctorProfile.hospital.city}` : ''}
              </span>
            )}
            {doctorProfile?.qualification && (
              <span className="text-surface-500">{doctorProfile.qualification}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/doctor/appointments"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
          >
            <Calendar className="w-4 h-4" />
            {t('viewSchedule')}
          </Link>
          <Link
            href="/doctor/patients"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 shadow-2xs transition-colors"
          >
            {t('myPatients')}
          </Link>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-surface-500">
              {t('todayVisits')}
            </p>
            <p className="text-2xl font-semibold text-surface-900 tabular-nums mt-1.5">
              {metrics?.todayAppointments ?? 0}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
        </Card>

        <Card className="p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-surface-500">
              {t('pendingAssessments')}
            </p>
            <p className="text-2xl font-semibold text-surface-900 tabular-nums mt-1.5">
              {metrics?.pendingAssessments ?? 0}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 shrink-0">
            <ClipboardCheck className="w-4 h-4" />
          </div>
        </Card>

        <Card className="p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-surface-500">
              {t('upcomingSurgeries')}
            </p>
            <p className="text-2xl font-semibold text-surface-900 tabular-nums mt-1.5">
              {metrics?.upcomingSurgeries ?? 0}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 shrink-0">
            <Activity className="w-4 h-4" />
          </div>
        </Card>

        <Card className="p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-surface-500">
              {t('activePatients')}
            </p>
            <p className="text-2xl font-semibold text-surface-900 tabular-nums mt-1.5">
              {metrics?.activeCases ?? 0}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 border border-surface-200 flex items-center justify-center text-surface-600 shrink-0">
            <BriefcaseMedical className="w-4 h-4" />
          </div>
        </Card>
      </div>

      {/* Two-Column Clinical Queues */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Today / Upcoming Schedule */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-surface-200">
            <div>
              <h2 className="text-base font-semibold text-surface-900">{t('upcomingTitle')}</h2>
              <p className="text-xs text-surface-500 mt-0.5">
                {t('upcomingSubtitle')}
              </p>
            </div>
            <Link
              href="/doctor/appointments"
              className="min-h-9 text-xs font-medium text-primary-600 hover:text-primary-700 inline-flex items-center gap-1"
            >
              {t('allAppointments')} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {upcomingSchedule.length === 0 ? (
            <div className="py-10 text-center rounded-md bg-surface-50 border border-dashed border-surface-200 text-sm text-surface-500">
              {t('noUpcoming')}
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingSchedule.map((appt) => {
                const targetCaseId = appt.case?.id || appt.caseId;
                return (
                  <div
                    key={appt.id}
                    className="p-3.5 rounded-lg border border-surface-200 bg-surface-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-surface-900">
                          {appt.patient.user.fullName}
                        </span>
                        <span className="text-xs text-surface-500">
                          ({appt.patient.nationality})
                        </span>
                        {appt.case?.isUrgent && (
                          <Badge variant="danger" size="sm">
                            <AlertTriangle className="w-3 h-3" /> {t('urgent')}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-surface-600">
                        <span className="font-medium text-primary-700">
                          {localizeEnumLabel(appt.appointmentType, tEnums, 'label')}
                        </span>
                        <span>•</span>
                        <span className="tabular-nums">
                          {formatLocalizedDate(appt.scheduledAt, locale, 'dateTime')}
                        </span>
                        <span>•</span>
                        <span>{localizeEnumLabel(appt.status, tEnums, 'status')}</span>
                      </div>
                    </div>

                    {targetCaseId && (
                      <Link
                        href={`/doctor/cases/${targetCaseId}`}
                        className="shrink-0 inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
                      >
                        {t('openCase')}
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Active Cases Requiring Physician Review */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-surface-200">
            <div>
              <h2 className="text-base font-semibold text-surface-900">
                {t('reviewTitle')}
              </h2>
              <p className="text-xs text-surface-500 mt-0.5">
                {t('reviewSubtitle')}
              </p>
            </div>
            <Link
              href="/doctor/patients"
              className="min-h-9 text-xs font-medium text-primary-600 hover:text-primary-700 inline-flex items-center gap-1"
            >
              {t('patientRoster')} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {pendingCases.length === 0 ? (
            <div className="py-10 text-center rounded-md bg-surface-50 border border-dashed border-surface-200 text-sm text-surface-500">
              {t('noActiveCases')}
            </div>
          ) : (
            <div className="space-y-3">
              {pendingCases.map((c) => {
                const doctorPendingSteps = c.clinicalSteps.filter(
                  (s) => !s.requiredRole || s.requiredRole === 'DOCTOR'
                );
                return (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-lg border border-surface-200 bg-surface-50/50 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-surface-900">
                            {c.patient.user.fullName}
                          </span>
                          <span className="text-xs text-surface-500">
                            ({c.patient.nationality})
                          </span>
                          {c.isUrgent && (
                            <Badge variant="danger" size="sm">
                              {t('urgent')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CaseStatusBadge status={c.status} />
                          {(c.status === 'INQUIRY_RECEIVED' || c.status === 'UNDER_REVIEW') && (
                            <Badge variant="primary" size="sm">
                              {t('preTravelReview')}
                            </Badge>
                          )}
                          {c.fitToFlyClearance?.isCleared ? (
                            <Badge variant="success" size="sm">
                              <Plane className="w-3 h-3" /> {t('fitToFlyCleared')}
                            </Badge>
                          ) : (
                            <Badge variant="warning" size="sm">
                              <Plane className="w-3 h-3" /> {t('fitToFlyPending')}
                            </Badge>
                          )}
                        </div>
                        {c.treatmentPlan?.procedureName && (
                          <p className="text-xs text-surface-600">
                            {t('planPrefix')}{' '}
                            <span className="font-medium text-surface-800">{c.treatmentPlan.procedureName}</span>
                            {' • '}
                            {c.treatmentPlan.consentAcceptedAt
                              ? t('consentConfirmed')
                              : t('awaitingConsent')}
                          </p>
                        )}
                      </div>

                      <Link
                        href={`/doctor/cases/${c.id}`}
                        className="shrink-0 inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 shadow-2xs transition-colors"
                      >
                        {t('openCase')}
                      </Link>
                    </div>

                    {doctorPendingSteps.length > 0 && (
                      <div className="pt-2.5 border-t border-surface-200/80">
                        <p className="text-xs font-medium text-surface-500 mb-1.5">
                          {t('pendingMilestones', { count: doctorPendingSteps.length })}
                        </p>
                        <ul className="space-y-1">
                          {doctorPendingSteps.slice(0, 3).map((step) => (
                            <li
                              key={step.id}
                              className="text-xs text-surface-700 flex items-center justify-between gap-2"
                            >
                              <span className="truncate">• {step.title}</span>
                              <StatusBadge status={step.status} size="sm" className="shrink-0" />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
