import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { SITE_URL } from '@/marketing/lib/config';
import {
  SPECIALTY_CODE_BY_SLUG,
  SPECIALTY_SLUGS,
  type SpecialtySlug,
} from '@/marketing/lib/constants';
import { buildPageMetadata } from '@/marketing/lib/seo';
import { InquiryForm } from '@/marketing/components/InquiryForm';
import { JsonLd } from '@/marketing/components/JsonLd';

export function generateStaticParams() {
  return SPECIALTY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!(SPECIALTY_SLUGS as readonly string[]).includes(slug)) {
    return {};
  }
  const t = getMarketingTranslations(locale, 'specialties.items');
  const typedSlug = slug as SpecialtySlug;
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: `/treatments/${typedSlug}`,
    title: `${t(`${typedSlug}.name`)} — Afzal Healthcare`,
    description: t(`${typedSlug}.summary`),
  });
}

export default async function SpecialtyDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!(SPECIALTY_SLUGS as readonly string[]).includes(slug)) {
    notFound();
  }
  const typedSlug = slug as SpecialtySlug;
  const t = getMarketingTranslations(locale, 'specialties');
  const specialtyName = t(`items.${typedSlug}.name`);

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Afzal Healthcare',
        item: `${SITE_URL}/public-portal/${locale}`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: t('heading'),
        item: `${SITE_URL}/public-portal/${locale}/treatments`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: specialtyName,
        item: `${SITE_URL}/public-portal/${locale}/treatments/${typedSlug}`,
      },
    ],
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-72px)]">
      <JsonLd data={breadcrumbSchema} />

      <div className="lg:col-span-5 bg-cotton text-ink px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-6 border-b lg:border-b-0 lg:border-e border-rule">
        <Link
          href="/treatments"
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-lapis hover:text-lapis-deep"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t('backToAll')}</span>
        </Link>

        <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1]">
          {specialtyName}
        </h1>
        <p className="text-base text-ink-body leading-relaxed">
          {t(`items.${typedSlug}.summary`)}
        </p>
        <p className="text-sm text-ink-muted leading-relaxed pt-5 border-t border-rule">
          {t(`items.${typedSlug}.detail`)}
        </p>
      </div>

      <div className="lg:col-span-7 bg-paper px-5 sm:px-8 lg:px-14 py-10 lg:py-16">
        <div className="max-w-2xl space-y-5">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            {t('requestTitle', { specialty: specialtyName })}
          </h2>
          <InquiryForm
            mode="full"
            defaultSpecialty={SPECIALTY_CODE_BY_SLUG[typedSlug]}
          />
        </div>
      </div>
    </section>
  );
}
