'use client';

/**
 * Afzal Healthcare — Admin Specialisations Management
 * CRUD for specialisations with search, deactivation guards, and toast notifications.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';

interface Specialisation {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  _count: { doctors: number };
}

export default function AdminSpecialisationsPage() {
  const t = useTranslations('admin.specialisations');
  const tErrors = useTranslations('errors');
  const [specs, setSpecs] = useState<Specialisation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Specialisation | null>(null);
  const [form, setForm] = useState({ name: '', description: '', isActive: true });
  const [saving, setSaving] = useState(false);

  // Deactivate confirmation
  const [deactivateConfirm, setDeactivateConfirm] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });
  const [deactivating, setDeactivating] = useState(false);
  const [confirmSaveSpecOpen, setConfirmSaveSpecOpen] = useState(false);
  const specNameId = useId();
  const specDescId = useId();
  const specActiveId = useId();

  const fetchSpecs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/specialisations');
      const data = await res.json();
      if (data.success) {
        let list: Specialisation[] = data.data.specialisations;
        if (search) {
          list = list.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()));
        }
        setSpecs(list);
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [search, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchSpecs();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchSpecs]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', description: '', isActive: true });
    setShowModal(true);
  };

  const openEdit = (s: Specialisation) => {
    setEditing(s);
    setForm({ name: s.name, description: s.description || '', isActive: s.isActive });
    setShowModal(true);
  };

  const executeSaveSpec = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        description: form.description || undefined,
        isActive: form.isActive,
      };
      if (editing) payload.id = editing.id;

      const res = await fetch('/api/v1/admin/specialisations', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data, tErrors, t('saveFailed')));
        return;
      }
      toast.success(editing ? t('updateSuccess') : t('createSuccess'));
      setShowModal(false);
      fetchSpecs();
    } catch (err) {
      console.error(err);
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
      setConfirmSaveSpecOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (editing && form.isActive !== editing.isActive) {
      if (!form.isActive && editing._count.doctors > 0) {
        toast.error(t('hasDoctorsError'));
        return;
      }
      setConfirmSaveSpecOpen(true);
      return;
    }
    void executeSaveSpec();
  };

  const handleDeactivate = async () => {
    setDeactivating(true);
    try {
      const res = await fetch(`/api/v1/admin/specialisations?id=${deactivateConfirm.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data, tErrors, t('deactivateFailed')));
        return;
      }
      toast.success(t('deactivateSuccess'));
      setDeactivateConfirm({ open: false, id: '', name: '' });
      fetchSpecs();
    } catch {
      toast.error(t('deactivateError'));
    } finally {
      setDeactivating(false);
    }
  };

  const startDeactivate = (s: Specialisation) => {
    if (s._count.doctors > 0) {
      toast.error(t('hasDoctorsError'));
      return;
    }
    setDeactivateConfirm({ open: true, id: s.id, name: s.name });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/doctors"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('backDoctorsBtn')}
          </Link>
          <Button onClick={openCreate}>{t('addBtn')}</Button>
        </div>
      </div>

      {/* Filter */}
      <Card padding="sm" className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchSpecs()}>
          {t('searchBtn')}
        </Button>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="divide-y divide-surface-200">
            {specs.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-surface-500">{t('emptyText')}</div>
            ) : (
              specs.map((s) => (
                <div
                  key={s.id}
                  className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-surface-100/60 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-9 h-9 bg-surface-100 border border-surface-200 rounded-md flex items-center justify-center text-surface-600 font-semibold text-xs shrink-0">
                      {s.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-surface-900 truncate">{s.name}</p>
                      <p className="text-xs text-surface-500 truncate">
                        {s.description || t('noDescription')} ·{' '}
                        {s._count.doctors === 1
                          ? t('doctorCountOne')
                          : t('doctorCountMany', { count: s._count.doctors })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <Badge variant={s.isActive ? 'success' : 'danger'} dot>
                      {s.isActive ? t('activeBadge') : t('inactiveBadge')}
                    </Badge>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(s)}>
                        {t('editBtn')}
                      </Button>
                      {s.isActive && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger-600 hover:text-danger-700"
                          onClick={() => startDeactivate(s)}
                        >
                          {t('deactivateBtn')}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      <Modal
        open={showModal}
        onClose={() => {
          setConfirmSaveSpecOpen(false);
          setShowModal(false);
        }}
        preventClose={saving || confirmSaveSpecOpen}
        title={editing ? t('modalEditTitle') : t('modalAddTitle')}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={specNameId} className="block text-xs font-medium text-surface-700">
              {t('nameLabel')}
            </label>
            <input
              id={specNameId}
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={specDescId} className="block text-xs font-medium text-surface-700">
              {t('descriptionLabel')}
            </label>
            <textarea
              id={specDescId}
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>
          {editing && (
            <label htmlFor={specActiveId} className="inline-flex items-center gap-2 text-sm font-medium text-surface-700 min-h-11 cursor-pointer">
              <input
                type="checkbox"
                id={specActiveId}
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="w-4 h-4 rounded accent-primary-600"
              />
              <span>{t('activeCheckbox')}</span>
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

      {/* Confirm Deactivation */}
      <ConfirmDialog
        open={deactivateConfirm.open}
        title={t('confirmDeactivateTitle')}
        message={t('confirmDeactivateMsg', { name: deactivateConfirm.name })}
        confirmLabel={t('confirmDeactivateBtn')}
        variant="danger"
        loading={deactivating}
        onConfirm={handleDeactivate}
        onCancel={() => setDeactivateConfirm({ open: false, id: '', name: '' })}
      />

      <ConfirmDialog
        open={confirmSaveSpecOpen && Boolean(editing)}
        title={!form.isActive ? t('confirmDeactivateTitle') : t('modalEditTitle')}
        message={!form.isActive ? t('confirmDeactivateMsg', { name: form.name }) : t('subtitle')}
        details={[
          { label: t('nameLabel'), value: form.name },
          { label: t('activeCheckbox'), value: form.isActive ? t('activeBadge') : t('inactiveBadge') },
        ]}
        confirmLabel={t('saveBtn')}
        variant={!form.isActive ? 'danger' : 'primary'}
        loading={saving}
        onConfirm={() => void executeSaveSpec()}
        onCancel={() => setConfirmSaveSpecOpen(false)}
      />
    </div>
  );
}
