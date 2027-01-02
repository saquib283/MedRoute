'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Menu, X } from 'lucide-react';
import { Link, usePathname } from '@/marketing/i18n/navigation';
import { LocaleSwitcher } from '@/marketing/components/LocaleSwitcher';

const NAV_ITEMS = [
  { href: '/treatments', key: 'treatments' },
  { href: '/hospitals', key: 'hospitals' },
  { href: '/how-it-works', key: 'howItWorks' },
  { href: '/partners', key: 'partners' },
  { href: '/contact', key: 'contact' },
] as const;

export function Header() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-paper border-b border-rule">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 h-[72px] flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center min-h-[44px] shrink-0"
          onClick={() => setMobileOpen(false)}
        >
          <Image
            src="/assets/logo-atlas.png"
            alt={t('brandAlt')}
            width={154}
            height={70}
            className="h-8 w-auto object-contain"
            priority
          />
        </Link>

        <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative inline-flex items-center min-h-[44px] px-3.5 text-sm font-medium transition-colors ${
                  active
                    ? 'text-lapis after:absolute after:bottom-0 after:start-3.5 after:end-3.5 after:h-0.5 after:bg-lapis'
                    : 'text-ink-body hover:text-ink'
                }`}
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          <LocaleSwitcher />
          <Link
            href="/estimate"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-[3px] bg-lapis hover:bg-lapis-deep text-paper text-[13px] font-semibold transition-colors"
          >
            {t('freeEstimate')}
          </Link>
        </div>

        <div className="flex lg:hidden items-center gap-2">
          <LocaleSwitcher />
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? t('closeMenu') : t('menu')}
            className="inline-flex items-center justify-center w-11 h-11 rounded-[3px] border border-rule-strong bg-cotton text-ink hover:bg-sand transition-colors"
          >
            {mobileOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-rule bg-paper px-5 py-3 space-y-1">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="flex items-center min-h-[44px] px-2 text-sm font-medium text-ink-body hover:text-ink border-b border-rule/70 last:border-b-0"
            >
              {t(item.key)}
            </Link>
          ))}
          <div className="pt-3">
            <Link
              href="/estimate"
              onClick={() => setMobileOpen(false)}
              className="flex items-center justify-center min-h-[46px] px-4 rounded-[3px] bg-lapis text-paper text-sm font-semibold hover:bg-lapis-deep transition-colors"
            >
              {t('freeEstimate')}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
