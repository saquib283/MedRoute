import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import {
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_META,
  isSupportedLocale,
  normalizeLocale,
  resolveLocaleFromAcceptLanguage,
  localeToLanguageName,
} from '@/i18n/config';
import {
  SUPPORTED_CURRENCIES,
  DEFAULT_EXCHANGE_RATES,
  COUNTRIES,
  getCurrencyMeta,
} from '@/lib/currency/currencies';
import { resolveCurrency } from '@/lib/currency/detector';
import { generateCSV, csvResponse } from '@/lib/api/csv-helper';
import { validateUploadBuffer } from '@/lib/services/document-storage.service';
import { generateClinicalCertificatePdf } from '@/lib/services/clinical-certificate.service';
import { extractTextFromPdfBuffer } from '@/lib/services/billing-ocr.service';

const mockCookieSet = jest.fn();
const mockCookieGet = jest.fn();
const mockHeaderGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    set: mockCookieSet,
  })),
  headers: jest.fn(async () => ({
    get: mockHeaderGet,
  })),
}));

const mockPrismaUserFindUnique = jest.fn();
const mockPrismaUserUpdate = jest.fn();
const mockPrismaEmailTemplateFindMany = jest.fn();
const mockPrismaNotificationCreateMany = jest.fn();
const mockPrismaEmailCampaignUpdate = jest.fn();

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    user: {
      findUnique: (...args: unknown[]) => mockPrismaUserFindUnique(...args),
      update: (...args: unknown[]) => mockPrismaUserUpdate(...args),
    },
    emailTemplate: {
      findMany: (...args: unknown[]) => mockPrismaEmailTemplateFindMany(...args),
    },
    notification: {
      createMany: (...args: unknown[]) => mockPrismaNotificationCreateMany(...args),
    },
    emailCampaign: {
      update: (...args: unknown[]) => mockPrismaEmailCampaignUpdate(...args),
    },
  },
}));

const mockGetAuthUser = jest.fn();
jest.mock('@/lib/api/auth-helper', () => ({
  getAuthUser: (...args: unknown[]) => mockGetAuthUser(...args),
}));

import { GET as getLocaleRoute, PATCH as patchLocaleRoute } from '@/app/api/v1/auth/locale/route';
import {
  getTemplateBaseKey,
  dispatchCampaignToRecipients,
} from '@/lib/services/email-campaign.service';

const NAMESPACES = [
  'common',
  'enums',
  'errors',
  'auth',
  'patient',
  'portals',
  'clinical',
  'admin',
] as const;

function flattenLeafKeys(obj: unknown, prefix = ''): Record<string, string> {
  if (typeof obj === 'string') {
    return { [prefix]: obj };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const nextPrefix = prefix ? `${prefix}.${key}` : key;
    Object.assign(result, flattenLeafKeys(value, nextPrefix));
  }
  return result;
}

function extractIcuVariables(message: string): string[] {
  const vars = new Set<string>();
  let i = 0;

  const scan = (endLimit?: number) => {
    const limit = endLimit ?? message.length;
    while (i < limit) {
      const ch = message[i];
      // ICU apostrophe escape ('{', '''', etc.)
      if (ch === "'") {
        if (i + 1 < limit && (message[i + 1] === "'" || message[i + 1] === '{' || message[i + 1] === '}')) {
          if (message[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 2;
          while (i < limit) {
            if (message[i] === "'") {
              if (message[i + 1] === "'") {
                i += 2;
                continue;
              }
              i += 1;
              break;
            }
            i += 1;
          }
          continue;
        }
        i += 1;
        continue;
      }

      if (ch === '{') {
        i += 1;
        const headerStart = i;
        while (i < limit && message[i] !== ',' && message[i] !== '}' && message[i] !== '{') {
          i += 1;
        }
        const argName = message.slice(headerStart, i).trim();
        if (argName) vars.add(argName);

        if (i < limit && message[i] === ',') {
          // Consume format type and nested sub-messages until matching '}'
          let depth = 1;
          i += 1;
          while (i < limit && depth > 0) {
            if (message[i] === '{') depth += 1;
            else if (message[i] === '}') depth -= 1;
            else if (message[i] === '#') {
              // plural hash token
            }
            // Capture nested {arg} placeholders inside plural/select sub-messages
            if (message[i] === '{' && depth === 3) {
              const innerStart = i + 1;
              let k = innerStart;
              while (k < limit && /[a-zA-Z0-9_]/.test(message[k])) k += 1;
              if (k > innerStart && (message[k] === '}' || message[k] === ',')) {
                vars.add(message.slice(innerStart, k));
              }
            }
            i += 1;
          }
          expect(depth).toBe(0);
        } else {
          expect(message[i]).toBe('}');
          i += 1;
        }
        continue;
      }

      expect(ch).not.toBe('}');
      i += 1;
    }
  };

  scan();
  return Array.from(vars).sort();
}

describe('Multi-Language Support (EN / UZ / RU)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCookieGet.mockReturnValue(undefined);
    mockHeaderGet.mockReturnValue(null);
    mockGetAuthUser.mockReturnValue(null);
  });

  describe('Message Dictionaries & Key Parity', () => {
    it.each(NAMESPACES)(
      'has exact key, placeholder, and syntax parity across en, uz, and ru in %s.json',
      (ns) => {
        const loaded: Record<string, Record<string, string>> = {};
        for (const locale of SUPPORTED_LOCALES) {
          const filePath = path.join(process.cwd(), 'src', 'messages', locale, `${ns}.json`);
          expect(fs.existsSync(filePath)).toBe(true);
          const raw = fs.readFileSync(filePath, 'utf8');
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          loaded[locale] = flattenLeafKeys(parsed);
        }

        const enKeys = Object.keys(loaded.en).sort();
        expect(enKeys.length).toBeGreaterThan(0);

        for (const locale of ['uz', 'ru'] as const) {
          const localeKeys = Object.keys(loaded[locale]).sort();
          expect(localeKeys).toEqual(enKeys);

          for (const key of enKeys) {
            const enVal = loaded.en[key];
            const locVal = loaded[locale][key];
            expect(locVal.trim().length).toBeGreaterThan(0);
            expect(locVal).not.toMatch(/\{\{.*\}\}/);
            expect(extractIcuVariables(locVal)).toEqual(extractIcuVariables(enVal));
          }
        }
      }
    );
  });

  describe('Locale Normalization & Accept-Language Resolution', () => {
    it('normalizes language codes, variants, and native names into en | uz | ru', () => {
      expect(SUPPORTED_LOCALES).toEqual(['en', 'uz', 'ru']);
      expect(DEFAULT_LOCALE).toBe('en');
      expect(isSupportedLocale('uz')).toBe(true);
      expect(isSupportedLocale('ru')).toBe(true);
      expect(isSupportedLocale('fr')).toBe(false);

      expect(normalizeLocale('uz')).toBe('uz');
      expect(normalizeLocale('uz-Latn-UZ')).toBe('uz');
      expect(normalizeLocale('uz_UZ')).toBe('uz');
      expect(normalizeLocale('Uzbek')).toBe('uz');

      expect(normalizeLocale('ru')).toBe('ru');
      expect(normalizeLocale('ru-RU')).toBe('ru');
      expect(normalizeLocale('Russian')).toBe('ru');
      expect(normalizeLocale('Русский')).toBe('ru');

      expect(normalizeLocale('en-GB')).toBe('en');
      expect(normalizeLocale('unknown-lang')).toBe('en');
      expect(normalizeLocale(null)).toBe('en');

      expect(LOCALE_META.uz.nativeName).toBe('Oʻzbekcha');
      expect(LOCALE_META.ru.nativeName).toBe('Русский');
      expect(localeToLanguageName('uz')).toBe('Uzbek');
      expect(localeToLanguageName('ru')).toBe('Russian');
    });

    it('resolves weighted Accept-Language header tags cleanly', () => {
      expect(resolveLocaleFromAcceptLanguage('en-US;q=0.5, uz-UZ;q=0.9, ru;q=0.7')).toBe('uz');
      expect(resolveLocaleFromAcceptLanguage('ru-RU,ru;q=0.9,en-US;q=0.8')).toBe('ru');
      expect(resolveLocaleFromAcceptLanguage('fr-FR,de;q=0.8')).toBe('en');
      expect(resolveLocaleFromAcceptLanguage(null)).toBe('en');
    });
  });

  describe('/api/v1/auth/locale API Route', () => {
    it('rejects unsupported locales with 400 BAD_REQUEST', async () => {
      const req = new NextRequest('http://localhost/api/v1/auth/locale', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: 'es' }),
      });

      const res = await patchLocaleRoute(req);
      expect(res.status).toBe(400);
      expect(mockCookieSet).not.toHaveBeenCalled();
    });

    it('sets medroute_locale cookie and updates user.preferredLocale when authenticated', async () => {
      mockGetAuthUser.mockReturnValue({ userId: 'u-uz-1', role: 'PATIENT' });
      mockPrismaUserUpdate.mockResolvedValue({ id: 'u-uz-1', preferredLocale: 'uz' });

      const req = new NextRequest('http://localhost/api/v1/auth/locale', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: 'uz' }),
      });

      const res = await patchLocaleRoute(req);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.data).toEqual({ locale: 'uz', persistedToProfile: true });
      expect(mockCookieSet).toHaveBeenCalledWith(
        LOCALE_COOKIE,
        'uz',
        expect.objectContaining({ path: '/', sameSite: 'lax' })
      );
      expect(mockPrismaUserUpdate).toHaveBeenCalledWith({
        where: { id: 'u-uz-1' },
        data: { preferredLocale: 'uz' },
      });
    });

    it('resolves GET locale from cookie first, otherwise authenticated DB preferredLocale', async () => {
      mockGetAuthUser.mockReturnValue({ userId: 'u-ru-1', role: 'PATIENT' });
      mockPrismaUserFindUnique.mockResolvedValue({ preferredLocale: 'ru' });

      const reqFromDb = new NextRequest('http://localhost/api/v1/auth/locale');
      const resFromDb = await getLocaleRoute(reqFromDb);
      const jsonFromDb = await resFromDb.json();
      expect(resFromDb.status).toBe(200);
      expect(jsonFromDb.data.locale).toBe('ru');

      const reqWithCookie = new NextRequest('http://localhost/api/v1/auth/locale', {
        headers: { cookie: `${LOCALE_COOKIE}=uz` },
      });
      const resWithCookie = await getLocaleRoute(reqWithCookie);
      const jsonWithCookie = await resWithCookie.json();
      expect(resWithCookie.status).toBe(200);
      expect(jsonWithCookie.data.locale).toBe('uz');
    });
  });

  describe('UZS & RUB Currency Support', () => {
    it('defines UZS and RUB currency metadata, exchange rates, and CIS nationality detection', () => {
      expect(SUPPORTED_CURRENCIES.UZS).toMatchObject({
        code: 'UZS',
        symbol: 'soʻm',
        symbolPosition: 'suffix',
      });
      expect(SUPPORTED_CURRENCIES.RUB).toMatchObject({
        code: 'RUB',
        symbol: '₽',
        symbolPosition: 'suffix',
      });
      expect(DEFAULT_EXCHANGE_RATES.UZS).toBeGreaterThan(0);
      expect(DEFAULT_EXCHANGE_RATES.RUB).toBeGreaterThan(0);
      expect(COUNTRIES.UZ).toMatchObject({ defaultCurrency: 'UZS', phoneCode: '+998' });
      expect(COUNTRIES.RU).toMatchObject({ defaultCurrency: 'RUB', phoneCode: '+7' });
      expect(getCurrencyMeta('UZS').symbol).toBe('soʻm');
      expect(resolveCurrency('Uzbekistan')).toBe('UZS');
      expect(resolveCurrency('Russia')).toBe('RUB');
    });
  });

  describe('Unicode Clinical PDF Certificates (EN / UZ / RU)', () => {
    it('preserves Uzbek Extended Latin (Oʻ/Gʻ) and Russian Cyrillic in generated PDFs and passes OCR decoding', async () => {
      const uzPdf = await generateClinicalCertificatePdf({
        title: 'Official Visa Invitation Letter (VIL)',
        category: 'VISA_INVITATION_LETTER',
        patientName: 'Gʻolibjon Oʻzbekov',
        nationality: 'Oʻzbekiston',
        caseId: 'case-uz-001',
        issuedByName: 'Priya Sharma',
        issuedByRole: 'Koordinator',
        locale: 'uz',
        bodyLines: [
          'Toshkent shahridan tashrif buyurgan bemor koʻrikdan oʻtkazildi.',
        ],
      });

      expect(uzPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(validateUploadBuffer(uzPdf, 'vil-uz.pdf', 'application/pdf').valid).toBe(true);
      const uzText = extractTextFromPdfBuffer(uzPdf).join('\n');
      expect(uzText).toContain('Gʻolibjon Oʻzbekov');
      expect(uzText).toContain('Oʻzbekiston');
      expect(uzText).toContain('koʻrikdan oʻtkazildi');
      expect(uzText).toContain('Visa Invitation Letter');

      const ruPdf = await generateClinicalCertificatePdf({
        title: 'Medical Fit-to-Fly Clearance Certificate',
        category: 'FIT_TO_FLY_CERTIFICATE',
        patientName: 'Иван Петрович Смирнов',
        nationality: 'Россия',
        caseId: 'case-ru-001',
        issuedByName: 'Д-р Ашок Сетх',
        issuedByRole: 'Лечащий врач',
        locale: 'ru',
        bodyLines: [
          'Пациент допущен к международному авиаперелёту без кислородной поддержки.',
        ],
      });

      expect(ruPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(validateUploadBuffer(ruPdf, 'ftf-ru.pdf', 'application/pdf').valid).toBe(true);
      const ruText = extractTextFromPdfBuffer(ruPdf).join('\n');
      expect(ruText).toContain('Иван Петрович Смирнов');
      expect(ruText).toContain('Россия');
      expect(ruText).toContain('Пациент допущен к международному авиаперелёту');
      expect(ruText).toContain('Fit-to-Fly Certificate');
    });
  });

  describe('UTF-8 BOM CSV Export & Localized Campaign Dispatch', () => {
    it('prepends UTF-8 BOM to csvResponse while preserving Uzbek & Russian characters', async () => {
      const csv = generateCSV(
        ['Name', 'Country', 'Notes'],
        [
          ['Azizbek Karimov', 'Oʻzbekiston', 'Kardiologiya maslahati'],
          ['Елена Смирнова', 'Россия', 'Онкологическое обследование'],
        ]
      );
      const res = csvResponse(csv, 'cis-patients.csv');
      const bytes = new Uint8Array(await res.arrayBuffer());

      expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      const utf8Text = Buffer.from(bytes.slice(3)).toString('utf8');
      expect(utf8Text).toContain('Oʻzbekiston');
      expect(utf8Text).toContain('Елена Смирнова');
    });

    it('resolves per-recipient Uzbek and Russian email template variants in dispatchCampaignToRecipients', async () => {
      expect(getTemplateBaseKey('International Patient Welcome (UZ)')).toBe(
        'international patient welcome'
      );

      mockPrismaEmailTemplateFindMany.mockResolvedValueOnce([
        {
          name: 'International Patient Welcome',
          locale: 'en',
          subject: 'Welcome {{fullName}}',
          body: '<p>Hello {{fullName}}</p>',
        },
        {
          name: 'International Patient Welcome (UZ)',
          locale: 'uz',
          subject: 'Xush kelibsiz {{fullName}}',
          body: '<p>Assalomu alaykum {{fullName}}</p>',
        },
        {
          name: 'International Patient Welcome (RU)',
          locale: 'ru',
          subject: 'Добро пожаловать {{fullName}}',
          body: '<p>Здравствуйте {{fullName}}</p>',
        },
      ]);
      mockPrismaNotificationCreateMany.mockResolvedValueOnce({ count: 2 });
      mockPrismaEmailCampaignUpdate.mockResolvedValueOnce({
        id: 'camp-i18n-1',
        status: 'SENT',
        sentCount: 2,
      });

      await dispatchCampaignToRecipients(
        'camp-i18n-1',
        {
          name: 'International Patient Welcome',
          locale: 'en',
          category: 'onboarding',
          subject: 'Welcome {{fullName}}',
          body: '<p>Hello {{fullName}}</p>',
        },
        'PATIENT',
        new Date('2026-12-05T10:00:00Z'),
        [
          {
            id: 'u-uz',
            fullName: 'Azizbek',
            email: 'aziz@example.uz',
            role: 'PATIENT',
            preferredLocale: 'uz',
            patient: { nationality: 'Uzbekistan', cases: [] },
          },
          {
            id: 'u-ru',
            fullName: 'Елена',
            email: 'elena@example.ru',
            role: 'PATIENT',
            preferredLocale: 'ru',
            patient: { nationality: 'Russia', cases: [] },
          },
        ]
      );

      expect(mockPrismaNotificationCreateMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            userId: 'u-uz',
            title: 'Xush kelibsiz Azizbek',
            body: '<p>Assalomu alaykum Azizbek</p>',
          }),
          expect.objectContaining({
            userId: 'u-ru',
            title: 'Добро пожаловать Елена',
            body: '<p>Здравствуйте Елена</p>',
          }),
        ],
      });
    });
  });
});
