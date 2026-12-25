'use client';

/**
 * Afzal Healthcare — Admin Create Email Template Workspace
 * Side-by-side localized template authoring with cursor placeholder insertion and live sanitized HTML preview.
 */

import React, { useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Code2, Eye, Mail, RotateCcw, Save, Tag } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, SUPPORTED_LOCALES, normalizeLocale } from '@/i18n/config';
import { translateApiError } from '@/lib/i18n/format';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';

const CATEGORIES = [
  'general',
  'marketing',
  'operational',
  'onboarding',
  'reminder',
  'transactional',
] as const;

const PLACEHOLDER_HINTS = [
  '{{fullName}}',
  '{{email}}',
  '{{role}}',
  '{{nationality}}',
  '{{caseStatus}}',
  '{{portalUrl}}',
  '{{supportEmail}}',
] as const;

const INITIAL_FORM = {
  name: '',
  locale: 'en',
  subject: '',
  body: '',
  category: 'general',
  placeholders: '',
};

export default function CreateEmailTemplatePage() {
  const router = useRouter();
  const t = useTranslations('admin.createPages.emailTemplates');
  const tCommon = useTranslations('admin.createPages.common');
  const tLayout = useTranslations('admin.layout');
  const tTemplates = useTranslations('admin.emailTemplates');
  const tErrors = useTranslations('errors');

  const bodyId = useId();
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [form, setForm] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);

  const isDirty = useMemo(
    () =>
      !saving &&
      !submittedSuccessfully &&
      (form.name !== INITIAL_FORM.name ||
        form.locale !== INITIAL_FORM.locale ||
        form.subject !== INITIAL_FORM.subject ||
        form.body !== INITIAL_FORM.body ||
        form.category !== INITIAL_FORM.category ||
        form.placeholders !== INITIAL_FORM.placeholders),
    [form, saving, submittedSuccessfully]
  );

  useUnsavedChangesGuard(isDirty, tCommon('unsavedWarning'));

  const getCategoryLabel = (cat: string) =>
    tTemplates.has(`categories.${cat}`) ? tTemplates(`categories.${cat}`) : cat;

  const insertPlaceholderAtCursor = (ph: string) => {
    const el = bodyTextareaRef.current;
    if (!el) {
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

  const handleReset = () => {
    setForm(INITIAL_FORM);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.subject.trim() || !form.body.trim()) {
      toast.error(tTemplates('createFailed'));
      return;
    }

    setSaving(true);
    try {
      const placeholdersArr = form.placeholders
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);

      const res = await fetch('/api/v1/admin/email-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          name: form.name.trim(),
          subject: form.subject.trim(),
          placeholders: placeholdersArr,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(translateApiError(data.error ?? data, tErrors, tTemplates('createFailed')));
        return;
      }

      setSubmittedSuccessfully(true);
      toast.success(tTemplates('createdSuccess'));
      router.push('/admin/email-templates');
    } catch {
      toast.error(tTemplates('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const activeLocaleMeta = LOCALE_META[normalizeLocale(form.locale)];
  const sanitizedPreviewHtml = useMemo(() => sanitizeEmailHtml(form.body), [form.body]);

  const checklistItems = [
    {
      id: 'meta',
      label: t('checkMeta'),
      done: Boolean(form.name.trim() && form.locale && form.category),
      required: true,
    },
    {
      id: 'subject',
      label: t('checkSubject'),
      done: Boolean(form.subject.trim()),
      required: true,
    },
    {
      id: 'body',
      label: t('checkBody'),
      done: Boolean(form.body.trim()),
      required: true,
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: tCommon('adminCrumb'), href: '/admin/dashboard' },
          { label: t('directoryCrumb'), href: '/admin/email-templates' },
          { label: tLayout('breadcrumbs.createEmailTemplate') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isDirty && (
              <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{tCommon('resetBtn')}</span>
              </Button>
            )}
            <Link
              href="/admin/email-templates"
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              <span>{tCommon('backToList')}</span>
            </Link>
          </div>
        }
      />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Editor Column */}
        <div className="lg:col-span-8 space-y-6">
          <FormSectionCard
            icon={<Tag className="w-4 h-4" />}
            title={t('metaSection')}
            description={t('metaDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
              <Input
                label={tTemplates('labelName').replace(/\s*\*+$/, '')}
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder={tTemplates('placeholderName')}
                maxLength={100}
                required
              />

              <Select
                label={tTemplates('labelLanguage').replace(/\s*\*+$/, '')}
                value={form.locale}
                onChange={(val) => setForm((prev) => ({ ...prev, locale: val }))}
                options={SUPPORTED_LOCALES.map((loc) => ({
                  value: loc,
                  label: `${LOCALE_META[loc].nativeName} (${LOCALE_META[loc].shortLabel})`,
                }))}
                required
              />

              <Select
                label={tTemplates('labelCategory').replace(/\s*\*+$/, '')}
                value={form.category}
                onChange={(val) => setForm((prev) => ({ ...prev, category: val }))}
                options={CATEGORIES.map((c) => ({ value: c, label: getCategoryLabel(c) }))}
                required
              />
            </div>
          </FormSectionCard>

          <FormSectionCard
            icon={<Mail className="w-4 h-4" />}
            title={t('contentSection')}
            description={t('contentDesc')}
          >
            <Input
              label={tTemplates('labelSubject').replace(/\s*\*+$/, '')}
              value={form.subject}
              onChange={(e) => setForm((prev) => ({ ...prev, subject: e.target.value }))}
              placeholder={tTemplates('placeholderSubject', { placeholder: '{{fullName}}' })}
              maxLength={200}
              required
            />

            {/* Cursor-inserting Placeholder Hints */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-surface-600">
                {tTemplates('insertPlaceholder')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {PLACEHOLDER_HINTS.map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    onClick={() => insertPlaceholderAtCursor(ph)}
                    className="min-h-11 px-3 py-1.5 bg-surface-100 text-surface-700 border border-surface-300 rounded-md text-xs font-mono font-medium hover:bg-surface-200 hover:border-surface-400 transition-colors inline-flex items-center gap-1"
                  >
                    <Code2 className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                    <span>{ph}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={bodyId} className="block text-xs font-semibold text-surface-600">
                {tTemplates('labelBody').replace(/\s*\*+$/, '')}{' '}
                <span className="text-danger-600 ms-0.5">*</span>
              </label>
              <textarea
                id={bodyId}
                ref={bodyTextareaRef}
                required
                rows={12}
                value={form.body}
                onChange={(e) => setForm((prev) => ({ ...prev, body: e.target.value }))}
                placeholder={tTemplates('bodyPlaceholder', { placeholder: '{{fullName}}' })}
                className="w-full min-h-[260px] p-3.5 bg-white border border-surface-400 hover:border-surface-600 rounded-md text-sm font-mono text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors resize-y"
              />
            </div>

            <Input
              label={tTemplates('labelTrackedPlaceholders')}
              value={form.placeholders}
              onChange={(e) => setForm((prev) => ({ ...prev, placeholders: e.target.value }))}
              placeholder={tTemplates('placeholderTracked')}
            />
          </FormSectionCard>
        </div>

        {/* Right Sticky Live Preview + Checklist + Actions */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <Card className="space-y-3.5">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-surface-200">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-1.5 rounded-md bg-primary-50 text-primary-700 shrink-0" aria-hidden="true">
                  <Eye className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-surface-900">{t('previewTitle')}</h2>
                  <p className="text-[13px] text-surface-500 mt-0.5">{t('previewSubtitle')}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="default" size="sm">
                {activeLocaleMeta.nativeName} ({activeLocaleMeta.shortLabel})
              </Badge>
              <Badge variant="primary" size="sm">
                {getCategoryLabel(form.category)}
              </Badge>
            </div>

            <div className="p-3 rounded-md bg-surface-50 border border-surface-200">
              <p className="text-sm font-semibold text-surface-900 break-words">
                {form.subject.trim() || (
                  <span className="text-surface-500 font-normal">{t('subjectEmptyPlaceholder')}</span>
                )}
              </p>
            </div>

            <div className="rounded-md border border-surface-200 bg-white overflow-hidden min-h-[220px]">
              {form.body.trim() ? (
                <iframe
                  sandbox=""
                  srcDoc={sanitizedPreviewHtml}
                  title={t('previewTitle')}
                  className="w-full h-[300px] border-0 bg-white"
                />
              ) : (
                <p className="p-4 text-xs text-surface-500 leading-relaxed">
                  {t('bodyEmptyPlaceholder')}
                </p>
              )}
            </div>
          </Card>

          <ReadinessChecklistCard
            title={tCommon('checklistTitle')}
            items={checklistItems}
            requiredTag={tCommon('requiredTag')}
            recommendedTag={tCommon('recommendedTag')}
          />

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={saving}
              disabled={saving}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{tTemplates('createBtn')}</span>
            </Button>

            <Link
              href="/admin/email-templates"
              className="w-full min-h-11 inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {tCommon('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>
    </div>
  );
}
