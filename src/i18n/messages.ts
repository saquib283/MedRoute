import type { AbstractIntlMessages } from 'next-intl';
import { DEFAULT_LOCALE, normalizeLocale, type AppLocale } from './config';

type NamespaceName =
  | 'common'
  | 'enums'
  | 'auth'
  | 'patient'
  | 'portals'
  | 'clinical'
  | 'admin'
  | 'errors';

const NAMESPACES: readonly NamespaceName[] = [
  'common',
  'enums',
  'auth',
  'patient',
  'portals',
  'clinical',
  'admin',
  'errors',
];

async function importNamespace(
  locale: AppLocale,
  ns: NamespaceName
): Promise<Record<string, unknown>> {
  switch (locale) {
    case 'uz':
      return (await import(`../messages/uz/${ns}.json`)).default as Record<string, unknown>;
    case 'ru':
      return (await import(`../messages/ru/${ns}.json`)).default as Record<string, unknown>;
    case 'en':
    default:
      return (await import(`../messages/en/${ns}.json`)).default as Record<string, unknown>;
  }
}

export async function loadMessages(rawLocale?: unknown): Promise<AbstractIntlMessages> {
  const locale = normalizeLocale(rawLocale ?? DEFAULT_LOCALE);
  const loaded = await Promise.all(
    NAMESPACES.map(async (ns) => [ns, await importNamespace(locale, ns)] as const)
  );
  return Object.fromEntries(loaded) as AbstractIntlMessages;
}
