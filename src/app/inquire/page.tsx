'use client';

import { useState, useEffect, useId } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import logoImg from '../../../public/assets/logo.png';
import {
  Shield,
  Globe,
  Phone,
  Mail,
  User,
  MapPin,
  Stethoscope,
  Send,
  CheckCircle,
  Clock,
  ArrowRight,
  ChevronDown,
  Building2,
  IndianRupee,
  MessageSquare,
} from 'lucide-react';
import { CurrencySelector } from '@/components/ui/CurrencySelector';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { getCountryForNationality } from '@/lib/currency/currencies';

const INDIAN_CITIES = [
  'New Delhi',
  'Mumbai',
  'Chennai',
  'Bengaluru',
  'Hyderabad',
  'Kolkata',
  'Pune',
  'Gurugram',
  'Ahmedabad',
  'Jaipur',
];

const SOURCE_OPTIONS = [
  { value: 'google_ads', label: 'Google Search' },
  { value: 'facebook', label: 'Social Media (Facebook/Instagram)' },
  { value: 'referral', label: 'Friend or Family Referral' },
  { value: 'hospital_referral', label: 'Hospital / Doctor Referral' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'news', label: 'News / Article' },
  { value: 'other', label: 'Other' },
];

const COORDINATION_PILLARS = [
  { icon: Building2, value: 'JCI & NABH', label: 'Accredited Partner Hospitals' },
  { icon: Clock, value: '15 mins – 4 hrs', label: 'Coordinator Response Target' },
  { icon: Shield, value: 'HIPAA & DPDP', label: 'Encrypted Record Handling' },
  { icon: Globe, value: 'Multi-Currency', label: 'Itemized Treatment Estimates' },
];

const FEATURES = [
  {
    icon: Shield,
    title: 'Accredited Partner Hospitals',
    desc: 'Referrals are routed only to participating JCI and NABH accredited Indian healthcare facilities.',
  },
  {
    icon: Clock,
    title: 'Rapid Triage Review (15 mins – 4 hrs)',
    desc: 'Urgent medical inquiries are triaged within 15–60 minutes, and standard inquiries within 4 hours.',
  },
  {
    icon: Building2,
    title: 'Visa & Logistics Support',
    desc: 'Assistance with Hospital Visa Invitation Letters, airport transfers, and medical stays.',
  },
  {
    icon: IndianRupee,
    title: 'Transparent Estimates',
    desc: 'Receive itemized pre-travel treatment estimates viewed in your local currency.',
  },
];

export default function InquirePage() {
  const { format, currentCurrency, setCountry } = useCurrency();
  const conditionId = useId();
  const messageId = useId();
  const [suggestedCountry, setSuggestedCountry] = useState<{ code: string; name: string; currency: string } | null>(null);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    nationality: '',
    city: '',
    medicalCondition: '',
    preferredHospitalCity: '',
    estimatedBudget: '',
    source: '',
    message: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [referenceId, setReferenceId] = useState('');
  const [error, setError] = useState('');

  // Read UTM source from URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get('source') || params.get('utm_source');
    if (utmSource) {
      queueMicrotask(() => {
        setFormData((prev) => ({ ...prev, source: utmSource }));
      });
    }
  }, []);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setError('');

    if (name === 'nationality') {
      const matched = value.trim().length >= 3 ? getCountryForNationality(value) : null;
      if (matched && matched.defaultCurrency !== currentCurrency) {
        setSuggestedCountry({ code: matched.code, name: matched.name, currency: matched.defaultCurrency });
      } else {
        setSuggestedCountry(null);
      }
    }
  };

  // Dynamic budget ranges in active currency
  const dynamicBudgetRanges = [
    `Under ${format(200000)}`,
    `${format(200000)} – ${format(500000)}`,
    `${format(500000)} – ${format(1000000)}`,
    `${format(1000000)} – ${format(2500000)}`,
    `${format(2500000)}+`,
    'Need cost estimate',
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/v1/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await res.json();

      if (!data.success) {
        setError(data.error?.message || 'Something went wrong. Please try again.');
        return;
      }

      setReferenceId(data.data.referenceId);
      setSubmitted(true);
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-100 font-sans antialiased">
      {/* ── Sticky Navigation Bar ─────────────────────────────────────── */}
      <nav className="sticky top-0 z-50 bg-white border-b border-surface-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 min-h-11">
            <Image src={logoImg} alt="Afzal Healthcare — MediRoute India" className="h-8 w-auto object-contain" priority />
          </Link>
          <div className="flex items-center gap-3">
            <CurrencySelector variant="header" />
            <a
              href="tel:+911140501122"
              className="hidden sm:flex items-center gap-1.5 min-h-11 px-2 text-sm font-semibold text-surface-700 hover:text-primary-700 transition-colors"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
              <span className="tabular-nums">+91 11 4050 1122</span>
            </a>
            <Link
              href="/login"
              className="min-h-11 inline-flex items-center px-4 py-2 text-sm font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 rounded-lg border border-primary-200 transition-colors"
            >
              Sign In
            </Link>
          </div>
        </div>
      </nav>

      <main id="main-content">
      {/* ── Hero Section ──────────────────────────────────────────────── */}
      <section className="bg-primary-950 text-white border-b border-primary-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white/10 border border-white/15 text-xs font-semibold text-primary-100 mb-5">
              <Shield className="w-3.5 h-3.5 text-primary-300" aria-hidden="true" />
              International Patient Facilitation Desk
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-tight">
              Medical Treatment Coordination in India
            </h1>

            <p className="mt-4 text-base sm:text-lg text-primary-100/90 max-w-2xl leading-relaxed">
              Request a clinical review and itemized treatment estimate from participating JCI and NABH accredited Indian hospitals.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#inquiry-form"
                className="inline-flex items-center gap-2 min-h-12 px-5 py-3 bg-white text-primary-950 font-semibold rounded-lg hover:bg-primary-50 transition-colors text-sm sm:text-base"
              >
                Request Treatment Estimate
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
              <a
                href="tel:+911140501122"
                className="inline-flex items-center gap-2 min-h-12 px-5 py-3 bg-primary-900 border border-white/20 text-white font-semibold rounded-lg hover:bg-primary-800 transition-colors text-sm sm:text-base"
              >
                <Phone className="w-4 h-4" aria-hidden="true" />
                Call Coordination Desk
              </a>
            </div>
          </div>
        </div>

        {/* Coordination Summary Bar */}
        <div className="border-t border-white/15 bg-primary-900/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
              {COORDINATION_PILLARS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-primary-200" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white tabular-nums">{item.value}</div>
                      <div className="text-xs text-primary-100/85">{item.label}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── Care Process Highlights ───────────────────────────────────── */}
      <section className="py-14 bg-white border-b border-surface-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-10">
            <h2 className="text-2xl font-bold text-surface-900 tracking-tight">
              What Afzal Healthcare Coordinates
            </h2>
            <p className="mt-1.5 text-sm text-surface-600 max-w-xl">
              Structured support from remote medical evaluation through hospital discharge and follow-up.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="bg-surface-50 border border-surface-200 rounded-xl p-5"
                >
                  <div className="w-10 h-10 rounded-lg bg-primary-50 border border-primary-100 flex items-center justify-center mb-3.5">
                    <Icon className="w-5 h-5 text-primary-700" aria-hidden="true" />
                  </div>
                  <h3 className="font-semibold text-surface-900 text-sm">{feat.title}</h3>
                  <p className="mt-1.5 text-xs text-surface-600 leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Inquiry Form Section ──────────────────────────────────────── */}
      <section id="inquiry-form" className="py-14 sm:py-16 bg-surface-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-5 gap-10 lg:gap-12">
            {/* Left column — summary */}
            <div className="lg:col-span-2 space-y-6">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-50 text-primary-700 text-xs font-semibold border border-primary-200 mb-3">
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  Initial Inquiry
                </span>
                <h2 className="text-2xl font-bold text-surface-900 tracking-tight">
                  Share Your Treatment Requirements
                </h2>
                <p className="mt-2.5 text-sm text-surface-600 leading-relaxed">
                  Complete this form and an assigned medical coordinator will respond within 15 minutes to 4 hours with hospital options, clinical review steps, and an itemized cost estimate.
                </p>
              </div>

              {/* Process steps */}
              <div className="space-y-4">
                {[
                  { step: 1, title: 'Submit Your Inquiry', desc: 'Share your clinical needs and preferred destination.' },
                  { step: 2, title: 'Hospital Review', desc: 'Partner specialists review your uploaded reports.' },
                  { step: 3, title: 'Treatment Estimate', desc: 'Receive a structured care plan and fee breakdown.' },
                  { step: 4, title: 'Travel Coordination', desc: 'Visa letter, stay arrangements, and hospital scheduling.' },
                ].map((item) => (
                  <div key={item.step} className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      {item.step}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-surface-900">{item.title}</h3>
                      <p className="text-xs text-surface-600 mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Contact card */}
              <div className="bg-white border border-surface-200 rounded-2xl p-5 space-y-3 mt-6">
                <h4 className="text-xs font-bold uppercase tracking-wider text-surface-500">
                  Prefer to talk directly?
                </h4>
                <a
                  href="tel:+911140501122"
                  className="flex items-center gap-2.5 min-h-11 text-sm font-semibold text-surface-800 hover:text-primary-700 transition-colors"
                >
                  <Phone className="w-4 h-4 text-primary-600" aria-hidden="true" />
                  <span className="tabular-nums">+91 11 4050 1122</span>
                </a>
                <a
                  href="mailto:care@afzalhealthcare.in"
                  className="flex items-center gap-2.5 min-h-11 text-sm font-semibold text-surface-800 hover:text-primary-700 transition-colors"
                >
                  <Mail className="w-4 h-4 text-primary-600" aria-hidden="true" />
                  care@afzalhealthcare.in
                </a>
              </div>
            </div>

            {/* Right column — form */}
            <div className="lg:col-span-3">
              {submitted ? (
                /* ── Success State ──────────────────────────────────────── */
                <div className="bg-white border border-surface-200 rounded-2xl p-8 sm:p-10 text-center space-y-5 animate-fade-in shadow-sm">
                  <div className="w-16 h-16 bg-success-50 border border-success-100 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle className="w-8 h-8 text-success-600" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-surface-900">
                      Inquiry Submitted Successfully!
                    </h3>
                    <p className="mt-2 text-sm text-surface-600 leading-relaxed max-w-md mx-auto">
                      Thank you for reaching out. Our medical coordinator will review your case
                      and contact you within <strong>15 minutes to 4 hours</strong>.
                    </p>
                  </div>
                  <div className="bg-surface-50 border border-surface-200 rounded-xl p-4 inline-block">
                    <span className="text-xs font-semibold text-surface-500 block">Reference ID</span>
                    <span className="text-sm font-mono font-bold text-surface-900 mt-0.5 block tabular-nums select-all">
                      {referenceId}
                    </span>
                  </div>
                  <p className="text-xs text-surface-500">
                    Save this reference ID for future correspondence.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <Link
                      href={`/register?ref=${encodeURIComponent(referenceId)}&name=${encodeURIComponent(formData.fullName.trim())}&email=${encodeURIComponent(formData.email.trim())}`}
                      className="inline-flex items-center gap-2 min-h-11 px-5 py-2.5 bg-primary-600 text-white font-semibold rounded-xl hover:bg-primary-700 transition-colors text-sm"
                    >
                      Create Patient Portal Account
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                    <Link
                      href="/"
                      className="inline-flex items-center gap-2 min-h-11 px-5 py-2.5 bg-white border border-surface-400 text-surface-800 font-semibold rounded-xl hover:bg-surface-50 transition-colors text-sm"
                    >
                      Return to Home
                    </Link>
                  </div>
                </div>
              ) : (
                /* ── Inquiry Form ──────────────────────────────────────── */
                <form
                  onSubmit={handleSubmit}
                  className="bg-white border border-surface-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm"
                >
                  <div className="flex items-center gap-2 pb-3 border-b border-surface-200">
                    <Stethoscope className="w-5 h-5 text-primary-600" />
                    <h3 className="text-lg font-extrabold text-surface-900">
                      Medical Inquiry Form
                    </h3>
                  </div>

                  {error && (
                    <div className="bg-danger-50 border border-danger-200 text-danger-700 p-3 rounded-xl text-xs font-medium animate-slide-down">
                      {error}
                    </div>
                  )}

                  {/* Personal Details */}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <FormField
                      label="Full Name"
                      name="fullName"
                      value={formData.fullName}
                      onChange={handleChange}
                      placeholder="Your full name"
                      icon={<User className="w-4 h-4" />}
                      required
                    />
                    <FormField
                      label="Email Address"
                      name="email"
                      type="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder="you@example.com"
                      icon={<Mail className="w-4 h-4" />}
                      required
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <FormField
                      label="Phone Number"
                      name="phone"
                      type="tel"
                      value={formData.phone}
                      onChange={handleChange}
                      placeholder="+1 234 567 8900"
                      icon={<Phone className="w-4 h-4" />}
                      required
                    />
                    <FormField
                      label="Nationality"
                      name="nationality"
                      value={formData.nationality}
                      onChange={handleChange}
                      placeholder="e.g., United States"
                      icon={<Globe className="w-4 h-4" />}
                      required
                    />
                  </div>

                  {suggestedCountry && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-info-50 border border-info-200 text-xs text-info-900">
                      <span>
                        Detected region: <strong>{suggestedCountry.name}</strong> ({suggestedCountry.currency})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCountry(suggestedCountry.code);
                          setSuggestedCountry(null);
                        }}
                        className="font-semibold text-primary-700 hover:text-primary-800 underline min-h-9 px-2"
                      >
                        Display estimates in {suggestedCountry.currency}
                      </button>
                    </div>
                  )}

                  {/* Medical Details */}
                  <div>
                    <label htmlFor={conditionId} className="block text-xs font-semibold text-surface-700 mb-1.5">
                      Medical Condition / Treatment Sought <span className="text-danger-500">*</span>
                    </label>
                    <div className="relative">
                      <Stethoscope className="absolute left-3 top-3 w-4 h-4 text-surface-500 pointer-events-none" aria-hidden="true" />
                      <textarea
                        id={conditionId}
                        name="medicalCondition"
                        value={formData.medicalCondition}
                        onChange={handleChange}
                        required
                        rows={3}
                        placeholder="Describe your condition, diagnosis, or the treatment you're seeking..."
                        className="w-full pl-10 pr-4 py-2.5 bg-surface-50 border border-surface-400 rounded-xl text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:bg-white transition-all resize-none"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <FormSelect
                      label="Preferred City in India"
                      name="preferredHospitalCity"
                      value={formData.preferredHospitalCity}
                      onChange={handleChange}
                      icon={<MapPin className="w-4 h-4" />}
                      options={INDIAN_CITIES.map((c) => ({ value: c, label: c }))}
                      placeholder="Any accredited city"
                    />
                    <FormSelect
                      label="Estimated Budget (Optional)"
                      name="estimatedBudget"
                      value={formData.estimatedBudget}
                      onChange={handleChange}
                      icon={<IndianRupee className="w-4 h-4" />}
                      options={dynamicBudgetRanges.map((b) => ({ value: b, label: b }))}
                      placeholder={`Prefer not to say / need estimate (${currentCurrency})`}
                    />
                  </div>

                  <FormSelect
                    label="How did you hear about us? (Optional)"
                    name="source"
                    value={formData.source}
                    onChange={handleChange}
                    icon={<Globe className="w-4 h-4" />}
                    options={SOURCE_OPTIONS}
                    placeholder="Optional"
                  />

                  {/* Additional message */}
                  <div>
                    <label htmlFor={messageId} className="block text-xs font-semibold text-surface-700 mb-1.5">
                      Additional Message <span className="text-surface-500">(optional)</span>
                    </label>
                    <textarea
                      id={messageId}
                      name="message"
                      value={formData.message}
                      onChange={handleChange}
                      rows={2}
                      placeholder="Any additional details, questions, or preferred dates..."
                      className="w-full px-4 py-2.5 bg-surface-50 border border-surface-400 rounded-lg text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:bg-white transition-colors resize-none"
                    />
                  </div>

                  {/* Submit */}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-12 flex items-center justify-center gap-2 px-6 py-3 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold rounded-lg transition-colors text-sm shadow-xs"
                  >
                    {submitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" aria-hidden="true" />
                        Submit Medical Inquiry
                      </>
                    )}
                  </button>

                  <p className="text-xs text-surface-500 text-center leading-relaxed">
                    By submitting this form, you agree to our{' '}
                    <Link href="/terms" className="text-primary-700 font-semibold underline hover:text-primary-800">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link href="/privacy" className="text-primary-700 font-semibold underline hover:text-primary-800">
                      Privacy Policy
                    </Link>
                    . Your medical data is protected with clinical-grade encryption and used strictly to coordinate hospital care.
                  </p>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
      </main>

      {/* ── Footer ────────────────────────────────────────────────────── */}
      <footer className="bg-surface-900 text-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Image src={logoImg} alt="Afzal Healthcare" className="h-6 w-auto object-contain brightness-0 invert" />
              <span className="text-xs text-surface-300">
                © 2026 Afzal Healthcare (MediRoute India). All rights reserved.
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs text-surface-300">
              <Link href="/terms" className="min-h-11 inline-flex items-center hover:text-white transition-colors underline">
                Terms of Service
              </Link>
              <span aria-hidden="true">•</span>
              <Link href="/privacy" className="min-h-11 inline-flex items-center hover:text-white transition-colors underline">
                Privacy Policy
              </Link>
              <span aria-hidden="true">•</span>
              <span>JCI Accredited Networks</span>
              <span aria-hidden="true">•</span>
              <span>HIPAA Compliant</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ── Reusable Form Components ─────────────────────────────────────── */

function FormField({
  label,
  name,
  type = 'text',
  value,
  onChange,
  placeholder,
  icon,
  required,
}: {
  label: string;
  name: string;
  type?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder: string;
  icon?: React.ReactNode;
  required?: boolean;
}) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className="block text-xs font-semibold text-surface-700 mb-1.5">
        {label} {required && <span className="text-danger-500">*</span>}
      </label>
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true">
            {icon}
          </span>
        )}
        <input
          id={inputId}
          type={type}
          name={name}
          value={value}
          onChange={onChange}
          required={required}
          placeholder={placeholder}
          className={`w-full min-h-11 ${icon ? 'pl-10' : 'pl-4'} pr-4 py-2.5 bg-surface-50 border border-surface-400 rounded-lg text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:bg-white transition-colors`}
        />
      </div>
    </div>
  );
}

function FormSelect({
  label,
  name,
  value,
  onChange,
  icon,
  options,
  placeholder,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  icon?: React.ReactNode;
  options: { value: string; label: string }[];
  placeholder: string;
}) {
  const selectId = useId();
  return (
    <div>
      <label htmlFor={selectId} className="block text-xs font-semibold text-surface-700 mb-1.5">
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true">
            {icon}
          </span>
        )}
        <select
          id={selectId}
          name={name}
          value={value}
          onChange={onChange}
          className={`w-full min-h-11 ${icon ? 'pl-10' : 'pl-4'} pr-10 py-2.5 bg-surface-50 border border-surface-400 rounded-lg text-sm text-surface-900 focus:outline-none focus:border-primary-600 focus:bg-white transition-colors appearance-none`}
        >
          <option value="">{placeholder}</option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500 pointer-events-none" aria-hidden="true" />
      </div>
    </div>
  );
}
