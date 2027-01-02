'use client';

/**
 * Afzal Healthcare — Admin Email Templates
 * Full CRUD for email templates with live HTML preview,
 * placeholder hints, category filtering, and search.
 */

import { useState, useEffect, useCallback, useId, useRef } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu } from '@/components/ui/RowActionsMenu';
import { Pencil, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, SUPPORTED_LOCALES, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';

interface EmailTemplate {
  id: string;
  name: string;
  locale?: string;
  subject: string;
  body: string;
  category: string;
  placeholders: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const CATEGORIES = ['general', 'marketing', 'operational', 'onboarding', 'reminder', 'transactional'];
const PLACEHOLDER_HINTS = ['{{fullName}}', '{{email}}', '{{role}}', '{{nationality}}', '{{caseStatus}}', '{{portalUrl}}', '{{supportEmail}}'];

export default function EmailTemplatesPage() {
  const t = useTranslations('admin.emailTemplates');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [localeFilter, setLocaleFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [form, setForm] = useState({ name: '', locale: 'en', subject: '', body: '', category: 'general', placeholders: '' });
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<{ open: boolean; id: string; name: string }>({ open: false, id: '', name: '' });
  const [deleteLoading, setDeleteLoading] = useState(false);

  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const nameId = useId();
  const subjectId = useId();
  const bodyId = useId();
  const placeholdersId = useId();

  const insertPlaceholderAtCursor = (ph: string) => {
    const el = bodyTextareaRef.current;
    if (!el || showPreview) {
      setForm((prev) => ({ ...prev, body: prev.body + ph }));
      return;
    }
    const start = el.selectionStart ?? form.body.length;
    const end = el.selectionEnd ?? form.body.length;
    const updated = form.body.slice(0, start) + ph + form.body.slice(end);
    setForm((prev) => ({ ...prev, body: updated }));
    requestAnimationFrame(() => {
      el.focus();
      const nextPos = start + ph.length;
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const fetchTemplates = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) params.set('search', search);
      if (categoryFilter) params.set('category', categoryFilter);
      if (localeFilter) params.set('locale', localeFilter);
      const res = await fetch(`/api/v1/admin/email-templates?${params}`);
      const data = await res.json();
      if (data.success) {
        setTemplates(data.data.templates);
        setPagination(data.data.pagination);
      }
    } catch (err) {
      console.error(err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, localeFilter, t]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchTemplates(); }, [fetchTemplates]);

  const openEdit = (tpl: EmailTemplate) => {
    setEditing(tpl);
    setForm({
      name: tpl.name,
      locale: tpl.locale ? normalizeLocale(tpl.locale) : 'en',
      subject: tpl.subject,
      body: tpl.body,
      category: tpl.category,
      placeholders: (tpl.placeholders || []).join(', '),
    });
    setShowPreview(false);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const placeholdersArr = form.placeholders
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);

      const res = await fetch('/api/v1/admin/email-templates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editing.id, ...form, placeholders: placeholdersArr }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('updateFailed')));
        return;
      }
      toast.success(t('updatedSuccess'));
      setShowModal(false);
      fetchTemplates(pagination.page);
    } catch {
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/email-templates?id=${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('deleteFailed'))); return; }
      toast.success(t('deletedSuccess', { name: deleteTarget.name }));
      setDeleteTarget({ open: false, id: '', name: '' });
      fetchTemplates(pagination.page);
    } catch {
      toast.error(t('deleteError'));
    } finally {
      setDeleteLoading(false);
    }
  };

  const getCategoryLabel = (cat: string) =>
    t.has(`categories.${cat}`) ? t(`categories.${cat}`) : cat;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/email-campaigns"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            {t('backToCampaigns')}
          </Link>
          <Link
            href="/admin/email-templates/create"
            className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 shadow-2xs text-sm font-medium transition-colors"
          >
            {t('newTemplateBtn')}
          </Link>
        </div>
      </div>

      {/* Filters */}
      <Card padding="sm" className="flex flex-col sm:flex-row sm:items-center gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
        />
        <Select
          value={localeFilter}
          onChange={setLocaleFilter}
          options={[
            { value: '', label: t('allLanguages') },
            ...SUPPORTED_LOCALES.map((loc) => ({ value: loc, label: `${LOCALE_META[loc].nativeName} (${LOCALE_META[loc].shortLabel})` })),
          ]}
          placeholder={t('allLanguages')}
          className="w-full sm:w-44"
        />
        <Select
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={[
            { value: '', label: t('allCategories') },
            ...CATEGORIES.map((c) => ({ value: c, label: getCategoryLabel(c) }))
          ]}
          placeholder={t('allCategories')}
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchTemplates()}>{t('searchBtn')}</Button>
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
                <TableHead className="px-5">{t('thLanguage')}</TableHead>
                <TableHead className="px-5">{t('thSubject')}</TableHead>
                <TableHead className="px-5">{t('thCategory')}</TableHead>
                <TableHead className="px-5">{t('thUpdated')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={6} align="center" className="px-5 py-12 text-surface-500">{t('empty')}</TableCell>
                </TableRow>
              ) : (
                templates.map((tpl) => {
                  const tplLocale = normalizeLocale(tpl.locale);
                  return (
                    <TableRow key={tpl.id}>
                      <TableCell dataLabel={t('thName')} className="px-5 py-3.5 font-medium text-surface-900">{tpl.name}</TableCell>
                      <TableCell dataLabel={t('thLanguage')} className="px-5 py-3.5">
                        <Badge variant="default" size="sm">{LOCALE_META[tplLocale].nativeName}</Badge>
                      </TableCell>
                      <TableCell dataLabel={t('thSubject')} className="px-5 py-3.5 text-surface-600 max-w-[240px] truncate">{tpl.subject}</TableCell>
                      <TableCell dataLabel={t('thCategory')} className="px-5 py-3.5"><Badge variant="primary">{getCategoryLabel(tpl.category)}</Badge></TableCell>
                      <TableCell dataLabel={t('thUpdated')} numeric className="px-5 py-3.5 text-surface-500 text-xs">{formatLocalizedDate(tpl.updatedAt, locale, 'short')}</TableCell>
                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                        <RowActionsMenu
                          ariaLabel={`${t('thActions')} — ${tpl.name}`}
                          items={[
                            {
                              key: 'edit',
                              label: t('editBtn'),
                              icon: <Pencil className="w-4 h-4 text-surface-500" />,
                              onClick: () => openEdit(tpl),
                            },
                            {
                              key: 'delete',
                              label: t('deleteBtn'),
                              icon: <Trash2 className="w-4 h-4 text-danger-600" />,
                              variant: 'danger',
                              dividerBefore: true,
                              onClick: () => setDeleteTarget({ open: true, id: tpl.id, name: tpl.name }),
                            },
                          ]}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">{t('pageOf', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchTemplates(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchTemplates(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>

      {/* Edit Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={t('editTitle')}
        subtitle={t('modalSubtitle', { placeholder: '{{fullName}}' })}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
            <div className="space-y-1.5">
              <label htmlFor={nameId} className="block text-xs font-semibold text-surface-600">
                {t('labelName')}
              </label>
              <input
                id={nameId}
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                placeholder={t('placeholderName')}
              />
            </div>
            <Select
              label={t('labelLanguage')}
              value={form.locale}
              onChange={(val) => setForm({ ...form, locale: val })}
              options={SUPPORTED_LOCALES.map((loc) => ({ value: loc, label: LOCALE_META[loc].nativeName }))}
              required
            />
            <Select
              label={t('labelCategory')}
              value={form.category}
              onChange={(val) => setForm({ ...form, category: val })}
              options={CATEGORIES.map((c) => ({ value: c, label: getCategoryLabel(c) }))}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={subjectId} className="block text-xs font-semibold text-surface-600">
              {t('labelSubject')}
            </label>
            <input
              id={subjectId}
              type="text"
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              placeholder={t('placeholderSubject', { placeholder: '{{fullName}}' })}
            />
          </div>

          {/* Placeholder Hints */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-surface-500 me-1">{t('insertPlaceholder')}</span>
            {PLACEHOLDER_HINTS.map((ph) => (
              <button
                key={ph}
                type="button"
                onClick={() => insertPlaceholderAtCursor(ph)}
                className="min-h-11 px-2.5 py-1.5 bg-surface-100 text-surface-700 border border-surface-300 rounded-md text-xs font-mono font-medium hover:bg-surface-200 transition-colors"
              >
                {ph}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={bodyId} className="block text-xs font-semibold text-surface-600">
                {t('labelBody')}
              </label>
              <button
                type="button"
                onClick={() => setShowPreview(!showPreview)}
                className="min-h-11 px-2 text-xs font-medium text-primary-700 hover:text-primary-800"
              >
                {showPreview ? t('backToEditor') : t('previewBtn')}
              </button>
            </div>
            {showPreview ? (
              <iframe
                sandbox=""
                srcDoc={sanitizeEmailHtml(form.body)}
                title={t('previewBtn')}
                className="w-full h-[260px] border border-surface-400 rounded-md bg-white"
              />
            ) : (
              <textarea
                id={bodyId}
                ref={bodyTextareaRef}
                required
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                rows={7}
                className="w-full min-h-[150px] p-3 border border-surface-400 rounded-md text-sm font-mono text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 resize-y"
                placeholder={t('bodyPlaceholder', { placeholder: '{{fullName}}' })}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={placeholdersId} className="block text-xs font-semibold text-surface-600">
              {t('labelTrackedPlaceholders')}
            </label>
            <input
              id={placeholdersId}
              type="text"
              value={form.placeholders}
              onChange={(e) => setForm({ ...form, placeholders: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              placeholder={t('placeholderTracked')}
            />
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="flex-1" isLoading={saving}>
              {t('saveChangesBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirm */}
      <ConfirmDialog
        open={deleteTarget.open}
        title={t('deleteConfirmTitle')}
        message={t('deleteConfirmMsg', { name: deleteTarget.name })}
        confirmLabel={t('deleteConfirmLabel')}
        variant="danger"
        loading={deleteLoading}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget({ open: false, id: '', name: '' })}
      />
    </div>
  );
}
