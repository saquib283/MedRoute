import {
  createTranslator,
  type AbstractIntlMessages,
  type NamespaceKeys,
  type NestedKeyOf,
} from 'next-intl';
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  type AppLocale,
} from '@/marketing/i18n/config';
import enMessages from '@/marketing/messages/en.json';
import uzMessages from '@/marketing/messages/uz.json';
import ruMessages from '@/marketing/messages/ru.json';

type MarketingMessages = typeof enMessages;
type MarketingNamespace = NamespaceKeys<
  MarketingMessages,
  NestedKeyOf<MarketingMessages>
>;

const MESSAGES_BY_LOCALE: Record<AppLocale, MarketingMessages> = {
  en: enMessages,
  uz: uzMessages as unknown as MarketingMessages,
  ru: ruMessages as unknown as MarketingMessages,
};

export function loadMarketingMessages(
  rawLocale: string
): { locale: AppLocale; messages: AbstractIntlMessages } {
  const locale = isSupportedLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  return {
    locale,
    messages: MESSAGES_BY_LOCALE[locale] as unknown as AbstractIntlMessages,
  };
}

export function getMarketingTranslations<N extends MarketingNamespace>(
  rawLocale: string,
  namespace: N
) {
  const locale = isSupportedLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const messages = MESSAGES_BY_LOCALE[locale];
  return createTranslator({
    locale,
    messages,
    namespace,
    timeZone: 'Asia/Kolkata',
  });
}
