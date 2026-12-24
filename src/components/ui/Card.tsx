/**
 * Afzal Healthcare — Card Component
 * Architectural clinical container — crisp 8px radius, hairline border, and flat surface hierarchy.
 */

import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const paddingStyles: Record<string, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  children,
  className = '',
  hover = false,
  padding = 'md',
  ...props
}: CardProps) {
  return (
    <div
      className={`
        bg-white border border-surface-200 rounded-lg shadow-2xs
        ${paddingStyles[padding]}
        ${hover ? 'transition-colors duration-150 hover:border-surface-300' : ''}
        ${className}
      `}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-start justify-between gap-4 mb-4 ${className}`}>
      <div>
        <h3 className="text-[15px] font-semibold text-surface-900">{title}</h3>
        {subtitle && (
          <p className="text-[13px] text-surface-500 mt-0.5 leading-relaxed">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
