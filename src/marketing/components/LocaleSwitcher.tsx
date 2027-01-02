'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { usePathname, useRouter } from '@/marketing/i18n/navigation';
import {
  LOCALE_META,
  SUPPORTED_LOCALES,
  type AppLocale,
} from '@/marketing/i18n/config';

export function LocaleSwitcher() {
  const t = useTranslations('nav');
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = LOCALE_META[locale] ?? LOCALE_META.en;

  const switchLocale = (nextLocale: AppLocale) => {
    setOpen(false);
    if (nextLocale === locale) return;
    router.replace(pathname, { locale: nextLocale });
  };

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={t('changeLanguage')}
        className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-[3px] border border-rule-strong bg-cotton hover:bg-sand text-xs font-semibold text-ink transition-colors cursor-pointer"
      >
        <Globe className="w-3.5 h-3.5 text-lapis shrink-0" aria-hidden="true" />
        <span>{current.shortLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-ink-muted transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t('selectLanguage')}
          className="absolute end-0 mt-1.5 w-44 rounded-[3px] bg-paper border border-rule shadow-sm py-1 z-50"
        >
          {SUPPORTED_LOCALES.map((loc) => {
            const item = LOCALE_META[loc];
            const selected = loc === locale;
            return (
              <button
                key={loc}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => switchLocale(loc)}
                className={`w-full px-3 min-h-[44px] flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                  selected
                    ? 'bg-lapis text-paper font-semibold'
                    : 'text-ink-body hover:bg-lapis-wash hover:text-lapis-deep'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="w-7 text-[11px] font-bold opacity-80">
                    {item.shortLabel}
                  </span>
                  <span>{item.nativeName}</span>
                </span>
                {selected && (
                  <Check className="w-3.5 h-3.5 text-paper shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
