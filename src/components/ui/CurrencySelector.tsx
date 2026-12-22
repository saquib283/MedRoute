'use client';

/**
 * MediRoute India — Currency & Country Selector Component
 * Interactive dropdown for switching viewing currency and regional locale with flags.
 */

import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { resolveNextActiveOptionIndex } from '@/lib/ui/combobox';
import { ChevronDown, Check, Search } from 'lucide-react';

interface CurrencySelectorProps {
  variant?: 'compact' | 'pill' | 'header' | 'full';
  className?: string;
  showFlag?: boolean;
}

export function CurrencySelector({
  variant = 'header',
  className = '',
  showFlag = true,
}: CurrencySelectorProps) {
  const tCommon = useTranslations('common');
  const {
    currentCurrency,
    currencyMeta,
    supportedCurrencies,
    setCurrency,
    rates,
  } = useCurrency();

  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [restoreFocusTick, setRestoreFocusTick] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  useEffect(() => {
    if (restoreFocusTick > 0) {
      triggerRef.current?.focus();
    }
  }, [restoreFocusTick]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setSearch('');
    setActiveIndex(-1);
    if (restoreFocus) {
      setRestoreFocusTick((n) => n + 1);
    }
  }, []);

  // Close dropdown on click outside, focusout, or escape key
  useEffect(() => {
    if (!isOpen) return;
    const containerEl = dropdownRef.current;
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    }
    function handleFocusOut(event: FocusEvent) {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && dropdownRef.current && !dropdownRef.current.contains(nextTarget)) {
        closeMenu(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    containerEl?.addEventListener('focusout', handleFocusOut);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
      containerEl?.removeEventListener('focusout', handleFocusOut);
    };
  }, [isOpen, closeMenu]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [isOpen, activeIndex]);

  const currencyList = Object.values(supportedCurrencies).filter((c) => {
    const q = search.toLowerCase();
    return (
      c.code.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.symbol.toLowerCase().includes(q)
    );
  });

  const openMenuWithInitial = (preferLast = false) => {
    const selectedIdx = currencyList.findIndex((c) => c.code === currentCurrency);
    const nextIdx =
      selectedIdx >= 0
        ? selectedIdx
        : resolveNextActiveOptionIndex({
            currentIndex: -1,
            count: currencyList.length,
            key: preferLast ? 'ArrowUp' : 'ArrowDown',
          });
    setIsOpen(true);
    setActiveIndex(nextIdx);
  };

  const handleKeyNav = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!isOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openMenuWithInitial(event.key === 'ArrowUp');
      }
      return;
    }

    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const nextIdx = resolveNextActiveOptionIndex({
        currentIndex: activeIndex,
        count: currencyList.length,
        key: event.key,
      });
      setActiveIndex(nextIdx);
      optionRefs.current[nextIdx]?.focus();
      return;
    }

    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (activeIndex >= 0 && activeIndex < currencyList.length) {
        const picked = currencyList[activeIndex];
        setCurrency(picked.code);
        closeMenu(true);
      }
    }
  };

  return (
    <div
      className={`relative inline-block text-start ${className}`}
      ref={dropdownRef}
      onKeyDown={handleKeyNav}
    >
      {/* Trigger Button */}
      {variant === 'header' && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closeMenu(false) : openMenuWithInitial(false))}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listboxId : undefined}
          className="flex items-center gap-1.5 min-h-[44px] px-2.5 py-1.5 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-surface-700 hover:text-surface-900 transition-colors text-xs font-semibold shadow-xs cursor-pointer"
          aria-label={tCommon('changeCurrency')}
          title={tCommon('viewingInCurrency', { name: currencyMeta.name, code: currencyMeta.code })}
        >
          {showFlag && (
            <span
              className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-surface-100 border border-surface-200 text-xs font-semibold text-surface-700 leading-none"
              aria-hidden="true"
            >
              {currencyMeta.code === 'EUR' ? 'EU' : currencyMeta.code.slice(0, 2)}
            </span>
          )}
          <span className="font-semibold text-surface-900">{currencyMeta.code}</span>
          <span className="text-surface-500 font-normal">({currencyMeta.symbol})</span>
          <ChevronDown className={`w-3.5 h-3.5 text-surface-500 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}

      {variant === 'pill' && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closeMenu(false) : openMenuWithInitial(false))}
          aria-label={tCommon('changeCurrency')}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listboxId : undefined}
          className="flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-full bg-surface-100 hover:bg-surface-200 text-surface-700 text-xs font-semibold transition-colors cursor-pointer"
        >
          <span
            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-white/80 text-xs font-semibold text-surface-700 leading-none"
            aria-hidden="true"
          >
            {currencyMeta.code === 'EUR' ? 'EU' : currencyMeta.code.slice(0, 2)}
          </span>
          <span>{currencyMeta.code}</span>
          <ChevronDown className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
        </button>
      )}

      {variant === 'compact' && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closeMenu(false) : openMenuWithInitial(false))}
          aria-label={tCommon('viewingInCurrency', { name: currencyMeta.name, code: currencyMeta.code })}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listboxId : undefined}
          className="flex items-center gap-1 min-h-[44px] px-2.5 py-1.5 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-xs font-semibold text-surface-700 hover:text-primary-700 transition-colors shadow-2xs cursor-pointer"
        >
          <span
            className="inline-flex items-center justify-center px-1 py-0.5 rounded bg-surface-100 text-xs font-semibold text-surface-600 leading-none"
            aria-hidden="true"
          >
            {currencyMeta.symbol}
          </span>
          <span>{currencyMeta.code}</span>
          <ChevronDown className={`w-3.5 h-3.5 text-surface-500 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}

      {variant === 'full' && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (isOpen ? closeMenu(false) : openMenuWithInitial(false))}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listboxId : undefined}
          className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-sm font-medium text-surface-900 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center justify-center w-7 py-1 rounded bg-surface-100 border border-surface-200 text-xs font-semibold text-surface-700 leading-none"
              aria-hidden="true"
            >
              {currencyMeta.code === 'EUR' ? 'EU' : currencyMeta.code.slice(0, 2)}
            </span>
            <div className="text-start">
              <p className="font-semibold text-surface-900 leading-none">{currencyMeta.code} ({currencyMeta.symbol})</p>
              <p className="text-xs text-surface-500 mt-0.5">{currencyMeta.name}</p>
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-surface-500" aria-hidden="true" />
        </button>
      )}

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute end-0 mt-1.5 w-[min(18rem,calc(100vw-2rem))] rounded-lg bg-white shadow-md border border-surface-200 py-2 z-50 animate-fade-in divide-y divide-surface-100">
          {/* Search Header */}
          <div className="p-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-surface-500 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={isOpen}
                aria-controls={listboxId}
                aria-label={tCommon('searchCurrency')}
                value={search}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearch(next);
                  const nextCount = Object.values(supportedCurrencies).filter((c) => {
                    const q = next.toLowerCase();
                    return (
                      c.code.toLowerCase().includes(q) ||
                      c.name.toLowerCase().includes(q) ||
                      c.symbol.toLowerCase().includes(q)
                    );
                  }).length;
                  setActiveIndex(nextCount > 0 ? 0 : -1);
                }}
                placeholder={tCommon('searchCurrency')}
                autoFocus
                className="w-full ps-8 pe-3 py-2 min-h-[44px] text-xs rounded-md bg-surface-50 border border-surface-400 text-surface-900 placeholder:text-surface-500 focus:bg-white focus:border-primary-600 transition-colors"
              />
            </div>
          </div>

          {/* Currency List */}
          <div id={listboxId} className="max-h-64 overflow-y-auto p-1 space-y-0.5" role="listbox" aria-label={tCommon('supportedCurrencies')}>
            <div className="px-2.5 py-1 text-xs font-medium text-surface-500">
              {tCommon('selectCurrency')}
            </div>
            {currencyList.length === 0 ? (
              <p className="text-xs text-surface-500 text-center py-3">{tCommon('noCurrenciesFound')}</p>
            ) : (
              currencyList.map((c, idx) => {
                const isSelected = c.code === currentCurrency;
                const isActive = idx === activeIndex;
                const rateVsINR = rates[c.code] || 1;
                const inverse = rateVsINR > 0 ? (1 / rateVsINR).toFixed(2) : '—';

                return (
                  <button
                    key={c.code}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      setCurrency(c.code);
                      closeMenu(true);
                    }}
                    className={`w-full min-h-[44px] flex items-center justify-between px-2.5 py-2 rounded-md text-xs font-medium transition-colors text-start cursor-pointer ${
                      isSelected
                        ? 'bg-primary-50 text-primary-900 font-semibold'
                        : isActive
                        ? 'bg-surface-100 text-surface-900'
                        : 'text-surface-700 hover:bg-surface-50 hover:text-surface-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex items-center justify-center w-8 py-0.5 rounded bg-surface-100 border border-surface-200 text-xs font-semibold text-surface-700 leading-none shrink-0"
                        aria-hidden="true"
                      >
                        {c.code === 'EUR' ? 'EU' : c.code.slice(0, 2)}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold truncate text-surface-900">
                          {c.code} <span className="text-surface-500 font-normal">({c.symbol})</span>
                        </p>
                        <p className="text-xs text-surface-500 truncate">{c.name}</p>
                      </div>
                    </div>

                    <div className="text-end shrink-0 ms-2">
                      {isSelected ? (
                        <Check className="w-4 h-4 text-primary-600 inline" aria-hidden="true" />
                      ) : c.code !== 'INR' ? (
                        <span className="text-xs text-surface-500 tabular-nums">1 {c.code} ≈ ₹{inverse}</span>
                      ) : (
                        <span className="text-xs text-surface-500">{tCommon('baseRateLabel')}</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Quick Footer */}
          <div className="px-3 py-1.5 bg-surface-50 text-xs text-surface-600 flex items-center justify-between">
            <span>{tCommon('baseCurrencyInr')}</span>
            <span>{tCommon('referenceRates')}</span>
          </div>
        </div>
      )}
    </div>
  );
}
