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

const GLOBE_CONTINENT_DOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-118, -120, 3], [-96, -128, 2.5], [-78, -112, 2.5], [-62, -96, 3], [-86, -90, 2.5],
  [-106, -84, 2], [-40, -76, 2.5], [-16, -82, 3], [14, -92, 2.5], [42, -86, 3],
  [68, -74, 2.5], [96, -64, 2.5], [118, -48, 3], [84, -42, 2.5], [52, -34, 3],
  [24, -24, 2.5], [-4, -32, 2], [-36, -28, 2.5], [-68, -38, 2.5], [-98, -24, 2.5],
  [-126, -14, 2], [-84, 14, 3], [-54, 24, 2.5], [-26, 40, 2.5], [-46, 70, 2.5],
  [-30, 102, 2], [62, -4, 3], [88, 16, 2.5], [108, 36, 2.5], [136, 18, 2],
  [72, 52, 2.5], [116, 96, 2], [142, 112, 2.5],
];

type CorridorNodeVariant = 'dot' | 'ring' | 'pulse';

const CORRIDOR_NODES: ReadonlyArray<readonly [number, number, number, CorridorNodeVariant]> = [
  // Left-upper gap (between globe and card)
  [368, 168, 2.5, 'ring'],
  [428, 128, 2, 'pulse'],
  [466, 184, 3, 'dot'],
  [478, 266, 2.5, 'pulse'],
  [416, 272, 2, 'dot'],
  // Left-lower gap
  [468, 344, 2.5, 'dot'],
  [456, 456, 2.5, 'pulse'],
  [430, 540, 3, 'ring'],
  [476, 614, 2, 'dot'],
  [412, 668, 2.5, 'pulse'],
  // Upper bridge (above card)
  [566, 142, 2.5, 'dot'],
  [664, 124, 2, 'pulse'],
  [768, 144, 3, 'ring'],
  [882, 128, 2, 'dot'],
  // Lower bridge (below card, above ECG)
  [548, 694, 2.5, 'pulse'],
  [662, 668, 2, 'dot'],
  [788, 706, 2.5, 'ring'],
  [898, 672, 2, 'pulse'],
  // Right-upper gap (between card and compass hub)
  [962, 194, 3, 'ring'],
  [1024, 166, 2, 'dot'],
  [966, 294, 2.5, 'pulse'],
  [1008, 368, 2, 'dot'],
  // Right-lower gap
  [964, 492, 2.5, 'pulse'],
  [1018, 558, 3, 'ring'],
  [958, 614, 2, 'dot'],
  [1042, 658, 2.5, 'pulse'],
];

const CORRIDOR_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [1, 2], [2, 3], [4, 2], [2, 10],
  [5, 6], [6, 7], [7, 8], [7, 9], [8, 14],
  [10, 11], [11, 12], [12, 13], [13, 18],
  [14, 15], [15, 16], [16, 17], [17, 24],
  [18, 19], [18, 20], [20, 21],
  [22, 23], [23, 24], [23, 25],
];

const NODE_TWINKLE_CLASSES = [
  'auth-svg-center auth-node-twinkle',
  'auth-svg-center auth-node-twinkle auth-node-twinkle-d1',
  'auth-svg-center auth-node-twinkle auth-node-twinkle-d2',
] as const;

export function AuthShell({ children, maxWidth }: AuthShellProps) {
  const tShell = useTranslations('auth.shell');
  const pathname = usePathname();
  const isWideRoute =
    pathname?.startsWith('/register') || pathname?.startsWith('/inquiry');
  const resolvedMaxWidth = maxWidth ?? (isWideRoute ? 'lg' : 'md');
  const containerMaxWidthClass =
    resolvedMaxWidth === 'lg' ? 'max-w-2xl' : 'max-w-[440px]';

  return (
    <div className="relative min-h-dvh flex flex-col bg-surface-50 font-sans antialiased overflow-x-clip">
      {/* Subtle world-corridor & medical linework backdrop */}
      <div
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        {/* Soft corner ambient washes matching institutional teal */}
        <div
          className="auth-wash-drift absolute -top-32 -start-24 w-[34rem] h-[34rem] rounded-full opacity-50"
          style={{
            background:
              'radial-gradient(circle, rgba(20, 108, 98, 0.14) 0%, rgba(217, 242, 238, 0.18) 42%, transparent 72%)',
          }}
        />
        <div
          className="auth-wash-drift-alt absolute -bottom-36 -end-24 w-[38rem] h-[38rem] rounded-full opacity-50"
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
            <clipPath id="auth-globe-clip">
              <circle r="257" />
            </clipPath>
          </defs>

          {/* Architectural dot grid softened behind the center form */}
          <rect width="1440" height="900" fill="url(#auth-dot-grid)" mask="url(#auth-grid-mask)" />

          {/* Left: Orthographic world globe wireframe */}
          <g transform="translate(215 470)">
            <circle
              r="292"
              stroke="var(--color-primary-600)"
              strokeOpacity="0.14"
              strokeWidth="1"
              strokeDasharray="4 8"
              className="auth-svg-center auth-orbit-slow"
            />
            <circle r="258" fill="#ffffff" fillOpacity="0.28" stroke="var(--color-primary-600)" strokeOpacity="0.2" strokeWidth="1.25" />
            {/* Latitude parallels */}
            <ellipse rx="258" ry="62" stroke="var(--color-surface-500)" strokeOpacity="0.18" strokeWidth="1" />
            <ellipse cy="-92" rx="240" ry="48" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <ellipse cy="92" rx="240" ry="48" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <ellipse cy="-174" rx="190" ry="32" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            <ellipse cy="174" rx="190" ry="32" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            {/* Longitude meridians rotating around the globe's vertical axis */}
            <line x1="0" y1="-258" x2="0" y2="258" stroke="var(--color-surface-500)" strokeOpacity="0.16" strokeWidth="1" />
            <circle
              r="258"
              stroke="var(--color-surface-500)"
              strokeOpacity="0.17"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              style={{ transform: 'scaleX(0.37)' }}
              className="auth-svg-center auth-globe-meridian"
            />
            <circle
              r="258"
              stroke="var(--color-surface-500)"
              strokeOpacity="0.17"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              style={{ transform: 'scaleX(0.71)' }}
              className="auth-svg-center auth-globe-meridian auth-globe-meridian-d1"
            />
            <circle
              r="258"
              stroke="var(--color-surface-500)"
              strokeOpacity="0.16"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              style={{ transform: 'scaleX(0.92)' }}
              className="auth-svg-center auth-globe-meridian auth-globe-meridian-d2"
            />
            <circle
              r="258"
              stroke="var(--color-surface-500)"
              strokeOpacity="0.15"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              style={{ transform: 'scaleX(0.18)' }}
              className="auth-svg-center auth-globe-meridian auth-globe-meridian-d3"
            />
            {/* Seamless drifting continental silhouette dots clipped to globe face */}
            <g clipPath="url(#auth-globe-clip)">
              <g className="auth-globe-continents" fill="var(--color-primary-600)" fillOpacity="0.22">
                {GLOBE_CONTINENT_DOTS.map(([cx, cy, r], idx) => (
                  <circle key={`a-${idx}`} cx={cx} cy={cy} r={r} />
                ))}
                <g transform="translate(-360 0)">
                  {GLOBE_CONTINENT_DOTS.map(([cx, cy, r], idx) => (
                    <circle key={`b-${idx}`} cx={cx} cy={cy} r={r} />
                  ))}
                </g>
              </g>
            </g>
            {/* Origin corridor pins on the globe */}
            <g>
              <circle cx="12" cy="-92" r="10" stroke="var(--color-primary-600)" strokeOpacity="0.45" strokeWidth="1.25" opacity={0} className="auth-svg-center auth-pin-beacon" />
              <circle cx="12" cy="-92" r="10" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1" />
              <circle cx="12" cy="-92" r="3.5" fill="var(--color-primary-600)" fillOpacity="0.52" />

              <circle cx="-36" cy="-28" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.42" strokeWidth="1.2" opacity={0} className="auth-svg-center auth-pin-beacon auth-pin-beacon-delay-1" />
              <circle cx="-36" cy="-28" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.26" strokeWidth="1" />
              <circle cx="-36" cy="-28" r="3" fill="var(--color-primary-500)" fillOpacity="0.48" />

              <circle cx="-46" cy="70" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.4" strokeWidth="1.2" opacity={0} className="auth-svg-center auth-pin-beacon auth-pin-beacon-delay-2" />
              <circle cx="-46" cy="70" r="8" stroke="var(--color-primary-500)" strokeOpacity="0.24" strokeWidth="1" />
              <circle cx="-46" cy="70" r="3" fill="var(--color-primary-500)" fillOpacity="0.44" />
            </g>
          </g>

          {/* Cross-border medical care flight arcs connecting left globe to right care hub */}
          <g stroke="url(#auth-arc-grad)" strokeWidth="1.25" strokeDasharray="5 7">
            <path d="M227 378 C 470 140, 930 140, 1210 385" className="auth-arc-flow" />
            <path d="M179 442 C 460 220, 920 210, 1210 385" className="auth-arc-flow-slow" />
            <path d="M169 540 C 480 680, 940 650, 1210 385" className="auth-arc-flow" />
          </g>

          {/* Soft light-teal signal tracers gliding along the flight arcs */}
          <g stroke="var(--color-primary-600)" strokeWidth="2" strokeLinecap="round" strokeDasharray="12 108" strokeDashoffset={18}>
            <path d="M227 378 C 470 140, 930 140, 1210 385" pathLength={100} opacity={0} className="auth-arc-trace" />
            <path d="M179 442 C 460 220, 920 210, 1210 385" pathLength={100} opacity={0} className="auth-arc-trace auth-arc-trace-delay-1" />
            <path d="M169 540 C 480 680, 940 650, 1210 385" pathLength={100} opacity={0} className="auth-arc-trace auth-arc-trace-delay-2" />
          </g>

          {/* Subtle airplane-less route mid-markers */}
          <g fill="var(--color-primary-600)" fillOpacity="0.22">
            <circle cx="485" cy="222" r="2.5" />
            <circle cx="965" cy="218" r="2.5" />
            <circle cx="478" cy="602" r="2.5" />
            <circle cx="980" cy="570" r="2.5" />
          </g>

          {/* Care-network constellation nodes & whisper-thin links between objects */}
          <g stroke="var(--color-primary-600)" strokeOpacity="0.11" strokeWidth="1">
            {CORRIDOR_EDGES.map(([fromIdx, toIdx], idx) => {
              const from = CORRIDOR_NODES[fromIdx];
              const to = CORRIDOR_NODES[toIdx];
              return (
                <line
                  key={`edge-${idx}`}
                  x1={from[0]}
                  y1={from[1]}
                  x2={to[0]}
                  y2={to[1]}
                  strokeDasharray={idx % 3 === 0 ? '2 5' : undefined}
                />
              );
            })}
          </g>
          <g>
            {CORRIDOR_NODES.map(([cx, cy, r, variant], idx) => {
              if (variant === 'ring') {
                return (
                  <g key={`node-${idx}`}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r + 5}
                      stroke="var(--color-primary-600)"
                      strokeOpacity="0.2"
                      strokeWidth="1"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="var(--color-primary-600)"
                      fillOpacity="0.34"
                    />
                  </g>
                );
              }
              return (
                <circle
                  key={`node-${idx}`}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={idx % 2 === 0 ? 'var(--color-primary-600)' : 'var(--color-primary-500)'}
                  fillOpacity={variant === 'pulse' ? 0.34 : 0.22}
                  className={
                    variant === 'pulse'
                      ? NODE_TWINKLE_CLASSES[idx % NODE_TWINKLE_CLASSES.length]
                      : undefined
                  }
                />
              );
            })}
          </g>

          {/* Right: Concentric medical compass & clinical cross emblem */}
          <g transform="translate(1210 385)">
            <circle
              r="244"
              stroke="var(--color-primary-600)"
              strokeOpacity="0.14"
              strokeWidth="1"
              strokeDasharray="3 9"
              className="auth-svg-center auth-orbit-reverse"
            />
            <circle r="196" stroke="var(--color-surface-500)" strokeOpacity="0.14" strokeWidth="1" />
            {/* Rotating compass dial: mid ring, crosshair axes & cardinal hub dots */}
            <g className="auth-svg-center auth-compass-dial">
              <circle r="142" fill="#ffffff" fillOpacity="0.28" stroke="var(--color-primary-600)" strokeOpacity="0.19" strokeWidth="1.25" />
              <line x1="-220" y1="0" x2="220" y2="0" stroke="var(--color-surface-400)" strokeOpacity="0.18" strokeWidth="1" />
              <line x1="0" y1="-220" x2="0" y2="220" stroke="var(--color-surface-400)" strokeOpacity="0.18" strokeWidth="1" />
              <circle cx="0" cy="-142" r="4" fill="var(--color-primary-600)" fillOpacity="0.38" />
              <circle cx="142" cy="0" r="3.5" fill="var(--color-primary-500)" fillOpacity="0.3" />
              <circle cx="0" cy="142" r="3.5" fill="var(--color-primary-500)" fillOpacity="0.3" />
              <circle cx="-142" cy="0" r="4" fill="var(--color-primary-600)" fillOpacity="0.38" />
            </g>
            <circle
              r="86"
              stroke="var(--color-primary-500)"
              strokeOpacity="0.26"
              strokeWidth="1"
              strokeDasharray="6 6"
              className="auth-svg-center auth-orbit-inner"
            />
            {/* Central clinical care cross (kept upright) */}
            <rect x="-11" y="-34" width="22" height="68" rx="4" fill="var(--color-primary-600)" fillOpacity="0.12" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1.2" />
            <rect x="-34" y="-11" width="68" height="22" rx="4" fill="var(--color-primary-600)" fillOpacity="0.12" stroke="var(--color-primary-600)" strokeOpacity="0.28" strokeWidth="1.2" />
            <rect x="-11" y="-11" width="22" height="22" fill="var(--color-primary-50)" fillOpacity="0.8" />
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
          <path
            d="M0 760 H188 L206 760 L218 738 L234 794 L252 698 L268 784 L280 760 H350
               H520
               H930
               H1096 L1112 760 L1124 740 L1140 792 L1158 702 L1174 780 L1186 760 H1440"
            pathLength={100}
            stroke="var(--color-primary-500)"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="16 104"
            strokeDashoffset={18}
            opacity={0}
            className="auth-ecg-sweep"
          />
        </svg>
      </div>

      {/* Minimal top bar — single logo & language selector */}
      <header className="relative z-30 w-full max-w-5xl mx-auto px-5 sm:px-8 py-2 sm:py-3 flex items-center justify-between gap-4">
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
        className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-2 sm:py-3"
      >
        <div
          className={`relative w-full ${containerMaxWidthClass} bg-white border border-surface-200 shadow-xs rounded-lg p-6 sm:p-7`}
        >
          {children}
        </div>
      </main>

      {/* Quiet single-line footer */}
      <footer className="relative z-10 px-4 py-1 sm:py-2 text-xs text-surface-500 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center">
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
