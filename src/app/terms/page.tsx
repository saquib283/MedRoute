import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import {
  Shield,
  AlertTriangle,
  CreditCard,
  Plane,
  Building2,
  Lock,
  HelpCircle,
  ArrowUpRight,
} from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { LegalTocNav, type LegalTocItem } from '@/components/legal/LegalTocNav';
import { PrintPolicyButton } from '@/components/legal/PrintPolicyButton';
import logoImg from '../../../public/assets/logo.png';

export const metadata: Metadata = {
  title: 'Terms & Conditions | Afzal Healthcare (MediRoute India)',
  description:
    'Terms of service and patient coordination agreement for Afzal Healthcare (MediRoute India) medical travel services.',
};

export default async function TermsPage() {
  const t = await getTranslations('auth.legalPages');

  const tocItems: LegalTocItem[] = [
    { id: 'scope-of-services', number: '1', label: t('terms.toc1') },
    { id: 'financial-terms', number: '2', label: t('terms.toc2') },
    { id: 'visas-frro', number: '3', label: t('terms.toc3') },
    { id: 'patient-responsibilities', number: '4', label: t('terms.toc4') },
    { id: 'limitation-of-liability', number: '5', label: t('terms.toc5') },
    { id: 'governing-law', number: '6', label: t('terms.toc6') },
  ];

  const scopeItems = t.raw('terms.sec1Items') as string[];
  const responsibilityItems = t.raw('terms.sec4Items') as string[];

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
              href="/inquiry"
              className="inline-flex items-center min-h-11 px-2.5 text-sm font-medium text-surface-600 hover:text-surface-900 rounded-md transition-colors"
            >
              {t('requestEstimate')}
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
                {t('termsTitle')}
              </h1>
              <p className="text-base text-surface-600 leading-relaxed">
                {t('termsSubtitle')}
              </p>
            </div>
            <div className="shrink-0 self-start sm:self-end">
              <PrintPolicyButton label={t('printPolicy')} />
            </div>
          </div>

          <div className="pt-6 border-t border-surface-200 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-6 md:gap-8 text-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1 max-w-[56ch]">
                <p className="font-semibold text-surface-900">{t('terms.disclaimerTitle')}</p>
                <p className="text-surface-600 leading-relaxed">{t('terms.disclaimerBody')}</p>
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
          contactEmail="legal@afzalhealthcare.in"
          contactLabel={t('legalContactLabel')}
          onThisPageLabel={t('onThisPage')}
          navAriaLabel={t('policySectionsAria')}
        />

        <article className="bg-white border border-surface-200 rounded-lg px-6 py-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12 shadow-2xs print:border-0 print:shadow-none print:p-0">
          <section id="scope-of-services" className="scroll-mt-24 pb-10">
            <div className="flex items-center gap-2.5 mb-3">
              <Building2 className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec1Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-5">
              {t('terms.sec1Intro')}
            </p>
            <ul className="space-y-3 max-w-[54ch] text-base text-surface-700 leading-relaxed">
              {scopeItems.map((item) => (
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

          <section id="financial-terms" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <CreditCard className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec2Title')}
              </h2>
            </div>
            <div className="space-y-4 text-base text-surface-700 leading-relaxed max-w-[54ch]">
              <p>{t('terms.sec2P1')}</p>
              <p>{t('terms.sec2P2')}</p>
              <p>{t('terms.sec2P3')}</p>
            </div>
          </section>

          <section id="visas-frro" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Plane className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec3Title')}
              </h2>
            </div>
            <div className="space-y-4 text-base text-surface-700 leading-relaxed max-w-[48ch]">
              <p>{t('terms.sec3P1')}</p>
              <p>{t('terms.sec3P2')}</p>
            </div>
          </section>

          <section id="patient-responsibilities" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Shield className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec4Title')}
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[54ch] mb-5">
              {t('terms.sec4Intro')}
            </p>
            <ul className="space-y-3 max-w-[54ch] text-base text-surface-700 leading-relaxed">
              {responsibilityItems.map((item) => (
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

          <section id="limitation-of-liability" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Lock className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec5Title')}
              </h2>
            </div>
            <div className="space-y-4 text-base text-surface-700 leading-relaxed max-w-[54ch]">
              <p>{t('terms.sec5P1')}</p>
              <p>{t('terms.sec5P2')}</p>
            </div>
          </section>

          <section id="governing-law" className="scroll-mt-24 pt-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <HelpCircle className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                {t('terms.sec6Title')}
              </h2>
            </div>
            <p className="text-base text-surface-700 leading-relaxed max-w-[54ch] mb-6">
              {t('terms.sec6Body')}
            </p>
            <div className="pt-5 border-t border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-surface-600 max-w-[44ch]">{t('legalInquiriesIntro')}</p>
              <a
                href="mailto:legal@afzalhealthcare.in"
                className="inline-flex items-center justify-between gap-2 min-h-11 px-3.5 py-2 bg-surface-50 hover:bg-primary-50 rounded-md text-sm font-medium text-primary-700 hover:text-primary-800 transition-colors shrink-0"
              >
                <span>legal@afzalhealthcare.in</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
          </section>
        </article>
      </main>

      <footer className="no-print border-t border-surface-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-surface-500">
          <p>{t('allRightsReserved')}</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link
              href="/privacy"
              className="inline-flex items-center min-h-11 px-1 text-surface-600 hover:text-primary-700 transition-colors"
            >
              {t('privacyTitle')}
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
