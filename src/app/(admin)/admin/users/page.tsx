'use client';

/**
 * Afzal Healthcare — Admin User Management
 * Full CRUD with Admin guards, password reset, deactivate, toast feedback.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';

interface User {
  id: string;
  email: string;
  fullName: string;
  role: string;
  hospitalId?: string | null;
  hotelId?: string | null;
  hospital?: { id: string; name: string } | null;
  hotel?: { id: string; name: string } | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
}

const ROLE_OPTIONS = ['PATIENT', 'MANAGER', 'DOCTOR', 'HOSPITAL', 'HOTEL', 'ADMIN'];
const ROLE_COLORS: Record<string, 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'default'> = {
  PATIENT: 'primary',
  MANAGER: 'warning',
  DOCTOR: 'success',
  HOSPITAL: 'info',
  HOTEL: 'info',
  ADMIN: 'danger',
};

interface SourceCase {
  id: string;
  status: string;
  urgencyLevel?: string;
  isUrgent?: boolean;
  patient?: {
    user?: {
      fullName: string;
    };
  };
}

export default function AdminUsersPage() {
  const t = useTranslations('admin.users');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [currentUserRole, setCurrentUserRole] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [formData, setFormData] = useState({
    email: '',
    fullName: '',
    password: '',
    role: 'MANAGER',
    hospitalId: '',
    hotelId: '',
    phone: '',
    isActive: true,
    nationality: '',
    passportNo: '',
    dob: '',
  });
  const [hospitals, setHospitals] = useState<Array<{ id: string; name: string; city?: string }>>([]);
  const [hotels, setHotels] = useState<Array<{ id: string; name: string; city?: string }>>([]);
  const [saving, setSaving] = useState(false);

  // Confirm dialog
  const [confirmAction, setConfirmAction] = useState<{ open: boolean; userId: string; userName: string; action: 'deactivate' | 'reactivate' }>({ open: false, userId: '', userName: '', action: 'deactivate' });
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmEditUserOpen, setConfirmEditUserOpen] = useState(false);

  // Password reset
  const [pendingResetUser, setPendingResetUser] = useState<User | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetResult, setResetResult] = useState<{ open: boolean; password: string; userName: string }>({ open: false, password: '', userName: '' });

  // Workload Reassignment Tab States
  const [activeTab, setActiveTab] = useState<'users' | 'reassign'>('users');
  const [managers, setManagers] = useState<User[]>([]);
  const [sourceManagerId, setSourceManagerId] = useState('');
  const [destinationManagerId, setDestinationManagerId] = useState('');
  const [sourceCases, setSourceCases] = useState<SourceCase[]>([]);
  const [selectedCaseIds, setSelectedCaseIds] = useState<string[]>([]);
  const [loadingCases, setLoadingCases] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [confirmTransferOpen, setConfirmTransferOpen] = useState(false);
  const userNameId = useId();
  const userEmailId = useId();
  const userPassId = useId();
  const userPhoneId = useId();
  const userNatId = useId();
  const userPassportId = useId();
  const isActiveId = useId();

  // Fetch managers list
  const fetchManagers = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/admin/users?role=MANAGER&limit=100');
      const data = await res.json();
      if (data.success) {
        setManagers(data.data.users);
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  // Fetch cases for source manager
  const fetchSourceCases = useCallback(async (managerId: string) => {
    if (!managerId) {
      setSourceCases([]);
      return;
    }
    setLoadingCases(true);
    try {
      const res = await fetch(`/api/v1/admin/cases?managerId=${managerId}&limit=100`);
      const data = await res.json();
      if (data.success) {
        setSourceCases(data.data.cases.filter((c: SourceCase) => c.status !== 'CLOSED'));
        setSelectedCaseIds([]); // reset selection
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadCasesFailed'));
    } finally {
      setLoadingCases(false);
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchSourceCases(sourceManagerId);
  }, [sourceManagerId, fetchSourceCases]);

  const handleBulkReassign = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCaseIds.length === 0) {
      toast.error(t('selectCaseToTransfer'));
      return;
    }
    if (!destinationManagerId) {
      toast.error(t('selectDestMgrError'));
      return;
    }
    if (sourceManagerId === destinationManagerId) {
      toast.error(t('sameMgrError'));
      return;
    }
    setConfirmTransferOpen(true);
  };

  const executeBulkReassign = async () => {
    setTransferring(true);
    try {
      const res = await fetch('/api/v1/admin/cases/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseIds: selectedCaseIds,
          targetManagerId: destinationManagerId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('transferSuccess', { count: data.data.reassignedCount }));
        fetchSourceCases(sourceManagerId); // refresh case list
      } else {
        toast.error(translateApiError(data.error, tErrors, t('transferFailed')));
      }
    } catch {
      toast.error(t('transferError'));
    } finally {
      setTransferring(false);
      setConfirmTransferOpen(false);
    }
  };

  // Fetch current user role plus partner hospitals & hotels for portal linkage
  useEffect(() => {
    fetch('/api/v1/auth/me').then(r => r.json()).then(d => {
      if (d.success) setCurrentUserRole(d.data?.user?.role || '');
    }).catch(() => {});
    fetch('/api/v1/admin/hospitals').then(r => r.json()).then(d => {
      if (d.success && Array.isArray(d.data?.hospitals)) {
        setHospitals(d.data.hospitals);
      }
    }).catch(() => {});
    fetch('/api/v1/accommodations?includeInactive=true').then(r => r.json()).then(d => {
      if (d.success && Array.isArray(d.data?.hotels)) {
        setHotels(d.data.hotels);
      }
    }).catch(() => {});
  }, []);

  const isSuperAdmin = currentUserRole === 'ADMIN';

  useEffect(() => {
    if (activeTab === 'reassign' && isSuperAdmin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchManagers();
    }
  }, [activeTab, isSuperAdmin, fetchManagers]);

  const fetchUsers = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) params.set('search', search);
      if (roleFilter) params.set('role', roleFilter);
      if (activeFilter) params.set('isActive', activeFilter);
      const res = await fetch(`/api/v1/admin/users?${params}`);
      const data = await res.json();
      if (data.success) {
        setUsers(data.data.users);
        setPagination(data.data.pagination);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, activeFilter]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const openEdit = (user: User) => {
    // Non-admins cannot edit admin-level users
    if (user.role === 'ADMIN' && !isSuperAdmin) {
      toast.error(t('onlyAdminEditError'));
      return;
    }
    setEditingUser(user);
    setFormData({
      email: user.email,
      fullName: user.fullName,
      password: '',
      role: user.role,
      hospitalId: user.hospitalId || '',
      hotelId: user.hotelId || '',
      phone: user.phone || '',
      isActive: user.isActive,
      nationality: '',
      passportNo: '',
      dob: '',
    });
    setShowModal(true);
  };

  const executeSaveUser = async () => {
    setSaving(true);
    try {
      if (editingUser) {
        const res = await fetch('/api/v1/admin/users', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingUser.id,
            fullName: formData.fullName,
            email: formData.email,
            phone: formData.phone,
            role: formData.role,
            hospitalId: formData.role === 'HOSPITAL' ? formData.hospitalId || null : null,
            hotelId: formData.role === 'HOTEL' ? formData.hotelId || null : null,
            isActive: formData.isActive,
          }),
        });
        const data = await res.json();
        if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('updateFailed'))); return; }
        toast.success(t('updatedSuccess'));
      } else {
        const payload: Record<string, unknown> = {
          email: formData.email,
          fullName: formData.fullName,
          password: formData.password,
          role: formData.role,
          phone: formData.phone || undefined,
        };
        if (formData.role === 'HOSPITAL') {
          payload.hospitalId = formData.hospitalId;
        }
        if (formData.role === 'HOTEL') {
          payload.hotelId = formData.hotelId;
        }
        if (formData.role === 'PATIENT') {
          payload.nationality = formData.nationality;
          payload.passportNo = formData.passportNo;
          payload.dob = formData.dob;
        }
        const res = await fetch('/api/v1/admin/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('createFailed'))); return; }
        toast.success(formData.role === 'PATIENT' ? t('patientOnboarded') : t('userCreated'));
      }
      setShowModal(false);
      fetchUsers(pagination.page);
    } catch (err) {
      console.error(err);
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
      setConfirmEditUserOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.role === 'HOSPITAL' && !formData.hospitalId) {
      toast.error(t('selectHospitalError'));
      return;
    }
    if (formData.role === 'HOTEL' && !formData.hotelId) {
      toast.error(t('selectHotelError'));
      return;
    }
    if (
      editingUser &&
      (formData.role !== editingUser.role || formData.isActive !== editingUser.isActive)
    ) {
      setConfirmEditUserOpen(true);
      return;
    }
    void executeSaveUser();
  };

  const handleToggleUserActive = async () => {
    setConfirmLoading(true);
    const nextIsActive = confirmAction.action === 'reactivate';
    try {
      const res = await fetch('/api/v1/admin/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: confirmAction.userId, isActive: nextIsActive }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, nextIsActive ? t('updateFailed') : t('deactivateFailed')));
        return;
      }
      toast.success(
        nextIsActive
          ? t('updatedSuccess')
          : t('deactivatedSuccess', { name: confirmAction.userName })
      );
      setConfirmAction({ open: false, userId: '', userName: '', action: 'deactivate' });
      fetchUsers(pagination.page);
    } catch {
      toast.error(nextIsActive ? t('saveError') : t('deactivateError'));
    } finally {
      setConfirmLoading(false);
    }
  };

  const requestResetPassword = (user: User) => {
    if (user.role === 'ADMIN' && !isSuperAdmin) {
      toast.error(t('onlyAdminResetError'));
      return;
    }
    setPendingResetUser(user);
  };

  const executeResetPassword = async () => {
    if (!pendingResetUser) return;
    setResettingPassword(true);
    try {
      const res = await fetch('/api/v1/admin/users/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: pendingResetUser.id }),
      });
      const data = await res.json();
      if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('resetFailed'))); return; }
      setResetResult({ open: true, password: data.data.temporaryPassword, userName: pendingResetUser.fullName });
    } catch {
      toast.error(t('resetError'));
    } finally {
      setResettingPassword(false);
      setPendingResetUser(null);
    }
  };

  const canEditUser = (user: User) => {
    if (user.role === 'ADMIN') return isSuperAdmin;
    return true;
  };

  // Filter role options for non-super-admins
  const availableRoles = isSuperAdmin ? ROLE_OPTIONS : ROLE_OPTIONS.filter((r) => r !== 'ADMIN');

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('pageTitle')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('pageSubtitle')}</p>
        </div>
        <div className="flex gap-2">
          {isSuperAdmin && (
            <Button
              variant="secondary"
              onClick={() => {
                const params = new URLSearchParams();
                if (roleFilter) params.set('role', roleFilter);
                window.open(`/api/v1/admin/export/users?${params.toString()}`, '_blank');
                toast.success(t('exportStarted'));
              }}
            >
              ↓ {t('exportCsvBtn')}
            </Button>
          )}
          <Link
            href="/admin/users/create"
            className="bg-primary-600 hover:bg-primary-700 text-white min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors inline-flex items-center justify-center gap-2"
          >
            {t('createUserBtn')}
          </Link>
        </div>
      </div>

      {/* Tabs */}
      {isSuperAdmin && (
        <div className="flex border-b border-surface-200 gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'users'
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-surface-500 hover:text-surface-900'
            }`}
          >
            {t('tabUsers')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reassign')}
            className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'reassign'
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-surface-500 hover:text-surface-900'
            }`}
          >
            {t('tabReassign')}
          </button>
        </div>
      )}

      {activeTab === 'users' ? (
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
            <Select
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: '', label: t('allRoles') },
                ...ROLE_OPTIONS.map((r) => ({ value: r, label: localizeEnumLabel(r, tEnums, 'role') }))
              ]}
              placeholder={t('allRoles')}
              className="w-full sm:w-48"
            />
            <Select
              value={activeFilter}
              onChange={setActiveFilter}
              options={[
                { value: '', label: t('allStatus') },
                { value: 'true', label: t('statusActive') },
                { value: 'false', label: t('statusInactive') }
              ]}
              placeholder={t('allStatus')}
              className="w-full sm:w-48"
            />
            <Button variant="secondary" size="sm" onClick={() => fetchUsers()}>{t('searchBtn')}</Button>
          </Card>

          {/* Table */}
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
                    <TableHead className="px-5">{t('thRole')}</TableHead>
                    <TableHead className="px-5">{t('thStatus')}</TableHead>
                    <TableHead className="px-5">{t('thJoined')}</TableHead>
                    <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.length === 0 ? (
                    <TableRow hover={false}>
                      <TableCell colSpan={5} align="center" className="px-5 py-12 text-surface-500">{t('emptyUsers')}</TableCell>
                    </TableRow>
                  ) : (
                    users.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="px-5 py-3.5">
                          <p className="font-medium text-surface-900">{u.fullName}</p>
                          <p className="text-xs text-surface-500">{u.email}</p>
                        </TableCell>
                        <TableCell className="px-5 py-3.5">
                          <div className="space-y-0.5">
                            <Badge variant={ROLE_COLORS[u.role] || 'default'}>{localizeEnumLabel(u.role, tEnums, 'role')}</Badge>
                            {u.hospital?.name && (
                              <p className="text-xs text-surface-500 truncate max-w-44">{u.hospital.name}</p>
                            )}
                            {u.hotel?.name && (
                              <p className="text-xs text-surface-500 truncate max-w-44">{u.hotel.name}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-3.5">
                          <Badge variant={u.isActive ? 'success' : 'danger'} dot>{u.isActive ? t('statusActive') : t('statusInactive')}</Badge>
                        </TableCell>
                        <TableCell numeric className="px-5 py-3.5 text-surface-500 text-xs">{formatLocalizedDate(u.createdAt, locale, 'short')}</TableCell>
                        <TableCell align="end" className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            {canEditUser(u) && (
                              <>
                                <Button variant="ghost" size="sm" onClick={() => openEdit(u)}>{t('editBtn')}</Button>
                                <Button variant="ghost" size="sm" onClick={() => requestResetPassword(u)}>{t('resetPwdBtn')}</Button>
                                {u.isActive ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-danger-600 hover:text-danger-700"
                                    onClick={() => setConfirmAction({ open: true, userId: u.id, userName: u.fullName, action: 'deactivate' })}
                                  >
                                    {t('deactivateBtn')}
                                  </Button>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-primary-700 hover:text-primary-800"
                                    onClick={() => setConfirmAction({ open: true, userId: u.id, userName: u.fullName, action: 'reactivate' })}
                                  >
                                    {tActions('reactivate')}
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
                <span className="text-surface-500 tabular-nums">{t('pageOf', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}</span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchUsers(pagination.page - 1)}>{t('previousBtn')}</Button>
                  <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchUsers(pagination.page + 1)}>{t('nextBtn')}</Button>
                </div>
              </div>
            )}
          </Card>
        </>
      ) : (
        /* Workload Reassignment Panel */
        <form onSubmit={handleBulkReassign} className="space-y-6">
          <Card padding="lg" className="space-y-6">
            <h2 className="text-sm sm:text-base font-semibold text-surface-900 border-b border-surface-200 pb-3">{t('loadBalancerTitle')}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Select
                label={t('sourceMgrLabel')}
                value={sourceManagerId}
                onChange={setSourceManagerId}
                options={[
                  { value: '', label: t('selectSourceMgr') },
                  ...managers.map((m) => ({ value: m.id, label: `${m.fullName} (${m.email})` }))
                ]}
                helperText={t('sourceMgrHelper')}
                required
              />

              <Select
                label={t('destMgrLabel')}
                value={destinationManagerId}
                onChange={setDestinationManagerId}
                options={[
                  { value: '', label: t('selectDestMgr') },
                  ...managers.map((m) => ({ value: m.id, label: `${m.fullName} (${m.email})` }))
                ]}
                helperText={t('destMgrHelper')}
                required
              />
            </div>
          </Card>

          {sourceManagerId && (
            <Card padding="lg" className="space-y-4">
              <div className="flex items-center justify-between border-b border-surface-200 pb-3">
                <h3 className="text-sm sm:text-base font-semibold text-surface-900">{t('sourceCasesTitle')}</h3>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedCaseIds(sourceCases.map((c) => c.id))}
                    className="min-h-11 px-2 text-primary-700 hover:text-primary-800 font-medium"
                  >
                    {t('selectAllBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCaseIds([])}
                    className="min-h-11 px-2 text-surface-600 hover:text-surface-800 font-medium"
                  >
                    {t('deselectAllBtn')}
                  </button>
                </div>
              </div>

              {loadingCases ? (
                <div className="flex items-center justify-center py-10">
                  <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : sourceCases.length === 0 ? (
                <p className="text-sm text-surface-500 text-center py-6">{t('noSourceCases')}</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[350px] overflow-y-auto pr-2">
                  {sourceCases.map((c) => {
                    const isChecked = selectedCaseIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex items-start gap-3 p-3 rounded-md border cursor-pointer hover:bg-surface-100/60 transition-colors ${
                          isChecked ? 'border-primary-500 bg-primary-50/40' : 'border-surface-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCaseIds([...selectedCaseIds, c.id]);
                            } else {
                              setSelectedCaseIds(selectedCaseIds.filter((id) => id !== c.id));
                            }
                          }}
                          className="mt-1 accent-primary-600 w-4 h-4 shrink-0 rounded"
                        />
                        <div className="text-xs">
                          <p className="font-semibold text-surface-900 tabular-nums">{t('caseRefShort', { id: c.id.substring(0, 8) })}</p>
                          <p className="text-surface-600 font-medium mt-0.5">{t('patientPrefix', { name: c.patient?.user?.fullName || t('unknownPatient') })}</p>
                          <p className="text-xs text-surface-500 mt-0.5">
                            {t('caseMetaLine', {
                              status: localizeEnumLabel(c.status, tEnums, 'status'),
                              urgency: c.isUrgent ? t('urgencyUrgent') : t('urgencyRoutine'),
                            })}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {selectedCaseIds.length > 0 && (
                <div className="flex justify-end pt-4 border-t border-surface-200">
                  <Button type="submit" isLoading={transferring} className="px-6">
                    {t('transferSelectedBtn', { count: selectedCaseIds.length })}
                  </Button>
                </div>
              )}
            </Card>
          )}
        </form>
      )}

      {/* Create/Edit Modal */}
      <Modal
        open={showModal}
        onClose={() => {
          setConfirmEditUserOpen(false);
          setShowModal(false);
        }}
        preventClose={saving || confirmEditUserOpen}
        title={editingUser ? t('editUserTitle') : t('createUserTitle')}
        maxWidth="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={userNameId} className="block text-xs font-medium text-surface-700">{t('labelFullName')}</label>
            <input id={userNameId} type="text" required value={formData.fullName} onChange={(e) => setFormData({ ...formData, fullName: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={userEmailId} className="block text-xs font-medium text-surface-700">{t('labelEmail')}</label>
            <input id={userEmailId} type="email" required value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
          </div>
          {!editingUser && (
            <div className="space-y-1.5">
              <label htmlFor={userPassId} className="block text-xs font-medium text-surface-700">{t('labelPassword')}</label>
              <input id={userPassId} type="password" required value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" placeholder={t('placeholderPassword')} />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label={t('roleLabel')}
              value={formData.role}
              onChange={(val) => setFormData({
                ...formData,
                role: val,
                hospitalId: val === 'HOSPITAL' ? formData.hospitalId : '',
                hotelId: val === 'HOTEL' ? formData.hotelId : '',
              })}
              options={availableRoles.map((r) => ({ value: r, label: localizeEnumLabel(r, tEnums, 'role') }))}
              required
              className="col-span-1"
            />
            <div className="space-y-1.5">
              <label htmlFor={userPhoneId} className="block text-xs font-medium text-surface-700">{t('labelPhone')}</label>
              <input id={userPhoneId} type="text" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
            </div>
          </div>
          {formData.role === 'HOSPITAL' && (
            <Select
              label={t('labelLinkedHospitalReq')}
              value={formData.hospitalId}
              onChange={(val) => setFormData({ ...formData, hospitalId: val })}
              options={[
                { value: '', label: t('selectHospitalOption') },
                ...hospitals.map((h) => ({ value: h.id, label: h.city ? `${h.name} (${h.city})` : h.name })),
              ]}
              required
            />
          )}
          {formData.role === 'HOTEL' && (
            <Select
              label={t('labelLinkedHotelReq')}
              value={formData.hotelId}
              onChange={(val) => setFormData({ ...formData, hotelId: val })}
              options={[
                { value: '', label: t('selectHotelOption') },
                ...hotels.map((ht) => ({ value: ht.id, label: ht.city ? `${ht.name} (${ht.city})` : ht.name })),
              ]}
              required
            />
          )}
          {!editingUser && formData.role === 'PATIENT' && (
            <div className="space-y-3 pt-3 border-t border-surface-200">
              <p className="text-xs font-semibold text-surface-700">{t('patientOnboardingHeading')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor={userNatId} className="block text-xs font-medium text-surface-700">{t('labelNationalityReq')}</label>
                  <input
                    id={userNatId}
                    type="text"
                    required
                    value={formData.nationality}
                    onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={userPassportId} className="block text-xs font-medium text-surface-700">{t('labelPassportReq')}</label>
                  <input
                    id={userPassportId}
                    type="text"
                    required
                    minLength={5}
                    value={formData.passportNo}
                    onChange={(e) => setFormData({ ...formData, passportNo: e.target.value })}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
                  />
                </div>
              </div>
              <DatePicker
                label={t('labelDobReq')}
                required
                value={formData.dob}
                onChange={(val) => setFormData({ ...formData, dob: val })}
              />
            </div>
          )}
          {editingUser && (
            <label htmlFor={isActiveId} className="inline-flex items-center gap-2 min-h-11 cursor-pointer">
              <input type="checkbox" id={isActiveId} checked={formData.isActive} onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })} className="w-4 h-4 rounded accent-primary-600" />
              <span className="text-sm font-medium text-surface-700">{t('accountActiveCheckbox')}</span>
            </label>
          )}
          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>{t('cancelBtn')}</Button>
            <Button type="submit" className="flex-1" isLoading={saving}>{editingUser ? t('saveChangesBtn') : t('createSubmitBtn')}</Button>
          </div>
        </form>
      </Modal>

      {/* Deactivate / Reactivate Confirm */}
      <ConfirmDialog
        open={confirmAction.open}
        title={
          confirmAction.action === 'reactivate'
            ? tActions('reactivate')
            : t('deactivateConfirmTitle')
        }
        message={
          confirmAction.action === 'reactivate'
            ? t('pageSubtitle')
            : t('deactivateConfirmMsg', { name: confirmAction.userName })
        }
        details={[
          { label: t('detailUserName'), value: confirmAction.userName },
          {
            label: t('thStatus'),
            value:
              confirmAction.action === 'reactivate'
                ? t('statusActive')
                : t('statusInactive'),
          },
        ]}
        confirmLabel={
          confirmAction.action === 'reactivate'
            ? tActions('reactivate')
            : t('deactivateConfirmBtn')
        }
        variant={confirmAction.action === 'reactivate' ? 'primary' : 'danger'}
        loading={confirmLoading}
        onConfirm={handleToggleUserActive}
        onCancel={() => setConfirmAction({ open: false, userId: '', userName: '', action: 'deactivate' })}
      />

      {/* Role / Status Change Confirm on Edit Modal */}
      <ConfirmDialog
        open={confirmEditUserOpen && Boolean(editingUser)}
        title={
          editingUser && !formData.isActive && editingUser.isActive
            ? t('deactivateConfirmTitle')
            : t('editUserTitle')
        }
        message={
          editingUser && !formData.isActive && editingUser.isActive
            ? t('deactivateConfirmMsg', { name: formData.fullName })
            : t('pageSubtitle')
        }
        details={
          editingUser
            ? ([
                { label: t('detailUserName'), value: formData.fullName },
                { label: t('detailEmail'), value: formData.email },
                {
                  label: t('detailRole'),
                  value:
                    formData.role !== editingUser.role
                      ? `${localizeEnumLabel(editingUser.role, tEnums, 'role')} → ${localizeEnumLabel(formData.role, tEnums, 'role')}`
                      : localizeEnumLabel(formData.role, tEnums, 'role'),
                },
                {
                  label: t('thStatus'),
                  value: formData.isActive ? t('statusActive') : t('statusInactive'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('saveChangesBtn')}
        variant={
          editingUser && !formData.isActive && editingUser.isActive
            ? 'danger'
            : 'warning'
        }
        loading={saving}
        onConfirm={() => void executeSaveUser()}
        onCancel={() => setConfirmEditUserOpen(false)}
      />

      {/* Reset Password Confirm */}
      <ConfirmDialog
        open={Boolean(pendingResetUser)}
        title={t('resetConfirmTitle')}
        message={t('resetConfirmMsg')}
        details={
          pendingResetUser
            ? ([
                { label: t('detailUserName'), value: pendingResetUser.fullName },
                { label: t('detailEmail'), value: pendingResetUser.email },
                { label: t('detailRole'), value: localizeEnumLabel(pendingResetUser.role, tEnums, 'role') },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('resetConfirmBtn')}
        variant="danger"
        loading={resettingPassword}
        onConfirm={() => void executeResetPassword()}
        onCancel={() => setPendingResetUser(null)}
      />

      {/* Workload Transfer Confirm */}
      <ConfirmDialog
        open={confirmTransferOpen}
        title={t('transferConfirmTitle')}
        message={t('transferConfirmMsg')}
        details={(() => {
          const sourceMgr = managers.find((m) => m.id === sourceManagerId);
          const destMgr = managers.find((m) => m.id === destinationManagerId);
          return [
            {
              label: t('detailSelectedCount'),
              value: t('selectedCasesValue', { count: selectedCaseIds.length }),
            },
            {
              label: t('detailCoordinatorTransfer'),
              value: `${sourceMgr?.fullName || sourceManagerId} → ${destMgr?.fullName || destinationManagerId}`,
            },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={t('transferSelectedBtn', { count: selectedCaseIds.length })}
        variant="warning"
        loading={transferring}
        onConfirm={() => void executeBulkReassign()}
        onCancel={() => setConfirmTransferOpen(false)}
      />

      {/* Password Reset Result */}
      <Modal
        open={resetResult.open}
        onClose={() => setResetResult({ open: false, password: '', userName: '' })}
        title={t('resetResultTitle')}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="w-10 h-10 rounded-md bg-success-50 border border-success-200 text-success-600 flex items-center justify-center mx-auto">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div className="text-center">
            <p className="text-sm text-surface-600">{t('resetResultLead')} <span className="font-semibold text-surface-900">{resetResult.userName}</span>:</p>
            <div className="mt-3 p-3 bg-surface-100 rounded-md border border-surface-200">
              <code className="text-base font-mono font-semibold text-primary-700 select-all">{resetResult.password}</code>
            </div>
            <p className="text-xs text-surface-500 mt-2">{t('resetResultNote')}</p>
          </div>
          <Button className="w-full" onClick={() => setResetResult({ open: false, password: '', userName: '' })}>{t('doneBtn')}</Button>
        </div>
      </Modal>
    </div>
  );
}
