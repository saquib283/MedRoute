import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { SPECIALTY_SLUGS } from '@/marketing/lib/constants';
import { buildPageMetadata } from '@/marketing/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'specialties');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/treatments',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function TreatmentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'specialties');
  const tHome = getMarketingTranslations(locale, 'home');

  return (
    <section className="bg-paper min-h-[calc(100vh-72px)]">
      <div className="bg-cotton text-ink border-b border-rule">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-3">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
            {t('heading')}
          </h1>
          <p className="text-base text-ink-body leading-relaxed max-w-2xl">
            {t('subheading')}
          </p>
        </div>
      </div>

      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-10 lg:py-14">
        <div className="border-t border-rule">
          {SPECIALTY_SLUGS.map((slug, index) => (
            <Link
              key={slug}
              href={`/treatments/${slug}`}
              className="ledger-row grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 px-3 sm:px-5 py-6 border-b border-rule items-center"
            >
              <span className="ledger-index md:col-span-1 text-xs font-mono font-semibold text-lapis tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2 className="md:col-span-4 text-lg font-semibold">
                {t(`items.${slug}.name`)}
              </h2>
              <p className="md:col-span-5 text-sm text-ink-body leading-relaxed">
                {t(`items.${slug}.summary`)}
              </p>
              <span className="md:col-span-2 inline-flex items-center md:justify-end gap-1.5 text-sm font-semibold text-lapis">
                <span>{tHome('exploreSpecialty')}</span>
                <ArrowRight className="ledger-arrow w-4 h-4 shrink-0" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
