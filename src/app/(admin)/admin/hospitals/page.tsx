'use client';

/**
 * Afzal Healthcare — Admin Hospitals Management
 * CRUD for hospital partners with search, filters, deactivation, and toast notifications.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';

interface Hospital {
  id: string;
  name: string;
  city: string;
  address: string;
  accreditation: string | null;
  contactPerson: string | null;
  commissionRate: number | null;
  departments: string[];
  isActive: boolean;
  _count: { doctors: number; appointments: number };
}

export default function AdminHospitalsPage() {
  const t = useTranslations('admin.hospitals');
  const tActions = useTranslations('common.actions');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');

  // Tab State
  const [activeTab, setActiveTab] = useState<'hospitals' | 'overrides'>('hospitals');

  const overrideRateId = useId();
  const overrideNotesId = useId();
  const hospNameId = useId();
  const hospCityId = useId();
  const hospAccredId = useId();
  const hospAddrId = useId();
  const hospContactId = useId();
  const hospCommId = useId();
  const hospDeptId = useId();
  const hospActiveId = useId();

  // Overrides State
  interface HospitalOverrideItem {
    id: string;
    rate: number;
    startDate: string;
    endDate: string;
    notes?: string | null;
  }
  const [overrides, setOverrides] = useState<HospitalOverrideItem[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [loadingOverrides, setLoadingOverrides] = useState(false);
  const [savingOverride, setSavingOverride] = useState(false);
  const [overrideForm, setOverrideForm] = useState({
    rate: '',
    startDate: '',
    endDate: '',
    notes: '',
  });

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Hospital | null>(null);
  const [form, setForm] = useState({
    name: '',
    city: '',
    address: '',
    accreditation: '',
    contactPerson: '',
    commissionRate: '',
    departments: '',
    isActive: true,
  });
  const [saving, setSaving] = useState(false);

  // Deactivate / Reactivate & Override Confirmations
  const [statusConfirm, setStatusConfirm] = useState<{ open: boolean; hospital: Hospital | null; nextActive: boolean }>({
    open: false,
    hospital: null,
    nextActive: false,
  });
  const [deactivating, setDeactivating] = useState(false);
  const [confirmSaveHospitalOpen, setConfirmSaveHospitalOpen] = useState(false);
  const [confirmAddOverrideOpen, setConfirmAddOverrideOpen] = useState(false);
  const [overrideDeleteConfirm, setOverrideDeleteConfirm] = useState<{ open: boolean; id: string }>({
    open: false,
    id: '',
  });
  const [deletingOverride, setDeletingOverride] = useState(false);

  const fetchOverrides = useCallback(async (hospitalId: string) => {
    if (!hospitalId) {
      setOverrides([]);
      return;
    }
    setLoadingOverrides(true);
    try {
      const res = await fetch(`/api/v1/admin/hospitals/overrides?hospitalId=${hospitalId}`);
      const data = await res.json();
      if (data.success) {
        setOverrides(data.data.overrides);
      }
    } catch {
      toast.error(t('loadOverridesFailed'));
    } finally {
      setLoadingOverrides(false);
    }
  }, [t]);

  useEffect(() => {
    if (!selectedHospitalId) return;
    const timer = setTimeout(() => {
      void fetchOverrides(selectedHospitalId);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedHospitalId, fetchOverrides]);

  const handleAddOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHospitalId) {
      toast.error(t('selectHospitalError'));
      return;
    }
    if (!overrideForm.rate || !overrideForm.startDate || !overrideForm.endDate) {
      toast.error(t('fillOverrideError'));
      return;
    }
    setConfirmAddOverrideOpen(true);
  };

  const executeAddOverride = async () => {
    setSavingOverride(true);
    try {
      const res = await fetch('/api/v1/admin/hospitals/overrides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospitalId: selectedHospitalId,
          rate: parseFloat(overrideForm.rate),
          startDate: overrideForm.startDate,
          endDate: overrideForm.endDate,
          notes: overrideForm.notes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('overrideApplied'));
        setOverrideForm({ rate: '', startDate: '', endDate: '', notes: '' });
        fetchOverrides(selectedHospitalId);
      } else {
        toast.error(translateApiError(data.error, tErrors, t('overrideApplyFailed')));
      }
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setSavingOverride(false);
      setConfirmAddOverrideOpen(false);
    }
  };

  const handleDeleteOverride = (id: string) => {
    setOverrideDeleteConfirm({ open: true, id });
  };

  const executeDeleteOverride = async () => {
    if (!overrideDeleteConfirm.id) return;
    setDeletingOverride(true);
    try {
      const res = await fetch(`/api/v1/admin/hospitals/overrides?id=${overrideDeleteConfirm.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast.success(t('overrideRemoved'));
        setOverrideDeleteConfirm({ open: false, id: '' });
        fetchOverrides(selectedHospitalId);
      } else {
        toast.error(translateApiError(data.error, tErrors, t('overrideDeleteFailed')));
      }
    } catch {
      toast.error(t('overrideDeleteFailed'));
    } finally {
      setDeletingOverride(false);
    }
  };

  const fetchHospitals = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (cityFilter) params.set('city', cityFilter);

      const res = await fetch(`/api/v1/admin/hospitals?${params}`);
      const data = await res.json();
      if (data.success) {
        setHospitals(data.data.hospitals);
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [search, cityFilter, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchHospitals();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchHospitals]);

  const openEdit = (h: Hospital) => {
    setEditing(h);
    setForm({
      name: h.name,
      city: h.city,
      address: h.address,
      accreditation: h.accreditation || '',
      contactPerson: h.contactPerson || '',
      commissionRate: h.commissionRate?.toString() || '',
      departments: Array.isArray(h.departments) ? h.departments.join(', ') : '',
      isActive: h.isActive,
    });
    setShowModal(true);
  };

  const executeSaveHospital = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        city: form.city,
        address: form.address,
        accreditation: form.accreditation || undefined,
        contactPerson: form.contactPerson || undefined,
        commissionRate: form.commissionRate ? parseFloat(form.commissionRate) : undefined,
        departments: form.departments
          ? form.departments
              .split(',')
              .map((d) => d.trim())
              .filter(Boolean)
          : [],
        isActive: form.isActive,
      };
      if (editing) payload.id = editing.id;

      const res = await fetch('/api/v1/admin/hospitals', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('saveFailed')));
        return;
      }
      toast.success(editing ? t('updatedSuccess') : t('createdSuccess'));
      setShowModal(false);
      fetchHospitals();
    } catch (err) {
      console.error(err);
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
      setConfirmSaveHospitalOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      editing &&
      (form.isActive !== editing.isActive ||
        (form.commissionRate.trim() || '') !== (editing.commissionRate?.toString() || ''))
    ) {
      setConfirmSaveHospitalOpen(true);
      return;
    }
    void executeSaveHospital();
  };

  const handleToggleHospitalStatus = async () => {
    const h = statusConfirm.hospital;
    if (!h) return;
    setDeactivating(true);
    try {
      if (!statusConfirm.nextActive) {
        const res = await fetch(`/api/v1/admin/hospitals?id=${h.id}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(translateApiError(data.error, tErrors, t('deactivateFailed')));
          return;
        }
        toast.success(t('deactivatedSuccess'));
      } else {
        const res = await fetch('/api/v1/admin/hospitals', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: h.id,
            name: h.name,
            city: h.city,
            address: h.address,
            accreditation: h.accreditation || undefined,
            contactPerson: h.contactPerson || undefined,
            commissionRate: h.commissionRate !== null ? Number(h.commissionRate) : undefined,
            departments: Array.isArray(h.departments) ? h.departments : [],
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
      setStatusConfirm({ open: false, hospital: null, nextActive: false });
      fetchHospitals();
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setDeactivating(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <Link
          href="/admin/hospitals/create"
          className="bg-primary-600 hover:bg-primary-700 text-white min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors inline-flex items-center justify-center gap-2"
        >
          {t('addHospitalBtn')}
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-surface-200 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('hospitals')}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'hospitals'
              ? 'border-primary-600 text-primary-700'
              : 'border-transparent text-surface-500 hover:text-surface-900'
          }`}
        >
          {t('tabDirectory')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('overrides')}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'overrides'
              ? 'border-primary-600 text-primary-700'
              : 'border-transparent text-surface-500 hover:text-surface-900'
          }`}
        >
          {t('tabOverrides')}
        </button>
      </div>

      {activeTab === 'hospitals' ? (
        <>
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
            <input
              type="text"
              aria-label={t('cityAria')}
              placeholder={t('cityPlaceholder')}
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
            <Button variant="secondary" size="sm" onClick={() => fetchHospitals()}>
              {t('searchBtn')}
            </Button>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {loading ? (
              <div className="col-span-full flex items-center justify-center py-16">
                <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : hospitals.length === 0 ? (
              <div className="col-span-full border border-dashed border-surface-300 rounded-lg p-12 text-center text-sm text-surface-500 bg-white">
                {t('empty')}
              </div>
            ) : (
              hospitals.map((h) => (
                <Card key={h.id} padding="md" hover className="flex flex-col">
                  <div className="flex justify-between items-start gap-2 mb-1.5">
                    <h3 className="font-semibold text-surface-900 text-sm sm:text-base">{h.name}</h3>
                    <Badge variant={h.isActive ? 'success' : 'danger'} dot>
                      {h.isActive ? t('statusActive') : t('statusInactive')}
                    </Badge>
                  </div>
                  <p className="text-xs text-surface-500 mb-3">
                    {h.city} • {h.accreditation || t('noAccreditation')}
                  </p>
                  <div className="text-xs text-surface-600 bg-surface-100 p-3 rounded-md border border-surface-200 space-y-1 mb-4">
                    <p className="tabular-nums">
                      <span className="font-medium text-surface-700">{t('doctorsLabel')}</span> {h._count.doctors} • <span className="font-medium text-surface-700">{t('appointmentsLabel')}</span>{' '}
                      {h._count.appointments}
                    </p>
                    {h.commissionRate && (
                      <p className="tabular-nums">
                        <span className="font-medium text-surface-700">{t('commissionLabel')}</span> {Number(h.commissionRate)}%
                      </p>
                    )}
                    {Array.isArray(h.departments) && h.departments.length > 0 && (
                      <p>
                        <span className="font-medium text-surface-700">{t('departmentsLabel')}</span> {h.departments.join(', ')}
                      </p>
                    )}
                  </div>
                  <div className="mt-auto pt-3 border-t border-surface-200 flex gap-2">
                    <Button variant="secondary" size="sm" className="flex-1" onClick={() => openEdit(h)}>
                      {t('editBtn')}
                    </Button>
                    {h.isActive ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger-600 hover:text-danger-700"
                        onClick={() => setStatusConfirm({ open: true, hospital: h, nextActive: false })}
                      >
                        {t('deactivateBtn')}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-primary-700 hover:text-primary-800"
                        onClick={() => setStatusConfirm({ open: true, hospital: h, nextActive: true })}
                      >
                        {tActions('reactivate')}
                      </Button>
                    )}
                  </div>
                </Card>
              ))
            )}
          </div>
        </>
      ) : (
        /* Commission Overrides Tab */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 space-y-6">
            <Card padding="lg" className="space-y-4">
              <h3 className="text-sm sm:text-base font-semibold text-surface-900 border-b border-surface-200 pb-3">{t('overrideHeading')}</h3>

              <Select
                label={t('selectHospitalLabel')}
                value={selectedHospitalId}
                onChange={setSelectedHospitalId}
                options={[
                  { value: '', label: t('chooseHospital') },
                  ...hospitals.map((h) => ({
                    value: h.id,
                    label: `${h.name} (${h.city})`
                  }))
                ]}
                required
              />

              {selectedHospitalId && (
                <form onSubmit={handleAddOverride} className="space-y-4 animate-fade-in">
                  <div className="space-y-1.5">
                    <label htmlFor={overrideRateId} className="block text-xs font-medium text-surface-700">{t('overrideRateLabel')}</label>
                    <input
                      id={overrideRateId}
                      type="number"
                      step="0.01"
                      required
                      placeholder={t('overrideRatePlaceholder')}
                      value={overrideForm.rate}
                      onChange={(e) => setOverrideForm({ ...overrideForm, rate: e.target.value })}
                      className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
                    />
                  </div>

                  <DatePicker
                    label={t('overrideStartLabel')}
                    value={overrideForm.startDate}
                    onChange={(startDate) => setOverrideForm({ ...overrideForm, startDate })}
                    placeholder={t('pickStartDate')}
                    required
                  />

                  <DatePicker
                    label={t('overrideEndLabel')}
                    value={overrideForm.endDate}
                    onChange={(endDate) => setOverrideForm({ ...overrideForm, endDate })}
                    placeholder={t('pickEndDate')}
                    required
                  />

                  <div className="space-y-1.5">
                    <label htmlFor={overrideNotesId} className="block text-xs font-medium text-surface-700">{t('overrideNotesLabel')}</label>
                    <textarea
                      id={overrideNotesId}
                      placeholder={t('overrideNotesPlaceholder')}
                      value={overrideForm.notes}
                      onChange={(e) => setOverrideForm({ ...overrideForm, notes: e.target.value })}
                      className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600 min-h-[80px]"
                    />
                  </div>

                  <Button type="submit" isLoading={savingOverride} className="w-full justify-center">
                    {t('applyOverrideBtn')}
                  </Button>
                </form>
              )}
            </Card>
          </div>

          <div className="lg:col-span-2">
            <Card padding="none" className="overflow-hidden">
              <div className="px-5 py-4 border-b border-surface-200">
                <h3 className="text-sm sm:text-base font-semibold text-surface-900">{t('overridesTableTitle')}</h3>
              </div>

              {!selectedHospitalId ? (
                <p className="text-sm text-surface-500 text-center py-12 px-5">{t('selectLeftPrompt')}</p>
              ) : loadingOverrides ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : overrides.length === 0 ? (
                <p className="text-sm text-surface-500 text-center py-12 px-5">{t('noOverrides')}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow hover={false}>
                      <TableHead className="px-5">{t('thRate')}</TableHead>
                      <TableHead className="px-5">{t('thStartDate')}</TableHead>
                      <TableHead className="px-5">{t('thEndDate')}</TableHead>
                      <TableHead className="px-5">{t('thNotes')}</TableHead>
                      <TableHead align="end" className="px-5">{t('thAction')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overrides.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell numeric className="px-5 py-3 font-semibold text-primary-700">{Number(o.rate)}%</TableCell>
                        <TableCell numeric className="px-5 py-3 text-surface-600 text-xs">{formatLocalizedDate(o.startDate, locale, 'short')}</TableCell>
                        <TableCell numeric className="px-5 py-3 text-surface-600 text-xs">{formatLocalizedDate(o.endDate, locale, 'short')}</TableCell>
                        <TableCell className="px-5 py-3 text-surface-500 text-xs max-w-[180px] truncate" title={o.notes || undefined}>{o.notes || '—'}</TableCell>
                        <TableCell align="end" className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => handleDeleteOverride(o.id)}
                            className="min-h-11 px-2.5 text-xs text-danger-700 hover:bg-danger-50 rounded-md font-medium transition-colors"
                          >
                            {t('removeBtn')}
                          </button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </div>
      )}

      <Modal
        open={showModal}
        onClose={() => {
          setConfirmSaveHospitalOpen(false);
          setShowModal(false);
        }}
        preventClose={saving || confirmSaveHospitalOpen}
        title={editing ? t('editModalTitle') : t('addModalTitle')}
        maxWidth="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={hospNameId} className="block text-xs font-medium text-surface-700">{t('labelName')}</label>
            <input
              id={hospNameId}
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={hospCityId} className="block text-xs font-medium text-surface-700">{t('labelCity')}</label>
              <input
                id={hospCityId}
                type="text"
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={hospAccredId} className="block text-xs font-medium text-surface-700">{t('labelAccreditation')}</label>
              <input
                id={hospAccredId}
                type="text"
                value={form.accreditation}
                onChange={(e) => setForm({ ...form, accreditation: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={hospAddrId} className="block text-xs font-medium text-surface-700">{t('labelAddress')}</label>
            <textarea
              id={hospAddrId}
              rows={2}
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={hospContactId} className="block text-xs font-medium text-surface-700">{t('labelContactPerson')}</label>
              <input
                id={hospContactId}
                type="text"
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={hospCommId} className="block text-xs font-medium text-surface-700">{t('labelCommissionPct')}</label>
              <input
                id={hospCommId}
                type="number"
                step="0.01"
                value={form.commissionRate}
                onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={hospDeptId} className="block text-xs font-medium text-surface-700">{t('labelDepartments')}</label>
            <input
              id={hospDeptId}
              type="text"
              value={form.departments}
              onChange={(e) => setForm({ ...form, departments: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              placeholder={t('departmentsPlaceholder')}
            />
          </div>
          {editing && (
            <label htmlFor={hospActiveId} className="inline-flex items-center gap-2 min-h-11 cursor-pointer">
              <input
                type="checkbox"
                id={hospActiveId}
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="w-4 h-4 rounded accent-primary-600"
              />
              <span className="text-sm font-medium text-surface-700">{t('activeCheckbox')}</span>
            </label>
          )}
          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="flex-1" isLoading={saving}>
              {editing ? t('saveBtn') : t('createBtn')}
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
            : t('deactivateConfirmMsg', { name: statusConfirm.hospital?.name || '' })
        }
        details={
          statusConfirm.hospital
            ? [
                { label: t('labelName'), value: statusConfirm.hospital.name },
                { label: t('labelCity'), value: statusConfirm.hospital.city },
                {
                  label: t('activeCheckbox'),
                  value: statusConfirm.nextActive ? t('statusActive') : t('statusInactive'),
                },
              ]
            : undefined
        }
        confirmLabel={statusConfirm.nextActive ? tActions('reactivate') : t('deactivateConfirmLabel')}
        variant={statusConfirm.nextActive ? 'primary' : 'danger'}
        loading={deactivating}
        onConfirm={handleToggleHospitalStatus}
        onCancel={() => setStatusConfirm({ open: false, hospital: null, nextActive: false })}
      />

      {/* Confirm Hospital Commission / Status Save */}
      <ConfirmDialog
        open={confirmSaveHospitalOpen && Boolean(editing)}
        title={!form.isActive ? t('deactivateConfirmTitle') : t('editModalTitle')}
        message={!form.isActive ? t('deactivateConfirmMsg', { name: form.name }) : t('subtitle')}
        details={[
          { label: t('labelName'), value: `${form.name} (${form.city})` },
          {
            label: t('labelCommissionPct'),
            value: form.commissionRate.trim() ? `${form.commissionRate.trim()}%` : '—',
          },
          {
            label: t('activeCheckbox'),
            value: form.isActive ? t('statusActive') : t('statusInactive'),
          },
        ]}
        confirmLabel={t('saveBtn')}
        variant={!form.isActive ? 'danger' : 'warning'}
        loading={saving}
        onConfirm={() => void executeSaveHospital()}
        onCancel={() => setConfirmSaveHospitalOpen(false)}
      />

      {/* Confirm Applying Commission Rate Override */}
      <ConfirmDialog
        open={confirmAddOverrideOpen}
        title={t('applyOverrideBtn')}
        message={t('subtitle')}
        details={[
          {
            label: t('selectHospitalLabel'),
            value: hospitals.find((h) => h.id === selectedHospitalId)?.name || selectedHospitalId,
          },
          { label: t('thRate'), value: `${overrideForm.rate}%` },
          {
            label: `${t('thStartDate')} – ${t('thEndDate')}`,
            value: `${overrideForm.startDate} → ${overrideForm.endDate}`,
          },
        ]}
        confirmLabel={t('applyOverrideBtn')}
        variant="warning"
        loading={savingOverride}
        onConfirm={() => void executeAddOverride()}
        onCancel={() => setConfirmAddOverrideOpen(false)}
      />

      {/* Confirm Commission Override Removal */}
      <ConfirmDialog
        open={overrideDeleteConfirm.open}
        title={t('removeOverrideTitle')}
        message={t('removeOverrideMsg')}
        confirmLabel={t('removeOverrideBtn')}
        variant="danger"
        loading={deletingOverride}
        onConfirm={executeDeleteOverride}
        onCancel={() => setOverrideDeleteConfirm({ open: false, id: '' })}
      />
    </div>
  );
}
