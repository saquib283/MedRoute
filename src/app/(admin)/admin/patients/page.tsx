'use client';

/**
 * Afzal Healthcare — Admin Patient Management
 * Paginated patient list with search, filters, and manager reassignment.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, SUPPORTED_LOCALES, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';

interface Patient {
  id: string;
  nationality: string;
  urgencyLevel: string;
  primaryLanguage: string | null;
  createdAt: string;
  user: { fullName: string; email: string; phone: string | null; isActive: boolean; createdAt: string };
  assignedManager: { id: string; fullName: string; email?: string } | null;
  _count: { cases: number; documents: number; appointments: number };
}

interface ManagerOption { id: string; fullName: string; }

const URGENCY_OPTIONS = ['ROUTINE', 'SEMI_URGENT', 'URGENT'];
const URGENCY_BADGE: Record<string, 'default' | 'warning' | 'danger'> = {
  ROUTINE: 'default', SEMI_URGENT: 'warning', URGENT: 'danger',
};

export default function AdminPatientsPage() {
  const t = useTranslations('admin.patients');
  const tCases = useTranslations('admin.cases');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [patients, setPatients] = useState<Patient[]>([]);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState('');
  const [managerFilter, setManagerFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // Detail drawer
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [reassignManagerId, setReassignManagerId] = useState('');
  const [reassigning, setReassigning] = useState(false);
  const [confirmReassignOpen, setConfirmReassignOpen] = useState(false);

  const fetchPatients = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) params.set('search', search);
      if (urgencyFilter) params.set('urgency', urgencyFilter);
      if (managerFilter) params.set('managerId', managerFilter);
      const res = await fetch(`/api/v1/admin/patients?${params}`);
      const data = await res.json();
      if (data.success) {
        setPatients(data.data.patients);
        setPagination(data.data.pagination);
      }
    } catch (err) { console.error(err); } finally { setLoading(false); }
  }, [search, urgencyFilter, managerFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPatients();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchPatients]);

  useEffect(() => {
    // Fetch managers for filter + reassignment
    fetch('/api/v1/admin/users?role=MANAGER&limit=100')
      .then(r => r.json())
      .then(d => { if (d.success) setManagers(d.data.users.map((u: { id: string; fullName: string }) => ({ id: u.id, fullName: u.fullName }))); })
      .catch(() => {});
  }, []);

  const executeReassign = async () => {
    if (!selectedPatient) return;
    setReassigning(true);
    try {
      const res = await fetch('/api/v1/admin/patients', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedPatient.id, assignedManagerId: reassignManagerId || null }),
      });
      const data = await res.json();
      if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('reassignFailed'))); return; }
      toast.success(t('reassignedSuccess'));
      setSelectedPatient(null);
      fetchPatients(pagination.page);
    } catch { toast.error(t('reassignError')); } finally {
      setReassigning(false);
      setConfirmReassignOpen(false);
    }
  };

  const getUrgencyLabel = (lvl: string) =>
    t.has(`urgencyLabels.${lvl}`) ? t(`urgencyLabels.${lvl}`) : lvl;

  const formatPrimaryLanguage = (lang: string | null) => {
    if (!lang) return '—';
    const lower = lang.toLowerCase();
    if (SUPPORTED_LOCALES.includes(lower as (typeof SUPPORTED_LOCALES)[number])) {
      return LOCALE_META[normalizeLocale(lower)].nativeName;
    }
    return lang;
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <Link
          href="/admin/patients/create"
          className="bg-primary-600 hover:bg-primary-700 text-white min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors inline-flex items-center justify-center gap-2"
        >
          {t('onboardBtn')}
        </Link>
      </div>

      {/* Filters */}
      <Card padding="sm" className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
        />
        <Select
          value={urgencyFilter}
          onChange={setUrgencyFilter}
          options={[
            { value: '', label: t('allUrgency') },
            ...URGENCY_OPTIONS.map((u) => ({ value: u, label: getUrgencyLabel(u) }))
          ]}
          placeholder={t('allUrgency')}
          className="w-full sm:w-48"
        />
        <Select
          value={managerFilter}
          onChange={setManagerFilter}
          options={[
            { value: '', label: t('allCoordinators') },
            ...managers.map((m) => ({ value: m.id, label: m.fullName }))
          ]}
          placeholder={t('allCoordinators')}
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchPatients()}>{t('searchBtn')}</Button>
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16"><div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thPatient')}</TableHead>
                <TableHead className="px-5">{t('thUrgency')}</TableHead>
                <TableHead className="px-5">{t('thCoordinator')}</TableHead>
                <TableHead align="end" className="px-5">{t('thCases')}</TableHead>
                <TableHead className="px-5">{t('thJoined')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {patients.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={6} align="center" className="px-5 py-12 text-surface-500">{t('empty')}</TableCell>
                </TableRow>
              ) : (
                patients.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell dataLabel={t('thPatient')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-900">{p.user.fullName}</p>
                        <p className="text-xs text-surface-500">{p.user.email} · {p.nationality}</p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thUrgency')} className="px-5 py-3.5">
                      <Badge variant={URGENCY_BADGE[p.urgencyLevel] || 'default'}>{getUrgencyLabel(p.urgencyLevel)}</Badge>
                    </TableCell>
                    <TableCell dataLabel={t('thCoordinator')} className="px-5 py-3.5 text-surface-600">{p.assignedManager?.fullName || '—'}</TableCell>
                    <TableCell dataLabel={t('thCases')} align="end" numeric className="px-5 py-3.5 text-surface-700 font-medium">{p._count.cases}</TableCell>
                    <TableCell dataLabel={t('thJoined')} numeric className="px-5 py-3.5 text-xs text-surface-500">{formatLocalizedDate(p.user.createdAt, locale, 'short')}</TableCell>
                    <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                      <Button variant="ghost" size="sm" onClick={() => { setConfirmReassignOpen(false); setSelectedPatient(p); setReassignManagerId(p.assignedManager?.id || ''); }}>{t('viewBtn')}</Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">{t('pageOf', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchPatients(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchPatients(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>

      {/* Patient Detail Modal */}
      <Modal
        open={Boolean(selectedPatient)}
        onClose={() => {
          setConfirmReassignOpen(false);
          setSelectedPatient(null);
        }}
        preventClose={reassigning || confirmReassignOpen}
        title={t('detailTitle')}
        maxWidth="lg"
      >
        {selectedPatient && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><p className="text-xs font-medium text-surface-500">{t('labelName')}</p><p className="text-sm font-medium text-surface-900 mt-0.5">{selectedPatient.user.fullName}</p></div>
              <div><p className="text-xs font-medium text-surface-500">{t('labelEmail')}</p><p className="text-sm text-surface-700 mt-0.5 break-all">{selectedPatient.user.email}</p></div>
              <div><p className="text-xs font-medium text-surface-500">{t('labelNationality')}</p><p className="text-sm text-surface-700 mt-0.5">{selectedPatient.nationality}</p></div>
              <div><p className="text-xs font-medium text-surface-500">{t('labelLanguage')}</p><p className="text-sm text-surface-700 mt-0.5">{formatPrimaryLanguage(selectedPatient.primaryLanguage)}</p></div>
              <div><p className="text-xs font-medium text-surface-500">{t('labelUrgency')}</p><p className="mt-0.5"><Badge variant={URGENCY_BADGE[selectedPatient.urgencyLevel] || 'default'}>{getUrgencyLabel(selectedPatient.urgencyLevel)}</Badge></p></div>
              <div><p className="text-xs font-medium text-surface-500">{t('labelStatus')}</p><p className="mt-0.5"><Badge variant={selectedPatient.user.isActive ? 'success' : 'danger'} dot>{selectedPatient.user.isActive ? t('statusActive') : t('statusInactive')}</Badge></p></div>
            </div>
            <div className="grid grid-cols-3 gap-4 p-3 bg-surface-100 rounded-md border border-surface-200">
              <div className="text-center"><p className="text-lg font-semibold tabular-nums text-surface-900">{selectedPatient._count.cases}</p><p className="text-xs text-surface-500 font-medium">{t('statCases')}</p></div>
              <div className="text-center"><p className="text-lg font-semibold tabular-nums text-surface-900">{selectedPatient._count.appointments}</p><p className="text-xs text-surface-500 font-medium">{t('statAppointments')}</p></div>
              <div className="text-center"><p className="text-lg font-semibold tabular-nums text-surface-900">{selectedPatient._count.documents}</p><p className="text-xs text-surface-500 font-medium">{t('statDocuments')}</p></div>
            </div>

            {/* Reassign Coordinator */}
            <div className="space-y-2.5 pt-3 border-t border-surface-200">
              <p className="text-xs font-medium text-surface-700">{t('assignedCoordinatorLabel')}</p>
              <p className="text-sm text-surface-600">{selectedPatient.assignedManager?.fullName || t('noCoordinatorAssigned')}</p>
              <Select
                value={reassignManagerId}
                onChange={setReassignManagerId}
                options={[
                  { value: '', label: t('selectNoCoordinator') },
                  ...managers.map((m) => ({ value: m.id, label: m.fullName }))
                ]}
                placeholder={t('selectCoordinatorPlaceholder')}
              />
              <Button
                size="sm"
                className="w-full"
                disabled={reassignManagerId === (selectedPatient.assignedManager?.id || '')}
                onClick={() => setConfirmReassignOpen(true)}
                isLoading={reassigning}
              >
                {t('reassignBtn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmReassignOpen && Boolean(selectedPatient)}
        title={tCases('reassignTitle')}
        message={tCases('reassignMessage')}
        details={
          selectedPatient
            ? ([
                { label: t('labelName'), value: selectedPatient.user.fullName },
                {
                  label: tCases('transitionLabel'),
                  value: `${selectedPatient.assignedManager?.fullName || tCases('unassigned')} → ${
                    managers.find((m) => m.id === reassignManagerId)?.fullName || tCases('unassigned')
                  }`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={tCases('confirmReassignBtn')}
        variant="warning"
        loading={reassigning}
        onConfirm={() => void executeReassign()}
        onCancel={() => setConfirmReassignOpen(false)}
      />
    </div>
  );
}
