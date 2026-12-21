'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import logoImg from '../../../public/assets/logo.png';

interface AuthShellProps {
  children: React.ReactNode;
  maxWidth?: 'md' | 'lg';
}

export function AuthShell({ children, maxWidth }: AuthShellProps) {
  const tShell = useTranslations('auth.shell');
  const pathname = usePathname();
  const isWideRoute =
    pathname?.startsWith('/register') || pathname?.startsWith('/inquiry');
  const resolvedMaxWidth = maxWidth ?? (isWideRoute ? 'lg' : 'md');
  const containerMaxWidthClass =
    resolvedMaxWidth === 'lg' ? 'max-w-2xl' : 'max-w-[420px]';

  return (
    <div className="min-h-screen flex flex-col bg-surface-50 font-sans antialiased">
      {/* Minimal top bar — single logo & language selector */}
      <header className="w-full max-w-5xl mx-auto px-5 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-4">
        <Link
          href="/login"
          className="inline-flex items-center min-h-[44px] rounded-md"
          aria-label="Afzal Healthcare"
        >
          <Image
            src={logoImg}
            alt="Afzal Healthcare — MediRoute India"
            className="h-7 w-auto object-contain"
            priority
          />
        </Link>
        <LanguageSwitcher variant="compact" />
      </header>

      {/* Centered single-column authentication sheet */}
      <main
        id="main-content"
        className="flex-1 flex items-center justify-center px-4 sm:px-6 py-4 sm:py-8"
      >
        <div
          className={`w-full ${containerMaxWidthClass} bg-white border border-surface-200 shadow-2xs rounded-lg p-6 sm:p-8`}
        >
          {children}
        </div>
      </main>

      {/* Quiet single-line footer */}
      <footer className="px-4 py-4 text-xs text-surface-500 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
        <span>{tShell('copyright')}</span>
        <span className="hidden sm:inline text-surface-300" aria-hidden="true">
          ·
        </span>
        <div className="inline-flex items-center gap-2">
          <Link
            href="/terms"
            className="inline-flex items-center min-h-[44px] px-1 hover:text-primary-700 transition-colors underline"
          >
            {tShell('termsLink')}
          </Link>
          <span className="text-surface-300" aria-hidden="true">
            ·
          </span>
          <Link
            href="/privacy"
            className="inline-flex items-center min-h-[44px] px-1 hover:text-primary-700 transition-colors underline"
          >
            {tShell('privacyLink')}
          </Link>
        </div>
      </footer>
    </div>
  );
}
