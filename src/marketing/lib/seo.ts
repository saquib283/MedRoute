import type { Metadata } from 'next';
import {
  LOCALE_META,
  SUPPORTED_LOCALES,
  type AppLocale,
} from '@/marketing/i18n/config';
import { SITE_URL } from '@/marketing/lib/config';

export function buildLocalizedAlternates(pathname: string, locale: AppLocale) {
  const normalizedPath = pathname === '/' ? '' : pathname;
  const languages: Record<string, string> = {};

  for (const loc of SUPPORTED_LOCALES) {
    languages[LOCALE_META[loc].hreflang] =
      `${SITE_URL}/public-portal/${loc}${normalizedPath}`;
  }
  languages['x-default'] = `${SITE_URL}/public-portal/en${normalizedPath}`;

  return {
    canonical: `${SITE_URL}/public-portal/${locale}${normalizedPath}`,
    languages,
  };
}

export function buildPageMetadata(params: {
  locale: AppLocale;
  pathname: string;
  title: string;
  description: string;
}): Metadata {
  const alternates = buildLocalizedAlternates(params.pathname, params.locale);
  const ogImage = `${SITE_URL}/assets/hero-hospital.jpg`;

  return {
    title: params.title,
    description: params.description,
    alternates,
    openGraph: {
      type: 'website',
      url: alternates.canonical,
      siteName: 'Afzal Healthcare',
      title: params.title,
      description: params.description,
      locale: LOCALE_META[params.locale].intlTag.replace('-', '_'),
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 675,
          alt: 'Afzal Healthcare — Coordinated Medical Care in India',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: params.title,
      description: params.description,
      images: [ogImage],
    },
  };
}
