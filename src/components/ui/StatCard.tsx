'use client';

import React from 'react';
import { ArrowUp } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: { value: number; label: string };
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  className?: string;
}

const variantStyles = {
  default: 'bg-white border-surface-200',
  primary: 'bg-white border-surface-200',
  success: 'bg-white border-surface-200',
  warning: 'bg-white border-warning-200/90',
  danger: 'bg-white border-danger-200/90',
};

const iconStyles = {
  default: 'bg-surface-100 text-surface-600 border border-surface-200/80',
  primary: 'bg-primary-50 text-primary-700 border border-primary-200/70',
  success: 'bg-success-50 text-success-700 border border-success-200/70',
  warning: 'bg-warning-50 text-warning-700 border border-warning-200/70',
  danger: 'bg-danger-50 text-danger-700 border border-danger-200/70',
};

export function StatCard({ title, value, subtitle, icon, trend, variant = 'default', className = '' }: StatCardProps) {
  return (
    <div className={`rounded-lg border p-5 shadow-2xs ${variantStyles[variant]} ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 leading-snug">{title}</p>
          <div className="text-2xl sm:text-3xl font-bold text-surface-900 tracking-[-0.025em] tabular-nums leading-tight">{value}</div>
          {subtitle && (
            <p className="text-[13px] text-surface-500 leading-relaxed">{subtitle}</p>
          )}
          {trend && (
            <div className={`flex items-center gap-1 text-xs font-semibold tabular-nums ${
              trend.value >= 0 ? 'text-success-700' : 'text-danger-700'
            }`}>
              <ArrowUp className={`w-3.5 h-3.5 ${trend.value < 0 ? 'rotate-180' : ''}`} aria-hidden="true" />
              <span>{Math.abs(trend.value)}% {trend.label}</span>
            </div>
          )}
        </div>
        {icon && (
          <div className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${iconStyles[variant]}`} aria-hidden="true">
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}
