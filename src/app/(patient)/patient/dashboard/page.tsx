'use client';

/**
 * Afzal Healthcare — Patient Care Overview & Stage-Aware Care Hub
 * Clean, flat institutional header, neutral metric summary, dynamic Next Actions,
 * Care Team (Coordinator, Assigned Hospital, Attending Specialist), and Care Roadmap.
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { localizeEnumLabel } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { usePatientSession } from '../patient-session-context';
import {
  CheckCircle2,
  MessageSquare,
  Stethoscope,
  Building2,
  Phone,
  Mail,
  AlertCircle,
  RefreshCw,
  PlaneLanding,
} from 'lucide-react';
import { formatLocalizedDate } from '@/lib/i18n/format';
import { useLocale } from 'next-intl';
import {
  ClinicalRoadmapTree,
  ClinicalStepData,
  FitToFlyData,
} from '@/components/clinical/ClinicalRoadmapTree';
import { PatientNextActionCard } from '@/components/clinical/PatientNextActionCard';
import { DailyCarePlanCard } from '@/components/patient/DailyCarePlanCard';
import { CASE_PHASE_GROUPS, getCasePhaseIndex } from '@/lib/constants';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import type {
  FollowUpMilestone,
  PatientDocumentSummary,
  TravelLogisticsPayload,
  TreatmentPlanPayload,
} from '@/lib/validation/lifecycle-schemas';

interface Coordinator {
  fullName: string;
  email: string;
  phone: string;
}

interface HospitalSummary {
  id: string;
  name: string;
  city?: string | null;
  accreditation?: string | null;
}

interface PrimaryDoctorSummary {
  id: string;
  fullName: string;
  qualification?: string | null;
  specialisation?: {
    id: string;
    name: string;
  } | null;
}

interface ActiveTransferSummary {
  id: string;
  transferType: string;
  destinationType?: string | null;
  isUrgent?: boolean;
  status: string;
  scheduledAt: string;
  pickupLocation: string;
  dropLocation: string;
  flightNumber?: string | null;
  terminalInfo?: string | null;
  vehicleType?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  assignedReceiver?: {
    fullName: string;
    phone?: string | null;
  } | null;
}

interface CaseRecord {
  id: string;
  status: string;
  carePathType?: string | null;
  notes: string | null;
  createdAt: string;
  manager: Coordinator | null;
  hospital?: HospitalSummary | null;
  primaryDoctor?: PrimaryDoctorSummary | null;
  clinicalSteps?: ClinicalStepData[];
  fitToFlyClearance?: FitToFlyData | null;
  treatmentPlan?: TreatmentPlanPayload | null;
  travelLogistics?: TravelLogisticsPayload | null;
  postReturnFollowUps?: FollowUpMilestone[] | null;
  transferBookings?: ActiveTransferSummary[];
  unpaidInvoicesCount?: number;
}

interface LifecycleSnapshotResponse {
  case?: Partial<CaseRecord>;
  hospital?: HospitalSummary | null;
  primaryDoctor?: PrimaryDoctorSummary | null;
  treatmentPlan?: TreatmentPlanPayload | null;
  travelLogistics?: TravelLogisticsPayload | null;
  postReturnFollowUps?: FollowUpMilestone[];
  unpaidBillCount?: number;
  unpaidInvoicesCount?: number;
  documents?: PatientDocumentSummary[];
}

export default function PatientDashboard() {
  const locale = useLocale();
  const t = useTranslations('patient.dashboard');
  const tEnums = useTranslations('enums');
  const { fullName } = usePatientSession();
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [activeCase, setActiveCase] = useState<CaseRecord | null>(null);
  const [lifecycleSnapshot, setLifecycleSnapshot] =
    useState<LifecycleSnapshotResponse | null>(null);
  const [documentsList, setDocumentsList] = useState<PatientDocumentSummary[]>([]);
  const [appointmentsCount, setAppointmentsCount] = useState(0);
  const [documentsCount, setDocumentsCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSwitchingCase, setIsSwitchingCase] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const caseSwitchSeqRef = useRef(0);
  const [requestedModal, setRequestedModal] = useState<
    'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL' | null
  >(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [casesRes, appRes, docRes] = await Promise.all([
        fetch('/api/v1/patient/cases'),
        fetch('/api/v1/patient/appointments'),
        fetch('/api/v1/patient/documents'),
      ]);

      if (!casesRes.ok && !appRes.ok && !docRes.ok) {
        throw new Error('Unable to reach your care portal right now.');
      }

      const [casesData, appData, docData] = await Promise.all([
        casesRes.json(),
        appRes.json(),
        docRes.json(),
      ]);

      const allCases: CaseRecord[] =
        casesData.success && Array.isArray(casesData.data?.cases)
          ? (casesData.data.cases as CaseRecord[])
          : [];
      setCases(allCases);
      const primaryCase: CaseRecord | null = allCases.length > 0 ? allCases[0] : null;
      setSelectedCaseId((prev) =>
        prev && allCases.some((c) => c.id === prev) ? prev : primaryCase?.id || ''
      );
      setActiveCase((prev) => {
        const chosen =
          prev && allCases.some((c) => c.id === prev.id)
            ? allCases.find((c) => c.id === prev.id) || primaryCase
            : primaryCase;
        return chosen;
      });

      if (appData.success && Array.isArray(appData.data?.appointments)) {
        const upcoming = appData.data.appointments.filter(
          (a: { scheduledAt: string; status: string }) =>
            new Date(a.scheduledAt) > new Date() && a.status !== 'CANCELLED'
        );
        setAppointmentsCount(upcoming.length);
      }

      if (docData.success && Array.isArray(docData.data?.documents)) {
        setDocumentsList(docData.data.documents as PatientDocumentSummary[]);
        setDocumentsCount(docData.data.documents.length);
      } else {
        setDocumentsList([]);
      }

      if (primaryCase?.id) {
        try {
          const lifecycleRes = await fetch(`/api/v1/cases/${primaryCase.id}/lifecycle`);
          if (lifecycleRes.ok) {
            const lifecycleJson = await lifecycleRes.json();
            if (lifecycleJson.success && lifecycleJson.data) {
              setLifecycleSnapshot(lifecycleJson.data as LifecycleSnapshotResponse);
            }
          }
        } catch (lifecycleErr) {
          console.error('Failed to fetch case lifecycle snapshot', lifecycleErr);
        }
      } else {
        setLifecycleSnapshot(null);
      }
    } catch (err) {
      console.error('Failed to fetch dashboard data', err);
      setLoadError(
        'We could not load your care overview due to a connection interruption. Your medical records are safe — please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleSelectCase = useCallback(
    async (nextCaseId: string) => {
      if (!nextCaseId || nextCaseId === selectedCaseId) return;
      const seq = ++caseSwitchSeqRef.current;
      setSelectedCaseId(nextCaseId);
      const found = cases.find((c) => c.id === nextCaseId) || null;
      setActiveCase(found);
      setLifecycleSnapshot(null);
      if (!found) return;
      setIsSwitchingCase(true);
      try {
        const lifecycleRes = await fetch(`/api/v1/cases/${found.id}/lifecycle`);
        if (lifecycleRes.ok && seq === caseSwitchSeqRef.current) {
          const lifecycleJson = await lifecycleRes.json();
          if (lifecycleJson.success && lifecycleJson.data) {
            setLifecycleSnapshot(lifecycleJson.data as LifecycleSnapshotResponse);
          }
        }
      } catch (lifecycleErr) {
        console.error('Failed to fetch selected case lifecycle snapshot', lifecycleErr);
      } finally {
        if (seq === caseSwitchSeqRef.current) {
          setIsSwitchingCase(false);
        }
      }
    },
    [cases, selectedCaseId]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData]);

  const handleLifecycleUpdated = useCallback((snapshotRaw: Record<string, unknown>) => {
    const snapshot = snapshotRaw as LifecycleSnapshotResponse;
    setLifecycleSnapshot(snapshot);
    setActiveCase((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(snapshot.case?.status ? { status: snapshot.case.status } : {}),
        ...(snapshot.case?.carePathType !== undefined
          ? { carePathType: snapshot.case.carePathType }
          : {}),
        ...(Array.isArray(snapshot.case?.clinicalSteps)
          ? { clinicalSteps: snapshot.case.clinicalSteps }
          : {}),
        ...(snapshot.hospital !== undefined ? { hospital: snapshot.hospital } : {}),
        ...(snapshot.primaryDoctor !== undefined
          ? { primaryDoctor: snapshot.primaryDoctor }
          : {}),
        ...(snapshot.treatmentPlan !== undefined
          ? { treatmentPlan: snapshot.treatmentPlan }
          : {}),
        ...(snapshot.travelLogistics !== undefined
          ? { travelLogistics: snapshot.travelLogistics }
          : {}),
        ...(snapshot.postReturnFollowUps !== undefined
          ? { postReturnFollowUps: snapshot.postReturnFollowUps }
          : {}),
      };
    });
  }, []);

  const effectiveCaseStatus =
    lifecycleSnapshot?.case?.status || activeCase?.status || 'INQUIRY_RECEIVED';
  const effectiveCarePathType =
    lifecycleSnapshot?.case?.carePathType ?? activeCase?.carePathType ?? null;
  const effectiveHospital = lifecycleSnapshot?.hospital ?? activeCase?.hospital ?? null;
  const effectiveDoctor =
    lifecycleSnapshot?.primaryDoctor ?? activeCase?.primaryDoctor ?? null;
  const effectiveTreatmentPlan =
    lifecycleSnapshot?.treatmentPlan ?? activeCase?.treatmentPlan ?? null;
  const effectiveTravelLogistics =
    lifecycleSnapshot?.travelLogistics ?? activeCase?.travelLogistics ?? null;
  const effectiveFollowUps = useMemo(
    () =>
      lifecycleSnapshot?.postReturnFollowUps ?? activeCase?.postReturnFollowUps ?? [],
    [lifecycleSnapshot?.postReturnFollowUps, activeCase?.postReturnFollowUps]
  );
  const effectiveDocuments = useMemo(
    () => lifecycleSnapshot?.documents ?? documentsList,
    [lifecycleSnapshot?.documents, documentsList]
  );
  const effectiveUnpaidBillCount = lifecycleSnapshot?.unpaidBillCount ?? 0;
  const effectiveUnpaidInvoicesCount =
    lifecycleSnapshot?.unpaidInvoicesCount ?? activeCase?.unpaidInvoicesCount ?? 0;
  const effectiveSteps =
    (lifecycleSnapshot?.case?.clinicalSteps as ClinicalStepData[] | undefined) ??
    activeCase?.clinicalSteps ??
    [];

  const issuedDocCategories = useMemo(() => {
    return new Set(
      effectiveDocuments
        .filter(
          (doc) =>
            doc.verificationStatus === 'ISSUED_BY_HOSPITAL' ||
            doc.verificationStatus === 'VERIFIED'
        )
        .map((doc) => doc.category)
    );
  }, [effectiveDocuments]);

  const hasPendingFollowUp = useMemo(
    () => effectiveFollowUps.some((m) => m.status === 'PENDING'),
    [effectiveFollowUps]
  );

  const activeIndex = useMemo(() => {
    if (!activeCase) return 0;
    return getCasePhaseIndex(effectiveCaseStatus);
  }, [activeCase, effectiveCaseStatus]);

  const progressPercentage = useMemo(() => {
    return Math.round(((activeIndex + 1) / CASE_PHASE_GROUPS.length) * 100);
  }, [activeIndex]);

  const upcomingPickup = useMemo(
    () => activeCase?.transferBookings?.[0] ?? null,
    [activeCase?.transferBookings]
  );

  const firstName = useMemo(() => {
    if (!fullName) return '';
    return fullName.trim().split(/\s+/)[0] || '';
  }, [fullName]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-16 rounded-lg bg-surface-200/70 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-lg bg-white border border-surface-200 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8 animate-fade-in">
      {/* ─── Clean Flat Page Header with Active Stage & Care Progress ────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {firstName ? t('welcomeBack', { name: firstName }) : t('careOverview')}
          </h1>
          <p className="text-sm text-surface-500 mt-1 leading-relaxed">
            {t('subtitle')}
          </p>
          {cases.length > 1 && (
            <div className="mt-3 max-w-sm">
              <Select
                ariaLabel={
                  t.has('selectCaseAria') ? t('selectCaseAria') : 'Select active care case'
                }
                value={selectedCaseId}
                onChange={(val) => void handleSelectCase(val)}
                options={cases.map((c) => ({
                  value: c.id,
                  label: `#${c.id.slice(0, 8)} · ${
                    c.hospital?.name ? `${c.hospital.name} · ` : ''
                  }${localizeEnumLabel(c.status, tEnums, 'status')}`,
                }))}
              />
            </div>
          )}
        </div>

        <div className="bg-white border border-surface-200 rounded-lg px-4 py-3 shadow-2xs shrink-0 sm:min-w-[270px]">
          <div className="flex items-center justify-between text-xs gap-3 mb-1.5">
            <span className="font-medium text-surface-600">
              {activeCase
                ? t('phaseProgress', {
                    current: activeIndex + 1,
                    total: CASE_PHASE_GROUPS.length,
                  })
                : t('gettingStarted')}
            </span>
            <span className="font-semibold text-primary-800 tabular-nums">
              {activeCase
                ? localizeEnumLabel(effectiveCaseStatus, tEnums, 'status')
                : t.has(`phaseLabels.${CASE_PHASE_GROUPS[0].key}.label`)
                ? t(`phaseLabels.${CASE_PHASE_GROUPS[0].key}.label`)
                : CASE_PHASE_GROUPS[0].label}
            </span>
          </div>
          <div className="w-full bg-surface-150 h-2 rounded-full overflow-hidden">
            <div
              className="bg-primary-600 h-full rounded-full transition-[width] duration-300"
              style={{ width: `${activeCase ? progressPercentage : 10}%` }}
            />
          </div>
          <p className="text-xs text-surface-500 mt-1.5 tabular-nums">
            {t('upcomingVisitsSummary', {
              appointments: appointmentsCount,
              documents: documentsCount,
            })}
          </p>
        </div>
      </div>

      {/* ─── Network Error Recovery Banner ───────────────────────────────── */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold">{t('loadErrorHeading')}</h2>
              <p className="text-xs text-danger-800 mt-0.5">{t('loadError')}</p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => void fetchData()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retryButton')}</span>
          </Button>
        </div>
      )}

      {/* ─── Primary Above-the-Fold Focus: Next Actions + Assigned Care Team ── */}
      {isSwitchingCase && (
        <div
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-100 border border-surface-200 text-xs font-medium text-surface-700"
        >
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary-600" aria-hidden="true" />
          <span>
            {t.has('switchingCaseStatus')
              ? t('switchingCaseStatus')
              : 'Updating case overview…'}
          </span>
        </div>
      )}

      <div
        aria-busy={isSwitchingCase}
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start transition-opacity duration-150 ${
          isSwitchingCase ? 'opacity-60' : 'opacity-100'
        }`}
      >
        {/* Left Main Column: Next Actions + Daily Care Plan stacked with zero dead space */}
        <div className="lg:col-span-8 space-y-6 min-w-0">
          <PatientNextActionCard
            caseId={activeCase?.id}
            caseStatus={effectiveCaseStatus}
            carePathType={effectiveCarePathType}
            treatmentPlan={effectiveTreatmentPlan}
            postReturnFollowUps={effectiveFollowUps}
            documents={effectiveDocuments}
            travelLogistics={effectiveTravelLogistics}
            unpaidBillCount={effectiveUnpaidBillCount}
            unpaidInvoicesCount={effectiveUnpaidInvoicesCount}
            hospitalName={effectiveHospital?.name}
            doctorName={
              effectiveDoctor ? formatDoctorDisplayName(effectiveDoctor.fullName) : null
            }
            externalModal={requestedModal}
            onExternalModalClose={() => setRequestedModal(null)}
            onUpdated={handleLifecycleUpdated}
          />

          {upcomingPickup && (
            <Card className="p-5 space-y-3 border-l-4 border-l-primary-600">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-md bg-primary-50 border border-primary-200 text-primary-700 flex items-center justify-center shrink-0">
                    <PlaneLanding className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-[15px] font-semibold text-surface-900">
                      {t('pickupCardTitle')}
                    </h2>
                    <p className="text-xs text-surface-600 mt-0.5 tabular-nums">
                      {formatLocalizedDate(upcomingPickup.scheduledAt, locale, 'dateTime')}
                      {upcomingPickup.flightNumber ? ` · ${upcomingPickup.flightNumber}` : ''}
                      {upcomingPickup.terminalInfo ? ` (${upcomingPickup.terminalInfo})` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {upcomingPickup.isUrgent && (
                    <Badge variant="danger" size="sm" dot>
                      {t('pickupUrgentBadge')}
                    </Badge>
                  )}
                  <Badge
                    variant={upcomingPickup.status === 'IN_PROGRESS' ? 'success' : 'info'}
                    size="sm"
                    dot
                  >
                    {upcomingPickup.status === 'IN_PROGRESS'
                      ? t('pickupStatusEnRoute')
                      : t('pickupStatusScheduled')}
                  </Badge>
                </div>
              </div>

              <div className="text-xs text-surface-700 flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-surface-100">
                <span>
                  <span className="text-surface-500">{t('pickupRouteLabel')}: </span>
                  <span className="font-medium text-surface-900">
                    {upcomingPickup.pickupLocation} → {upcomingPickup.dropLocation}
                  </span>
                </span>
                {upcomingPickup.destinationType === 'HOSPITAL_DIRECT' && (
                  <Badge variant="warning" size="sm">
                    {t('pickupDestHospital')}
                  </Badge>
                )}
                {upcomingPickup.vehicleType && (
                  <span className="text-surface-500">{upcomingPickup.vehicleType}</span>
                )}
              </div>

              {(upcomingPickup.assignedReceiver || upcomingPickup.driverName) && (
                <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                  {upcomingPickup.assignedReceiver && (
                    <span className="text-surface-700">
                      <span className="text-surface-500">{t('pickupReceiverLabel')}: </span>
                      <span className="font-medium text-surface-900">
                        {upcomingPickup.assignedReceiver.fullName}
                      </span>
                      {upcomingPickup.assignedReceiver.phone && (
                        <a
                          href={`tel:${upcomingPickup.assignedReceiver.phone}`}
                          className="ms-1.5 text-primary-700 hover:underline tabular-nums"
                        >
                          {upcomingPickup.assignedReceiver.phone}
                        </a>
                      )}
                    </span>
                  )}
                  {upcomingPickup.driverName && (
                    <span className="text-surface-700">
                      <span className="text-surface-500">{t('pickupDriverLabel')}: </span>
                      <span className="font-medium text-surface-900">
                        {upcomingPickup.driverName}
                      </span>
                      {upcomingPickup.driverPhone && (
                        <a
                          href={`tel:${upcomingPickup.driverPhone}`}
                          className="ms-1.5 text-primary-700 hover:underline tabular-nums"
                        >
                          {upcomingPickup.driverPhone}
                        </a>
                      )}
                    </span>
                  )}
                </div>
              )}

              <div className="pt-1">
                <Link
                  href="/patient/journey?tab=travel"
                  className="inline-flex items-center min-h-9 text-xs font-medium text-primary-700 hover:underline"
                >
                  {t('pickupViewTravel')}
                </Link>
              </div>
            </Card>
          )}

          {!loadError && effectiveSteps.length > 0 && (
            <DailyCarePlanCard
              steps={effectiveSteps as unknown as {
                id: string;
                title: string;
                category: string;
                status: string;
                requiredRole?: string | null;
                scheduledDate?: string | null;
                timeSlot?: string | null;
              }[]}
            />
          )}
        </div>

        {/* Right Sticky Care Team Card (clean hairline rows, zero chunky nested boxes) */}
        <Card padding="none" className="lg:col-span-4 lg:sticky lg:top-24 overflow-hidden">
          <div className="px-6 py-4 border-b border-surface-200">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-surface-900">
              {t('assignedCareTeamTitle')}
            </h2>
            <p className="text-[13px] text-surface-500 mt-0.5">
              {t('assignedCareTeamSubtitle')}
            </p>
          </div>

          <div className="divide-y divide-surface-200 px-6">
            {activeCase?.manager ? (
              <div className="py-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-primary-50 text-primary-800 border border-primary-200 rounded-full flex items-center justify-center font-semibold text-sm shrink-0">
                    {activeCase.manager.fullName.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-surface-900 truncate">
                      {activeCase.manager.fullName}
                    </h3>
                    <p className="text-xs text-surface-500">{t('coordinatorRole')}</p>
                  </div>
                </div>

                {(activeCase.manager.phone || activeCase.manager.email) && (
                  <div className="space-y-1 text-xs pt-1">
                    {activeCase.manager.phone && (
                      <a
                        href={`tel:${activeCase.manager.phone}`}
                        className="flex items-center gap-2.5 min-h-9 text-surface-700 hover:text-primary-700 font-medium transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                        <span className="tabular-nums truncate">{activeCase.manager.phone}</span>
                      </a>
                    )}
                    {activeCase.manager.email && (
                      <a
                        href={`mailto:${activeCase.manager.email}`}
                        className="flex items-center gap-2.5 min-h-9 text-surface-700 hover:text-primary-700 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{activeCase.manager.email}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="py-5 text-xs text-surface-500 leading-relaxed">
                {t('coordinatorAssigning')}
              </p>
            )}

            <div className="py-4 flex items-start gap-3">
              <Building2 className="w-4 h-4 text-surface-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('assignedHospitalLabel')}
                </span>
                <span className="text-sm font-semibold text-surface-900 block mt-0.5">
                  {effectiveHospital?.name || t('evaluatingHospitalMatch')}
                </span>
                {effectiveHospital?.city && (
                  <span className="text-xs text-surface-500 block mt-0.5">
                    {effectiveHospital.city}
                    {effectiveHospital.accreditation
                      ? ` · ${effectiveHospital.accreditation}`
                      : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="py-4 flex items-start gap-3">
              <Stethoscope className="w-4 h-4 text-surface-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('doctorRole')}
                </span>
                <span className="text-sm font-semibold text-surface-900 block mt-0.5">
                  {effectiveDoctor
                    ? formatDoctorDisplayName(effectiveDoctor.fullName)
                    : t('assigningSpecialist')}
                </span>
                {effectiveDoctor?.specialisation?.name && (
                  <span className="text-xs text-surface-500 block mt-0.5">
                    {effectiveDoctor.specialisation.name}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="px-6 py-4 bg-surface-50/80 border-t border-surface-200">
            <Link
              href="/patient/messages"
              className="w-full inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-md bg-white hover:bg-primary-50 text-primary-800 text-xs font-semibold border border-primary-200 transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('openCoordinatorChat')}</span>
            </Link>
          </div>
        </Card>
      </div>

      {/* ─── Treatment Roadmap / Care Progress ───────────────────────────── */}
      {!loadError && effectiveSteps.length > 0 ? (
        <ClinicalRoadmapTree
          steps={effectiveSteps}
          fitToFly={activeCase?.fitToFlyClearance}
          currentStatus={effectiveCaseStatus}
          issuedDocCategories={issuedDocCategories}
          unpaidBillCount={effectiveUnpaidBillCount}
          hasTreatmentPlan={Boolean(effectiveTreatmentPlan?.procedureName)}
          treatmentPlanAccepted={Boolean(effectiveTreatmentPlan?.consentAcceptedAt)}
          hasPendingFollowUp={hasPendingFollowUp}
          onOpenAction={(modal) => setRequestedModal(modal)}
        />
      ) : !loadError ? (
        <Card className="p-5 space-y-5">
          <div className="border-b border-surface-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('fallbackJourneyTitle')}</h2>
              <p className="text-[13px] text-surface-500 mt-0.5">
                {t('fallbackJourneySubtitle')}
              </p>
            </div>

            {activeCase && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-surface-500">{t('currentStageLabel')}</span>
                <Badge variant={effectiveCaseStatus === 'CLOSED' ? 'default' : 'primary'} dot>
                  {localizeEnumLabel(effectiveCaseStatus, tEnums, 'status')}
                </Badge>
              </div>
            )}
          </div>

          {activeCase ? (
            <div className="relative ps-6 sm:ps-0 py-2">
              <div className="hidden sm:block absolute top-6 start-[8%] end-[8%] h-px bg-surface-200 -z-10" />
              <div className="sm:hidden absolute start-3 top-4 bottom-4 w-px bg-surface-200" />

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-5 sm:gap-3">
                {CASE_PHASE_GROUPS.map((step, idx) => {
                  const isPassed = idx < activeIndex;
                  const isActive = idx === activeIndex;

                  return (
                    <div
                      key={step.key}
                      className="flex sm:flex-col sm:items-center sm:text-center gap-3 sm:gap-2 relative"
                    >
                      <div
                        className={`
                          w-7 h-7 rounded-md flex items-center justify-center shrink-0 border font-semibold text-xs tabular-nums
                          ${
                            isPassed
                              ? 'bg-primary-600 border-primary-600 text-white'
                              : isActive
                              ? 'bg-primary-50 border-primary-600 text-primary-800'
                              : 'bg-white border-surface-300 text-surface-500'
                          }
                        `}
                      >
                        {isPassed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          idx + 1
                        )}
                      </div>

                      <div>
                        <p
                          className={`text-xs font-medium ${
                            isActive
                              ? 'text-primary-800 font-semibold'
                              : isPassed
                              ? 'text-surface-900'
                              : 'text-surface-500'
                          }`}
                        >
                          {t.has(`phaseLabels.${step.key}.label`)
                            ? t(`phaseLabels.${step.key}.label`)
                            : step.label}
                        </p>
                        <p className="text-xs text-surface-500 mt-0.5 leading-snug max-w-[160px] sm:mx-auto">
                          {t.has(`phaseLabels.${step.key}.desc`)
                            ? t(`phaseLabels.${step.key}.desc`)
                            : step.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeCase.notes && (
                <div className="mt-6 p-4 bg-surface-50 rounded-md flex items-start gap-3">
                  <MessageSquare
                    className="w-4 h-4 text-primary-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-medium text-surface-900">{t('coordinatorUpdateLabel')}</p>
                    <p className="text-xs text-surface-600 mt-0.5 leading-relaxed">
                      {activeCase.notes}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-8 space-y-2">
              <p className="text-sm font-medium text-surface-800">
                {t('preparingCaseTitle')}
              </p>
              <p className="text-xs text-surface-500 max-w-md mx-auto">
                {t('preparingCaseDesc')}
              </p>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
