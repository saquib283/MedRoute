import type { Metadata } from 'next';
import { ArrowRight, ExternalLink, MapPin } from 'lucide-react';
import { Link } from '@/marketing/i18n/navigation';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import { fetchPublicCatalog } from '@/marketing/lib/catalog';
import { buildPageMetadata } from '@/marketing/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'hospitals');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/hospitals',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function HospitalsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'hospitals');
  const catalog = await fetchPublicCatalog();

  const hasHospitals = catalog.hospitals.length > 0;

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
          {catalog.connected && hasHospitals && (
            <p className="text-xs font-mono font-semibold text-lapis pt-1">
              {t('liveBadge')}
            </p>
          )}
        </div>
      </div>

      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-14">
        {hasHospitals ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {catalog.hospitals.map((hospital) => (
                <div
                  key={hospital.id}
                  className="bg-paper border border-rule p-6 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-base font-semibold text-ink">
                        {hospital.name}
                      </h2>
                      {hospital.accreditation && (
                        <span className="text-[11px] font-mono font-semibold text-lapis border border-lapis-border bg-lapis-wash px-2 py-0.5 shrink-0">
                          {hospital.accreditation}
                        </span>
                      )}
                    </div>
                    <p className="inline-flex items-center gap-1.5 text-sm text-ink-body">
                      <MapPin className="w-4 h-4 text-ochre-ink shrink-0" aria-hidden="true" />
                      <span>{hospital.city}</span>
                    </p>
                    {hospital.departments.length > 0 && (
                      <ul className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-ink-muted leading-relaxed">
                        {hospital.departments.slice(0, 6).map((dept, i, arr) => (
                          <li key={dept}>
                            {dept}
                            {i < arr.length - 1 ? ',' : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {hospital.websiteUrl && /^https?:\/\//i.test(hospital.websiteUrl) && (
                    <a
                      href={hospital.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-lapis hover:text-lapis-deep underline"
                    >
                      <span>{t('viewWebsite')}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              ))}
            </div>

            {catalog.doctors.length > 0 && (
              <div className="space-y-6">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
                  {t('doctorsHeading')}
                </h2>
                <div className="border-t border-rule">
                  {catalog.doctors.slice(0, 12).map((doctor) => (
                    <div
                      key={doctor.id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 py-4 border-b border-rule items-baseline"
                    >
                      <h3 className="md:col-span-3 text-base font-semibold text-ink">
                        {doctor.fullName}
                      </h3>
                      <p className="md:col-span-3 text-sm font-medium text-lapis">
                        {doctor.specialisationName}
                      </p>
                      <p className="md:col-span-4 text-sm text-ink-body">
                        {doctor.hospitalName} · {doctor.hospitalCity}
                      </p>
                      <p className="md:col-span-2 text-xs text-ink-muted md:text-end">
                        {doctor.languages.length > 0 ? doctor.languages.join(', ') : '—'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="bg-cotton border border-rule p-8 sm:p-10 space-y-4 max-w-2xl">
            <h2 className="text-2xl font-semibold text-ink">
              {t('emptyTitle')}
            </h2>
            <p className="text-sm sm:text-base text-ink-body leading-relaxed">
              {t('emptyBody')}
            </p>
            <div className="pt-2">
              <Link
                href="/estimate"
                className="inline-flex items-center justify-center gap-2 min-h-[50px] px-6 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-sm font-semibold transition-colors"
              >
                <span>{t('emptyCta')}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
