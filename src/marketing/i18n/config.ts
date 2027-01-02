export const SUPPORTED_LOCALES = ['en', 'uz', 'ru'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';

export const LOCALE_META: Record<
  AppLocale,
  {
    code: AppLocale;
    shortLabel: string;
    nativeName: string;
    englishName: string;
    intlTag: string;
    hreflang: string;
  }
> = {
  en: {
    code: 'en',
    shortLabel: 'EN',
    nativeName: 'English',
    englishName: 'English',
    intlTag: 'en-US',
    hreflang: 'en',
  },
  uz: {
    code: 'uz',
    shortLabel: 'OʻZ',
    nativeName: 'Oʻzbekcha',
    englishName: 'Uzbek',
    intlTag: 'uz-Latn-UZ',
    hreflang: 'uz-Latn',
  },
  ru: {
    code: 'ru',
    shortLabel: 'РУ',
    nativeName: 'Русский',
    englishName: 'Russian',
    intlTag: 'ru-RU',
    hreflang: 'ru',
  },
};

export function isSupportedLocale(value: unknown): value is AppLocale {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value.toLowerCase())
  );
}

/**
 * Always sends the English language name ("English", "Uzbek", "Russian")
 * so MedRoute's resolveAssignedCoordinatorId() matches language affinity.
 */
export function localeToLanguageName(locale: AppLocale): string {
  return LOCALE_META[locale].englishName;
}
