import type { Metadata } from 'next';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import type { AppLocale } from '@/marketing/i18n/config';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import {
  buildWhatsAppUrl,
  CONTACT_EMAIL,
  CONTACT_PHONE,
} from '@/marketing/lib/config';
import { buildPageMetadata } from '@/marketing/lib/seo';
import { InquiryForm } from '@/marketing/components/InquiryForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'contact');
  return buildPageMetadata({
    locale: locale as AppLocale,
    pathname: '/contact',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getMarketingTranslations(locale, 'contact');
  const whatsappUrl = buildWhatsAppUrl({ locale: locale as AppLocale });

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-72px)]">
      <div className="lg:col-span-5 bg-cotton text-ink px-5 sm:px-8 lg:px-14 py-12 lg:py-16 space-y-8 border-b lg:border-b-0 lg:border-e border-rule">
        <div className="space-y-3">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1]">
            {t('heading')}
          </h1>
          <p className="text-base text-ink-body leading-relaxed">
            {t('subheading')}
          </p>
        </div>

        <div className="divide-y divide-rule border-y border-rule text-sm">
          <div className="py-5 flex items-center gap-3">
            <Mail className="w-4 h-4 text-lapis shrink-0" aria-hidden="true" />
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                {t('emailLabel')}
              </span>
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="font-medium text-ink hover:text-lapis break-all"
              >
                {CONTACT_EMAIL}
              </a>
            </div>
          </div>

          {CONTACT_PHONE && (
            <div className="py-5 flex items-center gap-3">
              <Phone className="w-4 h-4 text-lapis shrink-0" aria-hidden="true" />
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                  {t('phoneLabel')}
                </span>
                <a
                  href={`tel:${CONTACT_PHONE.replace(/\s+/g, '')}`}
                  className="font-medium text-ink hover:text-lapis tabular-nums"
                >
                  {CONTACT_PHONE}
                </a>
              </div>
            </div>
          )}

          {whatsappUrl && (
            <div className="py-5 flex items-center gap-3">
              <MessageCircle className="w-4 h-4 text-lapis shrink-0" aria-hidden="true" />
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                  {t('whatsappLabel')}
                </span>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-lapis hover:text-lapis-deep underline"
                >
                  {t('whatsappCta')}
                </a>
              </div>
            </div>
          )}
        </div>

        <p className="text-sm text-ink-muted leading-relaxed">
          {t('deskNote')}
        </p>
      </div>

      <div className="lg:col-span-7 bg-paper px-5 sm:px-8 lg:px-14 py-10 lg:py-16">
        <div className="max-w-2xl space-y-5">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            {t('formTitle')}
          </h2>
          <InquiryForm mode="compact" />
        </div>
      </div>
    </section>
  );
}
