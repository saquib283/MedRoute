'use client';

/**
 * Afzal Healthcare — Global Language Switcher (EN / UZ / RU)
 * Updates cookie + User.preferredLocale and refreshes Server/Client translations.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Check, ChevronDown, Globe } from 'lucide-react';
import {
  LOCALE_COOKIE,
  LOCALE_META,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  normalizeLocale,
  type AppLocale,
} from '@/i18n/config';

interface LanguageSwitcherProps {
  variant?: 'compact' | 'pill' | 'full';
  className?: string;
}

export function LanguageSwitcher({
  variant = 'compact',
  className = '',
}: LanguageSwitcherProps) {
  const router = useRouter();
  const rawLocale = useLocale();
  const currentLocale = normalizeLocale(rawLocale);
  const tCommon = useTranslations('common');

  const [isOpen, setIsOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setIsOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const handleSelect = async (nextLocale: AppLocale) => {
    setIsOpen(false);
    if (nextLocale === currentLocale || updating) return;
    setUpdating(true);
    try {
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
        document.cookie = `${LOCALE_COOKIE}=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
      } catch {
        // Ignore storage restriction errors cleanly
      }
      await fetch('/api/v1/auth/locale', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale: nextLocale }),
      }).catch(() => {});
      router.refresh();
    } finally {
      setUpdating(false);
    }
  };

  const meta = LOCALE_META[currentLocale];

  return (
    <div className={`relative inline-block text-start ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={updating}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={tCommon('changeLanguage')}
        className={`inline-flex items-center gap-1.5 min-h-[44px] border border-surface-300 bg-white hover:bg-surface-50 text-surface-700 hover:text-surface-900 transition-colors text-xs font-semibold shadow-2xs cursor-pointer ${
          variant === 'pill'
            ? 'px-3 py-1.5 rounded-full'
            : variant === 'full'
            ? 'w-full justify-between px-3 py-2 rounded-md'
            : 'px-2.5 py-1.5 rounded-md'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
          <span className="font-bold text-surface-900">
            {variant === 'full' ? meta.nativeName : meta.shortLabel}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-surface-500 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={tCommon('selectLanguage')}
          className="absolute end-0 mt-1.5 w-[min(11rem,calc(100vw-2rem))] rounded-lg bg-white border border-surface-200 shadow-lg py-1 z-50"
        >
          {SUPPORTED_LOCALES.map((loc) => {
            const item = LOCALE_META[loc];
            const selected = loc === currentLocale;
            return (
              <button
                key={loc}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => handleSelect(loc)}
                className={`w-full px-3 py-2 min-h-[40px] flex items-center justify-between gap-2 text-xs transition-colors ${
                  selected
                    ? 'bg-primary-50 text-primary-800 font-semibold'
                    : 'text-surface-700 hover:bg-surface-50'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="w-7 text-[11px] font-bold text-surface-500">{item.shortLabel}</span>
                  <span>{item.nativeName}</span>
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
