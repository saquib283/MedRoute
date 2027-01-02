import type { Metadata } from 'next';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { buildPageMetadata } from '@/marketing/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'legal');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/privacy',
    title: t('privacyMetaTitle'),
    description: t('privacyMetaDesc'),
  });
}

export default async function PrivacyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'legal');
  const points = t.raw('privacyPoints') as string[];

  return (
    <article className="bg-paper min-h-[calc(100vh-72px)]">
      <div className="bg-cotton text-ink border-b border-rule">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 lg:py-14">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
            {t('privacyTitle')}
          </h1>
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 space-y-6">
        <p className="text-base text-ink leading-relaxed">{t('privacyIntro')}</p>
        <ol className="divide-y divide-rule border-y border-rule text-sm sm:text-base text-ink-body leading-relaxed">
          {points.map((line, i) => (
            <li key={line} className="py-4 grid grid-cols-12 gap-4 items-baseline">
              <span className="col-span-2 sm:col-span-1 text-xs font-mono font-semibold text-ochre-ink tabular-nums">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="col-span-10 sm:col-span-11">{line}</span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-ink-muted">{t('deskLegalNote')}</p>
      </div>
    </article>
  );
}
