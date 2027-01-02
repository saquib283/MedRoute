/**
 * Afzal Healthcare — Clinical Certificate PDF Generator, Document Verification,
 * Hospital Certificate Issuance & Fit-to-Fly Clearance Service
 */

import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Prisma, type DocumentCategory } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { normalizeLocale, type AppLocale } from '@/i18n/config';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCTOR_CLINICAL_DOCUMENT_CATEGORIES,
  SSR_ASSISTANCE_CODES,
} from '@/lib/constants';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  fitToFlyChecklistSchema,
  validateFitToFlySafetyChecklist,
  type FitToFlyChecklistPayload,
  type FollowUpMilestone,
  type TravelLogisticsPayload,
  type TreatmentPlanPayload,
} from '@/lib/validation/lifecycle-schemas';
import { safeDecryptString } from '@/lib/services/phi.service';
import {
  authorizeCaseClinicalAccess,
  evaluateCaseStatusTransition,
  type ClinicalCaseRecord,
  type ServiceResult,
} from '@/lib/services/clinical-pathway.service';
import {
  removeStoredFile,
  saveGeneratedBuffer,
  saveValidatedUpload,
} from '@/lib/services/document-storage.service';

export const MANAGER_ISSUE_CATEGORIES = [
  'VISA_INVITATION_LETTER',
  'PROFORMA_INVOICE',
  'MEDICAL_OPINION',
  'FRRO_REGISTRATION',
] as const;

export const DOCTOR_ISSUE_CATEGORIES = [
  'DISCHARGE_SUMMARY',
  'MEDICAL_OPINION',
  'PRESCRIPTION',
  'MEDICAL_REPORT',
] as const;

export const ALL_ISSUE_CATEGORIES = [
  'VISA_INVITATION_LETTER',
  'PROFORMA_INVOICE',
  'MEDICAL_OPINION',
  'FRRO_REGISTRATION',
  'DISCHARGE_SUMMARY',
  'PRESCRIPTION',
  'MEDICAL_REPORT',
] as const;

type IssuableCategory = (typeof ALL_ISSUE_CATEGORIES)[number];
type CertificateCategory = IssuableCategory | 'FIT_TO_FLY_CERTIFICATE';

const CATEGORY_STEP_ACTION_MAP: Partial<Record<IssuableCategory, string[]>> = {
  VISA_INVITATION_LETTER: ['ISSUE_VIL'],
  PROFORMA_INVOICE: ['ISSUE_PROFORMA'],
  DISCHARGE_SUMMARY: ['DISCHARGE_SUMMARY'],
};

const verifyDocumentSchema = z.object({
  verificationStatus: z.enum(['VERIFIED', 'REJECTED']),
  verificationNotes: z.string().max(1000).nullable().optional(),
});

const upsertFitToFlySchema = z.object({
  isCleared: z.boolean(),
  restrictions: z.string().max(2000).nullable().optional(),
  reEvalDate: z.string().nullable().optional(),
  checklist: fitToFlyChecklistSchema.nullable().optional(),
  ssrCode: z
    .union([z.enum(SSR_ASSISTANCE_CODES), z.literal('')])
    .nullable()
    .optional()
    .transform((val) => (val === '' ? null : val)),
  requiresMedif: z.boolean().optional(),
  flightNumber: z.string().trim().max(64).nullable().optional(),
  departureDate: z.string().nullable().optional(),
});

export interface CertificatePdfInput {
  title: string;
  category: string;
  patientName: string;
  nationality?: string | null;
  caseId: string;
  issuedByName: string;
  issuedByRole: string;
  issuedAt?: Date;
  locale?: AppLocale | string | null;
  bodyLines: string[];
}

export interface VerifyDocumentParams {
  documentId: string;
  verificationStatus: unknown;
  verificationNotes?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface FitToFlyCertificateMeta {
  checklist?: FitToFlyChecklistPayload | null;
  ssrCode?: string | null;
  requiresMedif?: boolean;
  flightNumber?: string | null;
  departureDate?: Date | string | null;
}

export interface IssueCaseDocumentParams {
  caseId: string;
  category: unknown;
  file?: File | null;
  notes?: unknown;
  locale?: string | null;
  fitToFlyMeta?: FitToFlyCertificateMeta;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface UpsertFitToFlyParams {
  caseId: string;
  isCleared: unknown;
  restrictions?: unknown;
  reEvalDate?: unknown;
  checklist?: unknown;
  ssrCode?: unknown;
  requiresMedif?: unknown;
  flightNumber?: unknown;
  departureDate?: unknown;
  file?: File | null;
  actor: { userId: string; role: string; ipAddress?: string };
}

interface CertificateLocaleCopy {
  headerBanner: string;
  categoryLabel: string;
  caseIdLabel: string;
  patientNameLabel: string;
  nationalityLabel: string;
  defaultNationality: string;
  issuedByLabel: string;
  issuedDateLabel: string;
  footerText: string;
  pageLabel: string;
  categoryTitles: Partial<Record<CertificateCategory, string>>;
}

const CERTIFICATE_LOCALE_COPY: Record<AppLocale, CertificateLocaleCopy> = {
  en: {
    headerBanner: 'AFZAL HEALTHCARE — OFFICIAL CLINICAL CERTIFICATE',
    categoryLabel: 'Category',
    caseIdLabel: 'Case ID',
    patientNameLabel: 'Patient Name',
    nationalityLabel: 'Nationality',
    defaultNationality: 'International',
    issuedByLabel: 'Issued By',
    issuedDateLabel: 'Issuance Date (UTC)',
    footerText: 'Verified by Afzal Healthcare Clinical Operations Portal',
    pageLabel: 'Page',
    categoryTitles: DOCUMENT_CATEGORY_LABELS as Partial<Record<CertificateCategory, string>>,
  },
  uz: {
    headerBanner: 'AFZAL HEALTHCARE — RASMIY TIBBIY SERTIFIKAT (CLINICAL CERTIFICATE)',
    categoryLabel: 'Toifa',
    caseIdLabel: 'Ish raqami',
    patientNameLabel: 'Bemor F.I.Sh.',
    nationalityLabel: 'Fuqaroligi',
    defaultNationality: 'Xalqaro',
    issuedByLabel: 'Kim tomonidan berilgan',
    issuedDateLabel: 'Berilgan sana (UTC)',
    footerText: 'Afzal Healthcare Klinik Operatsiyalar Portali tomonidan tasdiqlangan',
    pageLabel: 'Sahifa',
    categoryTitles: {
      VISA_INVITATION_LETTER: 'Rasmiy Viza Taklif Xati (Visa Invitation Letter / VIL)',
      PROFORMA_INVOICE: 'Pro-Forma Davolash Xarajatlari Smetasi (Pro-Forma Invoice)',
      MEDICAL_OPINION: 'Mutaxassis Tibbiy Xulosasi (Medical Opinion)',
      FRRO_REGISTRATION: 'FRRO Roʻyxatga Olish va Form C Sertifikati (FRRO Registration)',
      FIT_TO_FLY_CERTIFICATE: 'Parvozga Yaroqlilik Tibbiy Sertifikati (Fit-to-Fly Certificate)',
      DISCHARGE_SUMMARY: 'Kasalxonadan Chiqish Xulosasi (Discharge Summary)',
      PRESCRIPTION: 'Ambulator Dori Retsepti (Prescription)',
      MEDICAL_REPORT: 'Klinik Diagnostika Hisoboti (Medical Report)',
    },
  },
  ru: {
    headerBanner: 'AFZAL HEALTHCARE — ОФИЦИАЛЬНЫЙ МЕДИЦИНСКИЙ СЕРТИФИКАТ',
    categoryLabel: 'Категория',
    caseIdLabel: 'Номер дела',
    patientNameLabel: 'Пациент',
    nationalityLabel: 'Гражданство',
    defaultNationality: 'Международный',
    issuedByLabel: 'Кем выдано',
    issuedDateLabel: 'Дата выдачи (UTC)',
    footerText: 'Подтверждено клиническим порталом Afzal Healthcare',
    pageLabel: 'Стр.',
    categoryTitles: {
      VISA_INVITATION_LETTER:
        'Официальное приглашение на медицинскую визу (Visa Invitation Letter / VIL)',
      PROFORMA_INVOICE: 'Предварительная смета лечения (Pro-Forma Invoice)',
      MEDICAL_OPINION: 'Заключение врача-специалиста (Medical Opinion)',
      FRRO_REGISTRATION: 'Регистрация FRRO и сертификат Form C (FRRO Registration)',
      FIT_TO_FLY_CERTIFICATE:
        'Медицинский допуск к перелёту (Fit-to-Fly Certificate)',
      DISCHARGE_SUMMARY: 'Выписной эпикриз стационара (Discharge Summary)',
      PRESCRIPTION: 'Амбулаторный лекарственный рецепт (Prescription)',
      MEDICAL_REPORT: 'Клиническое диагностическое заключение (Medical Report)',
    },
  },
};

let cachedFontPair: { regular: Buffer; bold: Buffer } | null = null;

function resolveFontFilePath(fileName: 'DejaVuSans.ttf' | 'DejaVuSans-Bold.ttf'): string {
  const cwdCandidate = path.join(
    process.cwd(),
    'node_modules',
    'dejavu-fonts-ttf',
    'ttf',
    fileName
  );
  if (fs.existsSync(cwdCandidate)) {
    return cwdCandidate;
  }
  const pkgDir = path.dirname(require.resolve('dejavu-fonts-ttf/package.json'));
  return path.join(pkgDir, 'ttf', fileName);
}

function getEmbeddedDejaVuFonts(): { regular: Buffer; bold: Buffer } {
  if (cachedFontPair) return cachedFontPair;
  cachedFontPair = {
    regular: fs.readFileSync(resolveFontFilePath('DejaVuSans.ttf')),
    bold: fs.readFileSync(resolveFontFilePath('DejaVuSans-Bold.ttf')),
  };
  return cachedFontPair;
}

/**
 * Remove control chars and unsupported surrogate-pair symbols while preserving all Latin,
 * Uzbek Extended (`Oʻ`, `Gʻ`), and Russian Cyrillic glyphs supported by DejaVu Sans.
 */
function sanitizePdfUnicodeText(text: string): string {
  return String(text ?? '')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
    .replace(/[\uD800-\uDFFF]/g, '');
}

function measureWidthSafe(text: string, font: PDFFont, fontSize: number): number {
  try {
    return font.widthOfTextAtSize(text, fontSize);
  } catch {
    return text.length * fontSize * 0.6;
  }
}

function wrapUnicodeLineByWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = sanitizePdfUnicodeText(text).trim();
  if (!clean) return [''];

  const words = clean.split(/\s+/);
  const wrapped: string[] = [];
  let current = '';

  const pushOversizedToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      const candidate = `${chunk}${ch}`;
      if (chunk && measureWidthSafe(candidate, font, fontSize) > maxWidth) {
        wrapped.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) current = chunk;
  };

  for (const word of words) {
    if (!current) {
      if (measureWidthSafe(word, font, fontSize) > maxWidth) {
        pushOversizedToken(word);
      } else {
        current = word;
      }
      continue;
    }

    const candidate = `${current} ${word}`;
    if (measureWidthSafe(candidate, font, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      wrapped.push(current);
      current = '';
      if (measureWidthSafe(word, font, fontSize) > maxWidth) {
        pushOversizedToken(word);
      } else {
        current = word;
      }
    }
  }
  if (current) wrapped.push(current);
  return wrapped;
}

/**
 * Legacy helper retained for ASCII string escaping reference.
 */
export function escapePdfText(text: string): string {
  const ascii = text.replace(/[^\x20-\x7E]/g, '?');
  return ascii
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generate a Unicode-capable A4 PDF clinical certificate using pdf-lib + fontkit
 * with embedded DejaVu Sans fonts supporting English, Uzbek Latin (Oʻ/Gʻ), and Russian Cyrillic.
 */
export async function generateClinicalCertificatePdf(
  input: CertificatePdfInput
): Promise<Buffer> {
  const locale = normalizeLocale(input.locale ?? 'en');
  const labels = CERTIFICATE_LOCALE_COPY[locale];
  const issuedAt = (input.issuedAt ?? new Date()).toISOString();

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const fontBytes = getEmbeddedDejaVuFonts();
  const regularFont = await pdfDoc.embedFont(fontBytes.regular, { subset: true });
  const boldFont = await pdfDoc.embedFont(fontBytes.bold, { subset: true });

  const resolvedTitle =
    locale === 'en'
      ? input.title
      : labels.categoryTitles[input.category as IssuableCategory] || input.title;

  pdfDoc.setTitle(sanitizePdfUnicodeText(resolvedTitle));
  pdfDoc.setCreator('Afzal Healthcare — MediRoute India');
  pdfDoc.setProducer('Afzal Healthcare Clinical Operations Portal');

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 48;
  const maxWidth = pageWidth - marginX * 2;
  const inkDark = rgb(0.06, 0.09, 0.16);
  const inkMuted = rgb(0.28, 0.34, 0.42);
  const accentBrand = rgb(0.05, 0.45, 0.42);
  const dividerColor = rgb(0.82, 0.86, 0.9);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 54;

  const drawSafe = (
    targetPage: typeof page,
    rawText: string,
    opts: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> }
  ) => {
    const safe = sanitizePdfUnicodeText(rawText);
    try {
      targetPage.drawText(safe, opts);
    } catch {
      const stripped = safe.replace(/[^\u0020-\u00FF\u02BB\u0400-\u04FF\u2010-\u2027]/g, '?');
      targetPage.drawText(stripped, opts);
    }
  };

  // Header banner + document title
  for (const bannerLine of wrapUnicodeLineByWidth(labels.headerBanner, boldFont, 13, maxWidth)) {
    drawSafe(page, bannerLine, {
      x: marginX,
      y: cursorY,
      size: 13,
      font: boldFont,
      color: accentBrand,
    });
    cursorY -= 19;
  }

  cursorY -= 4;
  for (const titleLine of wrapUnicodeLineByWidth(resolvedTitle, boldFont, 12, maxWidth)) {
    drawSafe(page, titleLine, {
      x: marginX,
      y: cursorY,
      size: 12,
      font: boldFont,
      color: inkDark,
    });
    cursorY -= 18;
  }

  cursorY -= 6;
  const metaRows: string[] = [
    `${labels.categoryLabel}: ${input.category}`,
    `${labels.caseIdLabel}: ${input.caseId}`,
    `${labels.patientNameLabel}: ${input.patientName}`,
    `${labels.nationalityLabel}: ${input.nationality || labels.defaultNationality}`,
    `${labels.issuedByLabel}: ${input.issuedByName} (${input.issuedByRole})`,
    `${labels.issuedDateLabel}: ${issuedAt}`,
  ];

  for (const row of metaRows) {
    for (const wrappedMeta of wrapUnicodeLineByWidth(row, regularFont, 10, maxWidth)) {
      drawSafe(page, wrappedMeta, {
        x: marginX,
        y: cursorY,
        size: 10,
        font: regularFont,
        color: inkDark,
      });
      cursorY -= 15;
    }
  }

  cursorY -= 6;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1,
    color: dividerColor,
  });
  cursorY -= 18;

  // Body lines with automatic multi-page pagination
  for (const rawLine of input.bodyLines) {
    const wrappedLines = wrapUnicodeLineByWidth(rawLine, regularFont, 10, maxWidth);
    for (const line of wrappedLines) {
      if (cursorY < 76) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - 56;
      }
      drawSafe(page, line, {
        x: marginX,
        y: cursorY,
        size: 10,
        font: regularFont,
        color: inkDark,
      });
      cursorY -= 15;
    }
    cursorY -= 3;
  }

  const totalPages = pdfDoc.getPageCount();
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: marginX, y: 52 },
      end: { x: pageWidth - marginX, y: 52 },
      thickness: 0.75,
      color: dividerColor,
    });
    drawSafe(p, labels.footerText, {
      x: marginX,
      y: 36,
      size: 8.5,
      font: regularFont,
      color: inkMuted,
    });
    const pageNumText = `${labels.pageLabel} ${idx + 1} / ${totalPages}`;
    const numWidth = measureWidthSafe(pageNumText, regularFont, 8.5);
    drawSafe(p, pageNumText, {
      x: pageWidth - marginX - numWidth,
      y: 36,
      size: 8.5,
      font: regularFont,
      color: inkMuted,
    });
  });

  const savedBytes = await pdfDoc.save({ useObjectStreams: false });
  return Buffer.from(savedBytes);
}

function formatIsoDateShort(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const dt = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function buildInitialFollowUpMilestones(baseDate: Date): FollowUpMilestone[] {
  const dayMs = 24 * 60 * 60 * 1000;
  return [
    {
      milestone: 'DAY_7',
      dueAt: new Date(baseDate.getTime() + 7 * dayMs).toISOString(),
      status: 'PENDING',
    },
    {
      milestone: 'DAY_30',
      dueAt: new Date(baseDate.getTime() + 30 * dayMs).toISOString(),
      status: 'PENDING',
    },
    {
      milestone: 'DAY_90',
      dueAt: new Date(baseDate.getTime() + 90 * dayMs).toISOString(),
      status: 'PENDING',
    },
  ];
}

function buildEnrichedCertificateBodyLines(params: {
  category: CertificateCategory;
  patientName: string;
  nationality: string | null | undefined;
  notes: string | null;
  targetCase: ClinicalCaseRecord;
  fitToFlyMeta?: FitToFlyCertificateMeta;
  locale?: AppLocale;
}): string[] {
  const { category, patientName, nationality, notes, targetCase, fitToFlyMeta } = params;
  const locale: AppLocale = params.locale ?? 'en';
  const originLabel = nationality ? ` (${nationality})` : '';

  const lbl =
    locale === 'uz'
      ? {
          hospital: 'Klinika',
          specialist: 'Davolovchi mutaxassis',
          passport: 'Bemor pasporti',
          expiry: 'Amal qilish muddati',
          diagnosis: 'Klinik tashxis',
          finalDiagnosis: 'Yakuniy tashxis',
          procedure: 'Tavsiya etilgan muolaja',
          performedProcedure: 'Bajarilgan muolaja',
          notes: 'Klinik / Koordinator izohlari',
          onFile: 'Bazada mavjud',
        }
      : locale === 'ru'
        ? {
            hospital: 'Клиника',
            specialist: 'Лечащий специалист',
            passport: 'Паспорт пациента',
            expiry: 'Срок действия',
            diagnosis: 'Клинический диагноз',
            finalDiagnosis: 'Заключительный диагноз',
            procedure: 'Рекомендуемое вмешательство',
            performedProcedure: 'Выполненная процедура',
            notes: 'Примечания врача / координатора',
            onFile: 'В деле',
          }
        : {
            hospital: 'Hospital',
            specialist: 'Treating Specialist',
            passport: 'Patient Passport No',
            expiry: 'Expiry',
            diagnosis: 'Clinical Diagnosis',
            finalDiagnosis: 'Final Diagnosis',
            procedure: 'Proposed Procedure',
            performedProcedure: 'Procedure Performed',
            notes: 'Clinical / Coordinator Notes',
            onFile: 'On File',
          };

  const hospital = targetCase.hospital ?? null;
  const primaryDoctor = targetCase.primaryDoctor ?? null;
  const treatmentPlan =
    targetCase.treatmentPlan && typeof targetCase.treatmentPlan === 'object'
      ? (targetCase.treatmentPlan as unknown as TreatmentPlanPayload)
      : null;
  const travelLogistics =
    targetCase.travelLogistics && typeof targetCase.travelLogistics === 'object'
      ? (targetCase.travelLogistics as unknown as TravelLogisticsPayload)
      : null;

  const hospitalLine = hospital
    ? `${lbl.hospital}: ${hospital.name}${hospital.accreditation ? ` (${hospital.accreditation})` : ''}${hospital.city ? ` - ${hospital.city}` : ''}`
    : null;

  const doctorLine = primaryDoctor
    ? `${lbl.specialist}: ${formatDoctorDisplayName(primaryDoctor.fullName)}${primaryDoctor.specialisation?.name ? ` (${primaryDoctor.specialisation.name})` : ''}`
    : null;

  const decryptedPatientPassport = safeDecryptString(targetCase.patient.passportNo);
  const hasDecryptedPassport =
    Boolean(decryptedPatientPassport) && decryptedPatientPassport !== '[DECRYPTION_ERROR]';
  const passportExpiryStr = formatIsoDateShort(targetCase.patient.passportExpiry);

  const lines: string[] = [];

  if (category === 'VISA_INVITATION_LETTER') {
    if (locale === 'uz') {
      lines.push(
        `Ushbu rasmiy Viza Taklif Xati (Visa Invitation Letter / VIL) ${patientName}${originLabel} uchun tibbiy safar homiyligini tasdiqlaydi.`,
        'Bemor Afzal Healthcare hamkor klinikasi nazorati ostida ixtisoslashgan klinik koʻrik va davolanishga rejalashtirilgan.'
      );
    } else if (locale === 'ru') {
      lines.push(
        `Настоящее официальное приглашение (Visa Invitation Letter / VIL) подтверждает медицинское спонсорство поездки для ${patientName}${originLabel}.`,
        'Пациент направлен на специализированную диагностику и лечение под наблюдением клиники-партнёра Afzal Healthcare.'
      );
    } else {
      lines.push(
        `This official Visa Invitation Letter (VIL) confirms medical travel sponsorship for ${patientName}${originLabel}.`,
        'The patient is scheduled for specialized clinical evaluation and treatment under Afzal Healthcare partner hospital supervision.'
      );
    }
    if (hospitalLine) {
      lines.push(
        travelLogistics?.frroNumber
          ? `${hospitalLine} | FRRO Ref: ${travelLogistics.frroNumber}`
          : hospitalLine
      );
    }
    if (hasDecryptedPassport) {
      lines.push(
        `${lbl.passport}: ${decryptedPatientPassport}${passportExpiryStr ? ` | ${lbl.expiry}: ${passportExpiryStr}` : ''} | Visa Category: MED`
      );
    }
    if (Array.isArray(travelLogistics?.attendants)) {
      travelLogistics.attendants.slice(0, 2).forEach((att, idx) => {
        const attPassport = safeDecryptString(att.passportNo);
        const cleanAttPassport =
          attPassport && attPassport !== '[DECRYPTION_ERROR]' ? attPassport : lbl.onFile;
        lines.push(
          `MED-X Attendant ${idx + 1}: ${att.fullName} | ${cleanAttPassport} | ${att.relation}`
        );
      });
    }
    if (doctorLine) lines.push(doctorLine);
    if (treatmentPlan?.diagnosis) {
      lines.push(`${lbl.diagnosis}: ${treatmentPlan.diagnosis}`);
    }
    if (treatmentPlan?.procedureName) {
      lines.push(`${lbl.procedure}: ${treatmentPlan.procedureName}`);
    }
    if (
      treatmentPlan &&
      (treatmentPlan.hospitalLosDays !== undefined ||
        treatmentPlan.recoveryStayDays !== undefined)
    ) {
      if (locale === 'uz') {
        lines.push(
          `Taxminiy muddat: ${treatmentPlan.hospitalLosDays ?? 0} kun statsionar + ${treatmentPlan.recoveryStayDays ?? 0} kun reabilitatsiya`
        );
      } else if (locale === 'ru') {
        lines.push(
          `Ожидаемый срок пребывания: ${treatmentPlan.hospitalLosDays ?? 0} дн. в стационаре + ${treatmentPlan.recoveryStayDays ?? 0} дн. восстановления`
        );
      } else {
        lines.push(
          `Estimated Stay Window: ${treatmentPlan.hospitalLosDays ?? 0} inpatient day(s) + ${treatmentPlan.recoveryStayDays ?? 0} recovery day(s)`
        );
      }
    }
  } else if (category === 'FRRO_REGISTRATION') {
    if (locale === 'uz') {
      lines.push(
        `${patientName}${originLabel} uchun FRRO tibbiy viza roʻyxatga olish va majburiy Form C qoʻllab-quvvatlash sertifikati.`,
        'Hindistonda statsionar/ambulator davolanish davom etayotganini tasdiqlaydi.'
      );
    } else if (locale === 'ru') {
      lines.push(
        `Свидетельство регистрации медицинской визы FRRO и обязательной формы Form C для ${patientName}${originLabel}.`,
        'Подтверждает прохождение стационарного или амбулаторного лечения в Индии.'
      );
    } else {
      lines.push(
        `FRRO Medical Visa Registration & Statutory Form C Support Certificate for ${patientName}${originLabel}.`,
        'Confirms ongoing inpatient/outpatient clinical care in India.'
      );
    }
    if (hospitalLine) lines.push(hospitalLine);
    if (hasDecryptedPassport) {
      lines.push(
        `${lbl.passport}: ${decryptedPatientPassport}${passportExpiryStr ? ` | ${lbl.expiry}: ${passportExpiryStr}` : ''}`
      );
    }
    if (travelLogistics?.visaNumber || travelLogistics?.visaExpiryDate) {
      lines.push(
        `Medical Visa No: ${travelLogistics.visaNumber || lbl.onFile}${travelLogistics.visaExpiryDate ? ` | ${lbl.expiry}: ${travelLogistics.visaExpiryDate.slice(0, 10)}` : ''}`
      );
    }
    if (travelLogistics?.frroNumber || travelLogistics?.formCSubmittedAt) {
      lines.push(
        `FRRO / Form C Filing: ${travelLogistics.frroNumber || 'Submitted'}${travelLogistics.formCSubmittedAt ? ` | Form C Timestamp: ${travelLogistics.formCSubmittedAt}` : ''}`
      );
    }
    if (Array.isArray(travelLogistics?.attendants)) {
      travelLogistics.attendants.slice(0, 2).forEach((att, idx) => {
        const attPassport = safeDecryptString(att.passportNo);
        const cleanAttPassport =
          attPassport && attPassport !== '[DECRYPTION_ERROR]' ? attPassport : lbl.onFile;
        lines.push(
          `MED-X Attendant ${idx + 1}: ${att.fullName} | ${cleanAttPassport} | ${att.relation}`
        );
      });
    }
    if (doctorLine) lines.push(doctorLine);
  } else if (category === 'PROFORMA_INVOICE') {
    if (locale === 'uz') {
      lines.push(`${patientName}${originLabel} uchun rasmiy Pro-Forma davolash xarajatlari smetasi.`);
    } else if (locale === 'ru') {
      lines.push(`Официальная предварительная смета (Pro-Forma) на лечение для ${patientName}${originLabel}.`);
    } else {
      lines.push(
        `Official Pro-Forma Treatment Cost Estimate issued for ${patientName}${originLabel}.`
      );
    }
    if (hospitalLine) lines.push(hospitalLine);
    if (doctorLine) lines.push(doctorLine);
    if (treatmentPlan) {
      lines.push(`${lbl.diagnosis}: ${treatmentPlan.diagnosis}`);
      lines.push(`${lbl.procedure}: ${treatmentPlan.procedureName}`);
      lines.push(
        locale === 'uz'
          ? `Taxminiy muddat: ${treatmentPlan.hospitalLosDays} kun klinika + ${treatmentPlan.recoveryStayDays} kun tiklanish mehmonxonasi`
          : locale === 'ru'
            ? `Ожидаемое пребывание: ${treatmentPlan.hospitalLosDays} дн. в клинике + ${treatmentPlan.recoveryStayDays} дн. в отеле`
            : `Estimated Stay: ${treatmentPlan.hospitalLosDays} hospital day(s) + ${treatmentPlan.recoveryStayDays} recovery hotel day(s)`
      );
      lines.push(
        `All-In Cost Estimate: ${treatmentPlan.currency || 'USD'} ${Number(treatmentPlan.estimatedCostUsd || 0).toFixed(2)}`
      );
      if (treatmentPlan.inclusions?.length) {
        lines.push(`Package Inclusions: ${treatmentPlan.inclusions.join('; ')}`);
      }
      if (treatmentPlan.exclusions?.length) {
        lines.push(`Package Exclusions: ${treatmentPlan.exclusions.join('; ')}`);
      }
    } else {
      lines.push(
        locale === 'uz'
          ? 'Muolaja, statsionar parvarishi va koordinator hamrohligi xarajatlarini qamrab oladi.'
          : locale === 'ru'
            ? 'Покрывает расчётную стоимость процедуры, пребывания в стационаре и сопровождения координатора.'
            : 'Covers estimated procedural, inpatient accommodation, and clinical coordinator support.'
      );
    }
  } else if (category === 'DISCHARGE_SUMMARY') {
    lines.push(
      locale === 'uz'
        ? `${patientName}${originLabel} uchun rasmiy Kasalxonadan Chiqish Xulosasi va keyingi kuzatuv yoʻriqnomasi.`
        : locale === 'ru'
          ? `Официальный выписной эпикриз и план дальнейшего наблюдения для ${patientName}${originLabel}.`
          : `Official Hospital Discharge Summary & Continuum of Care Handover for ${patientName}${originLabel}.`
    );
    if (hospitalLine) lines.push(hospitalLine);
    if (doctorLine) lines.push(doctorLine);
    if (treatmentPlan?.diagnosis) {
      lines.push(`${lbl.finalDiagnosis}: ${treatmentPlan.diagnosis}`);
    }
    if (treatmentPlan?.procedureName) {
      lines.push(`${lbl.performedProcedure}: ${treatmentPlan.procedureName}`);
    }
    if (locale === 'uz') {
      lines.push(
        'Dori-darmonlar (Discharge Medications): Ambulator retsept boʻyicha buyurilgan dori rejimiga qatʼiy rioya qiling.',
        'Jarohat parvarishi va rejim (Wound Care): Jarrohlik sohasini toza va quruq tuting; shifokor koʻrigigacha ogʻir yuk koʻtarmang.',
        'Shoshilinch ogohlantiruvchi belgilar (Red-Flag): Isitma >38°C, qon ketish, koʻkrak ogʻrigʻi yoki nafas qisilishida 24/7 koordinatorga zudlik bilan murojaat qiling.',
        'Kuzatuv jadvali: Afzal Healthcare portali orqali 7-, 30- va 90-kun masofaviy tibbiy koʻriklar.'
      );
    } else if (locale === 'ru') {
      lines.push(
        'Назначенная терапия (Discharge Medications): Строго соблюдайте схему приёма препаратов согласно выписному рецепту.',
        'Уход за раной и режим (Wound Care): Поддерживайте чистоту и сухость области вмешательства; избегайте физических нагрузок до осмотра.',
        'Тревожные симптомы (Red-Flag): При температуре >38°C, кровотечении, боли в груди или одышке немедленно обратитесь за помощью или позвоните координатору 24/7.',
        'График наблюдения: Обязательные телемедицинские осмотры на 7-й, 30-й и 90-й день через портал Afzal Healthcare.'
      );
    } else {
      lines.push(
        'Discharge Medications: Continue prescribed post-procedure regimen strictly per outpatient prescription.',
        'Wound Care & Activity Instructions: Keep surgical/procedural site clean and dry; avoid heavy lifting until specialist review.',
        'Emergency Red-Flag Symptoms: Seek urgent medical care or contact 24/7 coordinator helpline for fever >38C, active bleeding, chest pain, dyspnea, or acute swelling.',
        'Continuum Follow-Up Schedule: Mandatory Day-7, Day-30, and Day-90 remote recovery check-ins via Afzal Healthcare portal.'
      );
    }
  } else if (category === 'FIT_TO_FLY_CERTIFICATE') {
    const existingFtf = targetCase.fitToFlyClearance;
    const ssrCode = fitToFlyMeta?.ssrCode ?? existingFtf?.ssrCode ?? 'NONE';
    const requiresMedif =
      fitToFlyMeta?.requiresMedif ?? existingFtf?.requiresMedif ?? false;
    const flightNumber =
      fitToFlyMeta?.flightNumber ??
      existingFtf?.flightNumber ??
      travelLogistics?.departureFlightNo ??
      null;
    const departureDateStr = formatIsoDateShort(
      fitToFlyMeta?.departureDate ??
        existingFtf?.departureDate ??
        travelLogistics?.departureAt ??
        null
    );
    const checklist =
      fitToFlyMeta?.checklist ??
      (existingFtf?.checklist && typeof existingFtf.checklist === 'object'
        ? (existingFtf.checklist as unknown as FitToFlyChecklistPayload)
        : null);

    lines.push(
      locale === 'uz'
        ? `${patientName}${originLabel} uchun Parvozga Yaroqlilik Tibbiy Sertifikati (Fit-to-Fly Certificate).`
        : locale === 'ru'
          ? `Медицинский допуск к перелёту (Fit-to-Fly Certificate) для ${patientName}${originLabel}.`
          : `Medical Fit-to-Fly Clearance Certificate for ${patientName}${originLabel}.`,
      locale === 'uz'
        ? 'Klinik koʻrik bemor koʻrsatilgan cheklovlarga rioya qilgan holda tijorat aviaparvoziga yaroqli ekanini tasdiqlaydi.'
        : locale === 'ru'
          ? 'Клинический осмотр подтверждает пригодность пациента к коммерческому авиаперелёту с учётом указанных ограничений.'
          : 'Clinical examination confirms the patient meets fitness criteria for commercial air travel subject to listed restrictions.'
    );
    if (hospitalLine) lines.push(hospitalLine);
    if (doctorLine) lines.push(doctorLine);
    if (hasDecryptedPassport) {
      lines.push(
        `${lbl.passport}: ${decryptedPatientPassport}${passportExpiryStr ? ` | ${lbl.expiry}: ${passportExpiryStr}` : ''}`
      );
    }
    lines.push(
      `Airline SSR Assistance Code: ${ssrCode}`,
      `IATA MEDIF Airline Clearance (48-72h Pre-Departure): ${requiresMedif ? 'REQUIRED (MEDIF)' : 'NOT REQUIRED'}`
    );
    if (flightNumber || departureDateStr) {
      lines.push(
        `Outbound Flight: ${flightNumber || 'TBD'}${departureDateStr ? ` | Departure Date: ${departureDateStr}` : ''}`
      );
    }
    if (checklist) {
      lines.push(
        `IATA Physiological Safety Checklist: Wound=${checklist.woundStable ? 'PASS' : 'FAIL'}, CabinGas=${checklist.noTrappedGasRisk ? 'PASS' : 'FAIL'}, CardioResp=${checklist.cardioRespiratoryStable ? 'PASS' : 'FAIL'}, Hb=${checklist.hemoglobinCleared ? 'PASS' : 'FAIL'}, DVT=${checklist.dvtProphylaxisPlan ? 'PASS' : 'FAIL'}`
      );
    }
  } else if (category === 'MEDICAL_OPINION') {
    lines.push(
      locale === 'uz'
        ? `${patientName}${originLabel} uchun rasmiy Mutaxassis Tibbiy Xulosasi.`
        : locale === 'ru'
          ? `Официальное медицинское заключение специалиста для ${patientName}${originLabel}.`
          : `Official Hospital Medical Opinion summary issued for ${patientName}${originLabel}.`,
      locale === 'uz'
        ? 'Tayinlangan mutaxassislar jamoasi tomonidan klinik hujjatlar koʻrib chiqilgach tayyorlandi.'
        : locale === 'ru'
          ? 'Подготовлено профильной медицинской комиссией после изучения клинических данных.'
          : 'Prepared following clinical record review by the assigned specialist team.'
    );
    if (hospitalLine) lines.push(hospitalLine);
    if (doctorLine) lines.push(doctorLine);
  } else if (category === 'PRESCRIPTION') {
    lines.push(
      locale === 'uz'
        ? `${patientName}${originLabel} uchun rasmiy Ambulator Dori Retsepti.`
        : locale === 'ru'
          ? `Официальный амбулаторный рецепт при выписке для ${patientName}${originLabel}.`
          : `Official Outpatient Discharge & Medication Prescription for ${patientName}${originLabel}.`
    );
    if (doctorLine) lines.push(doctorLine);
  } else {
    lines.push(
      locale === 'uz'
        ? `${patientName}${originLabel} uchun rasmiy Klinik Diagnostika va Muolaja Hisoboti.`
        : locale === 'ru'
          ? `Официальный клинико-диагностический отчёт для ${patientName}${originLabel}.`
          : `Official Clinical Diagnostic & Procedure Report for ${patientName}${originLabel}.`
    );
    if (doctorLine) lines.push(doctorLine);
  }

  if (notes) {
    lines.push(`${lbl.notes}: ${notes}`);
  }
  return lines;
}

async function runInTransaction<T>(fn: (tx: typeof prisma) => Promise<T>): Promise<T> {
  if (typeof prisma.$transaction === 'function') {
    let callbackInvoked = false;
    const result = await prisma.$transaction(async (tx) => {
      callbackInvoked = true;
      return fn(tx as unknown as typeof prisma);
    });
    if (callbackInvoked) {
      return result;
    }
  }
  return fn(prisma);
}

async function dispatchCertificateNotifications(
  notifications: Array<{
    userId: string | null | undefined;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }>
): Promise<void> {
  const deduped = new Map<
    string,
    { userId: string; channel: 'IN_APP'; title: string; body: string; triggerEvent: string }
  >();
  for (const n of notifications) {
    if (!n.userId) continue;
    deduped.set(`${n.userId}:${n.triggerEvent}:${n.title}`, {
      userId: n.userId,
      channel: n.channel,
      title: n.title,
      body: n.body,
      triggerEvent: n.triggerEvent,
    });
  }
  const rows = Array.from(deduped.values());
  if (rows.length === 0) return;
  try {
    if (prisma.notification?.createMany) {
      await prisma.notification.createMany({ data: rows });
    } else if (prisma.notification?.create) {
      for (const row of rows) {
        await prisma.notification.create({ data: row });
      }
    }
  } catch (err) {
    console.error('[ClinicalCertificate] Notification dispatch failed:', err);
  }
}

async function saveCaseDocumentAsset(params: {
  caseId: string;
  category: CertificateCategory;
  targetCase: ClinicalCaseRecord;
  file?: File | null;
  notes: string | null;
  locale?: string | null;
  fitToFlyMeta?: FitToFlyCertificateMeta;
  issuedByName: string;
  issuedByRole: string;
}): Promise<
  | {
      ok: true;
      storageKey: string;
      fileSize: number;
      fileName: string;
      mimeType: string;
      sha256Hash: string | null;
      generatedPdf: boolean;
    }
  | { ok: false; code: string; message: string; status: number }
> {
  if (params.file) {
    const saved = await saveValidatedUpload(params.file, 'cert');
    if (!saved.ok) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: saved.message,
        status: 400,
      };
    }
    return {
      ok: true,
      storageKey: saved.storageKey,
      fileSize: saved.fileSize,
      fileName: params.file.name,
      mimeType: saved.canonicalMime,
      sha256Hash: saved.sha256Hash ?? null,
      generatedPdf: false,
    };
  }

  const title = DOCUMENT_CATEGORY_LABELS[params.category] || params.category;
  const patientName = params.targetCase.patient.user?.fullName || 'Patient';
  const resolvedLocale = normalizeLocale(
    params.locale ??
      (params.targetCase.patient.user as { preferredLocale?: string | null } | undefined)
        ?.preferredLocale
  );
  const pdfBuffer = await generateClinicalCertificatePdf({
    title,
    category: params.category,
    patientName,
    nationality: params.targetCase.patient.nationality,
    caseId: params.caseId,
    issuedByName: params.issuedByName,
    issuedByRole: params.issuedByRole,
    locale: resolvedLocale,
    bodyLines: buildEnrichedCertificateBodyLines({
      category: params.category,
      patientName,
      nationality: params.targetCase.patient.nationality,
      notes: params.notes,
      targetCase: params.targetCase,
      fitToFlyMeta: params.fitToFlyMeta,
      locale: resolvedLocale,
    }),
  });
  const savedPdf = await saveGeneratedBuffer(pdfBuffer, 'cert', '.pdf');
  return {
    ok: true,
    storageKey: savedPdf.storageKey,
    fileSize: savedPdf.fileSize,
    fileName: `${params.category.toLowerCase()}_${params.caseId}.pdf`,
    mimeType: 'application/pdf',
    sha256Hash: savedPdf.sha256Hash ?? null,
    generatedPdf: true,
  };
}

/**
 * Verify or reject a patient-uploaded document (ADMIN or assigned MANAGER only).
 */
export async function verifyPatientDocument(
  params: VerifyDocumentParams
): Promise<ServiceResult<{ document: unknown }>> {
  if (params.actor.role !== 'ADMIN' && params.actor.role !== 'MANAGER') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only admins or assigned managers can verify patient documents',
      status: 403,
    };
  }

  const parsed = verifyDocumentSchema.safeParse({
    verificationStatus: params.verificationStatus,
    verificationNotes: params.verificationNotes,
  });
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid verification payload',
      status: 400,
    };
  }

  const trimmedNotes = parsed.data.verificationNotes?.trim() || null;
  if (parsed.data.verificationStatus === 'REJECTED' && !trimmedNotes) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Verification notes are required when rejecting a document',
      status: 400,
    };
  }

  const doc = await prisma.document.findUnique({
    where: { id: params.documentId },
    include: {
      patient: {
        select: {
          id: true,
          userId: true,
          assignedManagerId: true,
          cases: { select: { managerId: true } },
        },
      },
    },
  });

  if (!doc) {
    return {
      ok: false,
      code: ERROR_CODES.DOCUMENT_NOT_FOUND,
      message: 'Document not found',
      status: 404,
    };
  }

  if (params.actor.role === 'MANAGER') {
    const isAssigned =
      doc.patient.assignedManagerId === params.actor.userId ||
      doc.patient.cases.some((c) => c.managerId === params.actor.userId);
    if (!isAssigned) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Access denied: manager is not assigned to this patient',
        status: 403,
      };
    }
  }

  if (doc.verificationStatus === 'ISSUED_BY_HOSPITAL') {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Hospital-issued certificates cannot be modified via verification',
      status: 400,
    };
  }

  const updated = await prisma.document.update({
    where: { id: doc.id },
    data: {
      verificationStatus: parsed.data.verificationStatus,
      verificationNotes: trimmedNotes,
      verifiedBy: params.actor.userId,
      verifiedAt: new Date(),
    },
  });

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.VERIFY_DOCUMENT,
    entityType: 'Document',
    entityId: doc.id,
    oldValue: {
      verificationStatus: doc.verificationStatus,
      verificationNotes: doc.verificationNotes,
    },
    newValue: {
      verificationStatus: updated.verificationStatus,
      verificationNotes: updated.verificationNotes,
    },
    ipAddress: params.actor.ipAddress,
  });

  const categoryLabel = DOCUMENT_CATEGORY_LABELS[doc.category] || doc.category;
  const statusVerb =
    parsed.data.verificationStatus === 'VERIFIED' ? 'verified' : 'rejected';
  const coordinatorRecipients = new Set<string>();
  if (doc.patient.assignedManagerId) {
    coordinatorRecipients.add(doc.patient.assignedManagerId);
  }
  for (const c of doc.patient.cases) {
    if (c.managerId) coordinatorRecipients.add(c.managerId);
  }
  await dispatchCertificateNotifications([
    {
      userId: doc.patient.userId,
      channel: 'IN_APP',
      title: `Document ${statusVerb === 'verified' ? 'Verified' : 'Action Required'}: ${categoryLabel}`,
      body:
        statusVerb === 'verified'
          ? `Your ${categoryLabel} has been verified by your care team.`
          : `Your ${categoryLabel} was rejected${trimmedNotes ? `: ${trimmedNotes}` : '. Please upload a replacement copy.'}`,
      triggerEvent: 'DOCUMENT_REQUIRED',
    },
    ...Array.from(coordinatorRecipients).map((managerUserId) => ({
      userId: managerUserId,
      channel: 'IN_APP' as const,
      title: `Document ${statusVerb === 'verified' ? 'Verified' : 'Rejected'}: ${categoryLabel}`,
      body: `${categoryLabel} for this patient was marked ${parsed.data.verificationStatus}${trimmedNotes ? ` (${trimmedNotes})` : ''}.`,
      triggerEvent: 'DOCUMENT_REQUIRED',
    })),
  ]);

  return { ok: true, data: { document: stripInternalDocumentFields(updated) } };
}

/**
 * List all patient documents associated with a clinical case (staff viewers only).
 */
export async function listCaseDocuments(
  caseId: string,
  actor: { userId: string; role: string }
): Promise<ServiceResult<{ documents: unknown[] }>> {
  if (!['ADMIN', 'MANAGER', 'DOCTOR'].includes(actor.role)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Patients must use /api/v1/patient/documents to view documents',
      status: 403,
    };
  }

  const access = await authorizeCaseClinicalAccess(caseId, actor);
  if (!access.ok) return access;

  const documents = await prisma.document.findMany({
    where: {
      patientId: access.targetCase.patientId,
      ...(actor.role === 'DOCTOR'
        ? { category: { in: [...DOCTOR_CLINICAL_DOCUMENT_CATEGORIES] } }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
  });

  return {
    ok: true,
    data: {
      documents: documents.map((d) => stripInternalDocumentFields(d)),
    },
  };
}

/**
 * Issue an official hospital/clinical document for a case, either storing a validated upload
 * or deterministically generating a valid %PDF-1.4 certificate in private storage.
 */
export async function issueCaseDocument(
  params: IssueCaseDocumentParams
): Promise<ServiceResult<{ document: unknown }>> {
  if (!['ADMIN', 'MANAGER', 'DOCTOR'].includes(params.actor.role)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only clinical staff or admins can issue case documents',
      status: 403,
    };
  }

  if (params.category === 'FIT_TO_FLY_CERTIFICATE') {
    if (params.actor.role === 'MANAGER') {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'MANAGER role is not permitted to issue FIT_TO_FLY_CERTIFICATE',
        status: 403,
      };
    }
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message:
        'FIT_TO_FLY_CERTIFICATE cannot be issued directly; use PUT /api/v1/cases/[id]/fit-to-fly (upsertCaseFitToFly) to complete the IATA safety checklist and certify FitToFlyClearance.',
      status: 400,
    };
  }

  if (
    typeof params.category !== 'string' ||
    !(ALL_ISSUE_CATEGORIES as readonly string[]).includes(params.category)
  ) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Invalid document issuance category',
      status: 400,
    };
  }

  const category = params.category as IssuableCategory;

  const allowedForRole: readonly string[] =
    params.actor.role === 'MANAGER'
      ? MANAGER_ISSUE_CATEGORIES
      : params.actor.role === 'DOCTOR'
        ? DOCTOR_ISSUE_CATEGORIES
        : ALL_ISSUE_CATEGORIES;

  if (!allowedForRole.includes(category)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: `${params.actor.role} role is not permitted to issue ${category}`,
      status: 403,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot issue documents for a closed case',
      status: 400,
    };
  }

  const cleanNotes =
    typeof params.notes === 'string' && params.notes.trim()
      ? params.notes.trim().slice(0, 2000)
      : null;

  let issuedByName = 'Afzal Clinical Staff';
  let issuedByRole = 'Coordinator';
  if (params.actor.role === 'DOCTOR') {
    issuedByName = formatDoctorDisplayName(access.doctorProfile?.fullName || '');
    issuedByRole = 'Treating Physician';
  } else {
    const actorUser = await prisma.user.findUnique({
      where: { id: params.actor.userId },
      select: { fullName: true },
    });
    issuedByName =
      actorUser?.fullName ||
      (params.actor.role === 'ADMIN' ? 'Hospital Administrator' : 'Case Manager');
    issuedByRole = params.actor.role === 'ADMIN' ? 'Hospital Administrator' : 'Case Manager';
  }

  const savedAsset = await saveCaseDocumentAsset({
    caseId: params.caseId,
    category,
    targetCase: access.targetCase,
    file: params.file,
    notes: cleanNotes,
    locale: params.locale,
    fitToFlyMeta: params.fitToFlyMeta,
    issuedByName,
    issuedByRole,
  });
  if (!savedAsset.ok) return savedAsset;

  const { storageKey, fileSize, fileName, mimeType, sha256Hash, generatedPdf } = savedAsset;

  let updatedDoc: { id: string; [key: string]: unknown };
  try {
    updatedDoc = await runInTransaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          patientId: access.targetCase.patientId,
          uploadedBy: params.actor.userId,
          category: category as DocumentCategory,
          fileUrl: '',
          storageKey,
          fileName,
          fileSize,
          mimeType,
          sha256Hash,
          verificationStatus: 'ISSUED_BY_HOSPITAL',
          verifiedBy: params.actor.userId,
          verificationNotes: cleanNotes,
          verifiedAt: new Date(),
        },
      });

      const docWithUrl = await tx.document.update({
        where: { id: createdDoc.id },
        data: { fileUrl: `/api/v1/documents/${createdDoc.id}/download` },
      });

      const stepActionTypes = CATEGORY_STEP_ACTION_MAP[category];
      if (stepActionTypes && stepActionTypes.length > 0 && tx.clinicalStep?.updateMany) {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType:
              stepActionTypes.length === 1
                ? stepActionTypes[0]
                : { in: stepActionTypes },
            status: { not: 'COMPLETED' },
          },
          data: {
            status: 'COMPLETED',
            completedAt: new Date(),
          },
        });
      }

      return docWithUrl as unknown as { id: string; [key: string]: unknown };
    });
  } catch (err) {
    await removeStoredFile(storageKey);
    throw err;
  }

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.ISSUE_DOCUMENT,
    entityType: 'Document',
    entityId: updatedDoc.id,
    newValue: {
      caseId: params.caseId,
      category,
      fileName,
      generatedPdf,
      ...(sha256Hash ? { sha256Hash } : {}),
    },
    ipAddress: params.actor.ipAddress,
  });

  const issuedCategoryLabel = DOCUMENT_CATEGORY_LABELS[category] || category;
  const coordinatorId =
    access.targetCase.managerId || access.targetCase.patient.assignedManagerId;
  await dispatchCertificateNotifications([
    {
      userId: access.targetCase.patient.userId,
      channel: 'IN_APP',
      title: `Official Document Issued: ${issuedCategoryLabel}`,
      body: `${issuedByName} issued your ${issuedCategoryLabel}. You can download it from your Documents vault.`,
      triggerEvent: 'DOCUMENT_REQUIRED',
    },
    {
      userId: coordinatorId,
      channel: 'IN_APP',
      title: `Hospital Document Issued: ${issuedCategoryLabel}`,
      body: `${issuedByName} issued ${issuedCategoryLabel} for case ${params.caseId}.`,
      triggerEvent: 'DOCUMENT_REQUIRED',
    },
  ]);

  return { ok: true, data: { document: stripInternalDocumentFields(updatedDoc) } };
}

function stripInternalDocumentFields<T>(doc: T): T {
  if (!doc || typeof doc !== 'object') return doc;
  const copy = { ...(doc as Record<string, unknown>) };
  delete copy.storageKey;
  delete copy.verifiedBy;
  return copy as T;
}

/**
 * Retrieve FitToFlyClearance and the latest issued FIT_TO_FLY_CERTIFICATE document for a case.
 */
export async function getCaseFitToFly(
  caseId: string,
  actor: { userId: string; role: string }
): Promise<ServiceResult<{ fitToFlyClearance: unknown; certificateDocument: unknown | null }>> {
  const access = await authorizeCaseClinicalAccess(caseId, actor);
  if (!access.ok) return access;

  const fitToFlyClearance = access.targetCase.fitToFlyClearance ?? null;
  const certificateDocument = fitToFlyClearance?.isCleared
    ? await prisma.document.findFirst({
        where: {
          patientId: access.targetCase.patientId,
          category: 'FIT_TO_FLY_CERTIFICATE',
        },
        orderBy: { createdAt: 'desc' },
      })
    : null;

  return {
    ok: true,
    data: {
      fitToFlyClearance,
      certificateDocument: certificateDocument
        ? stripInternalDocumentFields(certificateDocument)
        : null,
    },
  };
}

/**
 * Certify or update Fit-to-Fly clearance (treating DOCTOR or ADMIN only),
 * enforcing IATA physiological safety checks when a checklist is supplied,
 * issuing an enriched PDF certificate, advancing Case status, and seeding Day-7/30/90 follow-ups.
 */
export async function upsertCaseFitToFly(
  params: UpsertFitToFlyParams
): Promise<
  ServiceResult<{
    fitToFlyClearance: unknown;
    certificateDocument: unknown | null;
    caseStatus: string;
  }>
> {
  if (params.actor.role !== 'DOCTOR' && params.actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only the treating doctor or admin can certify Fit-to-Fly clearance',
      status: 403,
    };
  }

  const parsed = upsertFitToFlySchema.safeParse({
    isCleared: params.isCleared,
    restrictions: params.restrictions,
    reEvalDate: params.reEvalDate,
    checklist: params.checklist,
    ssrCode: params.ssrCode,
    requiresMedif: params.requiresMedif,
    flightNumber: params.flightNumber,
    departureDate: params.departureDate,
  });
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid Fit-to-Fly clearance payload',
      status: 400,
    };
  }

  if (parsed.data.isCleared === true) {
    const safetyCheck = validateFitToFlySafetyChecklist(true, parsed.data.checklist);
    if (!safetyCheck.ok) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: safetyCheck.message,
        status: 400,
      };
    }
  }

  let parsedReEvalDate: Date | null = null;
  if (parsed.data.reEvalDate && parsed.data.reEvalDate.trim()) {
    const dt = new Date(parsed.data.reEvalDate);
    if (Number.isNaN(dt.getTime())) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Invalid re-evaluation date',
        status: 400,
      };
    }
    parsedReEvalDate = dt;
  }

  let parsedDepartureDate: Date | null | undefined = undefined;
  if (parsed.data.departureDate !== undefined) {
    if (parsed.data.departureDate && parsed.data.departureDate.trim()) {
      const depDt = new Date(parsed.data.departureDate);
      if (Number.isNaN(depDt.getTime())) {
        return {
          ok: false,
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Invalid departure date',
          status: 400,
        };
      }
      parsedDepartureDate = depDt;
    } else {
      parsedDepartureDate = null;
    }
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot modify Fit-to-Fly clearance on a closed case',
      status: 400,
    };
  }

  if (
    parsed.data.isCleared === true &&
    params.actor.role !== 'ADMIN' &&
    (access.targetCase.status === 'INQUIRY_RECEIVED' ||
      access.targetCase.status === 'UNDER_REVIEW')
  ) {
    const storedPlan =
      access.targetCase.treatmentPlan && typeof access.targetCase.treatmentPlan === 'object'
        ? (access.targetCase.treatmentPlan as unknown as TreatmentPlanPayload)
        : null;
    const hasAcceptedPlan = Boolean(storedPlan?.consentAcceptedAt);
    const verifiedPassportCount = prisma.document?.count
      ? await prisma.document.count({
          where: {
            patientId: access.targetCase.patientId,
            category: 'PASSPORT',
            verificationStatus: 'VERIFIED',
          },
        })
      : 0;
    if (!hasAcceptedPlan || verifiedPassportCount === 0) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message:
          'Cannot certify Fit-to-Fly clearance directly from inquiry or review without an accepted treatment plan and verified passport',
        status: 400,
      };
    }
  }

  if (
    parsed.data.isCleared === true &&
    access.targetCase.status !== 'REMOTE_REHAB'
  ) {
    const transitionGate = await evaluateCaseStatusTransition({
      caseRecord: {
        ...access.targetCase,
        fitToFlyClearance: { isCleared: true },
      },
      nextStatus: 'FIT_TO_FLY_CLEARED',
      isAdmin: params.actor.role === 'ADMIN',
    });
    if (!transitionGate.ok) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: transitionGate.message,
        status: 400,
      };
    }
  }

  let clearedBy: string;
  if (params.actor.role === 'DOCTOR') {
    clearedBy = formatDoctorDisplayName(access.doctorProfile?.fullName || '');
  } else {
    const adminUser = await prisma.user.findUnique({
      where: { id: params.actor.userId },
      select: { fullName: true },
    });
    clearedBy = adminUser?.fullName || 'Hospital Administrator';
  }

  const cleanRestrictions = parsed.data.restrictions?.trim() || null;
  const cleanFlightNumber =
    parsed.data.flightNumber !== undefined
      ? parsed.data.flightNumber?.trim() || null
      : undefined;
  const resolvedSsrCode =
    parsed.data.ssrCode !== undefined ? parsed.data.ssrCode || 'NONE' : undefined;
  const clearanceDate = parsed.data.isCleared ? new Date() : null;

  let savedAsset: {
    storageKey: string;
    fileSize: number;
    fileName: string;
    mimeType: string;
    sha256Hash: string | null;
    generatedPdf: boolean;
  } | null = null;

  if (parsed.data.isCleared) {
    const assetRes = await saveCaseDocumentAsset({
      caseId: params.caseId,
      category: 'FIT_TO_FLY_CERTIFICATE',
      targetCase: access.targetCase,
      file: params.file,
      notes: cleanRestrictions,
      fitToFlyMeta: {
        checklist: parsed.data.checklist,
        ssrCode: resolvedSsrCode,
        requiresMedif: parsed.data.requiresMedif,
        flightNumber: cleanFlightNumber,
        departureDate: parsedDepartureDate,
      },
      issuedByName: clearedBy,
      issuedByRole:
        params.actor.role === 'DOCTOR' ? 'Treating Physician' : 'Hospital Administrator',
    });
    if (!assetRes.ok) return assetRes;
    savedAsset = assetRes;
  }

  const extraPersistenceFields = {
    ...(parsed.data.checklist !== undefined
      ? {
          checklist:
            parsed.data.checklist === null
              ? Prisma.DbNull
              : (parsed.data.checklist as Prisma.InputJsonValue),
        }
      : {}),
    ...(resolvedSsrCode !== undefined ? { ssrCode: resolvedSsrCode } : {}),
    ...(parsed.data.requiresMedif !== undefined
      ? { requiresMedif: parsed.data.requiresMedif }
      : {}),
    ...(cleanFlightNumber !== undefined ? { flightNumber: cleanFlightNumber } : {}),
    ...(parsedDepartureDate !== undefined ? { departureDate: parsedDepartureDate } : {}),
  };

  let certificateDocument: unknown | null = null;
  let fitToFlyClearance: unknown;
  let caseStatus: string = access.targetCase.status;

  try {
    const txOutcome = await runInTransaction(async (tx) => {
      let createdCertDoc: unknown | null = null;
      if (savedAsset) {
        const docRecord = await tx.document.create({
          data: {
            patientId: access.targetCase.patientId,
            uploadedBy: params.actor.userId,
            category: 'FIT_TO_FLY_CERTIFICATE' as DocumentCategory,
            fileUrl: '',
            storageKey: savedAsset.storageKey,
            fileName: savedAsset.fileName,
            fileSize: savedAsset.fileSize,
            mimeType: savedAsset.mimeType,
            sha256Hash: savedAsset.sha256Hash,
            verificationStatus: 'ISSUED_BY_HOSPITAL',
            verifiedBy: params.actor.userId,
            verificationNotes: cleanRestrictions,
            verifiedAt: new Date(),
          },
        });
        createdCertDoc = await tx.document.update({
          where: { id: docRecord.id },
          data: { fileUrl: `/api/v1/documents/${docRecord.id}/download` },
        });
      }

      const upsertedClearance = await tx.fitToFlyClearance.upsert({
        where: { caseId: params.caseId },
        create: {
          caseId: params.caseId,
          isCleared: parsed.data.isCleared,
          clearedBy,
          clearanceDate,
          restrictions: cleanRestrictions,
          reEvalDate: parsedReEvalDate,
          ...extraPersistenceFields,
        },
        update: {
          isCleared: parsed.data.isCleared,
          clearedBy,
          clearanceDate,
          restrictions: cleanRestrictions,
          reEvalDate: parsedReEvalDate,
          ...extraPersistenceFields,
        },
      });

      let nextCaseStatus: string = access.targetCase.status;
      if (parsed.data.isCleared) {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType: 'SIGN_FIT_TO_FLY',
          },
          data: {
            status: 'COMPLETED',
            decisionBranch: 'FIT_TO_FLY_GRANTED',
            completedAt: new Date(),
          },
        });

        const caseUpdateData: Prisma.CaseUpdateInput = {};
        if (access.targetCase.status !== 'REMOTE_REHAB') {
          caseUpdateData.status = 'FIT_TO_FLY_CLEARED';
        }

        const existingFollowUps = Array.isArray(access.targetCase.postReturnFollowUps)
          ? access.targetCase.postReturnFollowUps
          : [];
        if (existingFollowUps.length === 0) {
          const storedLogistics =
            access.targetCase.travelLogistics &&
            typeof access.targetCase.travelLogistics === 'object'
              ? (access.targetCase.travelLogistics as unknown as TravelLogisticsPayload)
              : null;
          let storedDepartureDate: Date | null = null;
          if (storedLogistics?.departureAt) {
            const parsedStored = new Date(storedLogistics.departureAt);
            if (!Number.isNaN(parsedStored.getTime())) {
              storedDepartureDate = parsedStored;
            }
          }
          const milestoneAnchor =
            parsedDepartureDate ?? storedDepartureDate ?? clearanceDate ?? new Date();
          const seededMilestones = buildInitialFollowUpMilestones(milestoneAnchor);
          caseUpdateData.postReturnFollowUps =
            seededMilestones as unknown as Prisma.InputJsonValue;
        }

        if (Object.keys(caseUpdateData).length > 0) {
          const updatedCase = await tx.case.update({
            where: { id: params.caseId },
            data: caseUpdateData,
          });
          if (caseUpdateData.status) {
            nextCaseStatus = updatedCase?.status || 'FIT_TO_FLY_CLEARED';
          }
        }
      } else {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType: 'SIGN_FIT_TO_FLY',
          },
          data: {
            status: 'ACTION_REQUIRED',
            decisionBranch: null,
            completedAt: null,
          },
        });

        if (
          access.targetCase.status === 'FIT_TO_FLY_CLEARED' ||
          access.targetCase.status === 'REMOTE_REHAB'
        ) {
          const updatedCase = await tx.case.update({
            where: { id: params.caseId },
            data: { status: 'POST_TREATMENT' },
          });
          nextCaseStatus = updatedCase?.status || 'POST_TREATMENT';
        }
      }

      return {
        createdCertDoc,
        upsertedClearance,
        nextCaseStatus,
      };
    });

    certificateDocument = txOutcome.createdCertDoc;
    fitToFlyClearance = txOutcome.upsertedClearance;
    caseStatus = txOutcome.nextCaseStatus;
  } catch (err) {
    if (savedAsset) {
      await removeStoredFile(savedAsset.storageKey);
    }
    throw err;
  }

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.SIGN_FIT_TO_FLY,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: access.targetCase.fitToFlyClearance,
    newValue: {
      isCleared: parsed.data.isCleared,
      clearedBy,
      restrictions: cleanRestrictions,
      ssrCode: resolvedSsrCode,
      requiresMedif: parsed.data.requiresMedif,
      flightNumber: cleanFlightNumber,
      caseStatus,
      ...(savedAsset?.sha256Hash ? { sha256Hash: savedAsset.sha256Hash } : {}),
    },
    ipAddress: params.actor.ipAddress,
  });

  const coordinatorId =
    access.targetCase.managerId || access.targetCase.patient.assignedManagerId;
  await dispatchCertificateNotifications([
    {
      userId: access.targetCase.patient.userId,
      channel: 'IN_APP',
      title: parsed.data.isCleared
        ? 'Fit-to-Fly Medical Clearance Granted'
        : 'Fit-to-Fly Travel Clearance Placed On Hold',
      body: parsed.data.isCleared
        ? `${clearedBy} certified your Fit-to-Fly clearance. Your certificate is available in the Documents vault.`
        : `${clearedBy} placed your Fit-to-Fly clearance on hold pending re-evaluation${cleanRestrictions ? `: ${cleanRestrictions}` : '.'}`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
    {
      userId: coordinatorId,
      channel: 'IN_APP',
      title: parsed.data.isCleared
        ? 'Fit-to-Fly Clearance Certified'
        : 'Fit-to-Fly Clearance Revoked / On Hold',
      body: parsed.data.isCleared
        ? `${clearedBy} certified Fit-to-Fly clearance for case ${params.caseId} (status: ${caseStatus}).`
        : `${clearedBy} revoked Fit-to-Fly clearance for case ${params.caseId} (status: ${caseStatus})${cleanRestrictions ? `: ${cleanRestrictions}` : '.'}`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
  ]);

  return {
    ok: true,
    data: {
      fitToFlyClearance,
      certificateDocument: certificateDocument
        ? stripInternalDocumentFields(certificateDocument)
        : null,
      caseStatus,
    },
  };
}
