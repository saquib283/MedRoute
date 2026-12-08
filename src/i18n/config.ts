export const SUPPORTED_LOCALES = ['en', 'uz', 'ru'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';

export const LOCALE_COOKIE = 'medroute_locale';
export const LOCALE_STORAGE_KEY = 'medroute_preferred_locale';

export const LOCALE_META: Record<
  AppLocale,
  {
    code: AppLocale;
    shortLabel: string;
    nativeName: string;
    englishName: string;
    intlTag: string;
  }
> = {
  en: {
    code: 'en',
    shortLabel: 'EN',
    nativeName: 'English',
    englishName: 'English',
    intlTag: 'en-US',
  },
  uz: {
    code: 'uz',
    shortLabel: 'OʻZ',
    nativeName: 'Oʻzbekcha',
    englishName: 'Uzbek',
    intlTag: 'uz-Latn-UZ',
  },
  ru: {
    code: 'ru',
    shortLabel: 'РУ',
    nativeName: 'Русский',
    englishName: 'Russian',
    intlTag: 'ru-RU',
  },
};

export function isSupportedLocale(value: unknown): value is AppLocale {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value.toLowerCase())
  );
}

/**
 * Normalize raw locale codes, Accept-Language tags, or language names
 * ("Uzbek", "uz-UZ", "Russian", "ru-RU") to one of 'en' | 'uz' | 'ru'.
 */
export function normalizeLocale(raw: unknown): AppLocale {
  if (typeof raw !== 'string') return DEFAULT_LOCALE;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return DEFAULT_LOCALE;

  if (trimmed === 'uz' || trimmed.startsWith('uz-') || trimmed.startsWith('uz_') || trimmed.includes('uzbek')) {
    return 'uz';
  }
  if (trimmed === 'ru' || trimmed.startsWith('ru-') || trimmed.startsWith('ru_') || trimmed.includes('russian') || trimmed.includes('рус')) {
    return 'ru';
  }
  if (trimmed === 'en' || trimmed.startsWith('en-') || trimmed.startsWith('en_') || trimmed.includes('english')) {
    return 'en';
  }
  return DEFAULT_LOCALE;
}

/**
 * Resolve best matching locale from an HTTP Accept-Language header string.
 */
export function resolveLocaleFromAcceptLanguage(header: string | null | undefined): AppLocale {
  if (!header) return DEFAULT_LOCALE;
  const parts = header
    .split(',')
    .map((entry) => {
      const [langPart, qPart] = entry.trim().split(';q=');
      const q = qPart ? Number.parseFloat(qPart) : 1.0;
      return { lang: langPart?.trim() || '', q: Number.isFinite(q) ? q : 0 };
    })
    .sort((a, b) => b.q - a.q);

  for (const part of parts) {
    const lower = part.lang.toLowerCase();
    if (lower.startsWith('uz')) return 'uz';
    if (lower.startsWith('ru')) return 'ru';
    if (lower.startsWith('en')) return 'en';
  }
  return DEFAULT_LOCALE;
}

/**
 * Map UI locale ('en' | 'uz' | 'ru') to human language label stored in Patient.primaryLanguage.
 */
export function localeToLanguageName(locale: AppLocale): string {
  return LOCALE_META[locale].englishName;
}
