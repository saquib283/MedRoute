import type { AppLocale } from '@/marketing/i18n/config';

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'http://localhost:3000'
).replace(/\/$/, '');

export const CONTACT_EMAIL =
  process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'concierge@afzalhealthcare.in';

export const CONTACT_PHONE = process.env.NEXT_PUBLIC_CONTACT_PHONE || '';

export const WHATSAPP_NUMBER = (
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || ''
).replace(/\D/g, '');

export function buildWhatsAppUrl(params: {
  referenceNo?: string;
  locale?: AppLocale;
  customText?: string;
}): string | null {
  if (!WHATSAPP_NUMBER) return null;
  let text = params.customText;
  if (!text) {
    if (params.locale === 'ru') {
      text = params.referenceNo
        ? `Здравствуйте! Мой номер заявки в Afzal Healthcare: ${params.referenceNo}. Хочу уточнить детали лечения в Индии.`
        : 'Здравствуйте! Хочу получить консультацию по лечению в Индии через Afzal Healthcare.';
    } else if (params.locale === 'uz') {
      text = params.referenceNo
        ? `Assalomu alaykum! Afzal Healthcare murojaat raqamim: ${params.referenceNo}. Hindistonda davolanish boʻyicha maʼlumot olmoqchiman.`
        : 'Assalomu alaykum! Afzal Healthcare orqali Hindistonda davolanish boʻyicha bepul maslahat olmoqchiman.';
    } else {
      text = params.referenceNo
        ? `Hello Afzal Healthcare, my inquiry reference is ${params.referenceNo}. I would like to share my reports and discuss treatment options.`
        : 'Hello Afzal Healthcare, I would like to request a free medical opinion and cost estimate.';
    }
  }
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
