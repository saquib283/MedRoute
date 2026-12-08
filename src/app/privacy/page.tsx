import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import logoImg from '../../../public/assets/logo.png';
import {
  Shield,
  Lock,
  Eye,
  Globe2,
  Database,
  UserCheck,
  Clock,
  Mail,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy Policy — Afzal Healthcare (MediRoute India)',
  description:
    'Privacy policy and electronic protected health information (ePHI) data protection standards for Afzal Healthcare / MediRoute India.',
};

export default async function PrivacyPolicyPage() {
  const t = await getTranslations('auth.legalPages');
  return (
    <div className="min-h-screen bg-surface-100 font-sans text-surface-800">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-surface-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 min-h-[44px]">
            <Image src={logoImg} alt="Afzal Healthcare — MediRoute India" className="h-8 w-auto object-contain" priority />
          </Link>
          <div className="flex items-center gap-3">
            <LanguageSwitcher variant="compact" />
            <Link
              href="/terms"
              className="inline-flex items-center min-h-[44px] px-2 text-xs sm:text-sm font-semibold text-surface-600 hover:text-surface-900"
            >
              {t('termsOfService')}
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-primary-600 hover:bg-primary-700 rounded-lg transition-colors"
            >
              {t('signIn')}
            </Link>
          </div>
        </div>
      </header>

      {/* Document Header */}
      <section className="bg-white border-b border-surface-200 py-10 sm:py-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-50 text-primary-800 text-xs font-semibold border border-primary-200">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              <span>HIPAA &amp; DPDP Act</span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-100 text-surface-700 text-xs font-semibold border border-surface-200">
              {t('effectiveDate')}
            </span>
          </div>
          <h1 className="text-3xl font-bold text-surface-900 tracking-tight">
            {t('privacyTitle')}
          </h1>
          <p className="text-sm sm:text-base text-surface-600 max-w-prose leading-relaxed">
            {t('privacySubtitle')}
          </p>
          <p className="text-xs sm:text-sm text-primary-800 bg-primary-50 border border-primary-200 rounded-lg px-3.5 py-2.5 max-w-prose">
            {t('effectiveNotice')}
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main id="main-content" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        {/* Commitment Highlight */}
        <div className="p-5 bg-primary-50 border border-primary-200 rounded-xl flex items-start gap-3.5">
          <Lock className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 max-w-prose">
            <h2 className="text-sm font-bold text-primary-950">
              Data Protection Commitment
            </h2>
            <p className="text-sm text-primary-900 leading-relaxed">
              Afzal Healthcare (MediRoute India) applies technical and administrative safeguards aligned with the <strong>Health Insurance Portability and Accountability Act (HIPAA)</strong> and India&apos;s <strong>Digital Personal Data Protection Act (DPDP)</strong>.
            </p>
          </div>
        </div>

        {/* Section 1 */}
        <section className="space-y-3 bg-white p-6 sm:p-7 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Database className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">1. Information We Collect</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>To coordinate your medical travel and treatment in India, we collect:</p>
            <ul className="list-disc pl-5 space-y-1.5 text-surface-700">
              <li><strong>Patient Identity &amp; Passport Information:</strong> Full legal name, date of birth, nationality, passport number (encrypted via AES-256), email address, and phone number.</li>
              <li><strong>Electronic Protected Health Information (ePHI — private medical records):</strong> Medical condition details, diagnosis notes, uploaded scans (DICOM/MRI/CT), blood test reports, allergy profiles, previous surgeries, and doctor prescriptions.</li>
              <li><strong>Logistics &amp; Travel Data:</strong> Flight arrival/departure itineraries, accompanying attendant details, medical hotel booking preferences, and airport transfer requirements.</li>
              <li><strong>Billing &amp; Financial Data:</strong> Invoices, payment records, currency preferences, and wire transfer reference numbers.</li>
            </ul>
          </div>
        </section>

        {/* Section 2 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Eye className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">2. How We Use Your Protected Health Information</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>We process your data strictly for authorized healthcare coordination purposes:</p>
            <ul className="list-disc pl-5 space-y-1.5 text-surface-700">
              <li>Sharing diagnostic reports securely with accredited partner hospital medical boards to formulate itemized Treatment Plans and cost estimates.</li>
              <li>Generating official Hospital Visa Invitation Letters (VIL) required for Indian Medical Visas (MED / MED-X).</li>
              <li>Coordinating hospital appointments, doctor consultations, and post-discharge recovery follow-ups.</li>
              <li>Managing medical hotel bookings and specialized wheelchair/ambulance transfers.</li>
            </ul>
          </div>
        </section>

        {/* Section 3 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Globe2 className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">3. Cross-Border Transfers &amp; Third-Party Sharing</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>
              Your medical files are shared exclusively with certified healthcare entities participating directly in your care:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-surface-700">
              <li><strong>JCI &amp; NABH Partner Hospitals:</strong> Accredited clinical and international patient coordinators.</li>
              <li><strong>Treating Physicians &amp; Specialists:</strong> Doctors reviewing your case for clinical feasibility.</li>
              <li><strong>Accommodation &amp; Logistics Partners:</strong> Guest houses and transport coordinators (shared only on a need-to-know basis without disclosing underlying medical diagnoses).</li>
            </ul>
            <p className="pt-1">
              <strong>We never sell, rent, or monetize patient personal or medical information under any circumstances.</strong>
            </p>
          </div>
        </section>

        {/* Section 4 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Shield className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">4. Technical Safeguards &amp; Data Security</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>We enforce strict technical security standards across all layers:</p>
            <ul className="list-disc pl-5 space-y-1.5 text-surface-700">
              <li><strong>Bank-Grade AES-256 Encryption at Rest:</strong> Sensitive identity fields (such as passport records) are encrypted before database storage.</li>
              <li><strong>In-Transit TLS 1.3 Encryption:</strong> All client-server communications use HTTPS/TLS with strict transport security.</li>
              <li><strong>Role-Based Access Control (RBAC):</strong> Strict access controls ensure patients can only access their own documents, and coordinators only access their assigned cases.</li>
              <li><strong>Automated Inactivity Timeout:</strong> Enforces an automatic 15-minute sign-out per security standards (HIPAA § 164.312).</li>
              <li><strong>Access &amp; Download Audit Trail:</strong> Every document view, download, status update, and case transition is immutably logged with Actor ID, timestamp, and IP address.</li>
            </ul>
          </div>
        </section>

        {/* Section 5 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <UserCheck className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">5. Your Privacy Rights</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-3 max-w-prose">
            <p>As a patient, you have the right to:</p>
            <ul className="list-disc pl-5 space-y-1.5 text-surface-700">
              <li><strong>Access &amp; Portability:</strong> View and download your complete medical document vault, treatment plans, and payment records at any time.</li>
              <li><strong>Rectification:</strong> Request corrections to inaccurate personal or emergency contact information.</li>
              <li><strong>Revocation of Consent:</strong> Withdraw your consent for ongoing medical coordination by notifying your assigned Case Coordinator.</li>
              <li><strong>Data Deletion / Erasure:</strong> Request the deletion of your account, subject to mandatory legal and clinical record retention requirements.</li>
            </ul>
          </div>
        </section>

        {/* Section 6 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Clock className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">6. Cookies &amp; Regional Localization</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-2 max-w-prose">
            <p>
              We utilize functional cookies and local storage exclusively to persist your viewing currency preference (e.g. USD, AED, NGN, GBP), country localization, and secure session tokens. We do not use intrusive third-party cross-site tracking cookies.
            </p>
          </div>
        </section>

        {/* Section 7 */}
        <section className="space-y-3 bg-white p-6 sm:p-8 rounded-xl border border-surface-200 shadow-xs">
          <div className="flex items-center gap-2.5 text-primary-700">
            <Mail className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-lg font-bold text-surface-900">7. Data Protection Officer &amp; Privacy Inquiries</h2>
          </div>
          <div className="text-sm text-surface-600 leading-relaxed space-y-2 max-w-prose">
            <p>
              If you have any questions, concerns, or requests regarding this Privacy Policy or your health data security, please contact our Data Protection Officer:
            </p>
            <div className="p-4 bg-surface-50 rounded-xl border border-surface-200 space-y-1 font-medium text-surface-800">
              <p><strong>Data Protection Officer (DPO)</strong></p>
              <p>Afzal Healthcare — MediRoute India</p>
              <p>Plot 42, Sector 18, Noida, Uttar Pradesh 201301, India</p>
              <p>Email: <a href="mailto:privacy@afzalhealthcare.in" className="text-primary-600 underline">privacy@afzalhealthcare.in</a> / <a href="mailto:compliance@afzalhealthcare.in" className="text-primary-600 underline">compliance@afzalhealthcare.in</a></p>
            </div>
          </div>
        </section>

        {/* Footer Navigation */}
        <div className="text-center pt-6 border-t border-surface-200 text-xs text-surface-500 space-y-2">
          <p>© 2026 Afzal Healthcare (MediRoute India). All rights reserved.</p>
          <div className="flex justify-center gap-4 pt-2">
            <Link href="/terms" className="text-primary-600 hover:underline py-2 px-1">
              {t('termsTitle')}
            </Link>
            <span className="py-2">•</span>
            <Link href="/inquiry" className="text-primary-600 hover:underline py-2 px-1">
              {t('inquireTreatment')}
            </Link>
            <span className="py-2">•</span>
            <Link href="/login" className="text-primary-600 hover:underline py-2 px-1">
              {t('portalSignIn')}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
