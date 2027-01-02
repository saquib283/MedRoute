import type { Metadata } from 'next';
import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { SPECIALTY_SLUGS } from '@/marketing/lib/constants';
import { buildPageMetadata } from '@/marketing/lib/seo';
import { InquiryForm } from '@/marketing/components/InquiryForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'home');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'home');
  const tSpec = getMarketingTranslations(locale, 'specialties.items');

  const railSteps = [
    { idx: '01', text: t('rail1') },
    { idx: '02', text: t('rail2') },
    { idx: '03', text: t('rail3') },
    { idx: '04', text: t('rail4') },
  ];

  const atriumCallouts = [
    { key: 'network', title: t('trustRow1Title'), desc: t('trustRow1Desc') },
    { key: 'records', title: t('trustRow2Title'), desc: t('trustRow2Desc') },
    { key: 'languages', title: t('trustRow3Title'), desc: t('trustRow3Desc') },
  ];

  const workflowRows = [
    { idx: '01', code: t('step1Code'), title: t('step1Title'), desc: t('step1Desc') },
    { idx: '02', code: t('step2Code'), title: t('step2Title'), desc: t('step2Desc') },
    { idx: '03', code: t('step3Code'), title: t('step3Title'), desc: t('step3Desc') },
    { idx: '04', code: t('step4Code'), title: t('step4Title'), desc: t('step4Desc') },
  ];

  return (
    <div>
      {/* Opening Bright Atlas Band: Cotton-White Drafting Grid Left + Pure White Inquiry Folio Right */}
      <section className="w-full">
        <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] lg:grid-rows-[1fr_auto] lg:min-h-[calc(100vh-154px)]">
          {/* Left Cotton-White Corridor Slab */}
          <div className="order-1 atlas-grid text-ink px-5 sm:px-8 lg:px-14 pt-10 pb-8 lg:py-12 flex flex-col justify-center lg:border-e border-rule">
            <div className="space-y-5">
              {/* Decorative Silk-Route Corridor Arc (Pure Daylight Atlas Signature) */}
              <svg
                className="w-full max-w-[560px] h-14 sm:h-[92px] block"
                viewBox="0 0 600 96"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M24 62 C160 10, 340 10, 556 48"
                  stroke="#1d4f91"
                  strokeWidth="1.5"
                  strokeDasharray="5 5"
                  opacity="0.65"
                />
                <path
                  d="M98 70 C220 26, 380 24, 556 48"
                  stroke="#b87314"
                  strokeWidth="1.5"
                  strokeDasharray="3 5"
                  opacity="0.7"
                />
                <circle cx="24" cy="62" r="4.5" fill="#fafaf7" stroke="#1d4f91" strokeWidth="2" />
                <circle cx="98" cy="70" r="4.5" fill="#fafaf7" stroke="#b87314" strokeWidth="2" />
                <circle cx="556" cy="48" r="6" fill="#1d4f91" />
                <text
                  x="6"
                  y="86"
                  fontSize="12"
                  fill="#526072"
                  fontWeight="500"
                  letterSpacing="0.06em"
                  className="hidden sm:block"
                >
                  TASHKENT
                </text>
                <text
                  x="96"
                  y="92"
                  fontSize="12"
                  fill="#526072"
                  fontWeight="500"
                  letterSpacing="0.06em"
                  className="hidden sm:block"
                >
                  ALMATY · DUBAI
                </text>
                <text
                  x="484"
                  y="78"
                  fontSize="12"
                  fill="#1d4f91"
                  fontWeight="600"
                  letterSpacing="0.06em"
                  className="hidden sm:block"
                >
                  INDIA HUBS
                </text>
              </svg>

              <h1 className="text-[40px] sm:text-[52px] xl:text-[62px] font-semibold tracking-[-0.03em] leading-[1.04] text-ink max-w-[13ch]">
                {t('heroTitle')}
              </h1>
              <p className="text-base sm:text-lg text-ink-body leading-relaxed max-w-[46ch]">
                {t('heroBody')}
              </p>
              <div className="lg:hidden pt-1">
                <a
                  href="#inquiry-section"
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
                >
                  <span>{t('heroPrimaryCta')}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          {/* Left Cotton-White SLA Datum Band (Aligned pixel-for-pixel across seam at lg+) */}
          <div className="order-2 lg:order-3 atlas-grid text-ink px-5 sm:px-8 lg:px-14 pb-10 lg:pb-0 lg:border-e border-rule flex items-stretch">
            <div className="w-full grid grid-cols-3 gap-4 sm:gap-6 border-t border-rule py-6 items-center">
              <div>
                <div className="text-2xl sm:text-[32px] font-semibold text-lapis tabular-nums leading-none">
                  {t('sla1Value')}
                </div>
                <div className="text-[11px] uppercase tracking-[0.06em] text-ink-muted mt-2">
                  {t('sla1Label')}
                </div>
              </div>
              <div>
                <div className="text-2xl sm:text-[32px] font-semibold text-lapis tabular-nums leading-none">
                  {t('sla2Value')}
                </div>
                <div className="text-[11px] uppercase tracking-[0.06em] text-ink-muted mt-2">
                  {t('sla2Label')}
                </div>
              </div>
              <div>
                <div className="text-xl sm:text-[28px] xl:text-[32px] font-semibold text-lapis tabular-nums leading-none">
                  {t('sla3Value')}
                </div>
                <div className="text-[11px] uppercase tracking-[0.06em] text-ink-muted mt-2">
                  {t('sla3Label')}
                </div>
              </div>
            </div>
          </div>

          {/* Right Pure White Live Inquiry Folio Slab */}
          <div
            id="inquiry-section"
            className="order-3 lg:order-2 bg-paper text-ink px-5 sm:px-8 lg:px-14 pt-10 pb-8 lg:py-10 flex flex-col justify-center scroll-mt-24 border-t lg:border-t-0 border-rule"
          >
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-[26px] font-semibold tracking-[-0.02em] text-ink">
                  {t('formSectionTitle')}
                </h2>
                <p className="text-sm text-ink-muted">
                  {t('formSectionSubtitle')}
                </p>
              </div>
              <InquiryForm mode="compact" />
            </div>
          </div>

          {/* Right Pure White Note Band */}
          <div className="order-4 bg-paper text-ink px-5 sm:px-8 lg:px-14 pb-8 lg:pb-0 flex items-stretch">
            <div className="w-full border-t border-rule py-5 lg:py-6 flex items-center">
              <p className="text-xs text-ink-muted leading-relaxed">
                {t('slabNote')}
              </p>
            </div>
          </div>
        </div>

        {/* Pale Sand 4-Step Route Strip */}
        <ol className="bg-sand text-ink grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-y border-rule">
          {railSteps.map((step) => (
            <li
              key={step.idx}
              className="px-5 sm:px-7 py-5 lg:py-6 flex items-center gap-3.5 border-b sm:border-b-0 sm:border-e border-rule last:border-b-0 last:border-e-0"
            >
              <span className="text-xs font-mono font-bold text-ochre-ink tabular-nums shrink-0">
                {step.idx}
              </span>
              <span className="text-sm font-medium text-ink">
                {step.text}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* Daylight Atrium Plate + Capability Ledger */}
      <section className="bg-cotton border-b border-rule">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-16 lg:py-24 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <h2 className="lg:col-span-7 text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1] text-ink">
              {t('atriumHeading')}
            </h2>
            <p className="lg:col-span-5 text-sm sm:text-base text-ink-body leading-relaxed">
              {t('atriumSubheading')}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 border border-rule bg-paper">
            <div className="lg:col-span-7 relative aspect-[16/10] w-full bg-sand overflow-hidden border-b lg:border-b-0 lg:border-e border-rule">
              <Image
                src="/assets/hero-hospital.jpg"
                alt={t('heroImageAlt')}
                fill
                sizes="(max-width: 1024px) 100vw, 58vw"
                className="object-cover"
              />
            </div>

            <ul className="lg:col-span-5 flex flex-col divide-y divide-rule">
              {atriumCallouts.map((item) => (
                <li key={item.key} className="flex-1 p-6 sm:p-8 flex flex-col justify-center gap-2">
                  <span className="w-6 h-0.5 bg-ochre" aria-hidden="true" />
                  <h3 className="text-lg font-semibold text-ink pt-1">
                    {item.title}
                  </h3>
                  <p className="text-sm text-ink-body leading-relaxed">
                    {item.desc}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Full-Width Specialty Atlas Ledger (Pure White → Lapis-Wash Hover) */}
      <section className="bg-paper border-b border-rule">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-16 lg:py-24 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-ink">
                {t('specialtiesHeading')}
              </h2>
              <p className="text-sm sm:text-base text-ink-body">
                {t('specialtiesSubheading')}
              </p>
            </div>
            <Link
              href="/treatments"
              className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-lapis hover:text-lapis-deep underline"
            >
              <span>{t('viewAllTreatments')}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="border-t border-rule">
            {SPECIALTY_SLUGS.map((slug, index) => (
              <Link
                key={slug}
                href={`/treatments/${slug}`}
                className="ledger-row grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 px-3 sm:px-5 py-5 sm:py-6 border-b border-rule items-center"
              >
                <span className="ledger-index md:col-span-1 text-xs font-mono font-semibold text-lapis tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="md:col-span-4 text-lg font-semibold">
                  {tSpec(`${slug}.name`)}
                </span>
                <span className="md:col-span-5 text-sm text-ink-body leading-relaxed">
                  {tSpec(`${slug}.summary`)}
                </span>
                <span className="md:col-span-2 inline-flex items-center md:justify-end gap-1.5 text-sm font-semibold text-lapis">
                  <span>{t('exploreSpecialty')}</span>
                  <ArrowRight className="ledger-arrow w-4 h-4 shrink-0" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Fixed-Column SLA Workflow Rows */}
      <section className="bg-cotton border-b border-rule">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-16 lg:py-24 space-y-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-ink">
                {t('journeyHeading')}
              </h2>
              <p className="text-sm sm:text-base text-ink-body">
                {t('journeySubheading')}
              </p>
            </div>
            <Link
              href="/hospitals"
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-[3px] border border-rule-strong bg-paper hover:bg-sand text-sm font-semibold text-ink transition-colors"
            >
              <span>{t('hospitalsCta')}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          <ol className="border-t border-rule">
            {workflowRows.map((row) => (
              <li
                key={row.idx}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 py-6 border-b border-rule items-baseline"
              >
                <span className="md:col-span-1 text-xs font-mono font-semibold text-ochre-ink tabular-nums">
                  {row.idx}
                </span>
                <span className="md:col-span-2 text-sm font-mono font-semibold text-lapis tabular-nums">
                  {row.code}
                </span>
                <h3 className="md:col-span-4 text-lg font-semibold text-ink">
                  {row.title}
                </h3>
                <p className="md:col-span-5 text-sm text-ink-body leading-relaxed">
                  {row.desc}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Closing Pure Inquiry CTA Band (Lapis Wash — Zero Sign In / Account Links) */}
      <section className="bg-lapis-wash">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-ink">
              {t('closingHeading')}
            </h2>
            <p className="text-sm sm:text-base text-ink-body leading-relaxed max-w-2xl">
              {t('closingBody')}
            </p>
          </div>
          <div className="lg:col-span-5 flex flex-wrap lg:justify-end gap-3">
            <Link
              href="/estimate"
              className="inline-flex items-center justify-center gap-2 min-h-[50px] px-6 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
            >
              <span>{t('closingPrimaryCta')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center justify-center min-h-[50px] px-6 rounded-[3px] border border-lapis-border bg-paper hover:bg-cotton text-lapis text-sm font-semibold transition-colors"
            >
              {t('closingSecondaryCta')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
