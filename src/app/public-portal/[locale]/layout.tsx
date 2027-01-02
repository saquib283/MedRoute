import type { Metadata } from 'next';
import { Onest } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { notFound } from 'next/navigation';
import {
  isSupportedLocale,
  SUPPORTED_LOCALES,
} from '@/marketing/i18n/config';
import { loadMarketingMessages } from '@/marketing/i18n/translator';
import { CONTACT_EMAIL, SITE_URL } from '@/marketing/lib/config';
import { AttributionCapture } from '@/marketing/components/AttributionCapture';
import { Header } from '@/marketing/components/Header';
import { Footer } from '@/marketing/components/Footer';
import { JsonLd } from '@/marketing/components/JsonLd';
import '@/marketing/marketing.css';

const onest = Onest({
  subsets: ['latin', 'cyrillic-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-onest',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
};

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default async function PublicPortalLocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  const { locale: typedLocale, messages } = loadMarketingMessages(locale);

  const orgSchema = {
    '@context': 'https://schema.org',
    '@type': 'MedicalOrganization',
    name: 'Afzal Healthcare (MediRoute India)',
    url: `${SITE_URL}/public-portal/${typedLocale}`,
    logo: `${SITE_URL}/assets/logo-atlas.png`,
    email: CONTACT_EMAIL,
    availableLanguage: ['English', 'Uzbek', 'Russian'],
  };

  return (
    <div
      lang={typedLocale}
      className={`${onest.variable} marketing-site min-h-screen flex flex-col bg-cotton text-ink font-sans antialiased`}
    >
      <NextIntlClientProvider
        locale={typedLocale}
        messages={messages}
        timeZone="Asia/Kolkata"
      >
        <JsonLd data={orgSchema} />
        <AttributionCapture />
        <Header />
        <main id="main-content" className="flex-1">
          {children}
        </main>
        <Footer locale={typedLocale} />
      </NextIntlClientProvider>
    </div>
  );
}
