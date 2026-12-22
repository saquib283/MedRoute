'use client';

import React, { useRef } from 'react';

interface Tab {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: number;
  controls?: string;
}

interface TabsProps {
  tabs: Tab[];
  activeTab: string;
  onChange: (tabId: string) => void;
  variant?: 'underline' | 'pills';
  className?: string;
  ariaLabel?: string;
  idPrefix?: string;
}

export function Tabs({
  tabs,
  activeTab,
  onChange,
  variant = 'underline',
  className = '',
  ariaLabel,
  idPrefix,
}: TabsProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (tabs.length === 0) return;
    const currentIndex = Math.max(
      0,
      tabs.findIndex((t) => t.id === activeTab)
    );
    const isRtl =
      typeof window !== 'undefined' &&
      getComputedStyle(e.currentTarget).direction === 'rtl';

    let nextIndex = -1;
    if (e.key === 'ArrowRight') {
      nextIndex = isRtl
        ? (currentIndex - 1 + tabs.length) % tabs.length
        : (currentIndex + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = isRtl
        ? (currentIndex + 1) % tabs.length
        : (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex >= 0) {
      e.preventDefault();
      const targetTab = tabs[nextIndex];
      onChange(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  if (variant === 'pills') {
    return (
      <div
        className={`flex flex-wrap gap-2 ${className}`}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
      >
        {tabs.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={idPrefix ? `${idPrefix}-tab-${tab.id}` : undefined}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={tab.controls ?? (idPrefix ? `${idPrefix}-panel-${tab.id}` : undefined)}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-md text-sm font-semibold transition-colors ${
                isSelected
                  ? 'bg-primary-600 text-white shadow-xs'
                  : 'bg-white border border-surface-200 text-surface-600 hover:bg-surface-100 hover:text-surface-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  className={`ms-1 px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                    isSelected ? 'bg-primary-800 text-white' : 'bg-primary-100 text-primary-800'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`border-b border-surface-200 ${className}`}>
      <div
        className="flex gap-0 -mb-px overflow-x-auto edge-fade-scroller no-scrollbar"
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
      >
        {tabs.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={idPrefix ? `${idPrefix}-tab-${tab.id}` : undefined}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={tab.controls ?? (idPrefix ? `${idPrefix}-panel-${tab.id}` : undefined)}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3 sm:px-4 py-2.5 min-h-[44px] text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                isSelected
                  ? 'border-primary-600 text-primary-700'
                  : 'border-transparent text-surface-600 hover:text-surface-900 hover:border-surface-300'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="ms-1.5 px-2 py-0.5 rounded-full bg-danger-600 text-white text-xs font-semibold tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface TabPanelProps {
  children: React.ReactNode;
  className?: string;
  id?: string;
  labelledBy?: string;
  hidden?: boolean;
}

export function TabPanel({ children, className = '', id, labelledBy, hidden }: TabPanelProps) {
  return (
    <div
      id={id}
      role="tabpanel"
      aria-labelledby={labelledBy}
      tabIndex={hidden ? undefined : 0}
      hidden={hidden}
      className={`animate-fade-in ${className}`}
    >
      {children}
    </div>
  );
}
