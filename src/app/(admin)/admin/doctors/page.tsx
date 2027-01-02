'use client';

/**
 * Afzal Healthcare — Admin Doctors Management
 * CRUD for doctors with portal login provisioning/linking, search, filters, deactivation, and toast notifications.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { Pencil, Power, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { DAYS_OF_WEEK } from '@/lib/constants';
import { translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';

interface DoctorUser {
  id: string;
  email: string;
  fullName?: string;
}

interface Doctor {
  id: string;
  hospitalId: string;
  specialisationId: string;
  userId: string | null;
  fullName: string;
  qualification: string | null;
  consultationFee: number | null;
  availableDays: string[];
  languages: string[];
  isActive: boolean;
  hospital: { id?: string; name: string; city: string };
  specialisation: { id?: string; name: string };
  user: DoctorUser | null;
  _count: { appointments: number };
}

interface HospitalOption {
  id: string;
  name: string;
  city: string;
}

interface SpecOption {
  id: string;
  name: string;
}

type AccountMode = 'none' | 'link' | 'create';

export default function AdminDoctorsPage() {
  const t = useTranslations('admin.doctors');
  const tActions = useTranslations('common.actions');
  const tErrors = useTranslations('errors');

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [unlinkedDoctorUsers, setUnlinkedDoctorUsers] = useState<DoctorUser[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [specs, setSpecs] = useState<SpecOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [specFilter, setSpecFilter] = useState('');

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    hospitalId: '',
    specialisationId: '',
    qualification: '',
    consultationFee: '',
    availableDays: [] as string[],
    isActive: true,
    accountMode: 'none' as AccountMode,
    userId: '',
    email: '',
    password: '',
  });
  const [saving, setSaving] = useState(false);

  // Deactivate / Reactivate confirmation
  const [statusConfirm, setStatusConfirm] = useState<{ open: boolean; doctor: Doctor | null; nextActive: boolean }>({
    open: false,
    doctor: null,
    nextActive: false,
  });
  const [deactivating, setDeactivating] = useState(false);
  const [confirmSaveDoctorOpen, setConfirmSaveDoctorOpen] = useState(false);

  const docNameId = useId();
  const qualId = useId();
  const feeId = useId();
  const loginEmailId = useId();
  const loginPassId = useId();
  const docActiveId = useId();

  const fetchDoctors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/doctors?meta=true');
      const data = await res.json();
      if (data.success) {
        let list: Doctor[] = data.data.doctors || [];
        setUnlinkedDoctorUsers(data.data.unlinkedDoctorUsers || []);
        if (search) {
          list = list.filter((d) => d.fullName.toLowerCase().includes(search.toLowerCase()));
        }
        if (hospitalFilter) {
          list = list.filter((d) => d.hospital.name === hospitalFilter);
        }
        if (specFilter) {
          list = list.filter((d) => d.specialisation.name === specFilter);
        }
        setDoctors(list);
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [search, hospitalFilter, specFilter, t]);

  const fetchMeta = async () => {
    try {
      const [hRes, sRes] = await Promise.all([fetch('/api/v1/admin/hospitals'), fetch('/api/v1/admin/specialisations')]);
      const [hData, sData] = await Promise.all([hRes.json(), sRes.json()]);
      if (hData.success) setHospitals(hData.data.hospitals);
      if (sData.success) setSpecs(sData.data.specialisations);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchDoctors();
      void fetchMeta();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchDoctors]);

  const openEdit = (d: Doctor) => {
    setEditing(d);
    setForm({
      fullName: d.fullName,
      hospitalId: d.hospitalId || d.hospital?.id || '',
      specialisationId: d.specialisationId || d.specialisation?.id || '',
      qualification: d.qualification || '',
      consultationFee: d.consultationFee?.toString() || '',
      availableDays: Array.isArray(d.availableDays) ? d.availableDays : [],
      isActive: d.isActive,
      accountMode: d.userId ? 'link' : 'none',
      userId: d.userId || '',
      email: '',
      password: '',
    });
    setShowModal(true);
  };

  const toggleDay = (day: string) => {
    setForm((prev) => ({
      ...prev,
      availableDays: prev.availableDays.includes(day)
        ? prev.availableDays.filter((d) => d !== day)
        : [...prev.availableDays, day],
    }));
  };

  const executeSaveDoctor = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        id: editing.id,
        fullName: form.fullName,
        hospitalId: form.hospitalId,
        specialisationId: form.specialisationId,
        qualification: form.qualification || undefined,
        consultationFee: form.consultationFee ? parseFloat(form.consultationFee) : undefined,
        availableDays: form.availableDays,
        isActive: form.isActive,
      };

      if (form.accountMode === 'create') {
        payload.createAccount = true;
        payload.email = form.email;
        payload.password = form.password;
      } else if (form.accountMode === 'link') {
        payload.userId = form.userId || null;
      } else if (editing.userId) {
        payload.userId = null;
      }

      const res = await fetch('/api/v1/admin/doctors', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('saveFailed')));
        return;
      }
      toast.success(t('updatedSuccess'));
      setShowModal(false);
      fetchDoctors();
    } catch (err) {
      console.error(err);
      toast.error(t('errorOccurred'));
    } finally {
      setSaving(false);
      setConfirmSaveDoctorOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (editing && form.isActive !== editing.isActive) {
      setConfirmSaveDoctorOpen(true);
      return;
    }
    void executeSaveDoctor();
  };

  const handleToggleStatus = async () => {
    const doc = statusConfirm.doctor;
    if (!doc) return;
    setDeactivating(true);
    try {
      if (!statusConfirm.nextActive) {
        const res = await fetch(`/api/v1/admin/doctors?id=${doc.id}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(translateApiError(data.error, tErrors, t('deactivateFailed')));
          return;
        }
        toast.success(t('deactivatedSuccess'));
      } else {
        const res = await fetch('/api/v1/admin/doctors', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: doc.id,
            fullName: doc.fullName,
            hospitalId: doc.hospitalId || doc.hospital?.id,
            specialisationId: doc.specialisationId || doc.specialisation?.id,
            qualification: doc.qualification || undefined,
            consultationFee: doc.consultationFee ?? undefined,
            availableDays: Array.isArray(doc.availableDays) ? doc.availableDays : [],
            isActive: true,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(translateApiError(data.error, tErrors, t('saveFailed')));
          return;
        }
        toast.success(t('updatedSuccess'));
      }
      setStatusConfirm({ open: false, doctor: null, nextActive: false });
      fetchDoctors();
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setDeactivating(false);
    }
  };

  const linkableUserOptions = [
    ...(editing?.user ? [{ value: editing.user.id, label: t('currentSuffix', { email: editing.user.email }) }] : []),
    ...unlinkedDoctorUsers
      .filter((u) => u.id !== editing?.user?.id)
      .map((u) => ({
        value: u.id,
        label: u.fullName ? `${u.fullName} (${u.email})` : u.email,
      })),
  ];

  const getDayLabel = (day: string) =>
    t.has(`days.${day}`) ? t(`days.${day}`) : day;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/specialisations"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('manageSpecsLink')}
          </Link>
          <Link
            href="/admin/doctors/create"
            className="bg-primary-600 hover:bg-primary-700 text-white min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors inline-flex items-center justify-center gap-2"
          >
            {t('addDoctorBtn')}
          </Link>
        </div>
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
          value={hospitalFilter}
          onChange={setHospitalFilter}
          options={[
            { value: '', label: t('allHospitals') },
            ...hospitals.map((h) => ({ value: h.name, label: h.name }))
          ]}
          placeholder={t('allHospitals')}
          className="w-full sm:w-48"
        />
        <Select
          value={specFilter}
          onChange={setSpecFilter}
          options={[
            { value: '', label: t('allSpecs') },
            ...specs.map((s) => ({ value: s.name, label: s.name }))
          ]}
          placeholder={t('allSpecs')}
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchDoctors()}>
          {t('searchBtn')}
        </Button>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thName')}</TableHead>
                <TableHead className="px-5">{t('thHospital')}</TableHead>
                <TableHead align="end" className="px-5">{t('thFee')}</TableHead>
                <TableHead className="px-5">{t('thStatus')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {doctors.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={5} align="center" className="px-5 py-12 text-surface-500">
                    {t('empty')}
                  </TableCell>
                </TableRow>
              ) : (
                doctors.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell dataLabel={t('thName')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-900">{formatDoctorDisplayName(d.fullName)}</p>
                        <p className="text-xs text-surface-500">
                          {d.qualification || '—'} ·{' '}
                          {d.user?.email ? (
                            <span className="text-primary-700 font-medium">{d.user.email}</span>
                          ) : (
                            <span>{t('notLinked')}</span>
                          )}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thHospital')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-800">{d.hospital.name}</p>
                        <p className="text-xs text-surface-500">
                          {d.hospital.city} · {d.specialisation.name}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thFee')} align="end" numeric className="px-5 py-3.5 text-surface-600">
                      <div className="space-y-0.5 min-w-0">
                        <div>
                          {d.consultationFee ? (
                            <PriceTag amountInINR={Number(d.consultationFee)} size="xs" />
                          ) : (
                            '—'
                          )}
                        </div>
                        <span className="block text-xs text-surface-500 tabular-nums mt-0.5">
                          {t('thAppts')}: {d._count.appointments}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5">
                      <Badge variant={d.isActive ? 'success' : 'danger'} dot>
                        {d.isActive ? t('statusActive') : t('statusInactive')}
                      </Badge>
                    </TableCell>
                    <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                      <RowActionsMenu
                        ariaLabel={`${t('thActions')} — ${d.fullName}`}
                        items={[
                          {
                            key: 'edit',
                            label: t('editBtn'),
                            icon: <Pencil className="w-4 h-4 text-surface-500" />,
                            onClick: () => openEdit(d),
                          },
                          d.isActive
                            ? {
                                key: 'deactivate',
                                label: t('deactivateBtn'),
                                icon: <Power className="w-4 h-4 text-danger-600" />,
                                variant: 'danger',
                                dividerBefore: true,
                                onClick: () => setStatusConfirm({ open: true, doctor: d, nextActive: false }),
                              }
                            : {
                                key: 'reactivate',
                                label: tActions('reactivate'),
                                icon: <RotateCcw className="w-4 h-4 text-primary-600" />,
                                variant: 'primary',
                                dividerBefore: true,
                                onClick: () => setStatusConfirm({ open: true, doctor: d, nextActive: true }),
                              },
                        ] satisfies RowActionItem[]}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </Card>

      <Modal
        open={showModal}
        onClose={() => {
          setConfirmSaveDoctorOpen(false);
          setShowModal(false);
        }}
        preventClose={saving || confirmSaveDoctorOpen}
        title={t('editModalTitle')}
        maxWidth="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={docNameId} className="block text-xs font-semibold text-surface-600">{t('labelFullName')}</label>
            <input
              id={docNameId}
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label={t('labelHospital')}
              value={form.hospitalId}
              onChange={(val) => setForm({ ...form, hospitalId: val })}
              options={hospitals.map((h) => ({ value: h.id, label: `${h.name} (${h.city})` }))}
              required
              className="col-span-1"
            />
            <Select
              label={t('labelSpec')}
              value={form.specialisationId}
              onChange={(val) => setForm({ ...form, specialisationId: val })}
              options={specs.map((s) => ({ value: s.id, label: s.name }))}
              required
              className="col-span-1"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={qualId} className="block text-xs font-semibold text-surface-600">{t('labelQualification')}</label>
              <input
                id={qualId}
                type="text"
                value={form.qualification}
                onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={feeId} className="block text-xs font-semibold text-surface-600">{t('labelFee')}</label>
              <input
                id={feeId}
                type="number"
                value={form.consultationFee}
                onChange={(e) => setForm({ ...form, consultationFee: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[13px] font-medium text-surface-700">{t('labelAvailableDays')}</span>
            <div className="flex flex-wrap gap-2">
              {DAYS_OF_WEEK.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={form.availableDays.includes(day)}
                  onClick={() => toggleDay(day)}
                  className={`min-h-11 px-3 py-1.5 rounded-md text-xs font-medium transition-colors border ${
                    form.availableDays.includes(day)
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-surface-100 text-surface-700 border-surface-300 hover:bg-surface-200'
                  }`}
                >
                  {getDayLabel(day)}
                </button>
              ))}
            </div>
          </div>

          {/* Portal Login Account */}
          <div className="space-y-3 p-3.5 bg-surface-100 border border-surface-200 rounded-md">
            <span className="block text-[13px] font-medium text-surface-700">{t('labelPortalLoginAccount')}</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'none', label: t('accountModeNone') },
                  { id: 'link', label: t('accountModeLink') },
                  { id: 'create', label: t('accountModeCreate') },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setForm({ ...form, accountMode: mode.id })}
                  className={`min-h-11 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    form.accountMode === mode.id
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-white text-surface-700 border-surface-300 hover:bg-surface-100'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {form.accountMode === 'link' && (
              <Select
                label={t('labelSelectDoctorUser')}
                value={form.userId}
                onChange={(val) => setForm({ ...form, userId: val })}
                options={[
                  { value: '', label: t('chooseUserOption') },
                  ...linkableUserOptions,
                ]}
                placeholder={t('chooseUserPlaceholder')}
              />
            )}

            {form.accountMode === 'create' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor={loginEmailId} className="block text-xs font-semibold text-surface-600">{t('labelLoginEmail')}</label>
                  <input
                    id={loginEmailId}
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder={t('placeholderLoginEmail')}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 bg-white rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={loginPassId} className="block text-xs font-semibold text-surface-600">{t('labelTempPassword')}</label>
                  <input
                    id={loginPassId}
                    type="password"
                    required
                    minLength={8}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={t('placeholderTempPassword')}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 bg-white rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                  />
                </div>
              </div>
            )}
          </div>

          <label htmlFor={docActiveId} className="inline-flex items-center gap-2 min-h-11 cursor-pointer">
            <input
              type="checkbox"
              id={docActiveId}
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="w-4 h-4 rounded accent-primary-600"
            />
            <span className="text-sm font-medium text-surface-700">{t('activeCheckbox')}</span>
          </label>

          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="flex-1" isLoading={saving}>
              {t('saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Deactivation / Reactivation */}
      <ConfirmDialog
        open={statusConfirm.open}
        title={statusConfirm.nextActive ? tActions('reactivate') : t('deactivateConfirmTitle')}
        message={
          statusConfirm.nextActive
            ? t('subtitle')
            : t('deactivateConfirmMsg', { name: statusConfirm.doctor?.fullName || '' })
        }
        details={
          statusConfirm.doctor
            ? [
                { label: t('labelFullName'), value: formatDoctorDisplayName(statusConfirm.doctor.fullName) },
                { label: t('labelHospital'), value: statusConfirm.doctor.hospital.name },
                { label: t('thStatus'), value: statusConfirm.nextActive ? t('statusActive') : t('statusInactive') },
              ]
            : undefined
        }
        confirmLabel={statusConfirm.nextActive ? tActions('reactivate') : t('deactivateConfirmLabel')}
        variant={statusConfirm.nextActive ? 'primary' : 'danger'}
        loading={deactivating}
        onConfirm={handleToggleStatus}
        onCancel={() => setStatusConfirm({ open: false, doctor: null, nextActive: false })}
      />

      <ConfirmDialog
        open={confirmSaveDoctorOpen && Boolean(editing)}
        title={!form.isActive ? t('deactivateConfirmTitle') : t('editModalTitle')}
        message={!form.isActive ? t('deactivateConfirmMsg', { name: form.fullName }) : t('subtitle')}
        details={[
          { label: t('labelFullName'), value: form.fullName },
          { label: t('thStatus'), value: form.isActive ? t('statusActive') : t('statusInactive') },
        ]}
        confirmLabel={t('saveBtn')}
        variant={!form.isActive ? 'danger' : 'warning'}
        loading={saving}
        onConfirm={() => void executeSaveDoctor()}
        onCancel={() => setConfirmSaveDoctorOpen(false)}
      />
    </div>
  );
}
