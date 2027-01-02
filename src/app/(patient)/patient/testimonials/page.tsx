'use client';

/**
 * Afzal Healthcare — Patient Discharge Testimonials Page
 * Allows patients to share a discharge story, star rating, and explicit
 * consent-to-publish choice after reaching post-treatment / recovery stages.
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { Globe, Lock, MessageSquareQuote, Star } from 'lucide-react';

interface EligibleCase {
  id: string;
  status: string;
  hospitalName: string | null;
  specialisationName: string | null;
  nationality: string;
  defaultDisplayName: string;
  hasTestimonial: boolean;
  testimonialStatus: string | null;
}

interface PatientTestimonial {
  id: string;
  caseId: string;
  rating: number;
  headline: string;
  story: string;
  displayName: string;
  country: string;
  consentToPublish: boolean;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  hospital: { name: string; city: string } | null;
}

export default function PatientTestimonialsPage() {
  const locale = useLocale();
  const t = useTranslations('patient.testimonials');
  const tErrors = useTranslations('errors');
  const storyId = useId();
  const consentId = useId();

  const [eligibleCases, setEligibleCases] = useState<EligibleCase[]>([]);
  const [testimonials, setTestimonials] = useState<PatientTestimonial[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [caseId, setCaseId] = useState('');
  const [rating, setRating] = useState(5);
  const [headline, setHeadline] = useState('');
  const [story, setStory] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [country, setCountry] = useState('');
  const [consentToPublish, setConsentToPublish] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/patient/testimonials');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(t('loadError'), translateApiError(json, tErrors, t('loadError')));
        return;
      }
      const nextCases: EligibleCase[] = json.data?.eligibleCases ?? [];
      const nextList: PatientTestimonial[] = json.data?.testimonials ?? [];
      setEligibleCases(nextCases);
      setTestimonials(nextList);

      const firstEditable = nextCases.find((c) => c.testimonialStatus !== 'APPROVED') ?? nextCases[0];
      if (firstEditable) {
        setCaseId((prev) => prev || firstEditable.id);
        setDisplayName((prev) => prev || firstEditable.defaultDisplayName);
        setCountry((prev) => prev || firstEditable.nationality);
      }
    } catch {
      toast.error(t('loadError'), t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const editableCases = eligibleCases.filter((c) => c.testimonialStatus !== 'APPROVED');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/patient/testimonials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId,
          rating,
          headline,
          story,
          displayName,
          country,
          locale: locale === 'uz' || locale === 'ru' ? locale : 'en',
          consentToPublish,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(t('submitError'), translateApiError(json, tErrors, t('submitError')));
        return;
      }
      toast.success(t('submitSuccessTitle'), t('submitSuccessBody'));
      setHeadline('');
      setStory('');
      await loadData();
    } catch {
      toast.error(t('submitError'), t('submitError'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      {editableCases.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessageSquareQuote className="w-6 h-6" />}
            title={testimonials.length > 0 ? t('allSubmittedTitle') : t('notEligibleTitle')}
            description={testimonials.length > 0 ? t('allSubmittedDesc') : t('notEligibleDesc')}
          />
        </Card>
      ) : (
        <Card>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Select
                label={t('caseLabel')}
                value={caseId}
                onChange={(val) => setCaseId(val)}
                options={editableCases.map((c) => ({
                  value: c.id,
                  label: `${c.hospitalName || t('careCase')} — ${c.specialisationName || c.status}`,
                }))}
                required
              />

              <div>
                <p className="text-xs font-semibold text-surface-600 mb-1.5">{t('ratingLabel')}</p>
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label={t('ratingLabel')}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={t('starAria', { count: value })}
                      onClick={() => setRating(value)}
                      className={`min-h-[44px] min-w-[44px] rounded-md border flex items-center justify-center transition-colors ${
                        value <= rating
                          ? 'bg-warning-50 border-warning-300 text-warning-700'
                          : 'bg-white border-surface-200 text-surface-400 hover:bg-surface-50'
                      }`}
                    >
                      <Star
                        className={`w-5 h-5 ${value <= rating ? 'fill-warning-500 text-warning-500' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label={t('displayNameLabel')}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('displayNamePlaceholder')}
                required
              />
              <Input
                label={t('countryLabel')}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder={t('countryPlaceholder')}
                required
              />
            </div>

            <Input
              label={t('headlineLabel')}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder={t('headlinePlaceholder')}
              minLength={3}
              maxLength={160}
              required
            />

            <div>
              <label htmlFor={storyId} className="block text-xs font-semibold text-surface-600 mb-1.5">
                {t('storyLabel')}
              </label>
              <textarea
                id={storyId}
                rows={4}
                value={story}
                onChange={(e) => setStory(e.target.value)}
                placeholder={t('storyPlaceholder')}
                minLength={10}
                maxLength={3000}
                required
                className="w-full rounded-md border border-surface-400 bg-white px-3 py-2.5 text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-600"
              />
            </div>

            <label
              htmlFor={consentId}
              className="flex items-start gap-3 p-4 rounded-md bg-surface-50 border border-surface-200 cursor-pointer"
            >
              <input
                id={consentId}
                type="checkbox"
                checked={consentToPublish}
                onChange={(e) => setConsentToPublish(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-xs text-surface-700 leading-relaxed">
                <strong className="text-surface-900 block mb-0.5">{t('consentTitle')}</strong>
                {t('consentDesc')}
              </span>
            </label>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" isLoading={submitting}>
                {t('submitBtn')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {testimonials.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-surface-900">{t('historyTitle')}</h2>
          {testimonials.map((item) => (
            <Card key={item.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-surface-900">{item.headline}</h3>
                  <Badge
                    variant={
                      item.status === 'APPROVED'
                        ? 'success'
                        : item.status === 'REJECTED'
                        ? 'danger'
                        : 'warning'
                    }
                    size="sm"
                    dot
                  >
                    {t(`statuses.${item.status}`)}
                  </Badge>
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-surface-500">
                  {item.consentToPublish ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                      {t('publicStory')}
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-surface-400" aria-hidden="true" />
                      {t('privateFeedback')}
                    </>
                  )}
                </span>
              </div>
              <p className="text-sm text-surface-700 leading-relaxed">{item.story}</p>
              <p className="text-xs text-surface-500 tabular-nums">
                {item.displayName} · {item.country} · {formatLocalizedDate(item.createdAt, locale)}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
