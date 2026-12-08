'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ShieldCheck, Building2, ClipboardCheck } from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import logoImg from '../../../public/assets/logo.png';

export function AuthShell({ children }: { children: React.ReactNode }) {
  const tShell = useTranslations('auth.shell');
  return (
    <div className="min-h-screen flex bg-surface-100 font-sans antialiased">
      {/* Left Column — Authentication Form */}
      <main id="main-content" className="w-full lg:w-[54%] xl:w-[50%] flex flex-col justify-between bg-surface-100 px-4 sm:px-10 py-4 sm:py-6 min-h-screen">
        <div className="my-auto w-full flex justify-center">
          <div className="w-full max-w-[440px] bg-white border border-surface-200 shadow-xs rounded-lg p-5 sm:p-6">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-surface-200">
              <Image
                src={logoImg}
                alt="Afzal Healthcare — MediRoute India"
                className="h-7 w-auto object-contain"
                priority
              />
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-100 text-surface-700 text-xs font-medium border border-surface-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                  {tShell('portalBadge')}
                </span>
                <LanguageSwitcher variant="compact" />
              </div>
            </div>

            {children}
          </div>
        </div>

        <div className="text-xs text-center text-surface-600 mt-6 space-y-1">
          <p>{tShell('copyright')}</p>
          <div className="flex items-center justify-center gap-3">
            <Link href="/terms" className="hover:text-primary-700 transition-colors underline py-2 px-1">
              {tShell('termsLink')}
            </Link>
            <span>•</span>
            <Link href="/privacy" className="hover:text-primary-700 transition-colors underline py-2 px-1">
              {tShell('privacyLink')}
            </Link>
          </div>
        </div>
      </main>

      {/* Right Column — Matte Institutional Clinical Summary */}
      <aside aria-label={tShell('operationsLabel')} className="hidden lg:flex lg:w-[46%] xl:w-[50%] bg-surface-900 border-s border-surface-800 flex-col justify-between p-12 text-white">
        <div className="flex items-center justify-between border-b border-surface-800 pb-6">
          <Image
            src={logoImg}
            alt="Afzal Healthcare — MediRoute India"
            className="h-7 w-auto object-contain brightness-0 invert opacity-95"
            priority
          />
          <span className="text-xs text-surface-300 font-medium">
            {tShell('operationsLabel')}
          </span>
        </div>

        <div className="my-auto max-w-md space-y-6">
          <h2 className="text-2xl xl:text-3xl font-semibold tracking-tight leading-snug text-white">
            {tShell('heroTitle')}
          </h2>
          <p className="text-sm text-surface-200 leading-relaxed">
            {tShell('heroDescription')}
          </p>

          <div className="space-y-4 pt-2 border-t border-surface-800">
            <div className="flex items-start gap-3 pt-2">
              <div className="mt-0.5 flex items-center justify-center w-7 h-7 rounded-md bg-surface-800 border border-surface-700 text-primary-300 shrink-0">
                <Building2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-medium text-white">{tShell('feature1Title')}</h3>
                <p className="text-xs text-surface-300 mt-0.5 leading-relaxed">
                  {tShell('feature1Desc')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex items-center justify-center w-7 h-7 rounded-md bg-surface-800 border border-surface-700 text-primary-300 shrink-0">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-medium text-white">{tShell('feature2Title')}</h3>
                <p className="text-xs text-surface-300 mt-0.5 leading-relaxed">
                  {tShell('feature2Desc')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex items-center justify-center w-7 h-7 rounded-md bg-surface-800 border border-surface-700 text-primary-300 shrink-0">
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-medium text-white">{tShell('feature3Title')}</h3>
                <p className="text-xs text-surface-300 mt-0.5 leading-relaxed">
                  {tShell('feature3Desc')}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-surface-800 pt-5 text-xs text-surface-300">
          <span>{tShell('networkBadge')}</span>
          <span>{tShell('securityBadge')}</span>
        </div>
      </aside>
    </div>
  );
}
