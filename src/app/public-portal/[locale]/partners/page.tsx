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
  const t = getMarketingTranslations(locale, 'partners');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/partners',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function PartnersPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'partners');

  const points = [
    { key: 'attribution', title: t('point1Title'), desc: t('point1Desc') },
    { key: 'desk', title: t('point2Title'), desc: t('point2Desc') },
    { key: 'languages', title: t('point3Title'), desc: t('point3Desc') },
  ];

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-72px)]">
      <div className="lg:col-span-5 bg-cotton text-ink px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-8 border-b lg:border-b-0 lg:border-e border-rule">
        <div className="space-y-3">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1]">
            {t('heading')}
          </h1>
          <p className="text-base text-ink-body leading-relaxed">
            {t('subheading')}
          </p>
        </div>

        <ul className="divide-y divide-rule border-t border-rule">
          {points.map((pt) => (
            <li key={pt.key} className="py-5 space-y-1.5">
              <span className="block w-6 h-0.5 bg-ochre" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink pt-1">
                {pt.title}
              </h2>
              <p className="text-sm text-ink-body leading-relaxed">
                {pt.desc}
              </p>
            </li>
          ))}
        </ul>
      </div>

      <div className="lg:col-span-7 bg-paper px-5 sm:px-8 lg:px-14 py-10 lg:py-16">
        <div className="max-w-2xl space-y-5">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              {t('formTitle')}
            </h2>
            <p className="text-sm text-ink-body">{t('formSubtitle')}</p>
          </div>
          <InquiryForm
            mode="compact"
            variant="partner"
            contextPrefix="B2B_PARTNER_INQUIRY"
          />
        </div>
      </div>
    </section>
  );
}
