import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import logoImg from '../../../public/assets/logo.png';
import {
  Shield,
  FileText,
  AlertTriangle,
  CreditCard,
  Plane,
  Building2,
  Lock,
  HelpCircle,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Terms & Conditions | Afzal Healthcare (MediRoute India)',
  description:
    'Terms of service and patient coordination agreement for Afzal Healthcare (MediRoute India) medical travel services.',
};

export default async function TermsPage() {
  const t = await getTranslations('auth.legalPages');
  return (
    <div className="min-h-screen bg-surface-50 font-sans text-surface-800">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-surface-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-h-11">
            <Image src={logoImg} alt="Afzal Healthcare (MediRoute India)" className="h-8 w-auto object-contain" priority />
          </Link>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <LanguageSwitcher variant="compact" />
            <Link
              href="/inquiry"
              className="inline-flex items-center min-h-11 px-2 text-xs sm:text-sm font-semibold text-primary-700 hover:text-primary-800"
            >
              {t('requestEstimate')}
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center min-h-11 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-primary-600 hover:bg-primary-700 rounded-md transition-colors"
            >
              {t('signIn')}
            </Link>
          </div>
        </div>
      </header>

      {/* Document Header */}
      <section className="bg-white border-b border-surface-200 py-10 sm:py-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <h1 className="text-3xl font-semibold text-surface-900 tracking-tight">
            {t('termsTitle')}
          </h1>
          <p className="text-sm sm:text-base text-surface-600 max-w-prose leading-relaxed">
            {t('termsSubtitle')}
          </p>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500">
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('effectiveDate')}</span>
          </p>
          <p className="text-xs sm:text-sm text-primary-800 bg-primary-50 border border-primary-200 rounded-md px-3.5 py-2.5 max-w-prose">
            {t('effectiveNotice')}
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main id="main-content" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        {/* Medical Coordination Disclaimer */}
        <div className="p-5 bg-warning-50 border border-warning-300 rounded-lg flex items-start gap-3.5">
          <AlertTriangle className="w-5 h-5 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1.5 max-w-prose">
            <h2 className="text-sm font-semibold text-warning-900">
              Medical Disclaimer &amp; Nature of Services
            </h2>
            <p className="text-sm text-warning-800 leading-relaxed">
              <strong>Afzal Healthcare (MediRoute India) is a medical travel and hospital coordination platform.</strong> We are <strong>not</strong> a hospital, clinic, or medical practitioner and do not provide medical advice, diagnosis, or treatment. All clinical evaluations, procedures, and medical care are provided solely by independent licensed partner hospitals and physicians in India.
            </p>
          </div>
        </div>

        {/* Section 1 */}
        <section className="space-y-3 bg-white p-6 sm:p-7 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Building2 className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">1. Scope of Medical Coordination Services</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>
              Afzal Healthcare (MediRoute India) connects international and domestic patients with accredited Indian healthcare institutions (JCI &amp; NABH accredited), specialist physicians, and clinical travel support services. Our services cover:
            </p>
            <ul className="list-disc ps-5 space-y-1.5 text-surface-700">
              <li>Coordinating specialist clinical reviews and pre-travel treatment cost estimates with partner hospitals.</li>
              <li>Preparing hospital requests for official Visa Invitation Letters (VIL) required for Indian Medical Visas (MED &amp; MED-X).</li>
              <li>Airport transfers, local transport bookings, and partner medical hotel accommodations.</li>
              <li>Appointment scheduling, language interpreter support, and post-discharge follow-up coordination.</li>
            </ul>
          </div>
        </section>

        {/* Section 2 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <CreditCard className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">2. Financial Terms, Cost Estimates &amp; Currency Conversion</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>
              <strong>Cost Estimates vs. Final Hospital Invoices:</strong> All pre-travel treatment plan quotes and estimates provided via the platform are based on initial remote evaluation of uploaded medical reports. The final bill is determined by the treating hospital after comprehensive in-person diagnostics, pre-op examinations, and clinical needs.
            </p>
            <p>
              <strong>Currency Conversions:</strong> Non-INR amounts displayed across our portals (USD, AED, SAR, NGN, GBP, EUR, etc.) are converted using real-time or cached foreign exchange rates. Official legal invoicing and hospital settlements are calculated in base Indian Rupees (INR) or agreed contractual currencies.
            </p>
            <p>
              <strong>Hospital &amp; Partner Agreements:</strong> Under our commercial contracts, Afzal Healthcare may receive administrative service fees or hospital coordination commissions from partner hospitals, hotels, and logistics vendors. These arrangements do not alter or increase the hospital&apos;s standard package costs for international patients.
            </p>
          </div>
        </section>

        {/* Section 3 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Plane className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">3. Travel, Medical Visas &amp; FRRO Compliance</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>
              <strong>Visa Approval:</strong> We assist with official hospital invitation letters; however, the granting of Medical Visas remains at the sole discretion of Indian Embassies, Consulates, and the Ministry of External Affairs.
            </p>
            <p>
              <strong>FRRO Registration (India Stay Registration):</strong> Foreign patients whose stay exceeds 180 days or whose visa mandates registration must register with the Foreigners Regional Registration Office (FRRO) within 14 days of arrival. Our coordinators assist with documentation and filing guidance.
            </p>
          </div>
        </section>

        {/* Section 4 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Shield className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">4. Patient Responsibilities &amp; Medical Records</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>Patients and authorized caregivers agree to:</p>
            <ul className="list-disc ps-5 space-y-1.5 text-surface-700">
              <li>Provide accurate, genuine, and complete medical histories, previous surgeries, and medication records.</li>
              <li>Maintain valid passports with at least 6 months validity from the date of intended departure.</li>
              <li>Abide by all hospital admission rules, doctor advisories, and post-operative recovery schedules.</li>
              <li>Notify coordinators promptly of any changes in travel dates, cancellations, or medical complications.</li>
            </ul>
          </div>
        </section>

        {/* Section 5 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Lock className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">5. Limitation of Liability &amp; Medical Malpractice</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>
              To the maximum extent permitted by law, Afzal Healthcare (MediRoute India), its directors, officers, and employees shall not be liable for any medical negligence, malpractice, surgical complications, adverse drug reactions, hospital delays, or post-treatment outcomes resulting from services rendered by third-party partner hospitals and doctors.
            </p>
            <p>
              All claims relating to medical treatment or professional negligence must be addressed directly to the respective healthcare facility or physician providing care.
            </p>
          </div>
        </section>

        {/* Section 6 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-lg border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <HelpCircle className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-surface-900">6. Governing Law &amp; Dispute Resolution</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-2 max-w-prose">
            <p>
              These Terms shall be governed by and construed in accordance with the laws of the Republic of India. Any disputes arising out of or in connection with these Terms shall be subject to the exclusive jurisdiction of the courts located in New Delhi / Uttar Pradesh, India.
            </p>
          </div>
        </section>

        {/* Contact Info Footer */}
        <div className="text-center pt-6 border-t border-surface-200 text-xs text-surface-500 space-y-2">
          <p>
            For legal inquiries regarding these Terms, contact our Compliance Department at{' '}
            <a href="mailto:legal@afzalhealthcare.in" className="text-primary-600 font-semibold underline">
              legal@afzalhealthcare.in
            </a>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <Link href="/privacy" className="inline-flex items-center min-h-11 text-primary-600 hover:underline px-1">
              {t('privacyTitle')}
            </Link>
            <span aria-hidden="true">•</span>
            <Link href="/inquiry" className="inline-flex items-center min-h-11 text-primary-600 hover:underline px-1">
              {t('inquireTreatment')}
            </Link>
            <span aria-hidden="true">•</span>
            <Link href="/login" className="inline-flex items-center min-h-11 text-primary-600 hover:underline px-1">
              {t('portalSignIn')}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
