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
    resolvedMaxWidth === 'lg' ? 'max-w-2xl' : 'max-w-[440px]';

  return (
    <div className="relative min-h-screen flex flex-col bg-surface-50 font-sans antialiased overflow-x-clip">
      {/* Subtle world-corridor & medical linework backdrop */}
      <div
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        {/* Soft corner ambient washes matching institutional teal */}
        <div
          className="absolute -top-32 -start-24 w-[34rem] h-[34rem] rounded-full opacity-45"
          style={{
            background:
              'radial-gradient(circle, rgba(20, 108, 98, 0.14) 0%, rgba(217, 242, 238, 0.18) 42%, transparent 72%)',
          }}
        />
        <div
          className="absolute -bottom-36 -end-24 w-[38rem] h-[38rem] rounded-full opacity-45"
          style={{
            background:
              'radial-gradient(circle, rgba(31, 138, 126, 0.12) 0%, rgba(203, 213, 225, 0.18) 45%, transparent 74%)',
          }}
        />

        {/* World globe, route arcs, medical lattice & ECG horizon */}
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="auth-dot-grid"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1.1" fill="var(--color-surface-400)" fillOpacity="0.28" />
            </pattern>
            <radialGradient id="auth-grid-mask-grad" cx="50%" cy="48%" r="58%">
              <stop offset="0%" stopColor="white" stopOpacity="0.18" />
              <stop offset="68%" stopColor="white" stopOpacity="0.85" />
              <stop offset="100%" stopColor="white" stopOpacity="0.35" />
            </radialGradient>
            <mask id="auth-grid-mask">
              <rect width="1440" height="900" fill="url(#auth-grid-mask-grad)" />
            </mask>
            <linearGradient id="auth-ecg-grad" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="var(--color-primary-600)" stopOpacity="0" />
              <stop offset="18%" stopColor="var(--color-primary-600)" stopOpacity="0.28" />
              <stop offset="38%" stopColor="var(--color-primary-500)" stopOpacity="0.14" />
              <stop offset="62%" stopColor="var(--color-primary-500)" stopOpacity="0.14" />
              <stop offset="82%" stopColor="var(--color-primary-600)" stopOpacity="0.3" />
              <stop offset="100%" stopColor="var(--color-primary-600)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="auth-arc-grad" x1="120" y1="260" x2="1220" y2="410" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="var(--color-primary-600)" stopOpacity="0.32" />
              <stop offset="50%" stopColor="var(--color-primary-400)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--color-primary-600)" stopOpacity="0.36" />
            </linearGradient>
          </defs>

          {/* Architectural dot grid softened behind the center form */}
          <rect width="1440" height="900" fill="url(#auth-dot-grid)" mask="url(#auth-grid-mask)" />

          {/* Left: Orthographic world globe wireframe */}
          <g transform="translate(215 470)">
            <circle r="292" stroke="var(--color-primary-600)" strokeOpacity="0.1" strokeWidth="1" strokeDasharray="4 8" />
            <circle r="258" fill="#ffffff" fillOpacity="0.28" stroke="var(--color-primary-600)" strokeOpacity="0.2" strokeWidth="1.25" />
            {/* Latitude parallels */}
            <ellipse rx="258" ry="62" stroke="var(--color-surface-500)" strokeOpacity="0.18" strokeWidth="1" />
            <ellipse cy="-92" rx="240" ry="48" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <ellipse cy="92" rx="240" ry="48" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <ellipse cy="-174" rx="190" ry="32" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            <ellipse cy="174" rx="190" ry="32" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            {/* Longitude meridians */}
            <line x1="0" y1="-258" x2="0" y2="258" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <ellipse rx="96" ry="258" stroke="var(--color-surface-500)" strokeOpacity="0.17" strokeWidth="1" />
            <ellipse rx="184" ry="258" stroke="var(--color-surface-500)" strokeOpacity="0.15" strokeWidth="1" />
            {/* Subtle dotted continental silhouette hint inside globe */}
            <g fill="var(--color-primary-600)" fillOpacity="0.2">
              <circle cx="-118" cy="-120" r="3" />
              <circle cx="-96" cy="-128" r="2.5" />
              <circle cx="-78" cy="-112" r="2.5" />
              <circle cx="-62" cy="-96" r="3" />
              <circle cx="-86" cy="-90" r="2.5" />
              <circle cx="-106" cy="-84" r="2" />
              <circle cx="-40" cy="-76" r="2.5" />
              <circle cx="-16" cy="-82" r="3" />
              <circle cx="14" cy="-92" r="2.5" />
              <circle cx="42" cy="-86" r="3" />
              <circle cx="68" cy="-74" r="2.5" />
              <circle cx="96" cy="-64" r="2.5" />
              <circle cx="118" cy="-48" r="3" />
              <circle cx="84" cy="-42" r="2.5" />
              <circle cx="52" cy="-34" r="3" />
              <circle cx="24" cy="-24" r="2.5" />
              <circle cx="-4" cy="-32" r="2" />
              <circle cx="-36" cy="-28" r="2.5" />
              <circle cx="-68" cy="-38" r="2.5" />
              <circle cx="-98" cy="-24" r="2.5" />
              <circle cx="-126" cy="-14" r="2" />
              <circle cx="-84" cy="14" r="3" />
              <circle cx="-54" cy="24" r="2.5" />
              <circle cx="-26" cy="40" r="2.5" />
              <circle cx="-46" cy="70" r="2.5" />
              <circle cx="-30" cy="102" r="2" />
              <circle cx="62" cy="-4" r="3" />
              <circle cx="88" cy="16" r="2.5" />
              <circle cx="108" cy="36" r="2.5" />
              <circle cx="136" cy="18" r="2" />
              <circle cx="72" cy="52" r="2.5" />
              <circle cx="116" cy="96" r="2" />
              <circle cx="142" cy="112" r="2.5" />
            </g>
            {/* Origin corridor pins on the globe */}
            <g>
              <circle cx="12" cy="-92" r="10" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1" />
              <circle cx="12" cy="-92" r="3.5" fill="var(--color-primary-600)" fillOpacity="0.45" />
              <circle cx="-36" cy="-28" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.26" strokeWidth="1" />
              <circle cx="-36" cy="-28" r="3" fill="var(--color-primary-500)" fillOpacity="0.42" />
              <circle cx="-46" cy="70" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.24" strokeWidth="1" />
              <circle cx="-46" cy="70" r="3" fill="var(--color-primary-500)" fillOpacity="0.38" />
            </g>
          </g>

          {/* Cross-border medical care flight arcs connecting left globe to right care hub */}
          <g stroke="url(#auth-arc-grad)" strokeWidth="1.25" strokeDasharray="5 7">
            <path d="M227 378 C 470 140, 930 140, 1210 385" />
            <path d="M179 442 C 460 220, 920 210, 1210 385" />
            <path d="M169 540 C 480 680, 940 650, 1210 385" />
          </g>

          {/* Subtle airplane-less route mid-markers */}
          <g fill="var(--color-primary-600)" fillOpacity="0.22">
            <circle cx="485" cy="222" r="2.5" />
            <circle cx="965" cy="218" r="2.5" />
            <circle cx="478" cy="602" r="2.5" />
            <circle cx="980" cy="570" r="2.5" />
          </g>

          {/* Right: Concentric medical compass & clinical cross emblem */}
          <g transform="translate(1210 385)">
            <circle r="244" stroke="var(--color-primary-600)" strokeOpacity="0.11" strokeWidth="1" strokeDasharray="3 9" />
            <circle r="196" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            <circle r="142" fill="#ffffff" fillOpacity="0.28" stroke="var(--color-primary-600)" strokeOpacity="0.19" strokeWidth="1.25" />
            <circle r="86" stroke="var(--color-primary-500)" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="6 6" />
            {/* Crosshair axes */}
            <line x1="-220" y1="0" x2="220" y2="0" stroke="var(--color-surface-400)" strokeOpacity="0.14" strokeWidth="1" />
            <line x1="0" y1="-220" x2="0" y2="220" stroke="var(--color-surface-400)" strokeOpacity="0.14" strokeWidth="1" />
            {/* Central clinical care cross */}
            <rect x="-11" y="-34" width="22" height="68" rx="4" fill="var(--color-primary-600)" fillOpacity="0.12" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1.2" />
            <rect x="-34" y="-11" width="68" height="22" rx="4" fill="var(--color-primary-600)" fillOpacity="0.12" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1.2" />
            <rect x="-11" y="-11" width="22" height="22" fill="var(--color-primary-50)" fillOpacity="0.8" />
            {/* Cardinal hub dots */}
            <circle cx="0" cy="-142" r="4" fill="var(--color-primary-600)" fillOpacity="0.32" />
            <circle cx="142" cy="0" r="3.5" fill="var(--color-primary-500)" fillOpacity="0.26" />
            <circle cx="0" cy="142" r="3.5" fill="var(--color-primary-500)" fillOpacity="0.26" />
            <circle cx="-142" cy="0" r="4" fill="var(--color-primary-600)" fillOpacity="0.32" />
          </g>

          {/* Subtle molecular / care-network hexagon cluster (top-right) */}
          <g transform="translate(1070 112)" stroke="var(--color-primary-600)" strokeOpacity="0.15" strokeWidth="1">
            <polygon points="0,-24 21,-12 21,12 0,24 -21,12 -21,-12" />
            <polygon points="42,-12 63,-24 84,-12 84,12 63,24 42,12" />
            <polygon points="21,24 42,36 42,60 21,72 0,60 0,36" />
            <circle cx="0" cy="-24" r="2.5" fill="var(--color-primary-600)" fillOpacity="0.25" stroke="none" />
            <circle cx="63" cy="24" r="2.5" fill="var(--color-primary-600)" fillOpacity="0.25" stroke="none" />
            <circle cx="21" cy="72" r="2.5" fill="var(--color-primary-600)" fillOpacity="0.25" stroke="none" />
          </g>

          {/* Scattered hairline medical plus marks */}
          <g stroke="var(--color-primary-600)" strokeOpacity="0.24" strokeWidth="1.5" strokeLinecap="round">
            <path d="M116 146 v14 M109 153 h14" />
            <path d="M402 126 v12 M396 132 h12" />
            <path d="M986 672 v14 M979 679 h14" />
            <path d="M1324 628 v12 M1318 634 h12" />
            <path d="M352 722 v10 M347 727 h10" />
            <path d="M1044 268 v10 M1039 273 h10" />
          </g>

          {/* Lower horizon ECG heartbeat waveform */}
          <path
            d="M0 760 H188 L206 760 L218 738 L234 794 L252 698 L268 784 L280 760 H350
               H520
               H930
               H1096 L1112 760 L1124 740 L1140 792 L1158 702 L1174 780 L1186 760 H1440"
            stroke="url(#auth-ecg-grad)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Minimal top bar — single logo & language selector */}
      <header className="relative z-30 w-full max-w-5xl mx-auto px-5 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-4">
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
        className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-4 sm:py-8"
      >
        <div
          className={`relative w-full ${containerMaxWidthClass} bg-white border border-surface-200 shadow-xs rounded-lg p-7 sm:p-9`}
        >
          {children}
        </div>
      </main>

      {/* Quiet single-line footer */}
      <footer className="relative z-10 px-4 py-4 text-xs text-surface-500 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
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
