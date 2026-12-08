'use client';

/**
 * Afzal Healthcare — Global Client Providers
 * Wraps NextIntlClientProvider, CurrencyProvider, SessionTimeoutProvider, and ToastContainer.
 */

import type { AbstractIntlMessages } from 'next-intl';
import { NextIntlClientProvider } from 'next-intl';
import { ToastContainer } from '@/components/ui/Toast';
import { SessionTimeoutProvider } from '@/components/SessionTimeoutProvider';
import { CurrencyProvider } from '@/lib/currency/CurrencyContext';
import type { AppLocale } from '@/i18n/config';

interface GlobalProvidersProps {
  locale: AppLocale;
  messages: AbstractIntlMessages;
  children?: React.ReactNode;
}

export function GlobalProviders({ locale, messages, children }: GlobalProvidersProps) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Kolkata">
      <CurrencyProvider>
        <SessionTimeoutProvider>
          <ToastContainer />
          {children}
        </SessionTimeoutProvider>
      </CurrencyProvider>
    </NextIntlClientProvider>
  );
}
