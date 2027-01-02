'use client';

import type { ComponentProps } from 'react';
import NextLink from 'next/link';
import {
  usePathname as useNextPathname,
  useRouter as useNextRouter,
} from 'next/navigation';
import { useLocale } from 'next-intl';
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  type AppLocale,
} from '@/marketing/i18n/config';

export const PUBLIC_PORTAL_BASE = '/public-portal';

function resolveMarketingLocale(raw: string | undefined): AppLocale {
  return isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
}

export function prefixMarketingPath(href: string, locale: AppLocale): string {
  if (
    !href ||
    href.startsWith('#') ||
    href.startsWith('http://') ||
    href.startsWith('https://') ||
    href.startsWith('mailto:') ||
    href.startsWith('tel:') ||
    href.startsWith(`${PUBLIC_PORTAL_BASE}/`) ||
    href === PUBLIC_PORTAL_BASE
  ) {
    return href;
  }

  if (href === '/') {
    return `${PUBLIC_PORTAL_BASE}/${locale}`;
  }

  const normalized = href.startsWith('/') ? href : `/${href}`;
  return `${PUBLIC_PORTAL_BASE}/${locale}${normalized}`;
}

export function stripMarketingPrefix(pathname: string | null): string {
  if (!pathname) return '/';
  const stripped = pathname.replace(
    /^\/public-portal\/(?:en|uz|ru)(?=\/|$)/,
    ''
  );
  if (!stripped || stripped === PUBLIC_PORTAL_BASE) {
    return '/';
  }
  return stripped.startsWith('/') ? stripped : `/${stripped}`;
}

type MarketingLinkProps = Omit<ComponentProps<typeof NextLink>, 'href'> & {
  href: string;
  locale?: AppLocale;
};

export function Link({ href, locale, ...props }: MarketingLinkProps) {
  const currentLocale = resolveMarketingLocale(useLocale());
  const targetLocale = locale ?? currentLocale;
  return (
    <NextLink href={prefixMarketingPath(href, targetLocale)} {...props} />
  );
}

export function usePathname(): string {
  const pathname = useNextPathname();
  return stripMarketingPrefix(pathname);
}

export function useRouter() {
  const router = useNextRouter();
  const currentLocale = resolveMarketingLocale(useLocale());

  return {
    ...router,
    push(href: string, opts?: { locale?: AppLocale; scroll?: boolean }) {
      const targetLocale = opts?.locale ?? currentLocale;
      router.push(prefixMarketingPath(href, targetLocale), {
        scroll: opts?.scroll,
      });
    },
    replace(href: string, opts?: { locale?: AppLocale; scroll?: boolean }) {
      const targetLocale = opts?.locale ?? currentLocale;
      router.replace(prefixMarketingPath(href, targetLocale), {
        scroll: opts?.scroll,
      });
    },
  };
}
