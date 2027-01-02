import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { buildPageMetadata } from '@/marketing/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'howItWorks');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/how-it-works',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function HowItWorksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'howItWorks');
  const steps = t.raw('steps') as Array<{ title: string; desc: string }>;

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

      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-12">
        <ol className="border-t border-rule">
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 py-7 border-b border-rule items-baseline"
            >
              <span className="md:col-span-2 text-sm font-mono font-semibold text-ochre-ink tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2 className="md:col-span-4 text-xl font-semibold text-ink">
                {step.title}
              </h2>
              <p className="md:col-span-6 text-sm sm:text-base text-ink-body leading-relaxed">
                {step.desc}
              </p>
            </li>
          ))}
        </ol>

        <div className="bg-lapis-wash border border-lapis-border p-8 sm:p-10 flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-ink">{t('ctaHeading')}</h2>
            <p className="text-sm text-ink-body">{t('ctaBody')}</p>
          </div>
          <Link
            href="/estimate"
            className="inline-flex items-center justify-center gap-2 min-h-[50px] px-6 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
          >
            <span>{t('ctaButton')}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
