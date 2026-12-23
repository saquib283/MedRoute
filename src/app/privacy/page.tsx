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

const TOC_ITEMS: LegalTocItem[] = [
  { id: 'information-collected', number: '1', label: 'Information we collect' },
  { id: 'how-we-use-data', number: '2', label: 'How we use your records' },
  { id: 'cross-border-sharing', number: '3', label: 'Transfers & sharing' },
  { id: 'security-safeguards', number: '4', label: 'Security safeguards' },
  { id: 'privacy-rights', number: '5', label: 'Your privacy rights' },
  { id: 'cookies-localization', number: '6', label: 'Cookies & preferences' },
  { id: 'dpo-contact', number: '7', label: 'Data Protection Officer' },
];

const COLLECTED_DATA_ROWS = [
  {
    category: 'Identity & passport',
    detail:
      'Full legal name, date of birth, nationality, passport number (encrypted with AES-256-GCM), email address, and phone number.',
  },
  {
    category: 'Health records (ePHI)',
    detail:
      'Medical condition details, diagnosis notes, uploaded scans (DICOM, MRI, CT), blood test reports, allergy profiles, previous surgeries, and doctor prescriptions.',
  },
  {
    category: 'Logistics & travel',
    detail:
      'Flight arrival and departure itineraries, accompanying attendant details, medical hotel booking preferences, and airport transfer requirements.',
  },
  {
    category: 'Billing & payments',
    detail:
      'Invoices, payment records, currency preferences, and wire transfer reference numbers.',
  },
];

const COORDINATION_USES = [
  'Sharing diagnostic reports securely with accredited partner hospital medical boards to prepare itemized treatment plans and cost estimates.',
  'Generating official Hospital Visa Invitation Letters (VIL) required for Indian Medical Visas (MED / MED-X).',
  'Coordinating hospital appointments, doctor consultations, and post-discharge recovery follow-ups.',
  'Managing medical hotel bookings and specialized wheelchair or ambulance transfers.',
];

const SHARING_ENTITIES = [
  {
    entity: 'JCI & NABH Partner Hospitals',
    scope: 'Accredited clinical teams and international patient coordinators directly managing your treatment.',
  },
  {
    entity: 'Treating Physicians & Specialists',
    scope: 'Doctors reviewing your case and diagnostic scans for clinical feasibility.',
  },
  {
    entity: 'Accommodation & Logistics Partners',
    scope: 'Guest houses and transport coordinators — shared strictly on a need-to-know basis without disclosing underlying medical diagnoses.',
  },
];

const SECURITY_CONTROLS = [
  {
    title: 'AES-256-GCM encryption at rest',
    detail:
      'Sensitive identity fields (such as passport records) are encrypted before database storage.',
  },
  {
    title: 'In-transit TLS 1.3 encryption',
    detail:
      'All client-server communications use HTTPS/TLS with strict transport security.',
  },
  {
    title: 'Role-based access control (RBAC)',
    detail:
      'Patients can only access their own documents, and coordinators only access their assigned cases.',
  },
  {
    title: '15-minute inactivity sign-out',
    detail:
      'Sessions automatically end after 15 minutes of inactivity per HIPAA § 164.312 standards.',
  },
  {
    title: 'Immutable access & download audit trail',
    detail:
      'Every document view, download, status update, and case transition is logged with actor ID, timestamp, and IP address.',
    fullWidth: true,
  },
];

const PATIENT_RIGHTS = [
  {
    title: 'Access & portability',
    detail:
      'View and download your complete medical document vault, treatment plans, and payment records at any time.',
  },
  {
    title: 'Rectification',
    detail:
      'Request corrections to inaccurate personal or emergency contact information.',
  },
  {
    title: 'Revocation of consent',
    detail:
      'Withdraw your consent for ongoing medical coordination by notifying your assigned Case Coordinator.',
  },
  {
    title: 'Data deletion / erasure',
    detail:
      'Request deletion of your account, subject to mandatory legal and clinical record retention requirements.',
  },
];

export default async function PrivacyPolicyPage() {
  const t = await getTranslations('auth.legalPages');

  return (
    <div className="min-h-dvh bg-surface-50 font-sans text-surface-800 flex flex-col">
      {/* Top Header aligned to the same max-w-6xl reading grid */}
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

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-2 sm:gap-3">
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

      {/* Authoritative Editorial Masthead */}
      <section className="bg-white border-b border-surface-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-9 sm:py-12 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="space-y-3 max-w-[66ch]">
              <h1 className="text-3xl sm:text-4xl font-semibold text-surface-900 tracking-[-0.02em] leading-[1.15]">
                {t('privacyTitle')}
              </h1>
              <p className="text-base text-surface-600 leading-relaxed">
                {t('privacySubtitle')}
              </p>
            </div>
            <div className="shrink-0 self-start sm:self-end">
              <PrintPolicyButton />
            </div>
          </div>

          {/* Single hairline scope & regulatory commitment strip (replaces stacked duplicate boxes) */}
          <div className="pt-6 border-t border-surface-200 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-6 md:gap-8 text-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-primary-700 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-surface-900">Care coordination role</p>
                <p className="text-surface-600 leading-relaxed">
                  {t('effectiveNotice')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-primary-700 shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-surface-900">Data protection commitment</p>
                <p className="text-surface-600 leading-relaxed">
                  Technical and administrative safeguards aligned with the{' '}
                  <strong className="font-semibold text-surface-800">
                    Health Insurance Portability and Accountability Act (HIPAA)
                  </strong>{' '}
                  and India&apos;s{' '}
                  <strong className="font-semibold text-surface-800">
                    Digital Personal Data Protection Act (DPDP)
                  </strong>
                  .
                </p>
              </div>
            </div>

            <div className="md:text-end flex flex-col justify-start gap-1">
              <p className="text-xs font-medium text-surface-500 whitespace-nowrap">Document date</p>
              <p className="text-sm font-medium text-surface-900 tabular-nums whitespace-nowrap">
                {t('effectiveDate').replace(/^[^:]+:\s*/, '')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Two-column Read layout: sticky index + single authoritative policy sheet */}
      <main
        id="main-content"
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-6 lg:gap-12"
      >
        <LegalTocNav
          items={TOC_ITEMS}
          contactEmail="privacy@afzalhealthcare.in"
          contactLabel="Data Protection Officer"
        />

        <article className="bg-white border border-surface-200 rounded-lg px-6 py-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12 shadow-2xs print:border-0 print:shadow-none print:p-0">
          {/* Section 1 */}
          <section id="information-collected" className="scroll-mt-24 pb-10">
            <div className="flex items-center gap-2.5 mb-3">
              <Database className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                1. Information We Collect
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-6">
              To coordinate your medical travel and treatment in India, we collect the following categories of information:
            </p>
            <dl className="divide-y divide-surface-200 border-y border-surface-200">
              {COLLECTED_DATA_ROWS.map((row) => (
                <div
                  key={row.category}
                  className="py-4 grid grid-cols-1 sm:grid-cols-[190px_minmax(0,1fr)] gap-1.5 sm:gap-6 items-baseline"
                >
                  <dt className="text-sm font-semibold text-surface-900">{row.category}</dt>
                  <dd className="text-sm text-surface-700 leading-relaxed max-w-[62ch]">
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
                2. How We Use Your Protected Health Information
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-5">
              We process your data strictly for authorized healthcare coordination purposes:
            </p>
            <ul className="space-y-3 max-w-[66ch] text-base text-surface-700 leading-relaxed">
              {COORDINATION_USES.map((item) => (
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
                3. Cross-Border Transfers &amp; Third-Party Sharing
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-6">
              Your medical files are shared exclusively with certified healthcare entities participating directly in your care:
            </p>
            <dl className="divide-y divide-surface-200 border-y border-surface-200 mb-6">
              {SHARING_ENTITIES.map((item) => (
                <div
                  key={item.entity}
                  className="py-4 grid grid-cols-1 sm:grid-cols-[220px_minmax(0,1fr)] gap-1.5 sm:gap-6 items-baseline"
                >
                  <dt className="text-sm font-semibold text-surface-900">{item.entity}</dt>
                  <dd className="text-sm text-surface-700 leading-relaxed max-w-[60ch]">
                    {item.scope}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="rounded-md bg-primary-50/70 border border-primary-200 px-4 py-3 text-sm font-semibold text-primary-950">
              We never sell, rent, or monetize patient personal or medical information under any circumstances.
            </p>
          </section>

          {/* Section 4 */}
          <section id="security-safeguards" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <ShieldCheck className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                4. Technical Safeguards &amp; Data Security
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-6">
              We enforce technical security standards across storage, transport, access, and audit logging:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-surface-200 border border-surface-200 rounded-md overflow-hidden">
              {SECURITY_CONTROLS.map((control) => (
                <div
                  key={control.title}
                  className={`bg-surface-50/60 p-5 space-y-1.5 ${
                    control.fullWidth ? 'sm:col-span-2' : ''
                  }`}
                >
                  <h3 className="text-sm font-semibold text-surface-900">{control.title}</h3>
                  <p className="text-sm text-surface-600 leading-relaxed">{control.detail}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 5 */}
          <section id="privacy-rights" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <UserCheck className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                5. Your Privacy Rights
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-6">
              As a patient using Afzal Healthcare, you have the following rights over your personal and medical data:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              {PATIENT_RIGHTS.map((right) => (
                <div key={right.title} className="space-y-1.5 border-t border-surface-200 pt-4">
                  <h3 className="text-sm font-semibold text-surface-900">{right.title}</h3>
                  <p className="text-sm text-surface-600 leading-relaxed">{right.detail}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 6 */}
          <section id="cookies-localization" className="scroll-mt-24 py-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Cookie className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                6. Cookies &amp; Regional Localization
              </h2>
            </div>
            <p className="text-base text-surface-700 leading-relaxed max-w-[66ch]">
              We use functional cookies and local storage only to save your viewing currency preference (such as USD, AED, NGN, or GBP), country localization, and secure session tokens. We do not use third-party cross-site tracking cookies.
            </p>
          </section>

          {/* Section 7 */}
          <section id="dpo-contact" className="scroll-mt-24 pt-10 border-t border-surface-200">
            <div className="flex items-center gap-2.5 mb-3">
              <Mail className="w-[18px] h-[18px] text-primary-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-surface-900 tracking-[-0.015em]">
                7. Data Protection Officer &amp; Privacy Inquiries
              </h2>
            </div>
            <p className="text-base text-surface-600 leading-relaxed max-w-[66ch] mb-6">
              If you have any questions, concerns, or requests regarding this Privacy Policy or your health data security, contact our Data Protection Officer:
            </p>

            <div className="bg-surface-50 border border-surface-200 rounded-md p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-surface-900">
                  Data Protection Officer (DPO)
                </p>
                <p className="text-sm text-surface-700">Afzal Healthcare (MediRoute India)</p>
                <p className="text-sm text-surface-600 leading-relaxed tabular-nums">
                  Plot 42, Sector 18, Noida, Uttar Pradesh 201301, India
                </p>
              </div>

              <div className="space-y-2">
                <a
                  href="mailto:privacy@afzalhealthcare.in"
                  className="flex items-center justify-between gap-2 min-h-11 px-3.5 py-2 bg-white border border-surface-200 hover:border-primary-300 rounded-md text-sm font-medium text-primary-700 hover:text-primary-800 transition-colors"
                >
                  <span className="truncate">privacy@afzalhealthcare.in</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href="mailto:compliance@afzalhealthcare.in"
                  className="flex items-center justify-between gap-2 min-h-11 px-3.5 py-2 bg-white border border-surface-200 hover:border-primary-300 rounded-md text-sm font-medium text-primary-700 hover:text-primary-800 transition-colors"
                >
                  <span className="truncate">compliance@afzalhealthcare.in</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </section>
        </article>
      </main>

      {/* Quiet Footer aligned to max-w-6xl */}
      <footer className="no-print border-t border-surface-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-surface-500">
          <p>© 2026 Afzal Healthcare (MediRoute India). All rights reserved.</p>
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
