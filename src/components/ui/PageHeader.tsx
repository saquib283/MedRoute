'use client';

import React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';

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
  return (
    <div className={`space-y-2 ${divider ? 'pb-5 border-b border-surface-200' : ''} ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav className="flex items-center gap-1.5 text-xs text-surface-500" aria-label={tCommon('breadcrumbAria')}>
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-surface-500 shrink-0 rtl-flip" aria-hidden="true" />}
              {crumb.href ? (
                <Link href={crumb.href} className="hover:text-primary-700 transition-colors font-medium">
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
        <div className="space-y-0.5">
          <h1 className="text-2xl font-bold text-surface-900 tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-surface-500 leading-relaxed max-w-prose">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-3 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
