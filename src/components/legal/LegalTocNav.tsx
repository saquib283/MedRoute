'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Mail } from 'lucide-react';

export interface LegalTocItem {
  id: string;
  number: string;
  label: string;
}

interface LegalTocNavProps {
  items: LegalTocItem[];
  contactEmail?: string;
  contactLabel?: string;
  onThisPageLabel?: string;
  navAriaLabel?: string;
}

export function LegalTocNav({
  items,
  contactEmail,
  contactLabel,
  onThisPageLabel = 'On this page',
  navAriaLabel = 'Policy sections',
}: LegalTocNavProps) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? '');

  useEffect(() => {
    if (items.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-96px 0px -65% 0px',
        threshold: [0, 1],
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items]);

  const handleJump = (id: string) => {
    setActiveId(id);
  };

  return (
    <>
      {/* Mobile / tablet collapsible index */}
      <details className="lg:hidden no-print bg-white border border-surface-200 rounded-lg group">
        <summary className="list-none cursor-pointer min-h-11 px-4 py-3 flex items-center justify-between gap-3 text-sm font-semibold text-surface-900 select-none [&::-webkit-details-marker]:hidden">
          <span>{onThisPageLabel}</span>
          <ChevronDown
            className="w-4 h-4 text-surface-500 transition-transform duration-150 group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <nav
          aria-label={navAriaLabel}
          className="border-t border-surface-200 px-2 py-2 flex flex-col gap-0.5"
        >
          {items.map((item) => {
            const isActive = activeId === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={() => handleJump(item.id)}
                className={`min-h-11 px-3 py-2 rounded-md text-sm flex items-center gap-2.5 transition-colors ${
                  isActive
                    ? 'bg-primary-50 text-primary-800 font-medium'
                    : 'text-surface-600 hover:bg-surface-100 hover:text-surface-900'
                }`}
              >
                <span className="tabular-nums text-xs text-surface-500 w-4 shrink-0">
                  {item.number}
                </span>
                <span className="leading-snug">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </details>

      {/* Desktop sticky rail */}
      <aside className="hidden lg:block no-print lg:sticky lg:top-24 self-start">
        <nav aria-label={navAriaLabel} className="space-y-4">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 px-2.5">
            {onThisPageLabel}
          </p>
          <ul className="space-y-0.5">
            {items.map((item) => {
              const isActive = activeId === item.id;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={() => handleJump(item.id)}
                    aria-current={isActive ? 'location' : undefined}
                    className={`min-h-11 px-2.5 py-2 rounded-md text-sm leading-snug flex items-start gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-primary-50 text-primary-800 font-semibold'
                        : 'text-surface-600 hover:bg-surface-100 hover:text-surface-900 font-medium'
                    }`}
                  >
                    <span
                      className={`tabular-nums text-xs mt-px w-4 shrink-0 ${
                        isActive ? 'text-primary-700' : 'text-surface-500'
                      }`}
                    >
                      {item.number}
                    </span>
                    <span>{item.label}</span>
                  </a>
                </li>
              );
            })}
          </ul>

          {contactEmail && (
            <div className="pt-4 mt-4 border-t border-surface-200 px-2.5 space-y-1.5">
              <p className="text-xs font-medium text-surface-500">
                {contactLabel ?? 'Privacy inquiries'}
              </p>
              <a
                href={`mailto:${contactEmail}`}
                className="inline-flex items-center gap-1.5 min-h-11 text-[13px] font-medium text-primary-700 hover:text-primary-800 underline underline-offset-4 break-all"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{contactEmail}</span>
              </a>
            </div>
          )}
        </nav>
      </aside>
    </>
  );
}
