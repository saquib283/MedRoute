import type { Metadata } from 'next';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { buildPageMetadata } from '@/marketing/lib/seo';
import { InquiryForm } from '@/marketing/components/InquiryForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'estimate');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/estimate',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function EstimatePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'estimate');

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-72px)]">
      <div className="lg:col-span-5 bg-cotton text-ink px-5 sm:px-8 lg:px-14 py-12 lg:py-16 flex flex-col justify-between gap-8 border-b lg:border-b-0 lg:border-e border-rule">
        <div className="space-y-4">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1] text-ink">
            {t('heading')}
          </h1>
          <p className="text-base text-ink-body leading-relaxed max-w-md">
            {t('subheading')}
          </p>
        </div>
        <p className="text-xs font-mono text-ink-muted border-t border-rule pt-4 tabular-nums">
          LD-YYYY-XXXXXX · EN / UZ / RU
        </p>
      </div>
      <div className="lg:col-span-7 bg-paper px-5 sm:px-8 lg:px-14 py-10 lg:py-16 flex items-start">
        <div className="w-full max-w-2xl">
          <InquiryForm mode="full" />
        </div>
      </div>
    </section>
  );
}
