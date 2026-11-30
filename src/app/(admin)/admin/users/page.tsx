'use client';

/**
 * Afzal Healthcare — Admin User Management
 * Full CRUD with Admin guards, password reset, deactivate, toast feedback.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeRole, humanizeStatus } from '@/lib/labels';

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
  const [confirmAction, setConfirmAction] = useState<{ open: boolean; userId: string; userName: string; action: 'deactivate' | 'delete' }>({ open: false, userId: '', userName: '', action: 'deactivate' });
  const [confirmLoading, setConfirmLoading] = useState(false);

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
  const userDobId = useId();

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
      toast.error('Failed to load manager cases');
    } finally {
      setLoadingCases(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchSourceCases(sourceManagerId);
  }, [sourceManagerId, fetchSourceCases]);

  const handleBulkReassign = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCaseIds.length === 0) {
      toast.error('Please select at least one case to transfer');
      return;
    }
    if (!destinationManagerId) {
      toast.error('Please select a destination manager');
      return;
    }
    if (sourceManagerId === destinationManagerId) {
      toast.error('Source and destination managers must be different');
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
        toast.success(`Successfully transferred ${data.data.reassignedCount} cases!`);
        fetchSourceCases(sourceManagerId); // refresh case list
      } else {
        toast.error(data.error?.message || 'Transfer failed');
      }
    } catch {
      toast.error('An error occurred during transfer.');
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

  const openCreate = () => {
    setEditingUser(null);
    setFormData({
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
    setShowModal(true);
  };

  const openEdit = (user: User) => {
    // Non-admins cannot edit admin-level users
    if (user.role === 'ADMIN' && !isSuperAdmin) {
      toast.error('Only Admin can edit admin-level users.');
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.role === 'HOSPITAL' && !formData.hospitalId) {
      toast.error('Please select the Partner Hospital for this portal account.');
      return;
    }
    if (formData.role === 'HOTEL' && !formData.hotelId) {
      toast.error('Please select the Partner Hotel for this portal account.');
      return;
    }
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
        if (!data.success) { toast.error(data.error?.message || 'Failed to update user'); return; }
        toast.success('User updated successfully');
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
        if (!data.success) { toast.error(data.error?.message || 'Failed to create user'); return; }
        toast.success(formData.role === 'PATIENT' ? 'Patient onboarded successfully' : 'User created successfully');
      }
      setShowModal(false);
      fetchUsers(pagination.page);
    } catch (err) {
      console.error(err);
      toast.error('An error occurred while saving.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    setConfirmLoading(true);
    try {
      const res = await fetch('/api/v1/admin/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: confirmAction.userId, isActive: false }),
      });
      const data = await res.json();
      if (!data.success) { toast.error(data.error?.message || 'Failed to deactivate'); return; }
      toast.success(`${confirmAction.userName} has been deactivated.`);
      setConfirmAction({ open: false, userId: '', userName: '', action: 'deactivate' });
      fetchUsers(pagination.page);
    } catch {
      toast.error('Failed to deactivate user.');
    } finally {
      setConfirmLoading(false);
    }
  };

  const requestResetPassword = (user: User) => {
    if (user.role === 'ADMIN' && !isSuperAdmin) {
      toast.error('Only Admin can reset admin passwords.');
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
      if (!data.success) { toast.error(data.error?.message || 'Failed to reset password'); return; }
      setResetResult({ open: true, password: data.data.temporaryPassword, userName: pendingResetUser.fullName });
    } catch {
      toast.error('Failed to reset password.');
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
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">User Management</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">Create, edit, and manage all platform user accounts.</p>
        </div>
        <div className="flex gap-2">
          {isSuperAdmin && (
            <Button
              variant="secondary"
              onClick={() => {
                const params = new URLSearchParams();
                if (roleFilter) params.set('role', roleFilter);
                window.open(`/api/v1/admin/export/users?${params.toString()}`, '_blank');
                toast.success('Export started — check your downloads.');
              }}
            >
              ↓ Export CSV
            </Button>
          )}
          <Button onClick={openCreate}>+ Create User</Button>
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
            Users Directory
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
            Workload Reassignment
          </button>
        </div>
      )}

      {activeTab === 'users' ? (
        <>
          {/* Filters */}
          <Card padding="sm" className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              aria-label="Search users by name or email"
              placeholder="Search by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
            <Select
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: '', label: 'All Roles' },
                ...ROLE_OPTIONS.map((r) => ({ value: r, label: humanizeRole(r) }))
              ]}
              placeholder="All Roles"
              className="w-full sm:w-48"
            />
            <Select
              value={activeFilter}
              onChange={setActiveFilter}
              options={[
                { value: '', label: 'All Status' },
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' }
              ]}
              placeholder="All Status"
              className="w-full sm:w-48"
            />
            <Button variant="secondary" size="sm" onClick={() => fetchUsers()}>Search</Button>
          </Card>

          {/* Table */}
          <Card padding="none" className="overflow-hidden">
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-200 bg-surface-100">
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Name</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Email</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Role</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Status</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Joined</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-200">
                    {users.length === 0 ? (
                      <tr><td colSpan={6} className="px-5 py-12 text-center text-surface-500">No users found.</td></tr>
                    ) : (
                      users.map((u) => (
                        <tr key={u.id} className="hover:bg-surface-100/60 transition-colors">
                          <td className="px-5 py-3.5 font-medium text-surface-900">{u.fullName}</td>
                          <td className="px-5 py-3.5 text-surface-600">{u.email}</td>
                          <td className="px-5 py-3.5">
                            <div className="space-y-0.5">
                              <Badge variant={ROLE_COLORS[u.role] || 'default'}>{humanizeRole(u.role)}</Badge>
                              {u.hospital?.name && (
                                <p className="text-xs text-surface-500 truncate max-w-44">{u.hospital.name}</p>
                              )}
                              {u.hotel?.name && (
                                <p className="text-xs text-surface-500 truncate max-w-44">{u.hotel.name}</p>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <Badge variant={u.isActive ? 'success' : 'danger'} dot>{u.isActive ? 'Active' : 'Inactive'}</Badge>
                          </td>
                          <td className="px-5 py-3.5 text-surface-500 text-xs tabular-nums">{new Date(u.createdAt).toLocaleDateString()}</td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {canEditUser(u) && (
                                <>
                                  <Button variant="ghost" size="sm" onClick={() => openEdit(u)}>Edit</Button>
                                  <Button variant="ghost" size="sm" onClick={() => requestResetPassword(u)}>Reset Pwd</Button>
                                  {u.isActive && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-danger-600 hover:text-danger-700"
                                      onClick={() => setConfirmAction({ open: true, userId: u.id, userName: u.fullName, action: 'deactivate' })}
                                    >
                                      Deactivate
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
                <span className="text-surface-500 tabular-nums">Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)</span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchUsers(pagination.page - 1)}>Previous</Button>
                  <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchUsers(pagination.page + 1)}>Next</Button>
                </div>
              </div>
            )}
          </Card>
        </>
      ) : (
        /* Workload Reassignment Panel */
        <form onSubmit={handleBulkReassign} className="space-y-6">
          <Card padding="lg" className="space-y-6">
            <h2 className="text-sm sm:text-base font-semibold text-surface-900 border-b border-surface-200 pb-3">Manager load balancer</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Select
                label="Source Manager (Transfer From)"
                value={sourceManagerId}
                onChange={setSourceManagerId}
                options={[
                  { value: '', label: 'Select source manager...' },
                  ...managers.map((m) => ({ value: m.id, label: `${m.fullName} (${m.email})` }))
                ]}
                helperText="Select the manager whose active cases you wish to transfer."
                required
              />

              <Select
                label="Destination Manager (Transfer To)"
                value={destinationManagerId}
                onChange={setDestinationManagerId}
                options={[
                  { value: '', label: 'Select destination manager...' },
                  ...managers.map((m) => ({ value: m.id, label: `${m.fullName} (${m.email})` }))
                ]}
                helperText="Select the manager who will receive the reassigned cases."
                required
              />
            </div>
          </Card>

          {sourceManagerId && (
            <Card padding="lg" className="space-y-4">
              <div className="flex items-center justify-between border-b border-surface-200 pb-3">
                <h3 className="text-sm sm:text-base font-semibold text-surface-900">Active cases assigned to source manager</h3>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedCaseIds(sourceCases.map((c) => c.id))}
                    className="min-h-11 px-2 text-primary-700 hover:text-primary-800 font-medium"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCaseIds([])}
                    className="min-h-11 px-2 text-surface-600 hover:text-surface-800 font-medium"
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              {loadingCases ? (
                <div className="flex items-center justify-center py-10">
                  <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : sourceCases.length === 0 ? (
                <p className="text-sm text-surface-500 text-center py-6">No active cases assigned to this manager.</p>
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
                          <p className="font-semibold text-surface-900 tabular-nums">Case #{c.id.substring(0, 8)}</p>
                          <p className="text-surface-600 font-medium mt-0.5">Patient: {c.patient?.user?.fullName || 'Unknown'}</p>
                          <p className="text-xs text-surface-500 mt-0.5">
                            Status: {humanizeStatus(c.status)} • Urgency: {c.isUrgent ? 'Urgent' : 'Routine'}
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
                    Transfer {selectedCaseIds.length} Selected Cases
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
        onClose={() => setShowModal(false)}
        title={editingUser ? 'Edit User' : 'Create New User'}
        maxWidth="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={userNameId} className="block text-xs font-medium text-surface-700">Full Name</label>
            <input id={userNameId} type="text" required value={formData.fullName} onChange={(e) => setFormData({ ...formData, fullName: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={userEmailId} className="block text-xs font-medium text-surface-700">Email</label>
            <input id={userEmailId} type="email" required value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
          </div>
          {!editingUser && (
            <div className="space-y-1.5">
              <label htmlFor={userPassId} className="block text-xs font-medium text-surface-700">Password</label>
              <input id={userPassId} type="password" required value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" placeholder="Min 8 characters" />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label="Role"
              value={formData.role}
              onChange={(val) => setFormData({
                ...formData,
                role: val,
                hospitalId: val === 'HOSPITAL' ? formData.hospitalId : '',
                hotelId: val === 'HOTEL' ? formData.hotelId : '',
              })}
              options={availableRoles.map((r) => ({ value: r, label: humanizeRole(r) }))}
              required
              className="col-span-1"
            />
            <div className="space-y-1.5">
              <label htmlFor={userPhoneId} className="block text-xs font-medium text-surface-700">Phone</label>
              <input id={userPhoneId} type="text" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600" />
            </div>
          </div>
          {formData.role === 'HOSPITAL' && (
            <Select
              label="Linked Partner Hospital *"
              value={formData.hospitalId}
              onChange={(val) => setFormData({ ...formData, hospitalId: val })}
              options={[
                { value: '', label: 'Select accredited hospital...' },
                ...hospitals.map((h) => ({ value: h.id, label: h.city ? `${h.name} (${h.city})` : h.name })),
              ]}
              required
            />
          )}
          {formData.role === 'HOTEL' && (
            <Select
              label="Linked Partner Hotel *"
              value={formData.hotelId}
              onChange={(val) => setFormData({ ...formData, hotelId: val })}
              options={[
                { value: '', label: 'Select partner hotel...' },
                ...hotels.map((ht) => ({ value: ht.id, label: ht.city ? `${ht.name} (${ht.city})` : ht.name })),
              ]}
              required
            />
          )}
          {!editingUser && formData.role === 'PATIENT' && (
            <div className="space-y-3 pt-3 border-t border-surface-200">
              <p className="text-xs font-semibold text-surface-700">Patient onboarding details</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor={userNatId} className="block text-xs font-medium text-surface-700">Nationality *</label>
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
                  <label htmlFor={userPassportId} className="block text-xs font-medium text-surface-700">Passport No *</label>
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
              <div className="space-y-1.5">
                <label htmlFor={userDobId} className="block text-xs font-medium text-surface-700">Date of Birth *</label>
                <input
                  id={userDobId}
                  type="date"
                  required
                  value={formData.dob}
                  onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
                />
              </div>
            </div>
          )}
          {editingUser && (
            <label htmlFor="isActive" className="inline-flex items-center gap-2 min-h-11 cursor-pointer">
              <input type="checkbox" id="isActive" checked={formData.isActive} onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })} className="w-4 h-4 rounded accent-primary-600" />
              <span className="text-sm font-medium text-surface-700">Account Active</span>
            </label>
          )}
          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" className="flex-1" isLoading={saving}>{editingUser ? 'Save Changes' : 'Create User'}</Button>
          </div>
        </form>
      </Modal>

      {/* Deactivate Confirm */}
      <ConfirmDialog
        open={confirmAction.open}
        title="Deactivate User"
        message={`Are you sure you want to deactivate "${confirmAction.userName}"? They will be logged out and unable to access the platform.`}
        confirmLabel="Deactivate"
        variant="danger"
        loading={confirmLoading}
        onConfirm={handleDeactivate}
        onCancel={() => setConfirmAction({ open: false, userId: '', userName: '', action: 'deactivate' })}
      />

      {/* Reset Password Confirm */}
      <ConfirmDialog
        open={Boolean(pendingResetUser)}
        title="Reset User Password?"
        message="Generating a temporary password immediately invalidates this user's existing password until they sign in with the new credential."
        details={
          pendingResetUser
            ? ([
                { label: 'User Name', value: pendingResetUser.fullName },
                { label: 'Email', value: pendingResetUser.email },
                { label: 'Role', value: humanizeRole(pendingResetUser.role) },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel="Reset Password"
        variant="danger"
        loading={resettingPassword}
        onConfirm={() => void executeResetPassword()}
        onCancel={() => setPendingResetUser(null)}
      />

      {/* Workload Transfer Confirm */}
      <ConfirmDialog
        open={confirmTransferOpen}
        title="Transfer Selected Cases?"
        message="Transferring these active cases immediately reassigns coordinator ownership, SLA tracking, and patient messaging access."
        details={(() => {
          const sourceMgr = managers.find((m) => m.id === sourceManagerId);
          const destMgr = managers.find((m) => m.id === destinationManagerId);
          return [
            {
              label: 'Selected Case Count',
              value: `${selectedCaseIds.length} active case${selectedCaseIds.length === 1 ? '' : 's'}`,
            },
            {
              label: 'Coordinator Transfer',
              value: `${sourceMgr?.fullName || sourceManagerId} → ${destMgr?.fullName || destinationManagerId}`,
            },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={`Transfer ${selectedCaseIds.length} Selected Cases`}
        variant="warning"
        loading={transferring}
        onConfirm={() => void executeBulkReassign()}
        onCancel={() => setConfirmTransferOpen(false)}
      />

      {/* Password Reset Result */}
      <Modal
        open={resetResult.open}
        onClose={() => setResetResult({ open: false, password: '', userName: '' })}
        title="Password Reset"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="w-10 h-10 rounded-md bg-success-50 border border-success-200 text-success-600 flex items-center justify-center mx-auto">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div className="text-center">
            <p className="text-sm text-surface-600">Temporary password for <span className="font-semibold text-surface-900">{resetResult.userName}</span>:</p>
            <div className="mt-3 p-3 bg-surface-100 rounded-md border border-surface-200">
              <code className="text-base font-mono font-semibold text-primary-700 select-all">{resetResult.password}</code>
            </div>
            <p className="text-xs text-surface-500 mt-2">This password is shown only once. Share it securely with the user.</p>
          </div>
          <Button className="w-full" onClick={() => setResetResult({ open: false, password: '', userName: '' })}>Done</Button>
        </div>
      </Modal>
    </div>
  );
}
