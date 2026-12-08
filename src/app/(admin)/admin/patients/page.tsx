'use client';

/**
 * Afzal Healthcare — Admin Patient Management
 * Paginated patient list with search, filters, and manager reassignment.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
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

  // Onboard modal
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const fullNameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const phoneId = useId();
  const nationalityId = useId();
  const passportId = useId();
  const dobId = useId();
  const conditionId = useId();
  const [onboardForm, setOnboardForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    nationality: '',
    passportNo: '',
    dob: '',
    urgencyLevel: 'ROUTINE',
    assignedManagerId: '',
    medicalCondition: '',
  });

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

  const handleOnboardPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setOnboarding(true);
    try {
      const payload = {
        fullName: onboardForm.fullName.trim(),
        email: onboardForm.email.trim(),
        password: onboardForm.password,
        phone: onboardForm.phone.trim() || undefined,
        nationality: onboardForm.nationality.trim(),
        passportNo: onboardForm.passportNo.trim(),
        dob: onboardForm.dob,
        urgencyLevel: onboardForm.urgencyLevel,
        assignedManagerId: onboardForm.assignedManagerId || undefined,
        medicalCondition: onboardForm.medicalCondition.trim() || undefined,
      };
      const res = await fetch('/api/v1/admin/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('onboardFailed')));
        return;
      }
      toast.success(t('onboardSuccess'));
      setShowOnboardModal(false);
      setOnboardForm({
        fullName: '',
        email: '',
        password: '',
        phone: '',
        nationality: '',
        passportNo: '',
        dob: '',
        urgencyLevel: 'ROUTINE',
        assignedManagerId: '',
        medicalCondition: '',
      });
      fetchPatients(1);
    } catch {
      toast.error(t('onboardFailed'));
    } finally {
      setOnboarding(false);
    }
  };

  const handleReassign = async () => {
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
    } catch { toast.error(t('reassignError')); } finally { setReassigning(false); }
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
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <Button onClick={() => setShowOnboardModal(true)}>{t('onboardBtn')}</Button>
      </div>

      {/* Filters */}
      <Card padding="sm" className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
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
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-200 bg-surface-100">
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thPatient')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thNationality')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thUrgency')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thCoordinator')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thCases')}</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thJoined')}</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">{t('thActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {patients.length === 0 ? (
                  <tr><td colSpan={7} className="px-5 py-12 text-center text-surface-500">{t('empty')}</td></tr>
                ) : (
                  patients.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-100/60 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-surface-900">{p.user.fullName}</p>
                        <p className="text-xs text-surface-500">{p.user.email}</p>
                      </td>
                      <td className="px-5 py-3.5 text-surface-600">{p.nationality}</td>
                      <td className="px-5 py-3.5">
                        <Badge variant={URGENCY_BADGE[p.urgencyLevel] || 'default'}>{getUrgencyLabel(p.urgencyLevel)}</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-surface-600">{p.assignedManager?.fullName || '—'}</td>
                      <td className="px-5 py-3.5 text-surface-600 tabular-nums">{p._count.cases}</td>
                      <td className="px-5 py-3.5 text-xs text-surface-500 tabular-nums">{formatLocalizedDate(p.user.createdAt, locale, 'short')}</td>
                      <td className="px-5 py-3.5 text-right">
                        <Button variant="ghost" size="sm" onClick={() => { setSelectedPatient(p); setReassignManagerId(p.assignedManager?.id || ''); }}>{t('viewBtn')}</Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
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
        onClose={() => setSelectedPatient(null)}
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
              <Button size="sm" className="w-full" onClick={handleReassign} isLoading={reassigning}>{t('reassignBtn')}</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Onboard Patient Modal */}
      <Modal
        open={showOnboardModal}
        onClose={() => setShowOnboardModal(false)}
        title={t('onboardTitle')}
        subtitle={t('onboardSubtitle')}
        maxWidth="lg"
      >
        <form onSubmit={handleOnboardPatient} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={fullNameId} className="block text-xs font-medium text-surface-700">{t('labelFullName')}</label>
              <input
                id={fullNameId}
                type="text"
                required
                value={onboardForm.fullName}
                onChange={(e) => setOnboardForm({ ...onboardForm, fullName: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={emailId} className="block text-xs font-medium text-surface-700">{t('labelEmailReq')}</label>
              <input
                id={emailId}
                type="email"
                required
                value={onboardForm.email}
                onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-medium text-surface-700">{t('labelPasswordReq')}</label>
              <input
                id={passwordId}
                type="password"
                required
                minLength={8}
                placeholder={t('placeholderPassword')}
                value={onboardForm.password}
                onChange={(e) => setOnboardForm({ ...onboardForm, password: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={phoneId} className="block text-xs font-medium text-surface-700">{t('labelPhone')}</label>
              <input
                id={phoneId}
                type="text"
                value={onboardForm.phone}
                onChange={(e) => setOnboardForm({ ...onboardForm, phone: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={nationalityId} className="block text-xs font-medium text-surface-700">{t('labelNationalityReq')}</label>
              <input
                id={nationalityId}
                type="text"
                required
                value={onboardForm.nationality}
                onChange={(e) => setOnboardForm({ ...onboardForm, nationality: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={passportId} className="block text-xs font-medium text-surface-700">{t('labelPassportNoReq')}</label>
              <input
                id={passportId}
                type="text"
                required
                minLength={5}
                value={onboardForm.passportNo}
                onChange={(e) => setOnboardForm({ ...onboardForm, passportNo: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={dobId} className="block text-xs font-medium text-surface-700">{t('labelDobReq')}</label>
              <input
                id={dobId}
                type="date"
                required
                value={onboardForm.dob}
                onChange={(e) => setOnboardForm({ ...onboardForm, dob: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label={t('labelUrgencySelect')}
              value={onboardForm.urgencyLevel}
              onChange={(val) => setOnboardForm({ ...onboardForm, urgencyLevel: val })}
              options={URGENCY_OPTIONS.map((u) => ({ value: u, label: getUrgencyLabel(u) }))}
              required
            />
            <Select
              label={t('labelAssignedCoordinator')}
              value={onboardForm.assignedManagerId}
              onChange={(val) => setOnboardForm({ ...onboardForm, assignedManagerId: val })}
              options={[
                { value: '', label: t('autoAssignCoordinator') },
                ...managers.map((m) => ({ value: m.id, label: m.fullName })),
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={conditionId} className="block text-xs font-medium text-surface-700">{t('labelCondition')}</label>
            <textarea
              id={conditionId}
              rows={3}
              value={onboardForm.medicalCondition}
              onChange={(e) => setOnboardForm({ ...onboardForm, medicalCondition: e.target.value })}
              placeholder={t('placeholderCondition')}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowOnboardModal(false)}>{t('cancelBtn')}</Button>
            <Button type="submit" className="flex-1" isLoading={onboarding}>{t('submitOnboardBtn')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
