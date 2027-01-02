import Image from 'next/image';
import { Link } from '@/marketing/i18n/navigation';
import { getMarketingTranslations } from '@/marketing/i18n/translator';
import type { AppLocale } from '@/marketing/i18n/config';
import {
  buildWhatsAppUrl,
  CONTACT_EMAIL,
  CONTACT_PHONE,
} from '@/marketing/lib/config';

export function Footer({ locale }: { locale: AppLocale }) {
  const t = getMarketingTranslations(locale, 'footer');
  const tNav = getMarketingTranslations(locale, 'nav');
  const whatsappUrl = buildWhatsAppUrl({ locale });

  return (
    <footer className="bg-cotton text-ink-body border-t border-rule">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-14 py-12 lg:py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-10">
          <div className="space-y-4">
            <div className="inline-flex items-center">
              <Image
                src="/assets/logo-atlas.png"
                alt={tNav('brandAlt')}
                width={154}
                height={70}
                className="h-8 w-auto object-contain"
              />
            </div>
            <p className="text-sm text-ink-muted leading-relaxed max-w-sm">
              {t('tagline')}
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {t('companyCol')}
            </h2>
            <ul className="space-y-0.5 text-sm">
              <li>
                <Link href="/treatments" className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis">
                  {tNav('treatments')}
                </Link>
              </li>
              <li>
                <Link href="/hospitals" className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis">
                  {tNav('hospitals')}
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis">
                  {tNav('howItWorks')}
                </Link>
              </li>
              <li>
                <Link href="/partners" className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis">
                  {tNav('partners')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {t('contactCol')}
            </h2>
            <ul className="space-y-0.5 text-sm">
              <li>
                <Link href="/estimate" className="inline-flex items-center min-h-[44px] font-semibold text-lapis hover:text-lapis-deep">
                  {tNav('freeEstimate')}
                </Link>
              </li>
              <li>
                <Link href="/contact" className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis">
                  {tNav('contact')}
                </Link>
              </li>
              <li>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis break-all"
                >
                  {CONTACT_EMAIL}
                </a>
              </li>
              {CONTACT_PHONE && (
                <li>
                  <a
                    href={`tel:${CONTACT_PHONE.replace(/\s+/g, '')}`}
                    className="inline-flex items-center min-h-[44px] text-ink-body hover:text-lapis tabular-nums"
                  >
                    {CONTACT_PHONE}
                  </a>
                </li>
              )}
              {whatsappUrl && (
                <li>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center min-h-[44px] font-medium text-lapis hover:text-lapis-deep"
                  >
                    WhatsApp
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-rule space-y-3 text-xs text-ink-muted">
          <p className="max-w-3xl leading-relaxed">{t('disclaimer')}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{t('copyright')}</span>
            <div className="flex items-center gap-5">
              <Link href="/terms" className="inline-flex items-center min-h-[44px] underline hover:text-lapis">
                {t('terms')}
              </Link>
              <Link href="/privacy" className="inline-flex items-center min-h-[44px] underline hover:text-lapis">
                {t('privacy')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
