import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import {
  ShieldCheck,
  Lock,
  Globe2,
  Eye,
  Database,
  UserCheck,
  Cookie,
  Mail,
  ArrowUpRight,
} from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { LegalTocNav, type LegalTocItem } from '@/components/legal/LegalTocNav';
import { PrintPolicyButton } from '@/components/legal/PrintPolicyButton';
import logoImg from '../../../public/assets/logo.png';

export const metadata: Metadata = {
  title: 'Privacy Policy | Afzal Healthcare (MediRoute India)',
  description:
    'Privacy policy and electronic protected health information (ePHI) data protection standards for Afzal Healthcare (MediRoute India).',
};

export default async function PrivacyPolicyPage() {
  const t = await getTranslations('auth.legalPages');

  const tocItems: LegalTocItem[] = [
    { id: 'information-collected', number: '1', label: t('privacy.toc1') },
    { id: 'how-we-use-data', number: '2', label: t('privacy.toc2') },
    { id: 'cross-border-sharing', number: '3', label: t('privacy.toc3') },
    { id: 'security-safeguards', number: '4', label: t('privacy.toc4') },
    { id: 'privacy-rights', number: '5', label: t('privacy.toc5') },
    { id: 'cookies-localization', number: '6', label: t('privacy.toc6') },
    { id: 'dpo-contact', number: '7', label: t('privacy.toc7') },
  ];

  const collectedRows = t.raw('privacy.sec1Rows') as Array<{ category: string; detail: string }>;
  const coordinationUses = t.raw('privacy.sec2Items') as string[];
  const sharingEntities = t.raw('privacy.sec3Rows') as Array<{ entity: string; scope: string }>;
  const securityControls = t.raw('privacy.sec4Controls') as Array<{ title: string; detail: string }>;
  const patientRights = t.raw('privacy.sec5Rights') as Array<{ title: string; detail: string }>;

  return (
    <div className="min-h-dvh bg-surface-50 font-sans text-surface-800 flex flex-col">
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-surface-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center min-h-11 rounded-md">
            <Image
              src={logoImg}
              alt="Afzal Healthcare (MediRoute India)"
              className="h-7 w-auto object-contain"
              priority
            />
          </Link>

          <nav aria-label={t('primaryNavAria')} className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Link
              href="/terms"
              className="inline-flex items-center min-h-11 px-2.5 text-sm font-medium text-surface-600 hover:text-surface-900 rounded-md transition-colors"
            >
              {t('termsOfService')}
            </Link>
            <LanguageSwitcher variant="compact" />
            <Link
              href="/login"
              className="inline-flex items-center min-h-11 px-4 py-2 text-sm font-semibold text-white bg-primary-600 hover:bg-primary-700 rounded-md transition-colors"
            >
              {t('signIn')}
            </Link>
          </nav>
        </div>
      </header>

      <section className="bg-white border-b border-surface-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-9 sm:py-12 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="space-y-3 max-w-[54ch]">
              <h1 className="text-3xl sm:text-4xl font-semibold text-surface-900 tracking-[-0.02em] leading-[1.15]">
                {t('privacyTitle')}
              </h1>
              <p className="text-base text-surface-600 leading-relaxed">
                {t('privacySubtitle')}
              </p>
            </div>
            <div className="shrink-0 self-start sm:self-end">
              <PrintPolicyButton label={t('printPolicy')} />
            </div>
          </div>

          <div className="pt-6 border-t border-surface-200 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-6 md:gap-8 text-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-primary-700 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1 max-w-[46ch]">
                <p className="font-semibold text-surface-900">{t('careRoleTitle')}</p>
                <p className="text-surface-600 leading-relaxed">{t('effectiveNotice')}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-primary-700 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1 max-w-[46ch]">
                <p className="font-semibold text-surface-900">{t('protectionTitle')}</p>
                <p className="text-surface-600 leading-relaxed">{t('protectionBody')}</p>
              </div>
            </div>

            <div className="md:text-end flex flex-col justify-start gap-1">
              <p className="text-xs font-medium text-surface-500 whitespace-nowrap">
                {t('docDateLabel')}
              </p>
              <p className="text-sm font-medium text-surface-900 tabular-nums whitespace-nowrap">
                {t('effectiveDate').replace(/^[^:]+:\s*/, '')}
              </p>
            </div>
          </div>
        </div>
      </section>

      <main
        id="main-content"
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-6 lg:gap-12"
      >
        <LegalTocNav
          items={tocItems}
          contactEmail="privacy@afzalhealthcare.in"
          contactLabel={t('dpoLabel')}
          onThisPageLabel={t('onThisPage')}
          navAriaLabel={t('policySectionsAria')}
        />

        <article className="bg-white border border-surface-200 rounded-lg px-6 py-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12 shadow-2xs print:border-0 print:shadow-none print:p-0">
          {/* Section 1 */}
          <section id="information-collected" className="scroll-mt-24 pb-10">
            <div className="flex items-center gap-2.5 mb-3">
              <Database className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec1Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-6">
              {t('privacy.sec1Intro')}
            </p>
            <dl className="divide-y divide-surface-200 border-y border-surface-200">
              {collectedRows.map((row) => (
                <div
                  key={row.category}
                  className="py-4 grid grid-cols-1 sm:grid-cols-[190px_minmax(0,1fr)] gap-1.5 sm:gap-6 items-baseline"
                >
                  <dt className="text-sm font-semibold text-surface-900">{row.category}</dt>
                  <dd className="text-sm text-surface-700 leading-relaxed max-w-[54ch]">
                    {row.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Section 2 */}
          <section id="how-we-use-data" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Eye className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec2Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-5">
              {t('privacy.sec2Intro')}
            </p>
            <ul className="space-y-3 max-w-[54ch] text-base text-surface-700 leading-relaxed">
              {coordinationUses.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-primary-600 shrink-0 mt-2.5"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Section 3 */}
          <section id="cross-border-sharing" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Globe2 className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec3Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-6">
              {t('privacy.sec3Intro')}
            </p>
            <dl className="divide-y divide-surface-200 border-y border-surface-200 mb-5">
              {sharingEntities.map((item) => (
                <div
                  key={item.entity}
                  className="py-4 grid grid-cols-1 sm:grid-cols-[220px_minmax(0,1fr)] gap-1.5 sm:gap-6 items-baseline"
                >
                  <dt className="text-sm font-semibold text-surface-900">{item.entity}</dt>
                  <dd className="text-sm text-surface-700 leading-relaxed max-w-[54ch]">
                    {item.scope}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-sm font-semibold text-primary-800 max-w-[54ch] leading-relaxed">
              {t('privacy.neverSell')}
            </p>
          </section>

          {/* Section 4 — flat hairline ledger, no nested bordered box */}
          <section id="security-safeguards" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <ShieldCheck className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec4Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-6">
              {t('privacy.sec4Intro')}
            </p>
            <dl className="divide-y divide-surface-200 border-y border-surface-200">
              {securityControls.map((control) => (
                <div
                  key={control.title}
                  className="py-4 grid grid-cols-1 sm:grid-cols-[230px_minmax(0,1fr)] gap-1.5 sm:gap-6 items-baseline"
                >
                  <dt className="text-sm font-semibold text-surface-900">{control.title}</dt>
                  <dd className="text-sm text-surface-600 leading-relaxed max-w-[54ch]">
                    {control.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Section 5 */}
          <section id="privacy-rights" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <UserCheck className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec5Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-6">
              {t('privacy.sec5Intro')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              {patientRights.map((right) => (
                <div key={right.title} className="space-y-1.5 border-t border-surface-200 pt-4">
                  <h3 className="text-sm font-semibold text-surface-900">{right.title}</h3>
                  <p className="text-sm text-surface-600 leading-relaxed max-w-[44ch]">
                    {right.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 6 */}
          <section id="cookies-localization" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Cookie className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec6Title')}
              </h2>
            </div>
            <p className="text-base text-surface-700 leading-relaxed max-w-[54ch]">
              {t('privacy.sec6Body')}
            </p>
          </section>

          {/* Section 7 */}
          <section id="dpo-contact" className="scroll-mt-24 pt-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Mail className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('privacy.sec7Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-6">
              {t('privacy.sec7Intro')}
            </p>

            <div className="pt-5 border-t border-surface-200 grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-surface-900">{t('privacy.dpoTitle')}</p>
                <p className="text-sm text-surface-700">{t('privacy.company')}</p>
                <p className="text-sm text-surface-600 leading-relaxed tabular-nums">
                  {t('privacy.address')}
                </p>
              </div>

              <div className="space-y-2">
                <a
                  href="mailto:privacy@afzalhealthcare.in"
                  className="flex items-center justify-between gap-2 min-h-11 px-3.5 py-2 bg-surface-50 hover:bg-primary-50 rounded-md text-sm font-medium text-primary-700 hover:text-primary-800 transition-colors"
                >
                  <span className="truncate">privacy@afzalhealthcare.in</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href="mailto:compliance@afzalhealthcare.in"
                  className="flex items-center justify-between gap-2 min-h-11 px-3.5 py-2 bg-surface-50 hover:bg-primary-50 rounded-md text-sm font-medium text-primary-700 hover:text-primary-800 transition-colors"
                >
                  <span className="truncate">compliance@afzalhealthcare.in</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </section>
        </article>
      </main>

      <footer className="no-print border-t border-surface-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-surface-500">
          <p>{t('allRightsReserved')}</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link
              href="/terms"
              className="inline-flex items-center min-h-11 px-1 text-surface-600 hover:text-primary-700 transition-colors"
            >
              {t('termsTitle')}
            </Link>
            <Link
              href="/inquiry"
              className="inline-flex items-center min-h-11 px-1 text-surface-600 hover:text-primary-700 transition-colors"
            >
              {t('inquireTreatment')}
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center min-h-11 px-1 text-surface-600 hover:text-primary-700 transition-colors"
            >
              {t('portalSignIn')}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
