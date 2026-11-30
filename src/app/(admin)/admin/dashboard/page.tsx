'use client';

/**
 * Afzal Healthcare — Admin Dashboard
 * Platform-wide 4-KPI executive summary + compact operational health strip,
 * case status distribution, coordinator workload, top hospitals, and audit activity.
 */

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import {
  AlertTriangle,
  Briefcase,
  Calendar,
  MapPin,
  Stethoscope,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';

interface DashboardData {
  metrics: {
    totalUsers: number;
    totalPatients: number;
    totalManagers: number;
    totalDoctors: number;
    activeCases: number;
    appointmentsThisPeriod: number;
    pendingEscalations: number;
    openLeads?: number;
    slaBreachedLeads?: number;
  };
  trends: { appointments: number; cases: number };
  statusDistribution: { status: string; count: number }[];
  managerWorkload: { managerId: string; managerName: string; activeCases: number }[];
  topHospitals: { id: string; name: string; city: string; appointments: number; doctors: number }[];
  recentActivity: {
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
    actor: { fullName: string; role: string };
  }[];
  period: string;
}

const STATUS_LABELS: Record<string, string> = {
  INQUIRY_RECEIVED: 'Inquiry',
  UNDER_REVIEW: 'Review',
  PRE_OP_CLEARANCE: 'Pre-Op',
  PLAN_CONFIRMED: 'Confirmed',
  IN_TREATMENT: 'Treatment',
  ICU_RECOVERY: 'ICU / CCU',
  WARD_RECOVERY: 'Ward',
  POST_TREATMENT: 'Post-Tx',
  OUTPATIENT_RECUPERATION: 'Outpatient',
  FIT_TO_FLY_CLEARED: 'Fit-to-Fly',
  REMOTE_REHAB: 'Tele-Rehab',
  CLOSED: 'Closed',
};

const STATUS_COLORS: Record<string, { bg: string; text: string; colorVar: string }> = {
  INQUIRY_RECEIVED: { bg: 'bg-info-50', text: 'text-info-700', colorVar: 'var(--color-info-500)' },
  UNDER_REVIEW: { bg: 'bg-warning-50', text: 'text-warning-700', colorVar: 'var(--color-warning-500)' },
  PRE_OP_CLEARANCE: { bg: 'bg-info-100', text: 'text-info-800', colorVar: 'var(--color-info-600)' },
  PLAN_CONFIRMED: { bg: 'bg-primary-50', text: 'text-primary-700', colorVar: 'var(--color-primary-600)' },
  IN_TREATMENT: { bg: 'bg-primary-100', text: 'text-primary-800', colorVar: 'var(--color-primary-700)' },
  ICU_RECOVERY: { bg: 'bg-danger-50', text: 'text-danger-700', colorVar: 'var(--color-danger-600)' },
  WARD_RECOVERY: { bg: 'bg-warning-100', text: 'text-warning-800', colorVar: 'var(--color-warning-600)' },
  POST_TREATMENT: { bg: 'bg-success-50', text: 'text-success-700', colorVar: 'var(--color-success-500)' },
  OUTPATIENT_RECUPERATION: { bg: 'bg-primary-50', text: 'text-primary-700', colorVar: 'var(--color-primary-500)' },
  FIT_TO_FLY_CLEARED: { bg: 'bg-success-100', text: 'text-success-800', colorVar: 'var(--color-success-600)' },
  REMOTE_REHAB: { bg: 'bg-primary-100', text: 'text-primary-900', colorVar: 'var(--color-primary-800)' },
  CLOSED: { bg: 'bg-surface-200', text: 'text-surface-700', colorVar: 'var(--color-surface-400)' },
};

const PERIODS = [
  { value: '7d', label: '7 Days' },
  { value: '30d', label: '30 Days' },
  { value: '90d', label: '90 Days' },
  { value: 'all', label: 'All Time' },
];

function TrendBadge({ value }: { value: number }) {
  if (value === 0) return <span className="text-xs text-surface-400 font-medium">—</span>;
  const isUp = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-xs font-medium tabular-nums ${
        isUp
          ? 'bg-success-50 text-success-700 border border-success-200'
          : 'bg-danger-50 text-danger-700 border border-danger-200'
      }`}
    >
      {isUp ? '↑' : '↓'} {Math.abs(value)}%
    </span>
  );
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('7d');

  useEffect(() => {
    let cancelled = false;
    async function fetchDashboard() {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/admin/dashboard?period=${period}`);
        const json = await res.json();
        if (!cancelled && json.success) setData(json.data);
      } catch (err) {
        console.error('Dashboard fetch error:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    const timer = setTimeout(() => {
      void fetchDashboard();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [period]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const m = data?.metrics;
  const slaBreachedCount = m?.slaBreachedLeads ?? 0;
  const pendingEscalations = m?.pendingEscalations ?? 0;
  const statusTotal = data?.statusDistribution.reduce((s, d) => s + d.count, 0) || 0;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">
            Operations Dashboard
          </h1>
          <p className="text-sm text-surface-500 mt-1">
            Real-time metrics, case flow, hospital assignments, and system audit feed.
          </p>
        </div>

        {/* Period Switcher */}
        <div className="flex bg-surface-100 p-1 rounded-md border border-surface-200 self-start sm:self-center">
          {PERIODS.map((p) => {
            const isActive = period === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setPeriod(p.value)}
                className={`min-h-11 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  isActive
                    ? 'bg-white text-surface-900 shadow-2xs border border-surface-200'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top Fold: 4 Primary Headline KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-surface-500">Active cases</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                {m?.activeCases || 0}
              </p>
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Briefcase className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-center gap-2 mt-4 pt-3 border-t border-surface-200">
            <TrendBadge value={data?.trends.cases ?? 0} />
            <span className="text-xs text-surface-500 font-medium">vs previous period</span>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-surface-500">Pending escalations</p>
              <p
                className={`text-2xl font-semibold tracking-tight tabular-nums ${
                  pendingEscalations > 0 ? 'text-danger-700' : 'text-surface-900'
                }`}
              >
                {pendingEscalations}
              </p>
            </div>
            <div
              className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                pendingEscalations > 0
                  ? 'bg-danger-50 text-danger-700 border-danger-200'
                  : 'bg-surface-100 text-surface-600 border-surface-200'
              }`}
            >
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-surface-200">
            <Link
              href="/admin/escalations"
              className="inline-flex items-center min-h-11 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
            >
              {pendingEscalations > 0 ? 'Review escalations →' : 'View escalation queue →'}
            </Link>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-surface-500">Active leads</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                {m?.openLeads ?? 0}
              </p>
            </div>
            <div
              className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                slaBreachedCount > 0
                  ? 'bg-danger-50 text-danger-700 border-danger-200'
                  : 'bg-surface-100 text-surface-600 border-surface-200'
              }`}
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-surface-200 flex items-center justify-between gap-2">
            <Link
              href="/admin/leads"
              className="inline-flex items-center min-h-11 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
            >
              Open Leads CRM →
            </Link>
            <span
              className={`text-xs font-medium tabular-nums ${
                slaBreachedCount > 0 ? 'text-danger-700' : 'text-surface-500'
              }`}
            >
              {slaBreachedCount} SLA breached
            </span>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-surface-500">Appointments</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900">
                {m?.appointmentsThisPeriod || 0}
              </p>
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-center gap-2 mt-4 pt-3 border-t border-surface-200">
            <TrendBadge value={data?.trends.appointments ?? 0} />
            <span className="text-xs text-surface-500 font-medium">vs previous period</span>
          </div>
        </Card>
      </div>

      {/* Compact Secondary Operational Health Strip */}
      <div className="rounded-lg border border-surface-200 bg-white px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div className="inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-surface-500" aria-hidden="true" />
            <span className="text-xs text-surface-500">Total Users:</span>
            <span className="font-semibold tabular-nums text-surface-900">
              {m?.totalUsers || 0}
            </span>
          </div>
          <div className="inline-flex items-center gap-2">
            <span className="text-xs text-surface-500">Active Patients:</span>
            <span className="font-semibold tabular-nums text-surface-900">
              {m?.totalPatients || 0}
            </span>
          </div>
          <div className="inline-flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-surface-500" aria-hidden="true" />
            <span className="text-xs text-surface-500">Coordinators:</span>
            <span className="font-semibold tabular-nums text-surface-900">
              {m?.totalManagers || 0}
            </span>
          </div>
          <div className="inline-flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-surface-500" aria-hidden="true" />
            <span className="text-xs text-surface-500">Doctors:</span>
            <span className="font-semibold tabular-nums text-surface-900">
              {m?.totalDoctors || 0}
            </span>
          </div>
          <div className="inline-flex items-center gap-2">
            <span className="text-xs text-surface-500">SLA Attention:</span>
            <span
              className={`font-semibold tabular-nums ${
                slaBreachedCount > 0 ? 'text-danger-700' : 'text-success-700'
              }`}
            >
              {slaBreachedCount}
            </span>
          </div>
        </div>

        <Link
          href="/admin/analytics"
          className="inline-flex items-center min-h-11 px-3 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors shrink-0"
        >
          Advanced Analytics →
        </Link>
      </div>

      {/* Row 2: Analytics Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Case Status Distribution */}
        <Card padding="lg">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-semibold text-surface-900">Case status proportions</h2>
              <p className="text-xs text-surface-500 mt-0.5">
                Platform case status segment breakdown
              </p>
            </div>
            <Badge variant="primary">{statusTotal} Cases</Badge>
          </div>

          {statusTotal > 0 ? (
            <div className="space-y-5">
              <div className="h-2.5 bg-surface-100 rounded-full flex overflow-hidden border border-surface-200">
                {data?.statusDistribution.map((d) => {
                  const pct = (d.count / statusTotal) * 100;
                  const color = STATUS_COLORS[d.status]?.colorVar || 'var(--color-surface-300)';
                  return (
                    <div
                      key={d.status}
                      className="h-full transition-opacity hover:opacity-90 first:rounded-l-full last:rounded-r-full"
                      style={{ width: `${pct}%`, backgroundColor: color }}
                      title={`${STATUS_LABELS[d.status] || d.status}: ${d.count} cases (${Math.round(pct)}%)`}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                {data?.statusDistribution.map((d) => {
                  const pct = Math.round((d.count / statusTotal) * 100);
                  const style = STATUS_COLORS[d.status] || {
                    bg: 'bg-surface-200',
                    text: 'text-surface-700',
                    colorVar: 'var(--color-surface-400)',
                  };
                  return (
                    <div
                      key={d.status}
                      className="flex items-center justify-between p-2.5 rounded-md border border-surface-200 bg-surface-100/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: style.colorVar }}
                        />
                        <span className="text-xs font-medium text-surface-700 truncate">
                          {STATUS_LABELS[d.status] || d.status}
                        </span>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <span className="text-xs font-semibold tabular-nums text-surface-900">
                          {d.count}
                        </span>
                        <span className="text-xs text-surface-500 tabular-nums ml-1">({pct}%)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm text-surface-500 text-center py-10">
              No active cases registered.
            </p>
          )}
        </Card>

        {/* Coordinator Workload */}
        <Card padding="lg">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-surface-900">Coordinator workload</h2>
            <p className="text-xs text-surface-500 mt-0.5">
              Active case distribution across operations coordinators
            </p>
          </div>
          {data?.managerWorkload && data.managerWorkload.length > 0 ? (
            <div className="space-y-4">
              {data.managerWorkload.slice(0, 5).map((mw, i) => {
                const maxCases = data.managerWorkload[0]?.activeCases || 1;
                const pct = Math.round((mw.activeCases / maxCases) * 100);
                return (
                  <div key={mw.managerId} className="flex items-center gap-3">
                    <span className="text-xs font-medium tabular-nums text-surface-500 w-4 text-center">
                      {i + 1}
                    </span>

                    <div className="w-8 h-8 rounded-full bg-surface-100 flex items-center justify-center text-surface-700 font-semibold text-xs shrink-0 border border-surface-200">
                      {mw.managerName.charAt(0)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-surface-700 truncate">
                          {mw.managerName}
                        </span>
                        <span className="text-surface-900 font-semibold tabular-nums">
                          {mw.activeCases} active
                        </span>
                      </div>
                      <div className="h-1.5 bg-surface-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary-600 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-surface-500 text-center py-10">
              No active coordinator assignments.
            </p>
          )}
        </Card>
      </div>

      {/* Row 3: Top Hospitals Table */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-surface-900">Top hospital partners</h2>
            <p className="text-xs text-surface-500 mt-0.5">
              Healthcare providers ranked by appointment volume
            </p>
          </div>
          <Badge variant="info">Partnerships</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-200 bg-surface-100">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                  Hospital Name
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                  City Location
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                  Total Appointments
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                  Active Staff Doctors
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-200">
              {data?.topHospitals && data.topHospitals.length > 0 ? (
                data.topHospitals.map((h) => (
                  <tr key={h.id} className="hover:bg-surface-100/60 transition-colors">
                    <td className="px-5 py-3.5 text-sm font-medium text-surface-900">{h.name}</td>
                    <td className="px-5 py-3.5 text-sm text-surface-600">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-surface-400" aria-hidden="true" />{' '}
                        {h.city}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-sm text-surface-900 font-semibold tabular-nums">
                      {h.appointments}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-surface-600 tabular-nums">
                      {h.doctors} doctors
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-sm text-surface-500">
                    No partner hospital records.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Row 4: Recent Activities Timeline */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-200">
          <h2 className="text-base font-semibold text-surface-900">Operational audit activity</h2>
          <p className="text-xs text-surface-500 mt-0.5">
            Recent administrative modifications and platform actions
          </p>
        </div>
        <div className="p-5 relative">
          {data?.recentActivity && data.recentActivity.length > 0 ? (
            <div className="space-y-4 relative">
              <div className="absolute top-4 bottom-4 left-6 w-px bg-surface-200" />
              {data.recentActivity.map((log) => {
                const isSystemAction = ['DEACTIVATE', 'DELETE', 'ESCALATION'].some((act) =>
                  log.action.includes(act)
                );
                const isCreateAction = ['CREATE', 'ACTIVATE'].some((act) =>
                  log.action.includes(act)
                );
                const actionBadgeColor = isSystemAction
                  ? 'danger'
                  : isCreateAction
                    ? 'success'
                    : 'primary';

                return (
                  <div
                    key={log.id}
                    className="flex gap-3.5 items-start hover:bg-surface-100/60 p-2 rounded-md transition-colors relative"
                  >
                    <div className="w-8 h-8 rounded-full bg-surface-100 border border-surface-200 text-surface-700 font-semibold text-xs flex items-center justify-center shrink-0 z-10">
                      {log.actor.fullName.charAt(0)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <p className="text-sm text-surface-800 font-medium">
                          <span className="font-semibold text-surface-900">
                            {log.actor.fullName}
                          </span>{' '}
                          <span className="text-surface-500">performed</span>{' '}
                          <span className="text-surface-800 font-medium bg-surface-100 border border-surface-200 px-1.5 py-0.5 rounded-md text-xs font-mono">
                            {log.action}
                          </span>
                        </p>
                        <span className="text-xs text-surface-500 tabular-nums sm:text-right">
                          {new Date(log.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          • {new Date(log.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-1.5">
                        <Badge variant={actionBadgeColor} size="sm">
                          {log.entityType}
                        </Badge>
                        <span className="text-xs text-surface-500 tabular-nums">
                          Ref: {log.entityId}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-sm text-surface-500">
              No activity logs recorded.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
