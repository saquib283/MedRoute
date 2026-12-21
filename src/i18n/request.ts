import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import {
  LOCALE_COOKIE,
  isSupportedLocale,
  normalizeLocale,
  resolveLocaleFromAcceptLanguage,
  type AppLocale,
} from './config';
import { loadMessages } from './messages';

export async function getRequestLocale(): Promise<AppLocale> {
  const headerStore = await headers();
  const queryLocale = headerStore.get('x-medroute-locale');
  if (queryLocale && isSupportedLocale(queryLocale)) {
    return normalizeLocale(queryLocale);
  }

  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value;
  if (cookieLocale && isSupportedLocale(cookieLocale)) {
    return normalizeLocale(cookieLocale);
  }

  return resolveLocaleFromAcceptLanguage(headerStore.get('accept-language'));
}

export default getRequestConfig(async () => {
  const locale = await getRequestLocale();
  const messages = await loadMessages(locale);

  return {
    locale,
    messages,
  };
});
