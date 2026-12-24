'use client';

import React, { createContext, useContext } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ChevronRight } from 'lucide-react';

export const PortalShellPresenceContext = createContext(false);

interface Breadcrumb {
  label: string;
  href?: string;
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
  divider?: boolean;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
  divider = true,
  className = '',
}: PageHeaderProps) {
  const tCommon = useTranslations('common');
  const insidePortalShell = useContext(PortalShellPresenceContext);

  // When inside PortalShell, the sticky top bar already renders [Portal > Section].
  // Suppress redundant 1-2 item breadcrumbs; for 3+ deep sub-pages, surface a clean parent back-link.
  const parentBackCrumb =
    insidePortalShell && breadcrumbs && breadcrumbs.length > 2
      ? [...breadcrumbs].reverse().find((c) => Boolean(c.href))
      : null;

  const showFullBreadcrumbs =
    !insidePortalShell && breadcrumbs && breadcrumbs.length > 0;

  return (
    <div className={`space-y-2 ${divider ? 'pb-5 border-b border-surface-200' : ''} ${className}`}>
      {parentBackCrumb && parentBackCrumb.href && (
        <div>
          <Link
            href={parentBackCrumb.href}
            className="inline-flex items-center gap-1.5 min-h-11 px-2 -ms-2 rounded-md text-xs font-medium text-surface-600 hover:text-surface-900 hover:bg-surface-200/60 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0 rtl-flip" aria-hidden="true" />
            <span>{parentBackCrumb.label}</span>
          </Link>
        </div>
      )}

      {showFullBreadcrumbs && (
        <nav
          className="flex flex-wrap items-center gap-1.5 text-xs text-surface-500"
          aria-label={tCommon('breadcrumbAria')}
        >
          {breadcrumbs!.map((crumb, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && (
                <ChevronRight
                  className="w-3.5 h-3.5 text-surface-500 shrink-0 rtl-flip"
                  aria-hidden="true"
                />
              )}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className="inline-flex items-center min-h-11 py-1 hover:text-primary-700 transition-colors font-medium"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="text-surface-700 font-semibold">{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-2xl sm:text-[28px] font-bold text-surface-900 tracking-[-0.02em] leading-[1.2]">{title}</h1>
          {subtitle && (
            <p className="text-[13px] sm:text-sm text-surface-500 leading-relaxed max-w-prose">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
