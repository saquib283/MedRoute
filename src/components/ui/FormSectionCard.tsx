'use client';

/**
 * Afzal Healthcare — Shared Creation Page Layout Primitives
 * Reusable section card header and sticky onboarding readiness checklist.
 */

import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Card } from '@/components/ui/Card';

export interface FormSectionCardProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function FormSectionCard({
  icon,
  title,
  description,
  headerActions,
  children,
  className = '',
}: FormSectionCardProps) {
  return (
    <Card className={`space-y-5 ${className}`.trim()}>
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-surface-200">
        <div className="flex items-start gap-3">
          <div
            className="p-2 rounded-md bg-primary-50 text-primary-700 shrink-0"
            aria-hidden="true"
          >
            {icon}
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{title}</h2>
            {description && (
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                {description}
              </p>
            )}
          </div>
        </div>
        {headerActions && (
          <div className="flex flex-wrap items-center gap-2">{headerActions}</div>
        )}
      </div>
      {children}
    </Card>
  );
}

export interface ReadinessItem {
  id: string;
  label: string;
  done: boolean;
  required?: boolean;
}

export interface ReadinessChecklistCardProps {
  title: string;
  items: ReadinessItem[];
  requiredTag: string;
  recommendedTag: string;
}

export function ReadinessChecklistCard({
  title,
  items,
  requiredTag,
  recommendedTag,
}: ReadinessChecklistCardProps) {
  return (
    <Card className="space-y-3">
      <h2 className="text-[15px] font-semibold text-surface-900">{title}</h2>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 min-w-0">
              {item.done ? (
                <CheckCircle2
                  className="w-4 h-4 text-success-600 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Circle
                  className="w-4 h-4 text-surface-300 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span
                className={
                  item.done
                    ? 'text-surface-900 font-medium truncate'
                    : 'text-surface-600 truncate'
                }
              >
                {item.label}
              </span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-xs font-medium shrink-0 ${
                item.required
                  ? 'bg-primary-50 text-primary-700'
                  : 'bg-surface-100 text-surface-600'
              }`}
            >
              {item.required ? requiredTag : recommendedTag}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
