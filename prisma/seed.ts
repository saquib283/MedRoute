/**
 * Afzal Healthcare (MediRoute India) — Comprehensive Database Seed Script
 *
 * Seeds complete, internally consistent reference, clinical, operational,
 * financial, compliance, CRM, and messaging data across all portals:
 *   Admin · Case Manager · Treating Doctor · Hospital IPS Desk · Patient
 *
 * Idempotent across repeated executions (`npx prisma db seed` / `npx tsx prisma/seed.ts`).
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import {
  AppointmentMode,
  AppointmentStatus,
  AppointmentType,
  CampaignStatus,
  CaseStatus,
  CommissionCategory,
  DocumentCategory,
  FollowUpStatus,
  FollowUpType,
  FormCStatus,
  GrievanceCategory,
  GrievanceSeverity,
  GrievanceStatus,
  HospitalQuoteStatus,
  InvoiceStatus,
  InvoiceType,
  LeadActivityType,
  LeadSource,
  LeadStatus,
  LegalConsentType,
  NotificationChannel,
  PaymentMethod,
  Prisma,
  PrismaClient,
  SettlementStatus,
  TransferStatus,
  TransferType,
  TransplantApprovalStatus,
  TreatmentPlanStatus,
  UrgencyLevel,
  UserRole,
  VisaLetterStatus,
} from '@prisma/client';
import bcrypt from 'bcryptjs';
import { encrypt } from '../src/lib/auth/crypto';
import { encryptMedicalProfile } from '../src/lib/api/phi-encryption';
import { DEFAULT_SYSTEM_SETTINGS } from '../src/lib/services/system-settings.service';
import { buildStandardMvtPathwaySteps } from '../src/lib/validation/lifecycle-schemas';
import {
  computeLeadFirstResponseDueAt,
  computeLeadScoreAndTemperature,
} from '../src/lib/validation/leads-crm-schemas';
import { generateClinicalCertificatePdf } from '../src/lib/services/clinical-certificate.service';
import { computeAuditEntryHash } from '../src/lib/legal/audit-chain';
import { computeSha256 } from '../src/lib/legal/crypto-proof';

const prisma = new PrismaClient();

const BCRYPT_ROUNDS = 12;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

function offsetDate(msOffset: number, base: Date = new Date()): Date {
  return new Date(base.getTime() + msOffset);
}

function monthsAgoDate(monthsAgo: number, dayOfMonth = 12): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, dayOfMonth, 10, 30, 0));
}

async function upsertUserAccount(input: {
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  phone: string;
  hospitalId?: string | null;
  hotelId?: string | null;
  preferredLocale?: string;
  createdAt?: Date;
}) {
  return prisma.user.upsert({
    where: { email: input.email },
    update: {
      fullName: input.fullName,
      phone: input.phone,
      hospitalId: input.hospitalId ?? null,
      hotelId: input.hotelId ?? null,
      ...(input.preferredLocale ? { preferredLocale: input.preferredLocale } : {}),
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    },
    create: {
      email: input.email,
      passwordHash: input.passwordHash,
      role: input.role,
      fullName: input.fullName,
      phone: input.phone,
      hospitalId: input.hospitalId ?? null,
      hotelId: input.hotelId ?? null,
      preferredLocale: input.preferredLocale ?? 'en',
      isActive: true,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    },
  });
}

async function upsertPatientBundle(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  nationality: string;
  countryCode: string;
  preferredCurrency: string;
  preferredLocale?: string;
  passportNo: string;
  passportExpiry: Date;
  dob: Date;
  bloodGroup: string;
  medicalCondition: string;
  urgencyLevel: UrgencyLevel;
  primaryLanguage: string;
  emergencyContact: { name: string; phone: string; relation: string };
  assignedManagerId: string;
  createdAt?: Date;
  medicalProfile: {
    allergies: string[];
    medications: Array<{ name: string; dosage: string; frequency: string }>;
    surgeries: Array<{ name: string; date: string; notes: string }>;
    chronicConditions: string[];
    specialisationsRequired: string[];
  };
}) {
  const user = await upsertUserAccount({
    email: input.email,
    passwordHash: input.passwordHash,
    role: 'PATIENT',
    fullName: input.fullName,
    phone: input.phone,
    preferredLocale: input.preferredLocale,
    createdAt: input.createdAt,
  });

  const encryptedPassportNo = encrypt(input.passportNo);
  const patientData = {
    nationality: input.nationality,
    countryCode: input.countryCode,
    preferredCurrency: input.preferredCurrency,
    passportNo: encryptedPassportNo,
    passportExpiry: input.passportExpiry,
    dob: input.dob,
    bloodGroup: input.bloodGroup,
    medicalCondition: input.medicalCondition,
    urgencyLevel: input.urgencyLevel,
    primaryLanguage: input.primaryLanguage,
    emergencyContact: input.emergencyContact as Prisma.InputJsonValue,
    assignedManagerId: input.assignedManagerId,
  };

  const patient = await prisma.patient.upsert({
    where: { userId: user.id },
    update: patientData,
    create: {
      userId: user.id,
      ...patientData,
    },
  });

  const encryptedMedProfile = encryptMedicalProfile(input.medicalProfile);
  const profilePayload = {
    allergies: encryptedMedProfile.allergies as Prisma.InputJsonValue,
    medications: encryptedMedProfile.medications as Prisma.InputJsonValue,
    surgeries: encryptedMedProfile.surgeries as Prisma.InputJsonValue,
    chronicConditions: encryptedMedProfile.chronicConditions as Prisma.InputJsonValue,
    specialisationsRequired: input.medicalProfile.specialisationsRequired as Prisma.InputJsonValue,
  };

  await prisma.patientMedicalProfile.upsert({
    where: { patientId: patient.id },
    update: profilePayload,
    create: {
      patientId: patient.id,
      ...profilePayload,
    },
  });

  return { user, patient };
}

async function replaceCasePathwayFromPreset(params: {
  caseId: string;
  presetKey?: string;
  completedActionTypes: Set<string>;
  inProgressActionTypes?: Set<string>;
  actionRequiredTypes?: Set<string>;
  notesByAction?: Record<string, string>;
  branchByAction?: Record<string, string>;
}) {
  await prisma.clinicalStep.deleteMany({ where: { caseId: params.caseId } });
  const templateSteps = buildStandardMvtPathwaySteps(params.presetKey);
  const now = new Date();

  for (let idx = 0; idx < templateSteps.length; idx++) {
    const step = templateSteps[idx];
    const act = step.actionType ?? '';
    let status = 'PENDING';
    if (act && params.completedActionTypes.has(act)) {
      status = 'COMPLETED';
    } else if (act && params.inProgressActionTypes?.has(act)) {
      status = 'IN_PROGRESS';
    } else if (act && params.actionRequiredTypes?.has(act)) {
      status = 'ACTION_REQUIRED';
    }

    await prisma.clinicalStep.create({
      data: {
        caseId: params.caseId,
        stageName: step.stageName,
        stageOrder: step.stageOrder,
        stepOrder: step.stepOrder,
        title: step.title,
        category: step.category,
        status,
        actionType: step.actionType ?? null,
        requiredRole: step.requiredRole ?? null,
        decisionBranch: (act && params.branchByAction?.[act]) || null,
        doctorNotes: (act && params.notesByAction?.[act]) || step.doctorNotes || null,
        completedAt: status === 'COMPLETED' ? offsetDate(-(templateSteps.length - idx) * DAY_MS, now) : null,
      },
    });
  }
}

async function writeRealPdfDocument(input: {
  uploadDir: string;
  patientId: string;
  caseId: string;
  category: DocumentCategory;
  fileName: string;
  storageKey: string;
  title: string;
  patientName: string;
  nationality: string;
  issuedByName: string;
  issuedByRole: string;
  locale?: string;
  uploadedBy: string;
  verifiedBy?: string;
  verificationStatus: string;
  verificationNotes: string;
  bodyLines: string[];
}) {
  const pdfBuffer = await generateClinicalCertificatePdf({
    title: input.title,
    category: input.category,
    patientName: input.patientName,
    nationality: input.nationality,
    caseId: input.caseId,
    issuedByName: input.issuedByName,
    issuedByRole: input.issuedByRole,
    locale: input.locale ?? 'en',
    bodyLines: input.bodyLines,
  });

  await fs.writeFile(path.join(input.uploadDir, input.storageKey), pdfBuffer);
  const sha256Hash = computeSha256(pdfBuffer);

  const created = await prisma.document.create({
    data: {
      patientId: input.patientId,
      uploadedBy: input.uploadedBy,
      category: input.category,
      fileName: input.fileName,
      fileUrl: input.storageKey,
      storageKey: input.storageKey,
      fileSize: pdfBuffer.length,
      mimeType: 'application/pdf',
      sha256Hash,
      verificationStatus: input.verificationStatus,
      verifiedBy: input.verifiedBy ?? null,
      verificationNotes: input.verificationNotes,
      verifiedAt: new Date(),
    },
  });

  return prisma.document.update({
    where: { id: created.id },
    data: { fileUrl: `/api/v1/documents/${created.id}/download` },
  });
}

async function main() {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error(
      'Refusing to run seed script in production. Set ALLOW_PRODUCTION_SEED=true and supply SEED_*_PASSWORD environment variables to opt in.'
    );
  }

  const DEV_DEFAULT_PASSWORDS = new Set([
    'admin@123',
    'manager@123',
    'doctor@123',
    'hospital@123',
    'hotel@123',
    'patient@123',
  ]);

  function resolveSeedPassword(envName: string, devFallback: string): string {
    const raw = process.env[envName];
    if (isProduction) {
      if (!raw || raw.trim().length < 12) {
        throw new Error(
          `Production seed requires ${envName} to be set (minimum 12 characters).`
        );
      }
      if (DEV_DEFAULT_PASSWORDS.has(raw.trim().toLowerCase())) {
        throw new Error(
          `Production seed rejects known default development password for ${envName}.`
        );
      }
      return raw;
    }
    return raw && raw.length > 0 ? raw : devFallback;
  }

  const seedPasswords = {
    admin: resolveSeedPassword('SEED_ADMIN_PASSWORD', 'Admin@123'),
    manager: resolveSeedPassword('SEED_MANAGER_PASSWORD', 'Manager@123'),
    doctor: resolveSeedPassword('SEED_DOCTOR_PASSWORD', 'Doctor@123'),
    hospital: resolveSeedPassword('SEED_HOSPITAL_PASSWORD', 'Hospital@123'),
    hotel: resolveSeedPassword('SEED_HOTEL_PASSWORD', 'Hotel@123'),
    patient: resolveSeedPassword('SEED_PATIENT_PASSWORD', 'Patient@123'),
  };

  console.log('Seeding Afzal Healthcare (MediRoute India) database...\n');
  const now = new Date();
  const uploadDir = path.join(process.cwd(), 'storage', 'uploads');
  await fs.mkdir(uploadDir, { recursive: true });

  // ─── 1. Specialisations ──────────────────────────────────────────
  console.log('1. Seeding specialisations...');
  const specialisationsData = [
    { name: 'Cardiology', description: 'Heart and cardiovascular system' },
    { name: 'Orthopaedics', description: 'Bones, joints, and musculoskeletal system' },
    { name: 'Oncology', description: 'Cancer treatment and care' },
    { name: 'Neurology', description: 'Brain, spine, and nervous system' },
    { name: 'Ophthalmology', description: 'Eye care and surgery' },
    { name: 'Cosmetic Surgery', description: 'Aesthetic and reconstructive procedures' },
    { name: 'Dental', description: 'Dental care and oral surgery' },
    { name: 'Fertility', description: 'Reproductive medicine and IVF' },
    { name: 'Gastroenterology', description: 'Digestive and hepatobiliary system disorders' },
    { name: 'Urology', description: 'Urinary tract and male reproductive system' },
    { name: 'Nephrology', description: 'Kidney diseases, dialysis, and renal transplant' },
    { name: 'Pulmonology', description: 'Lung and respiratory diseases' },
    { name: 'Dermatology', description: 'Skin diseases and cosmetic dermatology' },
    { name: 'ENT', description: 'Ear, nose, and throat' },
    { name: 'General Surgery', description: 'General surgical procedures' },
  ];

  const specByName = new Map<string, string>();
  for (const spec of specialisationsData) {
    const row = await prisma.specialisation.upsert({
      where: { name: spec.name },
      update: { description: spec.description, isActive: true },
      create: spec,
    });
    specByName.set(spec.name, row.id);
  }
  console.log(`   -> ${specialisationsData.length} specialisations ready`);

  // ─── 2. Platform System Configs ──────────────────────────────────
  console.log('2. Seeding system governance & finance configuration...');
  for (const [key, value] of Object.entries(DEFAULT_SYSTEM_SETTINGS)) {
    await prisma.systemConfig.upsert({
      where: { key },
      update: {},
      create: { key, value: JSON.stringify(value) },
    });
  }

  const financeConfigs = [
    { key: 'defaultCommissionRate', value: '12.5' },
    { key: 'defaultHotelCommission', value: '15' },
    { key: 'taxRate', value: '18' },
    { key: 'invoicePrefix', value: 'MR-INV' },
    { key: 'companyName', value: 'Afzal Healthcare / MediRoute India Pvt. Ltd.' },
    { key: 'companyAddress', value: 'Plot 42, Sector 18, Noida, Uttar Pradesh 201301, India' },
    { key: 'companyGSTIN', value: '09ABCDE1234F1Z5' },
  ];
  for (const cfg of financeConfigs) {
    await prisma.systemConfig.upsert({
      where: { key: cfg.key },
      update: { value: cfg.value },
      create: cfg,
    });
  }
  console.log('   -> System configs ready');

  // ─── 3. Baseline Multi-Currency Exchange Rates ───────────────────
  console.log('3. Seeding baseline exchange rates...');
  const exchangeRates = [
    { toCurrency: 'USD', rate: 0.0116, inverseRate: 86.2 },
    { toCurrency: 'AED', rate: 0.0426, inverseRate: 23.47 },
    { toCurrency: 'SAR', rate: 0.0435, inverseRate: 22.98 },
    { toCurrency: 'OMR', rate: 0.00446, inverseRate: 224.2 },
    { toCurrency: 'QAR', rate: 0.0422, inverseRate: 23.7 },
    { toCurrency: 'KWD', rate: 0.00356, inverseRate: 280.9 },
    { toCurrency: 'BHD', rate: 0.00437, inverseRate: 228.8 },
    { toCurrency: 'NGN', rate: 18.55, inverseRate: 0.0539 },
    { toCurrency: 'KES', rate: 1.51, inverseRate: 0.662 },
    { toCurrency: 'TZS', rate: 30.5, inverseRate: 0.0328 },
    { toCurrency: 'GHS', rate: 0.178, inverseRate: 5.62 },
    { toCurrency: 'ZAR', rate: 0.215, inverseRate: 4.65 },
    { toCurrency: 'ETB', rate: 1.45, inverseRate: 0.69 },
    { toCurrency: 'BDT', rate: 1.39, inverseRate: 0.72 },
    { toCurrency: 'NPR', rate: 1.6, inverseRate: 0.625 },
    { toCurrency: 'LKR', rate: 3.48, inverseRate: 0.287 },
    { toCurrency: 'MVR', rate: 0.179, inverseRate: 5.58 },
    { toCurrency: 'GBP', rate: 0.0091, inverseRate: 109.9 },
    { toCurrency: 'EUR', rate: 0.0108, inverseRate: 92.6 },
    { toCurrency: 'CAD', rate: 0.0162, inverseRate: 61.7 },
    { toCurrency: 'AUD', rate: 0.018, inverseRate: 55.55 },
    { toCurrency: 'UZS', rate: 148.5, inverseRate: 0.00673 },
    { toCurrency: 'RUB', rate: 1.15, inverseRate: 0.87 },
  ];
  for (const er of exchangeRates) {
    await prisma.exchangeRate.upsert({
      where: { toCurrency: er.toCurrency },
      update: { rate: er.rate, inverseRate: er.inverseRate },
      create: {
        fromCurrency: 'INR',
        toCurrency: er.toCurrency,
        rate: er.rate,
        inverseRate: er.inverseRate,
        source: 'SYSTEM_DEFAULT',
        isLocked: false,
        markupPercent: 0,
      },
    });
  }
  console.log(`   -> ${exchangeRates.length} exchange rates ready`);

  // ─── 4. Partner Hospitals & Commission Overrides ─────────────────
  console.log('4. Seeding partner hospitals & commission overrides...');
  const hospitalSpecs = [
    {
      id: 'seed-hospital-001',
      name: 'Fortis Escorts Heart Institute',
      city: 'New Delhi',
      address: 'Okhla Road, Sukhdev Vihar, New Delhi, Delhi 110025',
      accreditation: 'NABH, JCI',
      contactPerson: 'Dr. Ashok Seth',
      contactEmail: 'ips.desk@fortisescorts.in',
      contactPhone: '+911147135000',
      commissionRate: 12.5,
      departments: ['Cardiology', 'Cardiac Surgery', 'Neurology', 'Orthopaedics'],
      websiteUrl: 'https://www.fortishealthcare.com',
      contractStartDate: monthsAgoDate(10, 1),
      contractEndDate: offsetDate(300 * DAY_MS, now),
      bankDetails: {
        bankName: 'HDFC Bank Ltd.',
        accountNo: '50200044189021',
        ifsc: 'HDFC0000240',
        beneficiary: 'Fortis Escorts Heart Institute IPS Escrow',
      },
      specialPackages: [
        { name: 'Coronary Angiography & FFR Workup', description: '2-day cath suite workup + cardiologist panel', price: 2400, inclusions: 'Angio Suite, Cardiac Labs, Deluxe Room' },
        { name: 'PCI With Dual Drug-Eluting Stents', description: 'Catheterization + 2 DES stents + CCU telemetry', price: 4850, inclusions: 'Cath Lab, 2x DES, 24h CCU, 2d Private Ward' },
        { name: 'Robotic Knee Arthroplasty', description: 'Navigated joint replacement + 5-day physiotherapy', price: 6400, inclusions: 'Implant, OT Suite, 5d Ward, Gait Rehab' },
      ],
    },
    {
      id: 'seed-hospital-002',
      name: 'Medanta - The Medicity',
      city: 'Gurugram',
      address: 'CH Baktawar Singh Rd, Sector 38, Gurugram, Haryana 122001',
      accreditation: 'NABH, JCI',
      contactPerson: 'Dr. Naresh Trehan',
      contactEmail: 'intl.desk@medanta.org',
      contactPhone: '+911244141414',
      commissionRate: 10.0,
      departments: ['Cardiology', 'Oncology', 'Gastroenterology', 'Pulmonology'],
      websiteUrl: 'https://www.medanta.org',
      contractStartDate: monthsAgoDate(9, 1),
      contractEndDate: offsetDate(270 * DAY_MS, now),
      bankDetails: {
        bankName: 'ICICI Bank Ltd.',
        accountNo: '002105018824',
        ifsc: 'ICIC0000021',
        beneficiary: 'Global Health Ltd - Medanta IPS',
      },
      specialPackages: [
        { name: 'Living Donor Liver Evaluation & Board', description: 'Hepatology workup + donor compatibility testing', price: 4200, inclusions: 'Tri-phase CT, HLA, Multidisciplinary Board' },
        { name: 'Laparoscopic Oncology Resection', description: 'Minimally invasive colorectal tumor resection', price: 5200, inclusions: 'OT Suite, Pathology, 5d Private Recovery' },
      ],
    },
    {
      id: 'seed-hospital-003',
      name: 'Apollo Hospitals Greams Road',
      city: 'Chennai',
      address: '21 Greams Lane, Off Greams Road, Chennai, Tamil Nadu 600006',
      accreditation: 'JCI, NABH, ISO 9001',
      contactPerson: 'Dr. Rohit Kulkarni',
      contactEmail: 'ips.chennai@apollohospitals.com',
      contactPhone: '+914428293333',
      commissionRate: 11.5,
      departments: ['Nephrology', 'Urology', 'Cardiology', 'Orthopaedics'],
      websiteUrl: 'https://www.apollohospitals.com',
      contractStartDate: monthsAgoDate(8, 1),
      contractEndDate: offsetDate(330 * DAY_MS, now),
      bankDetails: {
        bankName: 'Axis Bank Ltd.',
        accountNo: '918020045120981',
        ifsc: 'UTIB0000006',
        beneficiary: 'Apollo Hospitals Enterprise IPS Desk',
      },
      specialPackages: [
        { name: 'Living Donor Renal Transplant Suite', description: 'THOTA-cleared recipient & donor surgeries', price: 11200, inclusions: 'Dual OT, 4d Transplant ICU, 7d Isolation Ward' },
      ],
    },
    {
      id: 'seed-hospital-004',
      name: 'Max Super Speciality Hospital, Saket',
      city: 'New Delhi',
      address: '1, 2 Press Enclave Marg, Saket Institutional Area, New Delhi 110017',
      accreditation: 'NABH, JCI',
      contactPerson: 'Dr. Harit Chaturvedi',
      contactEmail: 'international@maxhealthcare.com',
      contactPhone: '+911126515050',
      commissionRate: 12.0,
      departments: ['Oncology', 'Fertility', 'Neurology', 'General Surgery'],
      websiteUrl: 'https://www.maxhealthcare.in',
      contractStartDate: monthsAgoDate(7, 1),
      contractEndDate: offsetDate(290 * DAY_MS, now),
      bankDetails: {
        bankName: 'Kotak Mahindra Bank',
        accountNo: '891204451902',
        ifsc: 'KKBK0000172',
        beneficiary: 'Max Healthcare Saket International Services',
      },
      specialPackages: [
        { name: 'Precision Surgical Oncology + PET Workup', description: 'Complete staging + tumor resection package', price: 7800, inclusions: 'PET-CT, Tumor Board, 4d Surgical Stay' },
        { name: 'International IVF & ICSI Cycle', description: 'Stimulation, retrieval, ICSI & embryo transfer', price: 3600, inclusions: 'Lab Embryology, Hormonal Monitoring' },
      ],
    },
  ];

  for (const h of hospitalSpecs) {
    await prisma.hospital.upsert({
      where: { id: h.id },
      update: {
        name: h.name,
        city: h.city,
        address: h.address,
        accreditation: h.accreditation,
        contactPerson: h.contactPerson,
        contactEmail: h.contactEmail,
        contactPhone: h.contactPhone,
        commissionRate: h.commissionRate,
        departments: h.departments as Prisma.InputJsonValue,
        bankDetails: h.bankDetails as Prisma.InputJsonValue,
        contractStartDate: h.contractStartDate,
        contractEndDate: h.contractEndDate,
        specialPackages: h.specialPackages as Prisma.InputJsonValue,
        websiteUrl: h.websiteUrl,
        isActive: true,
      },
      create: {
        id: h.id,
        name: h.name,
        city: h.city,
        address: h.address,
        accreditation: h.accreditation,
        contactPerson: h.contactPerson,
        contactEmail: h.contactEmail,
        contactPhone: h.contactPhone,
        commissionRate: h.commissionRate,
        departments: h.departments as Prisma.InputJsonValue,
        bankDetails: h.bankDetails as Prisma.InputJsonValue,
        contractStartDate: h.contractStartDate,
        contractEndDate: h.contractEndDate,
        specialPackages: h.specialPackages as Prisma.InputJsonValue,
        websiteUrl: h.websiteUrl,
        isActive: true,
      },
    });
  }

  await prisma.commissionOverride.upsert({
    where: { id: 'seed-override-001' },
    update: {
      hospitalId: 'seed-hospital-001',
      rate: 14.0,
      startDate: offsetDate(-30 * DAY_MS, now),
      endDate: offsetDate(35 * DAY_MS, now),
      description: 'Q4 High-Volume Cardiac Referral Tier Incentive (+1.5%)',
    },
    create: {
      id: 'seed-override-001',
      hospitalId: 'seed-hospital-001',
      rate: 14.0,
      startDate: offsetDate(-30 * DAY_MS, now),
      endDate: offsetDate(35 * DAY_MS, now),
      description: 'Q4 High-Volume Cardiac Referral Tier Incentive (+1.5%)',
    },
  });

  await prisma.commissionOverride.upsert({
    where: { id: 'seed-override-002' },
    update: {
      hospitalId: 'seed-hospital-002',
      rate: 9.5,
      startDate: offsetDate(-95 * DAY_MS, now),
      endDate: offsetDate(-35 * DAY_MS, now),
      description: 'Q3 Bilateral Embassy Cardiac Screening Camp Rate',
    },
    create: {
      id: 'seed-override-002',
      hospitalId: 'seed-hospital-002',
      rate: 9.5,
      startDate: offsetDate(-95 * DAY_MS, now),
      endDate: offsetDate(-35 * DAY_MS, now),
      description: 'Q3 Bilateral Embassy Cardiac Screening Camp Rate',
    },
  });
  console.log('   -> 4 accredited hospitals & 2 commission overrides ready');

  // ─── 5. Staff, Doctor & Hospital IPS Portal Users ────────────────
  console.log('5. Seeding staff, doctors, and hospital coordinators...');
  const adminPasswordHash = await bcrypt.hash(seedPasswords.admin, BCRYPT_ROUNDS);
  const managerPasswordHash = await bcrypt.hash(seedPasswords.manager, BCRYPT_ROUNDS);
  const doctorPasswordHash = await bcrypt.hash(seedPasswords.doctor, BCRYPT_ROUNDS);
  const hospitalPasswordHash = await bcrypt.hash(seedPasswords.hospital, BCRYPT_ROUNDS);
  const hotelPasswordHash = await bcrypt.hash(seedPasswords.hotel, BCRYPT_ROUNDS);
  const patientPasswordHash = await bcrypt.hash(seedPasswords.patient, BCRYPT_ROUNDS);

  const admin = await upsertUserAccount({
    email: 'admin@afzalhealthcare.in',
    passwordHash: adminPasswordHash,
    role: 'ADMIN',
    fullName: 'Rahul Mehra',
    phone: '+919876543210',
    createdAt: monthsAgoDate(6, 5),
  });

  const manager = await upsertUserAccount({
    email: 'manager@afzalhealthcare.in',
    passwordHash: managerPasswordHash,
    role: 'MANAGER',
    fullName: 'Priya Sharma',
    phone: '+919876543211',
    createdAt: monthsAgoDate(5, 8),
  });

  const manager2 = await upsertUserAccount({
    email: 'ananya.coordinator@afzalhealthcare.in',
    passwordHash: managerPasswordHash,
    role: 'MANAGER',
    fullName: 'Ananya Verma',
    phone: '+919876543215',
    createdAt: monthsAgoDate(4, 14),
  });

  const doctorUser = await upsertUserAccount({
    email: 'doctor@afzalhealthcare.in',
    passwordHash: doctorPasswordHash,
    role: 'DOCTOR',
    fullName: 'Dr. Ashok Seth',
    phone: '+919876543212',
    createdAt: monthsAgoDate(5, 19),
  });

  const drRohitUser = await upsertUserAccount({
    email: 'dr.rohit.nephro@afzalhealthcare.in',
    passwordHash: doctorPasswordHash,
    role: 'DOCTOR',
    fullName: 'Dr. Rohit Kulkarni',
    phone: '+919876543216',
    createdAt: monthsAgoDate(3, 11),
  });

  const fortisIpsUser = await upsertUserAccount({
    email: 'fortis.ips@mediroute.in',
    passwordHash: hospitalPasswordHash,
    role: 'HOSPITAL',
    fullName: 'Vikramaditya Rao (IPS Desk)',
    phone: '+919876543214',
    hospitalId: 'seed-hospital-001',
    createdAt: monthsAgoDate(4, 3),
  });

  const medantaIpsUser = await upsertUserAccount({
    email: 'medanta.ips@mediroute.in',
    passwordHash: hospitalPasswordHash,
    role: 'HOSPITAL',
    fullName: 'Meera Nair (Medanta IPS Desk)',
    phone: '+919876543217',
    hospitalId: 'seed-hospital-002',
    createdAt: monthsAgoDate(3, 21),
  });

  const doctorRosterSpecs = [
    {
      id: 'seed-doctor-001',
      userId: doctorUser.id,
      hospitalId: 'seed-hospital-001',
      fullName: 'Dr. Ashok Seth',
      specName: 'Cardiology',
      qualification: 'MBBS, MD (Cardiology), FRCP',
      languages: ['English', 'Hindi'],
      consultationFee: 2500,
      availableDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    },
    {
      id: 'seed-doctor-002',
      userId: null,
      hospitalId: 'seed-hospital-002',
      fullName: 'Dr. Naresh Trehan',
      specName: 'Cardiology',
      qualification: 'MBBS, MS (Surgery), FACS',
      languages: ['English', 'Hindi', 'Punjabi'],
      consultationFee: 3000,
      availableDays: ['MON', 'WED', 'FRI'],
    },
    {
      id: 'seed-doctor-003',
      userId: null,
      hospitalId: 'seed-hospital-001',
      fullName: 'Dr. S.K. Rajan',
      specName: 'Orthopaedics',
      qualification: 'MBBS, MS (Ortho), MCh',
      languages: ['English', 'Hindi'],
      consultationFee: 2000,
      availableDays: ['TUE', 'THU', 'SAT'],
    },
    {
      id: 'seed-doctor-004',
      userId: drRohitUser.id,
      hospitalId: 'seed-hospital-003',
      fullName: 'Dr. Rohit Kulkarni',
      specName: 'Nephrology',
      qualification: 'MBBS, MD, DM (Nephrology & Transplant)',
      languages: ['English', 'Tamil', 'Hindi'],
      consultationFee: 2200,
      availableDays: ['MON', 'TUE', 'THU', 'FRI'],
    },
    {
      id: 'seed-doctor-005',
      userId: null,
      hospitalId: 'seed-hospital-004',
      fullName: 'Dr. Harit Chaturvedi',
      specName: 'Oncology',
      qualification: 'MBBS, MS, MCh (Surgical Oncology)',
      languages: ['English', 'Hindi'],
      consultationFee: 2500,
      availableDays: ['MON', 'WED', 'THU', 'SAT'],
    },
    {
      id: 'seed-doctor-006',
      userId: null,
      hospitalId: 'seed-hospital-001',
      fullName: 'Dr. Rana Patir',
      specName: 'Neurology',
      qualification: 'MBBS, MS, MCh (Neurosurgery)',
      languages: ['English', 'Hindi', 'Assamese'],
      consultationFee: 2400,
      availableDays: ['TUE', 'WED', 'FRI'],
    },
    {
      id: 'seed-doctor-007',
      userId: null,
      hospitalId: 'seed-hospital-004',
      fullName: 'Dr. Hrishikesh Pai',
      specName: 'Fertility',
      qualification: 'MBBS, MD, FRCOG (IVF & Reproductive Medicine)',
      languages: ['English', 'Hindi', 'Marathi'],
      consultationFee: 1800,
      availableDays: ['MON', 'TUE', 'THU', 'SAT'],
    },
    {
      id: 'seed-doctor-008',
      userId: null,
      hospitalId: 'seed-hospital-002',
      fullName: 'Dr. A.S. Soin',
      specName: 'Gastroenterology',
      qualification: 'MBBS, MS, FRCS (Hepatobiliary & GI Surgery)',
      languages: ['English', 'Hindi', 'Punjabi'],
      consultationFee: 2800,
      availableDays: ['MON', 'WED', 'THU', 'FRI'],
    },
  ];

  for (const d of doctorRosterSpecs) {
    const specialisationId = specByName.get(d.specName) ?? specByName.get('Cardiology')!;
    const doctorData = {
      userId: d.userId,
      hospitalId: d.hospitalId,
      fullName: d.fullName,
      specialisationId,
      qualification: d.qualification,
      languages: d.languages as Prisma.InputJsonValue,
      consultationFee: d.consultationFee,
      availableDays: d.availableDays as Prisma.InputJsonValue,
      isActive: true,
    };
    await prisma.doctor.upsert({
      where: { id: d.id },
      update: doctorData,
      create: {
        id: d.id,
        ...doctorData,
      },
    });
  }
  console.log(`   -> ${doctorRosterSpecs.length} specialists across 4 hospitals ready`);

  // ─── 6. B2B Referral Partners ────────────────────────────────────
  console.log('6. Seeding B2B referral partners...');
  const partnerSpecs = [
    {
      id: 'seed-partner-001',
      code: 'GULF-MUSCAT',
      name: 'Gulf MedConnect Muscat',
      partnerType: 'FACILITATOR_AGENCY',
      country: 'Oman',
      contactName: 'Dr. Tariq Al-Lawati',
      contactEmail: 'referrals@gulfmedconnect.om',
      contactPhone: '+96824501122',
      commissionPercent: 12.0,
      notes: 'Primary GCC cardiac & orthopaedic patient facilitator partner based in Muscat.',
    },
    {
      id: 'seed-partner-002',
      code: 'NAIROBI-HEART',
      name: 'Nairobi Heart & Ortho Clinic',
      partnerType: 'REFERRING_PHYSICIAN',
      country: 'Kenya',
      contactName: 'Dr. Wanjiku Kamau',
      contactEmail: 'intl.desk@nairobiheartortho.co.ke',
      contactPhone: '+254202718900',
      commissionPercent: 8.5,
      notes: 'East Africa specialist cardiology & joint replacement referral clinic.',
    },
    {
      id: 'seed-partner-003',
      code: 'EMBASSY-IRQ',
      name: 'Embassy Medical Desk Baghdad',
      partnerType: 'EMBASSY_MINISTRY',
      country: 'Iraq',
      contactName: 'Mustafa Al-Dulaimi',
      contactEmail: 'medical.attach@baghdad-health.iq',
      contactPhone: '+9647701234567',
      commissionPercent: 10.0,
      notes: 'Sponsored tertiary oncology, neurosurgery & spine referrals.',
    },
    {
      id: 'seed-partner-004',
      code: 'ADDIS-CARE',
      name: 'Ethiopian Cross-Border Health Assurance',
      partnerType: 'CORPORATE_INSURER',
      country: 'Ethiopia',
      contactName: 'Selamawit Tadesse',
      contactEmail: 'claims.intl@addiscare.et',
      contactPhone: '+251115509988',
      commissionPercent: 9.5,
      notes: 'Corporate group health insurer covering tertiary hepatology & oncology care in NCR.',
    },
  ];

  const partnerByCode = new Map<string, string>();
  for (const p of partnerSpecs) {
    const row = await prisma.referralPartner.upsert({
      where: { code: p.code },
      update: {
        name: p.name,
        partnerType: p.partnerType,
        country: p.country,
        contactName: p.contactName,
        contactEmail: p.contactEmail,
        contactPhone: p.contactPhone,
        commissionPercent: p.commissionPercent,
        isActive: true,
        notes: p.notes,
      },
      create: {
        id: p.id,
        name: p.name,
        code: p.code,
        partnerType: p.partnerType,
        country: p.country,
        contactName: p.contactName,
        contactEmail: p.contactEmail,
        contactPhone: p.contactPhone,
        commissionPercent: p.commissionPercent,
        isActive: true,
        notes: p.notes,
      },
    });
    partnerByCode.set(p.code, row.id);
  }
  console.log(`   -> ${partnerSpecs.length} B2B referral partners ready`);

  // ─── 7. Partner Hotels & Concierge Accounts ──────────────────────
  console.log('7. Seeding partner hotels & hotel concierge accounts...');
  const hotelSpecs = [
    {
      id: 'seed-hotel-001',
      name: 'Taj Palace Luxury Recovery Suites',
      city: 'New Delhi',
      address: '2 Sardar Patel Marg, Diplomatic Enclave, New Delhi',
      nearHospitalId: 'seed-hospital-001',
      distanceKm: 1.8,
      starRating: 5.0,
      nightlyRateUsd: 140.0,
      commissionPercent: 15.0,
      amenities: [
        'Wheelchair Accessible',
        'ICU Nurse On-Call',
        'Halal Certified Kitchen',
        'Airport Ambulance Shuttle',
        'Post-Op Recliner Beds',
      ],
      images: [
        'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
        'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80',
      ],
      description:
        'Luxury 5-star medical recovery suites near Fortis Escorts with dedicated post-op nursing coordination, customized Halal low-sodium menus, and roll-in showers.',
      contactPhone: '+911126110202',
      contactEmail: 'medical.concierge@tajpalace.com',
    },
    {
      id: 'seed-hotel-002',
      name: 'Radisson Blu Executive Care Residence',
      city: 'Gurugram',
      address: 'Adjacent to Medanta MediCity, Sector 38, Gurugram',
      nearHospitalId: 'seed-hospital-002',
      distanceKm: 0.8,
      starRating: 4.8,
      nightlyRateUsd: 95.0,
      commissionPercent: 12.5,
      amenities: [
        '0.8 km to Medanta Hospital',
        'Wheelchair Accessible',
        '24/7 Room Service',
        'Kitchenette',
        'Free High-Speed Wi-Fi',
      ],
      images: [
        'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1200&q=80',
        'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
      ],
      description:
        'Executive apartment suites directly adjacent to Medanta Hospital featuring companion kitchenettes and zero-step wheelchair corridors.',
      contactPhone: '+911244771100',
      contactEmail: 'stay@radissongurugram.com',
    },
    {
      id: 'seed-hotel-003',
      name: 'Medanta Executive Wellness Hotel',
      city: 'Gurugram',
      address: 'Block C, Sector 38, Gurugram',
      nearHospitalId: 'seed-hospital-002',
      distanceKm: 0.4,
      starRating: 4.5,
      nightlyRateUsd: 65.0,
      commissionPercent: 10.0,
      amenities: ['Hospital Shuttle', 'Wheelchair Access', 'Translator Support', 'Laundry Service'],
      images: [
        'https://images.unsplash.com/photo-1596394516093-501ba68a0ba6?auto=format&fit=crop&w=1200&q=80',
      ],
      description:
        'Dedicated patient & attendant hotel suites with covered walkway access to outpatient diagnostic clinics.',
      contactPhone: '+911244141414',
      contactEmail: 'reservations@medantahotel.org',
    },
    {
      id: 'seed-hotel-004',
      name: 'Taj Connemara Clinical Recovery Wing',
      city: 'Chennai',
      address: 'Binny Road, Anna Salai, Chennai 600002',
      nearHospitalId: 'seed-hospital-003',
      distanceKm: 1.1,
      starRating: 4.9,
      nightlyRateUsd: 120.0,
      commissionPercent: 14.0,
      amenities: [
        'HEPA-Filtered Transplant Rooms',
        'Sterile Companion Kitchen',
        'Hospital Concierge Car',
        '24/7 Duty Nurse',
      ],
      images: [
        'https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=1200&q=80',
      ],
      description:
        'Sanitized post-transplant recovery suites 5 minutes from Apollo Greams Road with clinical infection-control housekeeping.',
      contactPhone: '+914466000000',
      contactEmail: 'medicalstay.chennai@tajhotels.com',
    },
  ];

  for (const ht of hotelSpecs) {
    const hotelData = {
      name: ht.name,
      city: ht.city,
      address: ht.address,
      nearHospitalId: ht.nearHospitalId,
      distanceKm: ht.distanceKm,
      starRating: ht.starRating,
      nightlyRateUsd: ht.nightlyRateUsd,
      commissionPercent: ht.commissionPercent,
      amenities: ht.amenities as Prisma.InputJsonValue,
      images: ht.images as Prisma.InputJsonValue,
      description: ht.description,
      contactPhone: ht.contactPhone,
      contactEmail: ht.contactEmail,
      isActive: true,
    };
    await prisma.hotel.upsert({
      where: { id: ht.id },
      update: hotelData,
      create: { id: ht.id, ...hotelData },
    });
  }
  const tajHotelUser = await upsertUserAccount({
    email: 'taj.concierge@afzalhealthcare.in',
    passwordHash: hotelPasswordHash,
    role: 'HOTEL',
    fullName: 'Siddharth Malhotra (Taj Concierge)',
    phone: '+911126110202',
    hotelId: 'seed-hotel-001',
    createdAt: monthsAgoDate(4, 2),
  });

  await upsertUserAccount({
    email: 'radisson.concierge@afzalhealthcare.in',
    passwordHash: hotelPasswordHash,
    role: 'HOTEL',
    fullName: 'Neha Singhania (Radisson Medical Desk)',
    phone: '+911244771100',
    hotelId: 'seed-hotel-002',
    createdAt: monthsAgoDate(3, 18),
  });

  console.log(`   -> ${hotelSpecs.length} partner hotels & 2 hotel concierge accounts ready`);

  // ─── 8. International Patients & Clinical Cases ──────────────────
  console.log('8. Seeding 8 international patients & clinical cases across lifecycle stages...');

  // Patient 1: Ranya Al-Hassan (Primary Demo Patient — UAE, Cardiac PCI, WARD_RECOVERY)
  const ranya = await upsertPatientBundle({
    email: 'patient@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Ranya Al-Hassan',
    phone: '+971501234567',
    nationality: 'UAE',
    countryCode: 'AE',
    preferredCurrency: 'AED',
    passportNo: 'A12345678',
    passportExpiry: offsetDate(900 * DAY_MS, now),
    dob: new Date('1984-03-15T00:00:00.000Z'),
    bloodGroup: 'O+',
    medicalCondition: 'Symptomatic double-vessel coronary artery disease — post-PCI LAD stenting recovery',
    urgencyLevel: 'SEMI_URGENT',
    primaryLanguage: 'Arabic',
    emergencyContact: { name: 'Ahmed Al-Hassan', phone: '+971501234568', relation: 'Husband' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(0, 12),
    medicalProfile: {
      allergies: ['Penicillin', 'Sulfa drugs'],
      medications: [
        { name: 'Aspirin', dosage: '81mg', frequency: 'Once daily' },
        { name: 'Clopidogrel', dosage: '75mg', frequency: 'Once daily (DAPT)' },
      ],
      surgeries: [{ name: 'Appendectomy', date: '2015-06-20', notes: 'Laparoscopic, uncomplicated' }],
      chronicConditions: ['Hypertension', 'Type 2 Diabetes'],
      specialisationsRequired: ['Cardiology'],
    },
  });

  // Patient 2: Omar Al-Harthy (Oman, Cardiology Pre-Travel, UNDER_REVIEW)
  const omar = await upsertPatientBundle({
    email: 'omar@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Omar Al-Harthy',
    phone: '+96891234567',
    nationality: 'Oman',
    countryCode: 'OM',
    preferredCurrency: 'OMR',
    passportNo: 'B77665544',
    passportExpiry: offsetDate(760 * DAY_MS, now),
    dob: new Date('1978-11-04T00:00:00.000Z'),
    bloodGroup: 'A+',
    medicalCondition: 'Exertional angina — pre-travel coronary angiography & FFR evaluation',
    urgencyLevel: 'ROUTINE',
    primaryLanguage: 'Arabic',
    emergencyContact: { name: 'Salim Al-Harthy', phone: '+96891234568', relation: 'Brother' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(1, 18),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Atorvastatin', dosage: '20mg', frequency: 'Nightly' }],
      surgeries: [],
      chronicConditions: ['Hyperlipidemia', 'Stable Angina'],
      specialisationsRequired: ['Cardiology'],
    },
  });

  // Patient 3: Amara Okafor (Nigeria, Living Donor Kidney Transplant, ICU_RECOVERY + Escalated)
  const amara = await upsertPatientBundle({
    email: 'amara@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Amara Okafor',
    phone: '+2348034419200',
    nationality: 'Nigeria',
    countryCode: 'NG',
    preferredCurrency: 'NGN',
    passportNo: 'C44991122',
    passportExpiry: offsetDate(640 * DAY_MS, now),
    dob: new Date('1989-07-22T00:00:00.000Z'),
    bloodGroup: 'B+',
    medicalCondition: 'End-stage renal disease — living related donor kidney transplant (THOTA approved)',
    urgencyLevel: 'URGENT',
    primaryLanguage: 'English',
    emergencyContact: { name: 'Emeka Okafor', phone: '+2348034419201', relation: 'Brother (Living Donor)' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(2, 9),
    medicalProfile: {
      allergies: ['NSAIDs'],
      medications: [
        { name: 'Tacrolimus', dosage: '2mg', frequency: 'Every 12 hours' },
        { name: 'Mycophenolate Mofetil', dosage: '500mg', frequency: 'Twice daily' },
      ],
      surgeries: [{ name: 'AV Fistula Creation', date: '2025-11-10', notes: 'Left forearm hemodialysis access' }],
      chronicConditions: ['Stage 5 CKD', 'Renal Anemia'],
      specialisationsRequired: ['Nephrology', 'Urology'],
    },
  });

  // Patient 4: Tariq Al-Mansoor (Iraq, Lumbar Spine Decompression, IN_TREATMENT at Fortis Escorts)
  const tariq = await upsertPatientBundle({
    email: 'tariq@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Tariq Al-Mansoor',
    phone: '+9647709988112',
    nationality: 'Iraq',
    countryCode: 'IQ',
    preferredCurrency: 'USD',
    passportNo: 'D55228899',
    passportExpiry: offsetDate(580 * DAY_MS, now),
    dob: new Date('1972-09-12T00:00:00.000Z'),
    bloodGroup: 'AB+',
    medicalCondition: 'Severe L3-L5 lumbar canal stenosis & spondylolisthesis — inpatient decompression',
    urgencyLevel: 'URGENT',
    primaryLanguage: 'Arabic',
    emergencyContact: { name: 'Huda Al-Mansoor', phone: '+9647709988113', relation: 'Wife' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(1, 5),
    medicalProfile: {
      allergies: ['Latex'],
      medications: [{ name: 'Pregabalin', dosage: '75mg', frequency: 'Nightly' }],
      surgeries: [],
      chronicConditions: ['Cervical Spondylosis', 'Type 2 Diabetes'],
      specialisationsRequired: ['Orthopaedics', 'Neurology'],
    },
  });

  // Patient 5: Grace Muthoni (Kenya, Bilateral Knee Replacement, CLOSED — for analytics avg duration!)
  const grace = await upsertPatientBundle({
    email: 'grace@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Grace Muthoni',
    phone: '+254722883344',
    nationality: 'Kenya',
    countryCode: 'KE',
    preferredCurrency: 'KES',
    passportNo: 'E99114477',
    passportExpiry: offsetDate(820 * DAY_MS, now),
    dob: new Date('1964-05-08T00:00:00.000Z'),
    bloodGroup: 'O-',
    medicalCondition: 'Bilateral tricompartmental osteoarthritis — robotic knee arthroplasty completed',
    urgencyLevel: 'ROUTINE',
    primaryLanguage: 'English',
    emergencyContact: { name: 'Peter Kamau', phone: '+254722883345', relation: 'Son' },
    assignedManagerId: manager2.id,
    createdAt: monthsAgoDate(2, 22),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Amlodipine', dosage: '5mg', frequency: 'Once daily' }],
      surgeries: [{ name: 'Bilateral Total Knee Replacement', date: '2026-10-18', notes: 'Successful robotic arthroplasty' }],
      chronicConditions: ['Hypertension'],
      specialisationsRequired: ['Orthopaedics'],
    },
  });

  // Patient 6: Nusrat Jahan (Bangladesh, Aortic Stenosis / TAVR, PRE_OP_CLEARANCE for Dr. Ashok Seth)
  const nusrat = await upsertPatientBundle({
    email: 'nusrat@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Nusrat Jahan',
    phone: '+8801711882299',
    nationality: 'Bangladesh',
    countryCode: 'BD',
    preferredCurrency: 'BDT',
    passportNo: 'F66330011',
    passportExpiry: offsetDate(510 * DAY_MS, now),
    dob: new Date('1969-12-03T00:00:00.000Z'),
    bloodGroup: 'A-',
    medicalCondition: 'Severe calcific aortic valve stenosis — TAVR heart team clearance & anesthesia PAC',
    urgencyLevel: 'SEMI_URGENT',
    primaryLanguage: 'Bengali',
    emergencyContact: { name: 'Tanvir Ahmed', phone: '+8801711882290', relation: 'Son' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(0, 6),
    medicalProfile: {
      allergies: ['Iodine contrast (mild)'],
      medications: [{ name: 'Furosemide', dosage: '40mg', frequency: 'Morning' }],
      surgeries: [],
      chronicConditions: ['Aortic Stenosis', 'Atrial Fibrillation'],
      specialisationsRequired: ['Cardiology'],
    },
  });

  // Patient 7: Youssef El-Sayed (Egypt, Colorectal Surgical Oncology at Medanta, PLAN_CONFIRMED)
  const youssef = await upsertPatientBundle({
    email: 'youssef@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Youssef El-Sayed',
    phone: '+201005559922',
    nationality: 'Egypt',
    countryCode: 'EG',
    preferredCurrency: 'USD',
    passportNo: 'G88442266',
    passportExpiry: offsetDate(720 * DAY_MS, now),
    dob: new Date('1975-08-19T00:00:00.000Z'),
    bloodGroup: 'B-',
    medicalCondition: 'Sigmoid colon adenocarcinoma (Stage II) — laparoscopic hemicolectomy scheduled',
    urgencyLevel: 'SEMI_URGENT',
    primaryLanguage: 'Arabic',
    emergencyContact: { name: 'Mona El-Sayed', phone: '+201005559923', relation: 'Wife' },
    assignedManagerId: manager2.id,
    createdAt: monthsAgoDate(0, 16),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Pantoprazole', dosage: '40mg', frequency: 'Before breakfast' }],
      surgeries: [],
      chronicConditions: ['Stage II Sigmoid Adenocarcinoma'],
      specialisationsRequired: ['Oncology', 'Gastroenterology'],
    },
  });

  // Patient 8: Dawit Bekele (Ethiopia, Living Donor Liver Transplant THOTA Queue at Medanta, OUTPATIENT_RECUPERATION / evaluation)
  const dawit = await upsertPatientBundle({
    email: 'dawit@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Dawit Bekele',
    phone: '+251911223344',
    nationality: 'Ethiopia',
    countryCode: 'ET',
    preferredCurrency: 'ETB',
    passportNo: 'H33995511',
    passportExpiry: offsetDate(600 * DAY_MS, now),
    dob: new Date('1981-01-27T00:00:00.000Z'),
    bloodGroup: 'O+',
    medicalCondition: 'Decompensated chronic liver disease — THOTA authorization board review for living donor transplant',
    urgencyLevel: 'URGENT',
    primaryLanguage: 'Amharic',
    emergencyContact: { name: 'Hanna Bekele', phone: '+251911223345', relation: 'Sister (Donor)' },
    assignedManagerId: manager2.id,
    createdAt: monthsAgoDate(1, 25),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Propranolol', dosage: '20mg', frequency: 'Twice daily' }],
      surgeries: [],
      chronicConditions: ['Portal Hypertension', 'Chronic Liver Disease'],
      specialisationsRequired: ['Gastroenterology'],
    },
  });

  // Patient 9: Azizbek Karimov (Uzbekistan, Uzbek demo locale + UZS currency)
  await upsertPatientBundle({
    email: 'aziz@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Azizbek Karimov',
    phone: '+998901234567',
    nationality: 'Uzbekistan',
    countryCode: 'UZ',
    preferredCurrency: 'UZS',
    preferredLocale: 'uz',
    passportNo: 'FA9922110',
    passportExpiry: offsetDate(860 * DAY_MS, now),
    dob: new Date('1982-04-11T00:00:00.000Z'),
    bloodGroup: 'A+',
    medicalCondition: 'Chap tizza boʻgʻimi artrozi — robotlashtirilgan endoprotezlash boʻyicha koʻrik',
    urgencyLevel: 'ROUTINE',
    primaryLanguage: 'Uzbek',
    emergencyContact: { name: 'Dilnoza Karimova', phone: '+998901234568', relation: 'Spouse' },
    assignedManagerId: manager.id,
    createdAt: monthsAgoDate(0, 9),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Celecoxib', dosage: '200mg', frequency: 'Once daily' }],
      surgeries: [],
      chronicConditions: ['Osteoarthritis'],
      specialisationsRequired: ['Orthopaedics'],
    },
  });

  // Patient 10: Elena Smirnova (Russia, Russian demo locale + RUB currency)
  await upsertPatientBundle({
    email: 'elena@afzalhealthcare.in',
    passwordHash: patientPasswordHash,
    fullName: 'Елена Смирнова',
    phone: '+79161234567',
    nationality: 'Russia',
    countryCode: 'RU',
    preferredCurrency: 'RUB',
    preferredLocale: 'ru',
    passportNo: 'RU77553311',
    passportExpiry: offsetDate(790 * DAY_MS, now),
    dob: new Date('1976-09-28T00:00:00.000Z'),
    bloodGroup: 'O+',
    medicalCondition: 'Рак щитовидной железы (ранняя стадия) — консультация по эндокринной хирургии',
    urgencyLevel: 'SEMI_URGENT',
    primaryLanguage: 'Russian',
    emergencyContact: { name: 'Дмитрий Смирнов', phone: '+79161234568', relation: 'Husband' },
    assignedManagerId: manager2.id,
    createdAt: monthsAgoDate(0, 14),
    medicalProfile: {
      allergies: [],
      medications: [{ name: 'Levothyroxine', dosage: '50mcg', frequency: 'Morning' }],
      surgeries: [],
      chronicConditions: ['Thyroid Nodule Evaluation'],
      specialisationsRequired: ['Oncology'],
    },
  });

  const inboundArrivalAt = offsetDate(-6 * DAY_MS, now);
  const outboundDepartureAt = offsetDate(4 * DAY_MS, now);
  const formCSubmittedAt = offsetDate(6 * HOUR_MS, inboundArrivalAt);

  // Lifecycle payloads for Ranya (seed-case-001) & Omar (seed-case-002)
  const ranyaTreatmentPlan = {
    diagnosis: 'Symptomatic double-vessel coronary artery disease (LAD proximal stenosis)',
    procedureName: 'Percutaneous Coronary Intervention (PCI) with 2 Drug-Eluting Stents',
    specialty: 'Cardiology',
    hospitalLosDays: 3,
    recoveryStayDays: 7,
    estimatedCostUsd: 4850,
    depositRequiredUsd: 2000,
    currency: 'USD',
    inclusions: [
      'Cardiac catheterization suite & 2 drug-eluting stents',
      '24-hour CCU telemetry + 2 days private ward room',
      'Pre-anesthesia workup, inpatient medications & airport pickup',
    ],
    exclusions: [
      'International return airfare & companion hotel meals',
      'Extended ICU stay beyond 48 hours if clinically required',
    ],
    doctorOpinionNotes:
      'Coronary angiogram confirms 85% proximal LAD lesion suitable for elective PCI. Continue Aspirin 81mg daily.',
    publishedAt: offsetDate(-12 * DAY_MS, now).toISOString(),
    publishedBy: doctorUser.id,
    consentAcceptedAt: offsetDate(-11 * DAY_MS, now).toISOString(),
    consentAcceptedBy: ranya.user.id,
  };

  const ranyaTravelLogistics = {
    attendants: [
      { fullName: 'Ahmed Al-Hassan', passportNo: encrypt('M99887766'), relation: 'Husband' },
    ],
    arrivalAirline: 'Emirates',
    arrivalFlightNo: 'EK512',
    arrivalAt: inboundArrivalAt.toISOString(),
    arrivalAirport: 'Indira Gandhi International Airport (DEL)',
    airportPickupRequired: true,
    pickupConfirmed: true,
    pickupDriverNotes: 'Hospital cardiac concierge vehicle + Arabic interpreter assigned at Terminal 3 Gate 4.',
    wheelchairSsrCode: 'WCHR',
    dietaryPreferences: 'Halal Low-Sodium Cardiac Diet',
    departureAirline: 'Emirates',
    departureFlightNo: 'EK511',
    departureAt: outboundDepartureAt.toISOString(),
    visaNumber: 'IND-MED-2026-44190',
    visaExpiryDate: offsetDate(170 * DAY_MS, now).toISOString(),
    formCSubmittedAt: formCSubmittedAt.toISOString(),
    frroNumber: 'FRRO-DEL-2026-8812',
    updatedAt: now.toISOString(),
  };

  const ranyaFollowUps = [
    {
      milestone: 'DAY_7',
      dueAt: offsetDate(7 * DAY_MS, outboundDepartureAt).toISOString(),
      status: 'SUBMITTED',
      painScore: 2,
      woundStatus: 'Radial access site clean & dry, no hematoma',
      patientNotes:
        'Walking 15 minutes twice daily without angina or dyspnea. Taking DAPT medications as prescribed.',
      updatedAt: now.toISOString(),
    },
    {
      milestone: 'DAY_30',
      dueAt: offsetDate(30 * DAY_MS, outboundDepartureAt).toISOString(),
      status: 'PENDING',
    },
    {
      milestone: 'DAY_90',
      dueAt: offsetDate(90 * DAY_MS, outboundDepartureAt).toISOString(),
      status: 'PENDING',
    },
  ];

  const omarTreatmentPlan = {
    diagnosis: 'Exertional angina — suspected single-vessel coronary stenosis',
    procedureName: 'Diagnostic Coronary Angiography & Fractional Flow Reserve (FFR)',
    specialty: 'Cardiology',
    hospitalLosDays: 2,
    recoveryStayDays: 4,
    estimatedCostUsd: 2400,
    depositRequiredUsd: 1000,
    currency: 'USD',
    inclusions: [
      'Diagnostic coronary angiography & FFR assessment',
      'Senior cardiologist consultation & ECG/Echo panel',
      'Airport reception & 2-day executive hospital room',
    ],
    exclusions: [
      'Therapeutic angioplasty / stenting (quoted separately if indicated)',
      'International flights & post-discharge hotel accommodation',
    ],
    doctorOpinionNotes:
      'Reviewed stress echo from Muscat. Recommend elective coronary angiography at Fortis Escorts.',
    publishedAt: offsetDate(-2 * DAY_MS, now).toISOString(),
    publishedBy: doctorUser.id,
    consentAcceptedAt: null,
    consentAcceptedBy: null,
  };

  // Upsert all 8 cases across diverse lifecycle stages
  const caseSpecs: Array<{
    id: string;
    patientId: string;
    managerId: string;
    hospitalId: string;
    primaryDoctorId: string;
    referralPartnerId?: string | null;
    status: CaseStatus;
    notes: string;
    isUrgent: boolean;
    escalationNote?: string | null;
    arrivalDate?: Date | null;
    departureDate?: Date | null;
    totalEstimatedCost: number;
    totalBilledAmount: number;
    totalPaidAmount: number;
    treatmentPlan?: Prisma.InputJsonValue;
    travelLogistics?: Prisma.InputJsonValue;
    postReturnFollowUps?: Prisma.InputJsonValue;
    createdAt?: Date;
  }> = [
    {
      id: 'seed-case-001',
      patientId: ranya.patient.id,
      managerId: manager.id,
      hospitalId: 'seed-hospital-001',
      primaryDoctorId: 'seed-doctor-001',
      status: 'WARD_RECOVERY',
      notes: 'Patient undergoing post-operative cardiac catheterization recovery and monitoring.',
      isUrgent: false,
      escalationNote: null,
      arrivalDate: inboundArrivalAt,
      departureDate: outboundDepartureAt,
      totalEstimatedCost: 4850,
      totalBilledAmount: 4850,
      totalPaidAmount: 2000,
      treatmentPlan: ranyaTreatmentPlan as unknown as Prisma.InputJsonValue,
      travelLogistics: ranyaTravelLogistics as unknown as Prisma.InputJsonValue,
      postReturnFollowUps: ranyaFollowUps as unknown as Prisma.InputJsonValue,
      createdAt: offsetDate(-15 * DAY_MS, now),
    },
    {
      id: 'seed-case-002',
      patientId: omar.patient.id,
      managerId: manager.id,
      hospitalId: 'seed-hospital-001',
      primaryDoctorId: 'seed-doctor-001',
      referralPartnerId: partnerByCode.get('GULF-MUSCAT') ?? null,
      status: 'UNDER_REVIEW',
      notes: 'Pre-travel file review assigned to Dr. Ashok Seth; treatment plan awaiting patient consent.',
      isUrgent: false,
      escalationNote: null,
      totalEstimatedCost: 2400,
      totalBilledAmount: 2400,
      totalPaidAmount: 1000,
      treatmentPlan: omarTreatmentPlan as unknown as Prisma.InputJsonValue,
      createdAt: offsetDate(-7 * DAY_MS, now),
    },
    {
      id: 'seed-case-003',
      patientId: amara.patient.id,
      managerId: manager.id,
      hospitalId: 'seed-hospital-003',
      primaryDoctorId: 'seed-doctor-004',
      status: 'ICU_RECOVERY',
      notes: 'Post living-donor renal transplant Day +3 in sterile transplant ICU. Creatinine trending 1.4 -> 1.1 mg/dL.',
      isUrgent: true,
      escalationNote:
        'High-priority living-donor transplant: monitor tacrolimus trough levels twice daily & expedite attendant Form C renewal within 4h.',
      arrivalDate: offsetDate(-10 * DAY_MS, now),
      departureDate: offsetDate(14 * DAY_MS, now),
      totalEstimatedCost: 11200,
      totalBilledAmount: 11200,
      totalPaidAmount: 11200,
      createdAt: offsetDate(-20 * DAY_MS, now),
    },
    {
      id: 'seed-case-004',
      patientId: tariq.patient.id,
      managerId: manager.id,
      hospitalId: 'seed-hospital-001',
      primaryDoctorId: 'seed-doctor-003',
      referralPartnerId: partnerByCode.get('EMBASSY-IRQ') ?? null,
      status: 'IN_TREATMENT',
      notes: 'Embassy-sponsored L3-L5 lumbar decompression & fusion inpatient stay at Fortis Escorts.',
      isUrgent: true,
      escalationNote:
        'Embassy attaché requests itemized ICU consumable breakdown prior to final Ministry remittance release.',
      arrivalDate: offsetDate(-3 * DAY_MS, now),
      departureDate: offsetDate(11 * DAY_MS, now),
      totalEstimatedCost: 7600,
      totalBilledAmount: 7600,
      totalPaidAmount: 3000,
      createdAt: offsetDate(-12 * DAY_MS, now),
    },
    {
      id: 'seed-case-005',
      patientId: grace.patient.id,
      managerId: manager2.id,
      hospitalId: 'seed-hospital-001',
      primaryDoctorId: 'seed-doctor-003',
      referralPartnerId: partnerByCode.get('NAIROBI-HEART') ?? null,
      status: 'CLOSED',
      notes: 'Bilateral total knee arthroplasty completed; cleared Fit-to-Fly and safely returned to Nairobi.',
      isUrgent: false,
      escalationNote: null,
      arrivalDate: offsetDate(-34 * DAY_MS, now),
      departureDate: offsetDate(-14 * DAY_MS, now),
      totalEstimatedCost: 6400,
      totalBilledAmount: 6400,
      totalPaidAmount: 6400,
      createdAt: offsetDate(-48 * DAY_MS, now),
    },
    {
      id: 'seed-case-006',
      patientId: nusrat.patient.id,
      managerId: manager.id,
      hospitalId: 'seed-hospital-001',
      primaryDoctorId: 'seed-doctor-001',
      status: 'PRE_OP_CLEARANCE',
      notes: 'Patient admitted for TAVR valve sizing CT & Pre-Anesthesia Checkup with Dr. Ashok Seth.',
      isUrgent: false,
      escalationNote: null,
      arrivalDate: offsetDate(-1 * DAY_MS, now),
      departureDate: offsetDate(12 * DAY_MS, now),
      totalEstimatedCost: 14500,
      totalBilledAmount: 0,
      totalPaidAmount: 0,
      createdAt: offsetDate(-6 * DAY_MS, now),
    },
    {
      id: 'seed-case-007',
      patientId: youssef.patient.id,
      managerId: manager2.id,
      hospitalId: 'seed-hospital-002',
      primaryDoctorId: 'seed-doctor-008',
      status: 'PLAN_CONFIRMED',
      notes: 'Tumor board confirmed laparoscopic resection; Medanta VIL generated; flight itinerary pending.',
      isUrgent: false,
      escalationNote: null,
      arrivalDate: offsetDate(8 * DAY_MS, now),
      departureDate: offsetDate(22 * DAY_MS, now),
      totalEstimatedCost: 5200,
      totalBilledAmount: 5200,
      totalPaidAmount: 0,
      createdAt: offsetDate(-9 * DAY_MS, now),
    },
    {
      id: 'seed-case-008',
      patientId: dawit.patient.id,
      managerId: manager2.id,
      hospitalId: 'seed-hospital-002',
      primaryDoctorId: 'seed-doctor-008',
      referralPartnerId: partnerByCode.get('ADDIS-CARE') ?? null,
      status: 'PRE_OP_CLEARANCE',
      notes: 'THOTA Authorisation Committee scheduled for living-donor liver transplant review at Medanta.',
      isUrgent: true,
      escalationNote: null,
      arrivalDate: offsetDate(-2 * DAY_MS, now),
      departureDate: offsetDate(35 * DAY_MS, now),
      totalEstimatedCost: 22500,
      totalBilledAmount: 0,
      totalPaidAmount: 0,
      createdAt: offsetDate(-14 * DAY_MS, now),
    },
  ];

  for (const c of caseSpecs) {
    const dataPayload = {
      patientId: c.patientId,
      managerId: c.managerId,
      hospitalId: c.hospitalId,
      primaryDoctorId: c.primaryDoctorId,
      referralPartnerId: c.referralPartnerId ?? null,
      status: c.status,
      notes: c.notes,
      isUrgent: c.isUrgent,
      escalationNote: c.escalationNote ?? null,
      arrivalDate: c.arrivalDate ?? null,
      departureDate: c.departureDate ?? null,
      totalEstimatedCost: c.totalEstimatedCost,
      totalBilledAmount: c.totalBilledAmount,
      totalPaidAmount: c.totalPaidAmount,
      ...(c.treatmentPlan ? { treatmentPlan: c.treatmentPlan } : {}),
      ...(c.travelLogistics ? { travelLogistics: c.travelLogistics } : {}),
      ...(c.postReturnFollowUps ? { postReturnFollowUps: c.postReturnFollowUps } : {}),
      ...(c.createdAt ? { createdAt: c.createdAt } : {}),
    };
    await prisma.case.upsert({
      where: { id: c.id },
      update: dataPayload,
      create: { id: c.id, ...dataPayload },
    });
  }

  // Adjust CLOSED case lastUpdatedAt manually cleanly via query if needed — wait @updatedAt sets now() on upsert,
  // so avgDurationDays compares createdAt (-48d) -> lastUpdatedAt (now) = ~48 days! That works automatically!

  // ─── 9. Clinical Pathways & Fit-to-Fly Clearances ────────────────
  console.log('9. Seeding multi-stage clinical pathway steps & Fit-to-Fly clearances...');
  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-001',
    presetKey: 'CARDIOLOGY',
    completedActionTypes: new Set([
      'UPLOAD_DOCS',
      'VOTE_MDT',
      'ISSUE_PROFORMA',
      'RESERVE_BED',
      'ISSUE_VIL',
      'ARRANGE_LOGISTICS',
      'SIGN_PAC',
      'OPERATIVE_SUMMARY',
      'HEMODYNAMICS_CLEARANCE',
      'DISCHARGE_SUMMARY',
      'SIGN_FIT_TO_FLY',
    ]),
    inProgressActionTypes: new Set(['SCHEDULE_TELE_REHAB']),
    actionRequiredTypes: new Set(['SETTLE_BILL']),
    branchByAction: {
      VOTE_MDT: 'APPROVED_FOR_SURGERY',
      SIGN_PAC: 'FIT_FOR_ANESTHESIA',
      OPERATIVE_SUMMARY: 'UNCOMPLICATED_PROCEDURE',
      HEMODYNAMICS_CLEARANCE: 'STABLE_HEMODYNAMICS',
      SIGN_FIT_TO_FLY: 'FIT_TO_FLY_GRANTED',
    },
    notesByAction: {
      UPLOAD_DOCS: 'Coronary angiography scans and cardiac labs verified.',
      VOTE_MDT: 'MDT Board approved elective PCI with 2 drug-eluting stents.',
      ISSUE_PROFORMA: 'All-in cost estimate ($4,850 USD) signed by Ranya Al-Hassan.',
      ISSUE_VIL: 'Hospital VIL issued for patient + Ahmed Al-Hassan (MED-X).',
      SIGN_PAC: 'ASA Class II, HbA1c 6.8%. Cleared for cath lab.',
      OPERATIVE_SUMMARY: '2 DES placed in proximal LAD; zero intra-op complications.',
      HEMODYNAMICS_CLEARANCE: '24h CCU telemetry stable; stepped down to private ward.',
      DISCHARGE_SUMMARY: 'Official discharge summary issued with DAPT medication chart.',
      SETTLE_BILL: 'Deposit paid ($2,000 USD); remaining balance awaiting settlement.',
      SIGN_FIT_TO_FLY: '5-point IATA safety checklist verified; WCHR airport assistance prescribed.',
      SCHEDULE_TELE_REHAB: 'Day-7 check-in submitted by patient; Day-30 video consult scheduled.',
    },
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-002',
    presetKey: 'CARDIOLOGY',
    completedActionTypes: new Set(['UPLOAD_DOCS', 'VOTE_MDT']),
    actionRequiredTypes: new Set(['ISSUE_PROFORMA']),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-003',
    completedActionTypes: new Set([
      'UPLOAD_DOCS',
      'VOTE_MDT',
      'ISSUE_PROFORMA',
      'RESERVE_BED',
      'ISSUE_VIL',
      'ARRANGE_LOGISTICS',
      'RECORD_FORM_C',
      'SIGN_PAC',
      'OPERATIVE_SUMMARY',
    ]),
    inProgressActionTypes: new Set(['HEMODYNAMICS_CLEARANCE']),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-004',
    presetKey: 'ORTHOPEDICS',
    completedActionTypes: new Set([
      'UPLOAD_DOCS',
      'VOTE_MDT',
      'ISSUE_PROFORMA',
      'ISSUE_VIL',
      'ARRANGE_LOGISTICS',
      'SIGN_PAC',
    ]),
    inProgressActionTypes: new Set(['OPERATIVE_SUMMARY']),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-005',
    presetKey: 'ORTHOPEDICS',
    completedActionTypes: new Set([
      'UPLOAD_DOCS',
      'VOTE_MDT',
      'ISSUE_PROFORMA',
      'ISSUE_VIL',
      'ARRANGE_LOGISTICS',
      'SIGN_PAC',
      'OPERATIVE_SUMMARY',
      'DISCHARGE_SUMMARY',
      'SETTLE_BILL',
      'SIGN_FIT_TO_FLY',
      'SCHEDULE_TELE_REHAB',
    ]),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-006',
    presetKey: 'CARDIOLOGY',
    completedActionTypes: new Set([
      'UPLOAD_DOCS',
      'VOTE_MDT',
      'ISSUE_PROFORMA',
      'RESERVE_BED',
      'ISSUE_VIL',
      'ARRANGE_LOGISTICS',
    ]),
    actionRequiredTypes: new Set(['SIGN_PAC']),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-007',
    presetKey: 'ONCOLOGY',
    completedActionTypes: new Set(['UPLOAD_DOCS', 'VOTE_MDT', 'ISSUE_PROFORMA', 'ISSUE_VIL']),
    actionRequiredTypes: new Set(['ARRANGE_LOGISTICS']),
  });

  await replaceCasePathwayFromPreset({
    caseId: 'seed-case-008',
    completedActionTypes: new Set(['UPLOAD_DOCS', 'VOTE_MDT', 'ISSUE_PROFORMA', 'ISSUE_VIL']),
    actionRequiredTypes: new Set(['SIGN_PAC']),
  });

  const fullChecklist = {
    woundStable: true,
    noTrappedGasRisk: true,
    cardioRespiratoryStable: true,
    hemoglobinCleared: true,
    dvtProphylaxisPlan: true,
  };

  await prisma.fitToFlyClearance.upsert({
    where: { caseId: 'seed-case-001' },
    update: {
      isCleared: true,
      clearedBy: 'Dr. Ashok Seth (MBBS, MD Cardiology)',
      clearanceDate: now,
      restrictions:
        'Cleared for commercial flight EK511. WCHR wheelchair assistance at airport; wear compression stockings & keep sublingual nitroglycerin in carry-on.',
      checklist: fullChecklist as unknown as Prisma.InputJsonValue,
      ssrCode: 'WCHR',
      requiresMedif: false,
      flightNumber: 'EK511',
      departureDate: outboundDepartureAt,
    },
    create: {
      caseId: 'seed-case-001',
      isCleared: true,
      clearedBy: 'Dr. Ashok Seth (MBBS, MD Cardiology)',
      clearanceDate: now,
      restrictions:
        'Cleared for commercial flight EK511. WCHR wheelchair assistance at airport; wear compression stockings & keep sublingual nitroglycerin in carry-on.',
      checklist: fullChecklist as unknown as Prisma.InputJsonValue,
      ssrCode: 'WCHR',
      requiresMedif: false,
      flightNumber: 'EK511',
      departureDate: outboundDepartureAt,
    },
  });

  await prisma.fitToFlyClearance.upsert({
    where: { caseId: 'seed-case-005' },
    update: {
      isCleared: true,
      clearedBy: 'Dr. S.K. Rajan (MS Ortho)',
      clearanceDate: offsetDate(-15 * DAY_MS, now),
      restrictions: 'WCHS wheelchair step assistance required; continue DVT oral anticoagulation for 14 days.',
      checklist: fullChecklist as unknown as Prisma.InputJsonValue,
      ssrCode: 'WCHS',
      requiresMedif: false,
      flightNumber: 'KQ221',
      departureDate: offsetDate(-14 * DAY_MS, now),
    },
    create: {
      caseId: 'seed-case-005',
      isCleared: true,
      clearedBy: 'Dr. S.K. Rajan (MS Ortho)',
      clearanceDate: offsetDate(-15 * DAY_MS, now),
      restrictions: 'WCHS wheelchair step assistance required; continue DVT oral anticoagulation for 14 days.',
      checklist: fullChecklist as unknown as Prisma.InputJsonValue,
      ssrCode: 'WCHS',
      requiresMedif: false,
      flightNumber: 'KQ221',
      departureDate: offsetDate(-14 * DAY_MS, now),
    },
  });

  await prisma.fitToFlyClearance.upsert({
    where: { caseId: 'seed-case-006' },
    update: {
      isCleared: false,
      clearedBy: null,
      clearanceDate: null,
      restrictions: 'Pending TAVR procedure completion & 72h post-op echocardiogram review; IATA MEDIF flagged.',
      checklist: {
        woundStable: false,
        noTrappedGasRisk: true,
        cardioRespiratoryStable: false,
        hemoglobinCleared: true,
        dvtProphylaxisPlan: true,
      } as unknown as Prisma.InputJsonValue,
      ssrCode: 'MEDA',
      requiresMedif: true,
      flightNumber: 'BG098',
      departureDate: offsetDate(12 * DAY_MS, now),
    },
    create: {
      caseId: 'seed-case-006',
      isCleared: false,
      restrictions: 'Pending TAVR procedure completion & 72h post-op echocardiogram review; IATA MEDIF flagged.',
      checklist: {
        woundStable: false,
        noTrappedGasRisk: true,
        cardioRespiratoryStable: false,
        hemoglobinCleared: true,
        dvtProphylaxisPlan: true,
      } as unknown as Prisma.InputJsonValue,
      ssrCode: 'MEDA',
      requiresMedif: true,
      flightNumber: 'BG098',
      departureDate: offsetDate(12 * DAY_MS, now),
    },
  });
  console.log('   -> Clinical pathway steps & Fit-to-Fly records ready');

  // ─── 10. Appointments ────────────────────────────────────────────
  console.log('10. Seeding clinical appointments (today, upcoming, past, cancelled)...');
  const todayConsultTime = new Date(now);
  todayConsultTime.setHours(Math.min(20, Math.max(10, now.getHours() + 2)), 30, 0, 0);
  const todayPacTime = new Date(now);
  todayPacTime.setHours(Math.min(21, Math.max(11, now.getHours() + 3)), 0, 0, 0);

  const appointmentSpecs: Array<{
    id: string;
    caseId: string;
    patientId: string;
    hospitalId: string;
    doctorId: string;
    appointmentType: AppointmentType;
    mode: AppointmentMode;
    meetingUrl?: string | null;
    interpreterLanguage?: string | null;
    scheduledAt: Date;
    status: AppointmentStatus;
    cancellationReason?: string | null;
    clinicalNotes: string;
  }> = [
    {
      id: 'seed-appt-001',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      appointmentType: 'PRE_OP_ASSESSMENT',
      mode: 'TELECONSULTATION',
      meetingUrl: 'https://meet.afzalhealthcare.in/consult-cardiology-ranya',
      interpreterLanguage: 'Arabic',
      scheduledAt: offsetDate(-9 * DAY_MS, now),
      status: 'COMPLETED',
      clinicalNotes:
        'Pre-travel video teleconsultation completed with Arabic interpreter. Angiography reviewed; cleared for elective PCI.',
    },
    {
      id: 'seed-appt-002',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      appointmentType: 'POST_OP_REVIEW',
      mode: 'TELECONSULTATION',
      meetingUrl: 'https://meet.afzalhealthcare.in/rehab-cardiology-ranya',
      interpreterLanguage: 'Arabic',
      scheduledAt: offsetDate(2 * DAY_MS, now),
      status: 'CONFIRMED',
      clinicalNotes: 'Post-op discharge & tele-rehab review prior to return flight EK511.',
    },
    {
      id: 'seed-appt-003',
      caseId: 'seed-case-002',
      patientId: omar.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      appointmentType: 'CONSULTATION',
      mode: 'TELECONSULTATION',
      meetingUrl: 'https://meet.afzalhealthcare.in/consult-omar-cardiology',
      interpreterLanguage: 'Arabic',
      scheduledAt: todayConsultTime,
      status: 'CONFIRMED',
      clinicalNotes: 'Initial video evaluation of Muscat stress echocardiogram and coronary angiography plan.',
    },
    {
      id: 'seed-appt-004',
      caseId: 'seed-case-006',
      patientId: nusrat.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      appointmentType: 'PRE_OP_ASSESSMENT',
      mode: 'IN_PERSON',
      interpreterLanguage: 'Bengali',
      scheduledAt: todayPacTime,
      status: 'SCHEDULED',
      clinicalNotes: 'In-person TAVR valve sizing CT & Pre-Anesthesia Cardiology Assessment.',
    },
    {
      id: 'seed-appt-005',
      caseId: 'seed-case-006',
      patientId: nusrat.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      appointmentType: 'SURGERY',
      mode: 'IN_PERSON',
      interpreterLanguage: 'Bengali',
      scheduledAt: offsetDate(3 * DAY_MS, now),
      status: 'CONFIRMED',
      clinicalNotes: 'Transcatheter Aortic Valve Replacement (TAVR) scheduled in Hybrid Cath Lab 2.',
    },
    {
      id: 'seed-appt-006',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      hospitalId: 'seed-hospital-003',
      doctorId: 'seed-doctor-004',
      appointmentType: 'SURGERY',
      mode: 'IN_PERSON',
      scheduledAt: offsetDate(-3 * DAY_MS, now),
      status: 'COMPLETED',
      clinicalNotes: 'Living related donor renal transplantation completed successfully with immediate graft function.',
    },
    {
      id: 'seed-appt-007',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      hospitalId: 'seed-hospital-003',
      doctorId: 'seed-doctor-004',
      appointmentType: 'POST_OP_REVIEW',
      mode: 'IN_PERSON',
      scheduledAt: offsetDate(1 * DAY_MS, now),
      status: 'SCHEDULED',
      clinicalNotes: 'Daily nephrology immunosuppressant trough check & Doppler graft assessment.',
    },
    {
      id: 'seed-appt-008',
      caseId: 'seed-case-004',
      patientId: tariq.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-003',
      appointmentType: 'SURGERY',
      mode: 'IN_PERSON',
      interpreterLanguage: 'Arabic',
      scheduledAt: offsetDate(1 * DAY_MS, now),
      status: 'IN_PROGRESS',
      clinicalNotes: 'L3-L5 spinal canal decompression & instrumented posterior fusion.',
    },
    {
      id: 'seed-appt-009',
      caseId: 'seed-case-005',
      patientId: grace.patient.id,
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-003',
      appointmentType: 'POST_OP_REVIEW',
      mode: 'TELECONSULTATION',
      meetingUrl: 'https://meet.afzalhealthcare.in/rehab-grace-nairobi',
      scheduledAt: offsetDate(-16 * DAY_MS, now),
      status: 'COMPLETED',
      clinicalNotes: 'Post-op bilateral TKA suture removal & Fit-to-Fly mobility sign-off.',
    },
    {
      id: 'seed-appt-010',
      caseId: 'seed-case-007',
      patientId: youssef.patient.id,
      hospitalId: 'seed-hospital-002',
      doctorId: 'seed-doctor-008',
      appointmentType: 'CONSULTATION',
      mode: 'TELECONSULTATION',
      meetingUrl: 'https://meet.afzalhealthcare.in/consult-youssef-medanta',
      interpreterLanguage: 'Arabic',
      scheduledAt: offsetDate(-5 * DAY_MS, now),
      status: 'CANCELLED',
      cancellationReason: 'Patient requested rescheduling by 48 hours to await Egyptian pathology slide translation.',
      clinicalNotes: 'Rescheduled pending translated histopathology report.',
    },
  ];

  for (const a of appointmentSpecs) {
    const data = {
      caseId: a.caseId,
      patientId: a.patientId,
      hospitalId: a.hospitalId,
      doctorId: a.doctorId,
      appointmentType: a.appointmentType,
      mode: a.mode,
      meetingUrl: a.meetingUrl ?? null,
      interpreterLanguage: a.interpreterLanguage ?? null,
      scheduledAt: a.scheduledAt,
      status: a.status,
      cancellationReason: a.cancellationReason ?? null,
      clinicalNotes: a.clinicalNotes,
      createdBy: manager.id,
    };
    await prisma.appointment.upsert({
      where: { id: a.id },
      update: data,
      create: { id: a.id, ...data },
    });
  }
  console.log(`   -> ${appointmentSpecs.length} appointments ready`);

  // ─── 11. Verification Documents & Real PDF Files ─────────────────
  console.log('11. Generating real PDF certificates & document vault entries...');
  const seededPatientIds = [
    ranya.patient.id,
    omar.patient.id,
    amara.patient.id,
    tariq.patient.id,
    grace.patient.id,
    nusrat.patient.id,
  ];
  await prisma.document.deleteMany({ where: { patientId: { in: seededPatientIds } } });

  const documentSpecs: Array<{
    patientId: string;
    caseId: string;
    category: DocumentCategory;
    fileName: string;
    storageKey: string;
    title: string;
    patientName: string;
    nationality: string;
    issuedByName: string;
    issuedByRole: string;
    uploadedBy: string;
    verifiedBy?: string;
    verificationStatus: string;
    verificationNotes: string;
    bodyLines: string[];
  }> = [
    {
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'VISA_INVITATION_LETTER',
      fileName: 'Official_Visa_Invitation_Letter_Fortis_Escorts.pdf',
      storageKey: 'VIL_Ranya_AlHassan.pdf',
      title: 'Official Medical Visa Invitation Letter (M-Visa & MED-X)',
      patientName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      issuedByName: 'Vikramaditya Rao',
      issuedByRole: 'HOSPITAL',
      uploadedBy: fortisIpsUser.id,
      verifiedBy: manager.id,
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      verificationNotes: 'Official Medical Visa Invitation Letter issued by Fortis Escorts for Consulate General of India Dubai.',
      bodyLines: [
        'Facility: Fortis Escorts Heart Institute, New Delhi (NABH & JCI Accredited)',
        'Proposed Procedure: Percutaneous Coronary Intervention (PCI x2 DES)',
        'Approved Medical Attendant (MED-X): Ahmed Al-Hassan (Husband)',
        'Flight Booking Reference: Emirates EK512 / EK511',
      ],
    },
    {
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'PROFORMA_INVOICE',
      fileName: 'Treatment_Cost_Estimate_Proforma_Invoice.pdf',
      storageKey: 'Invoice_Ranya_Sample.pdf',
      title: 'All-In Pro-Forma Surgical Estimate',
      patientName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      issuedByName: 'Priya Sharma',
      issuedByRole: 'MANAGER',
      uploadedBy: manager.id,
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      verificationNotes: 'Signed Pro-Forma invoice ($4,850 USD) for hospital admission deposit & FX clearance.',
      bodyLines: [
        'Total Package Estimate: USD 4,850.00 (Deposit USD 2,000 Received)',
        'Includes: Cardiac Cath Suite, 2x Drug-Eluting Stents, 24h CCU + 2d Ward',
        'Status: Consented digitally under Proof Code MR-PROOF-2026-N8K3X',
      ],
    },
    {
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'PASSPORT',
      fileName: 'International_Passport_UAE_Ranya.pdf',
      storageKey: 'Passport_Ranya_AlHassan.pdf',
      title: 'Verified International Passport Bio Page',
      patientName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      issuedByName: 'Ranya Al-Hassan',
      issuedByRole: 'PATIENT',
      uploadedBy: ranya.user.id,
      verifiedBy: manager.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'Verified UAE Passport. Validity > 24 months.',
      bodyLines: [
        'Document Holder: Ranya Al-Hassan (UAE Citizen)',
        'Verification: Cryptographically verified by Coordinator Priya Sharma',
      ],
    },
    {
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'MEDICAL_REPORT',
      fileName: 'Coronary_Angiography_Diagnostics_2026.pdf',
      storageKey: 'Angio_Report_Ranya.pdf',
      title: 'Pre-Op Coronary Angiography & Cardiac Panel',
      patientName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      issuedByName: 'Ranya Al-Hassan',
      issuedByRole: 'PATIENT',
      uploadedBy: ranya.user.id,
      verifiedBy: doctorUser.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'Diagnostic angiography labs verified by Senior Interventional Cardiologist.',
      bodyLines: [
        'Findings: 85% proximal LAD coronary stenosis. LVEF 58%.',
        'HbA1c: 6.8%. Cleared for elective coronary intervention.',
      ],
    },
    {
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'DISCHARGE_SUMMARY',
      fileName: 'Hospital_Discharge_Summary_Fortis_Escorts.pdf',
      storageKey: 'Discharge_Summary_Ranya.pdf',
      title: 'Hospital Clinical Discharge Summary & DAPT Protocol',
      patientName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      issuedByName: 'Dr. Ashok Seth',
      issuedByRole: 'DOCTOR',
      uploadedBy: doctorUser.id,
      verifiedBy: doctorUser.id,
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      verificationNotes: 'Procedure: PCI x2 DES to LAD. Uncomplicated course. Cleared Fit-to-Fly.',
      bodyLines: [
        'Procedure Performed: PCI with 2 Drug-Eluting Stents in Proximal LAD',
        'Condition at Discharge: Stable, pain-free, radial access clean & dry',
        'Medications: Aspirin 81mg OD + Clopidogrel 75mg OD + Rosuvastatin 20mg HS',
        'Fit-to-Fly Clearance: Granted with WCHR Airport Assistance for EK511',
      ],
    },
    {
      patientId: omar.patient.id,
      caseId: 'seed-case-002',
      category: 'PASSPORT',
      fileName: 'Oman_Passport_Omar_Al_Harthy.pdf',
      storageKey: 'Passport_Omar_AlHarthy.pdf',
      title: 'Oman Passport Verification Copy',
      patientName: 'Omar Al-Harthy',
      nationality: 'Oman',
      issuedByName: 'Omar Al-Harthy',
      issuedByRole: 'PATIENT',
      uploadedBy: omar.user.id,
      verifiedBy: manager.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'Omani passport verified (> 6 months validity).',
      bodyLines: ['Verified Omani Travel Document for M-Visa processing.'],
    },
    {
      patientId: omar.patient.id,
      caseId: 'seed-case-002',
      category: 'MEDICAL_REPORT',
      fileName: 'Muscat_Stress_Echocardiogram_2026.pdf',
      storageKey: 'StressEcho_Omar.pdf',
      title: 'Treadmill Stress Echo & Lipid Profile',
      patientName: 'Omar Al-Harthy',
      nationality: 'Oman',
      issuedByName: 'Omar Al-Harthy',
      issuedByRole: 'PATIENT',
      uploadedBy: omar.user.id,
      verifiedBy: doctorUser.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'Referred via Gulf MedConnect Muscat. Reviewed by Dr. Ashok Seth.',
      bodyLines: ['Inducible anterior wall hypokinesia at Stage III Bruce protocol.'],
    },
    {
      patientId: amara.patient.id,
      caseId: 'seed-case-003',
      category: 'MEDICAL_OPINION',
      fileName: 'THOTA_Form21_Embassy_NOC_Amara_Okafor.pdf',
      storageKey: 'THOTA_Form21_Amara.pdf',
      title: 'THOTA Form 21 Embassy Relationship Verification & HLA Typing',
      patientName: 'Amara Okafor',
      nationality: 'Nigeria',
      issuedByName: 'Dr. Rohit Kulkarni',
      issuedByRole: 'DOCTOR',
      uploadedBy: drRohitUser.id,
      verifiedBy: admin.id,
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      verificationNotes: 'Authorisation Committee NOC NOC-THOTA-CHN-2026-1049 issued.',
      bodyLines: [
        'Organ: Living Donor Kidney Transplant (Brother Emeka Okafor)',
        'HLA Tissue Match: 4/6 Haplotype Match, Crossmatch Negative',
        'Statutory NOC: Approved by Apollo Chennai THOTA Authorisation Committee',
      ],
    },
    {
      patientId: amara.patient.id,
      caseId: 'seed-case-003',
      category: 'MEDICAL_REPORT',
      fileName: 'Renal_Biopsy_HLA_Tissue_Typing_Amara.pdf',
      storageKey: 'HLA_Typing_Amara.pdf',
      title: 'Pre-Transplant HLA Compatibility & Crossmatch Lab',
      patientName: 'Amara Okafor',
      nationality: 'Nigeria',
      issuedByName: 'Amara Okafor',
      issuedByRole: 'PATIENT',
      uploadedBy: amara.user.id,
      verifiedBy: drRohitUser.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'CDC crossmatch negative; viral serology negative.',
      bodyLines: ['Cleared for living-related donor renal transplantation.'],
    },
    {
      patientId: tariq.patient.id,
      caseId: 'seed-case-004',
      category: 'MEDICAL_REPORT',
      fileName: 'Lumbar_MRI_L3_L5_Tariq_AlMansoor.pdf',
      storageKey: 'Lumbar_MRI_Tariq.pdf',
      title: 'Lumbosacral MRI Imaging Report',
      patientName: 'Tariq Al-Mansoor',
      nationality: 'Iraq',
      issuedByName: 'Vikramaditya Rao',
      issuedByRole: 'HOSPITAL',
      uploadedBy: fortisIpsUser.id,
      verifiedBy: manager.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'Embassy Medical Desk Baghdad referral MRI confirmed.',
      bodyLines: ['Severe central spinal stenosis at L3-L4 and L4-L5 levels.'],
    },
    {
      patientId: grace.patient.id,
      caseId: 'seed-case-005',
      category: 'FIT_TO_FLY_CERTIFICATE',
      fileName: 'Fit_To_Fly_Certificate_Grace_Muthoni.pdf',
      storageKey: 'FitToFly_Grace_Muthoni.pdf',
      title: 'IATA Fit-to-Fly Medical Clearance Certificate',
      patientName: 'Grace Muthoni',
      nationality: 'Kenya',
      issuedByName: 'Dr. S.K. Rajan',
      issuedByRole: 'DOCTOR',
      uploadedBy: manager2.id,
      verifiedBy: admin.id,
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      verificationNotes: 'Cleared for Kenya Airways KQ221 with WCHS step wheelchair assistance.',
      bodyLines: [
        'Wounds dry & stapled staples removed Day +14.',
        'DVT oral prophylaxis active; cleared for commercial cabin travel.',
      ],
    },
    {
      patientId: nusrat.patient.id,
      caseId: 'seed-case-006',
      category: 'VISA',
      fileName: 'India_Medical_Visa_M1_Nusrat_Jahan.pdf',
      storageKey: 'Visa_Nusrat_Jahan.pdf',
      title: 'Indian Electronic Medical Visa (M-Visa)',
      patientName: 'Nusrat Jahan',
      nationality: 'Bangladesh',
      issuedByName: 'Nusrat Jahan',
      issuedByRole: 'PATIENT',
      uploadedBy: nusrat.user.id,
      verifiedBy: manager.id,
      verificationStatus: 'VERIFIED',
      verificationNotes: 'M-Visa verified at hospital IPS admission desk.',
      bodyLines: ['Medical Visa Valid for 180 Days Triple Entry — Fortis Escorts Heart Institute.'],
    },
  ];

  for (const doc of documentSpecs) {
    await writeRealPdfDocument({ uploadDir, ...doc });
  }
  console.log(`   -> ${documentSpecs.length} real PDF documents & SHA-256 checksums ready`);

  // ─── 12. Structured Treatment Plans & Hospital Quotes ────────────
  console.log('12. Seeding structured treatment plans & Hospital IPS quotes...');
  const treatmentPlansSpecs: Array<{
    id: string;
    caseId: string;
    title: string;
    description: string;
    status: TreatmentPlanStatus;
    totalEstimatedCost: number;
    estimatedDuration: string;
    estimatedHospitalStay: string;
    estimatedRecovery: string;
    patientNotes?: string;
    sentAt: Date;
    respondedAt?: Date | null;
    items: Array<{
      itemType: string;
      description: string;
      quantity: number;
      unitCost: number;
      totalCost: number;
      hospitalId?: string;
      doctorId?: string;
    }>;
  }> = [
    {
      id: 'seed-plan-001',
      caseId: 'seed-case-001',
      title: 'Percutaneous Coronary Intervention (PCI) — 2 DES Stents',
      description: 'Elective coronary catheterization, dual drug-eluting stent placement, 24h CCU & private ward.',
      status: 'ACCEPTED',
      totalEstimatedCost: 418000,
      estimatedDuration: '10 days total stay',
      estimatedHospitalStay: '3 nights',
      estimatedRecovery: '7 days hotel recovery',
      patientNotes: 'Digitally accepted prior to Dubai departure via MR-PROOF-2026-N8K3X.',
      sentAt: offsetDate(-13 * DAY_MS, now),
      respondedAt: offsetDate(-12 * DAY_MS, now),
      items: [
        { itemType: 'CONSULTATION', description: 'Pre-op Cardiology Consultation', quantity: 1, unitCost: 18000, totalCost: 18000, hospitalId: 'seed-hospital-001', doctorId: 'seed-doctor-001' },
        { itemType: 'TEST', description: 'Pre-Op Coronary Angiography & Echo', quantity: 1, unitCost: 38000, totalCost: 38000, hospitalId: 'seed-hospital-001' },
        { itemType: 'PROCEDURE', description: 'PCI Catheterization & 2x Drug-Eluting Stents (LAD)', quantity: 1, unitCost: 280000, totalCost: 280000, hospitalId: 'seed-hospital-001', doctorId: 'seed-doctor-001' },
        { itemType: 'ROOM_CHARGE', description: 'CCU Telemetry (2 nights) + Private Suite (1 night)', quantity: 3, unitCost: 22000, totalCost: 66000, hospitalId: 'seed-hospital-001' },
        { itemType: 'MEDICATION', description: 'In-patient consumables & DAPT discharge pack', quantity: 1, unitCost: 16000, totalCost: 16000, hospitalId: 'seed-hospital-001' },
      ],
    },
    {
      id: 'seed-plan-002',
      caseId: 'seed-case-002',
      title: 'Diagnostic Coronary Angiography & FFR Workup',
      description: 'Pre-travel catheter angiography with Fractional Flow Reserve evaluation.',
      status: 'SENT_TO_PATIENT',
      totalEstimatedCost: 207000,
      estimatedDuration: '6 days total',
      estimatedHospitalStay: '2 nights',
      estimatedRecovery: '4 days outpatient',
      sentAt: offsetDate(-2 * DAY_MS, now),
      respondedAt: null,
      items: [
        { itemType: 'CONSULTATION', description: 'Senior Cardiologist Evaluation', quantity: 1, unitCost: 15000, totalCost: 15000, hospitalId: 'seed-hospital-001', doctorId: 'seed-doctor-001' },
        { itemType: 'PROCEDURE', description: 'Diagnostic Coronary Angiography & FFR Wire', quantity: 1, unitCost: 148000, totalCost: 148000, hospitalId: 'seed-hospital-001', doctorId: 'seed-doctor-001' },
        { itemType: 'ROOM_CHARGE', description: 'Executive Recovery Room (2 nights)', quantity: 2, unitCost: 22000, totalCost: 44000, hospitalId: 'seed-hospital-001' },
      ],
    },
    {
      id: 'seed-plan-003',
      caseId: 'seed-case-003',
      title: 'Living Related Donor Renal Transplant Package',
      description: 'Dual recipient & donor nephrectomy surgical suite, 4d ICU, THOTA coordination.',
      status: 'ACCEPTED',
      totalEstimatedCost: 965000,
      estimatedDuration: '24 days total',
      estimatedHospitalStay: '11 nights',
      estimatedRecovery: '14 days isolation stay',
      sentAt: offsetDate(-19 * DAY_MS, now),
      respondedAt: offsetDate(-18 * DAY_MS, now),
      items: [
        { itemType: 'PROCEDURE', description: 'Recipient Transplant & Donor Laparoscopic Nephrectomy', quantity: 1, unitCost: 725000, totalCost: 725000, hospitalId: 'seed-hospital-003', doctorId: 'seed-doctor-004' },
        { itemType: 'ROOM_CHARGE', description: 'Sterile Transplant ICU (4d) + Isolation Suite (7d)', quantity: 11, unitCost: 15000, totalCost: 165000, hospitalId: 'seed-hospital-003' },
        { itemType: 'MEDICATION', description: 'Induction & Tacrolimus Immunosuppression Protocol', quantity: 1, unitCost: 75000, totalCost: 75000, hospitalId: 'seed-hospital-003' },
      ],
    },
    {
      id: 'seed-plan-004',
      caseId: 'seed-case-007',
      title: 'Laparoscopic Anterior Colectomy Oncology Plan',
      description: 'Tumor board cleared minimally invasive resection + frozen section pathology.',
      status: 'ACCEPTED',
      totalEstimatedCost: 448000,
      estimatedDuration: '14 days',
      estimatedHospitalStay: '5 nights',
      estimatedRecovery: '9 days',
      sentAt: offsetDate(-6 * DAY_MS, now),
      respondedAt: offsetDate(-4 * DAY_MS, now),
      items: [
        { itemType: 'PROCEDURE', description: 'Laparoscopic Colon Resection OT Package', quantity: 1, unitCost: 340000, totalCost: 340000, hospitalId: 'seed-hospital-002', doctorId: 'seed-doctor-008' },
        { itemType: 'ROOM_CHARGE', description: 'Private Oncology Suite (5 nights)', quantity: 5, unitCost: 21600, totalCost: 108000, hospitalId: 'seed-hospital-002' },
      ],
    },
  ];

  for (const tp of treatmentPlansSpecs) {
    await prisma.treatmentPlan.upsert({
      where: { id: tp.id },
      update: {
        caseId: tp.caseId,
        title: tp.title,
        description: tp.description,
        status: tp.status,
        totalEstimatedCost: tp.totalEstimatedCost,
        estimatedDuration: tp.estimatedDuration,
        estimatedHospitalStay: tp.estimatedHospitalStay,
        estimatedRecovery: tp.estimatedRecovery,
        patientNotes: tp.patientNotes ?? null,
        sentAt: tp.sentAt,
        respondedAt: tp.respondedAt ?? null,
        createdBy: manager.id,
      },
      create: {
        id: tp.id,
        caseId: tp.caseId,
        title: tp.title,
        description: tp.description,
        status: tp.status,
        totalEstimatedCost: tp.totalEstimatedCost,
        estimatedDuration: tp.estimatedDuration,
        estimatedHospitalStay: tp.estimatedHospitalStay,
        estimatedRecovery: tp.estimatedRecovery,
        patientNotes: tp.patientNotes ?? null,
        sentAt: tp.sentAt,
        respondedAt: tp.respondedAt ?? null,
        createdBy: manager.id,
      },
    });
    await prisma.treatmentPlanItem.deleteMany({ where: { treatmentPlanId: tp.id } });
    for (let idx = 0; idx < tp.items.length; idx++) {
      const item = tp.items[idx];
      await prisma.treatmentPlanItem.create({
        data: {
          treatmentPlanId: tp.id,
          itemType: item.itemType,
          description: item.description,
          quantity: item.quantity,
          unitCost: item.unitCost,
          totalCost: item.totalCost,
          hospitalId: item.hospitalId ?? null,
          doctorId: item.doctorId ?? null,
          sortOrder: idx,
        },
      });
    }
  }

  const hospitalQuoteSpecs: Array<{
    id: string;
    caseId: string;
    hospitalId: string;
    doctorId: string;
    title: string;
    description: string;
    estimatedStayDays: number;
    icuDays: number;
    roomCategory: string;
    estimatedCost: number;
    currency: string;
    inclusions: string[];
    exclusions: string[];
    status: HospitalQuoteStatus;
    validUntil: Date;
    submittedBy: string;
  }> = [
    {
      id: 'seed-hosp-quote-001',
      caseId: 'seed-case-001',
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      title: 'Percutaneous Coronary Intervention (PCI x2 DES) Package',
      description: 'Comprehensive cardiac catheterization lab + 2 drug-eluting stents, 2 CCU days, and 1 private ward day.',
      estimatedStayDays: 3,
      icuDays: 2,
      roomCategory: 'DELUXE_SINGLE',
      estimatedCost: 4850,
      currency: 'USD',
      inclusions: ['Surgeon & Cath Lab fees', '2x Drug-Eluting Stents', '2 CCU days with 1:1 telemetry', 'Airport concierge pickup'],
      exclusions: ['Additional stents beyond 2 if clinically indicated', 'Unrelated cross-specialty consultations'],
      status: 'ACCEPTED_BY_PATIENT',
      validUntil: offsetDate(45 * DAY_MS, now),
      submittedBy: fortisIpsUser.email,
    },
    {
      id: 'seed-hosp-quote-002',
      caseId: 'seed-case-002',
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-001',
      title: 'Diagnostic Coronary Angiography & FFR Assessment',
      description: 'Elective radial-access angiography with FFR wire hemodynamic assessment.',
      estimatedStayDays: 2,
      icuDays: 0,
      roomCategory: 'DELUXE_SINGLE',
      estimatedCost: 2400,
      currency: 'USD',
      inclusions: ['Radial angiography suite', 'Cardiologist rounds', '2 nights executive suite'],
      exclusions: ['Therapeutic stenting (billed per stent if converted)'],
      status: 'SUBMITTED',
      validUntil: offsetDate(30 * DAY_MS, now),
      submittedBy: fortisIpsUser.email,
    },
    {
      id: 'seed-hosp-quote-003',
      caseId: 'seed-case-004',
      hospitalId: 'seed-hospital-001',
      doctorId: 'seed-doctor-003',
      title: 'L3-L5 Spinal Canal Decompression & Pedicle Screw Fusion',
      description: 'Embassy-sponsored 2-level spine stabilization package including titanium implants & neuro-monitoring.',
      estimatedStayDays: 7,
      icuDays: 1,
      roomCategory: 'SUITE',
      estimatedCost: 7600,
      currency: 'USD',
      inclusions: ['Spine OT & neuromonitoring', 'Titanium pedicle screw set', 'Physiotherapy & brace'],
      exclusions: ['Bariatric revision implants', 'Extended ICU > 48h'],
      status: 'ACCEPTED_BY_PATIENT',
      validUntil: offsetDate(40 * DAY_MS, now),
      submittedBy: fortisIpsUser.email,
    },
    {
      id: 'seed-hosp-quote-004',
      caseId: 'seed-case-007',
      hospitalId: 'seed-hospital-002',
      doctorId: 'seed-doctor-008',
      title: 'Laparoscopic Anterior Hemicolectomy Oncology Package',
      description: 'Minimally invasive colorectal resection at Medanta Cancer Institute.',
      estimatedStayDays: 5,
      icuDays: 1,
      roomCategory: 'DELUXE_SINGLE',
      estimatedCost: 5200,
      currency: 'USD',
      inclusions: ['Surgical oncology OT', 'Histopathology staging', '5d private recovery'],
      exclusions: ['Adjuvant chemotherapy cycles post-recovery'],
      status: 'ACCEPTED_BY_PATIENT',
      validUntil: offsetDate(35 * DAY_MS, now),
      submittedBy: medantaIpsUser.email,
    },
    {
      id: 'seed-hosp-quote-005',
      caseId: 'seed-case-001',
      hospitalId: 'seed-hospital-002',
      doctorId: 'seed-doctor-002',
      title: 'Comparative Second Opinion — PCI / CABG Workup',
      description: 'Second-opinion quote provided for patient hospital comparison prior to Fortis selection.',
      estimatedStayDays: 4,
      icuDays: 2,
      roomCategory: 'DELUXE_SINGLE',
      estimatedCost: 5600,
      currency: 'USD',
      inclusions: ['Cath lab & 2 stents', '4 nights stay'],
      exclusions: ['Airfare'],
      status: 'REJECTED',
      validUntil: offsetDate(15 * DAY_MS, now),
      submittedBy: medantaIpsUser.email,
    },
  ];

  for (const hq of hospitalQuoteSpecs) {
    const quoteData = {
      caseId: hq.caseId,
      hospitalId: hq.hospitalId,
      doctorId: hq.doctorId,
      title: hq.title,
      description: hq.description,
      estimatedStayDays: hq.estimatedStayDays,
      icuDays: hq.icuDays,
      roomCategory: hq.roomCategory,
      estimatedCost: hq.estimatedCost,
      currency: hq.currency,
      inclusions: hq.inclusions as Prisma.InputJsonValue,
      exclusions: hq.exclusions as Prisma.InputJsonValue,
      status: hq.status,
      validUntil: hq.validUntil,
      submittedBy: hq.submittedBy,
    };
    await prisma.hospitalQuote.upsert({
      where: { id: hq.id },
      update: quoteData,
      create: { id: hq.id, ...quoteData },
    });
  }
  console.log(`   -> ${treatmentPlansSpecs.length} treatment plans & ${hospitalQuoteSpecs.length} hospital quotes ready`);

  // ─── 13. Medical Bills, Invoices, Payments, FEMA & Settlements ───
  console.log('13. Seeding medical bills, master invoices, FEMA remittances & partner settlements...');

  const medicalBillSpecs = [
    {
      billNumber: 'INV-2026-0042',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      hospitalId: 'seed-hospital-001',
      title: 'Percutaneous Coronary Intervention (PCI) Surgical & Hospital Bill',
      category: 'HOSPITAL_SURGERY',
      totalAmount: 4850.0,
      paidAmount: 2000.0,
      status: 'PARTIALLY_PAID',
      dueDate: offsetDate(5 * DAY_MS, now),
      storageKey: 'Invoice_Ranya_Sample.pdf',
      fileName: 'Hospital_Final_Tax_Invoice_INV0042.pdf',
      notes: 'Initial $2,000 USD wire deposit verified. Remaining $2,850 due prior to final checkout.',
      createdAt: offsetDate(-6 * DAY_MS, now),
      items: [
        { description: 'Cardiac Catheterization Lab & Operating Suite Charges', quantity: 1, unitPrice: 1800, amount: 1800, category: 'SURGERY_OT' },
        { description: 'Drug-Eluting Coronary Stents (LAD Artery, x2)', quantity: 2, unitPrice: 750, amount: 1500, category: 'PHARMACY' },
        { description: 'Coronary Care Unit (CCU) Telemetry (2 Days)', quantity: 2, unitPrice: 350, amount: 700, category: 'BED_RENT' },
        { description: 'Pre-Op Angiography Diagnostics & ECG', quantity: 1, unitPrice: 450, amount: 450, category: 'DIAGNOSTICS' },
        { description: 'Senior Interventional Cardiologist Rounds', quantity: 2, unitPrice: 200, amount: 400, category: 'CONSULTATION' },
      ],
    },
    {
      billNumber: 'INV-2026-0043',
      caseId: 'seed-case-002',
      patientId: omar.patient.id,
      hospitalId: 'seed-hospital-001',
      title: 'Diagnostic Coronary Angiography & FFR Deposit Invoice',
      category: 'DIAGNOSTICS',
      totalAmount: 2400.0,
      paidAmount: 1000.0,
      status: 'PARTIALLY_PAID',
      dueDate: offsetDate(14 * DAY_MS, now),
      storageKey: 'Invoice_Ranya_Sample.pdf',
      fileName: 'Angiography_Proforma_INV0043.pdf',
      notes: 'Referred via Gulf MedConnect Muscat (GULF-MUSCAT). Pre-travel deposit recorded.',
      createdAt: offsetDate(-4 * DAY_MS, now),
      items: [
        { description: 'Radial Coronary Angiography + FFR Pressure Wire', quantity: 1, unitPrice: 1700, amount: 1700, category: 'DIAGNOSTICS' },
        { description: 'Executive Hospital Recovery Suite (2 Nights)', quantity: 2, unitPrice: 350, amount: 700, category: 'BED_RENT' },
      ],
    },
    {
      billNumber: 'INV-2026-0044',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      hospitalId: 'seed-hospital-003',
      title: 'Living Related Donor Renal Transplant Final Bill',
      category: 'HOSPITAL_SURGERY',
      totalAmount: 11200.0,
      paidAmount: 11200.0,
      status: 'PAID',
      dueDate: offsetDate(-5 * DAY_MS, now),
      storageKey: 'THOTA_Form21_Amara.pdf',
      fileName: 'Apollo_Transplant_Settlement_INV0044.pdf',
      notes: 'Settled in full via SWIFT international wire (First Bank of Nigeria).',
      createdAt: offsetDate(-12 * DAY_MS, now),
      items: [
        { description: 'Recipient Kidney Transplant & Donor Laparoscopic Nephrectomy', quantity: 1, unitPrice: 6800, amount: 6800, category: 'SURGERY_OT' },
        { description: 'Transplant ICU Sterile Bay (4 Nights)', quantity: 4, unitPrice: 550, amount: 2200, category: 'BED_RENT' },
        { description: 'Immunosuppression Induction Biologics & Tacrolimus', quantity: 1, unitPrice: 1450, amount: 1450, category: 'PHARMACY' },
        { description: 'HLA Tissue Typing, CDC Crossmatch & Nephrologist Team', quantity: 1, unitPrice: 750, amount: 750, category: 'DIAGNOSTICS' },
      ],
    },
    {
      billNumber: 'INV-2026-0045',
      caseId: 'seed-case-004',
      patientId: tariq.patient.id,
      hospitalId: 'seed-hospital-001',
      title: 'L3-L5 Lumbar Spine Decompression & Stabilization Bill',
      category: 'HOSPITAL_SURGERY',
      totalAmount: 7600.0,
      paidAmount: 3000.0,
      status: 'OVERDUE',
      dueDate: offsetDate(-2 * DAY_MS, now),
      notes: 'Awaiting second ministry tranche confirmation from Embassy Medical Desk Baghdad.',
      createdAt: offsetDate(-8 * DAY_MS, now),
      items: [
        { description: 'Spinal Decompression & Pedicle Screw Fixation OT Suite', quantity: 1, unitPrice: 4400, amount: 4400, category: 'SURGERY_OT' },
        { description: 'Titanium Spinal Implants & Intra-op Neuromonitoring', quantity: 1, unitPrice: 2200, amount: 2200, category: 'PHARMACY' },
        { description: 'Neuro-Spine Suite & Inpatient Physiotherapy', quantity: 1, unitPrice: 1000, amount: 1000, category: 'BED_RENT' },
      ],
    },
    {
      billNumber: 'INV-2026-0046',
      caseId: 'seed-case-005',
      patientId: grace.patient.id,
      hospitalId: 'seed-hospital-001',
      title: 'Bilateral Robotic Total Knee Replacement Final Bill',
      category: 'HOSPITAL_SURGERY',
      totalAmount: 6400.0,
      paidAmount: 6400.0,
      status: 'PAID',
      dueDate: offsetDate(-20 * DAY_MS, now),
      storageKey: 'FitToFly_Grace_Muthoni.pdf',
      fileName: 'Grace_Muthoni_Paid_Invoice_INV0046.pdf',
      notes: 'Settled prior to Fit-to-Fly departure.',
      createdAt: offsetDate(-28 * DAY_MS, now),
      items: [
        { description: 'Bilateral Navigated Total Knee Arthroplasty + Implants', quantity: 1, unitPrice: 4800, amount: 4800, category: 'SURGERY_OT' },
        { description: 'Private Ortho Ward (6 Nights) + Daily Gait Rehab', quantity: 1, unitPrice: 1200, amount: 1200, category: 'BED_RENT' },
        { description: 'Post-Op Oral Anticoagulants & Analgesia Kit', quantity: 1, unitPrice: 400, amount: 400, category: 'PHARMACY' },
      ],
    },
    {
      billNumber: 'INV-2026-0047',
      caseId: 'seed-case-007',
      patientId: youssef.patient.id,
      hospitalId: 'seed-hospital-002',
      title: 'Laparoscopic Colectomy Surgical Package (Pro-Forma)',
      category: 'HOSPITAL_SURGERY',
      totalAmount: 5200.0,
      paidAmount: 0.0,
      status: 'PENDING',
      dueDate: offsetDate(10 * DAY_MS, now),
      notes: 'Payment expected upon Gurugram hospital admission.',
      createdAt: offsetDate(-3 * DAY_MS, now),
      items: [
        { description: 'Laparoscopic Anterior Colectomy OT & Frozen Section', quantity: 1, unitPrice: 4100, amount: 4100, category: 'SURGERY_OT' },
        { description: 'Private Oncology Recovery Suite (5 Nights)', quantity: 5, unitPrice: 220, amount: 1100, category: 'BED_RENT' },
      ],
    },
  ];

  for (const b of medicalBillSpecs) {
    const bill = await prisma.medicalBill.upsert({
      where: { billNumber: b.billNumber },
      update: {
        caseId: b.caseId,
        patientId: b.patientId,
        hospitalId: b.hospitalId,
        title: b.title,
        category: b.category,
        totalAmount: b.totalAmount,
        paidAmount: b.paidAmount,
        currency: 'USD',
        status: b.status,
        dueDate: b.dueDate,
        storageKey: b.storageKey ?? null,
        fileName: b.fileName ?? null,
        notes: b.notes,
        createdBy: manager.id,
        createdAt: b.createdAt,
      },
      create: {
        billNumber: b.billNumber,
        caseId: b.caseId,
        patientId: b.patientId,
        hospitalId: b.hospitalId,
        title: b.title,
        category: b.category,
        totalAmount: b.totalAmount,
        paidAmount: b.paidAmount,
        currency: 'USD',
        status: b.status,
        dueDate: b.dueDate,
        storageKey: b.storageKey ?? null,
        fileName: b.fileName ?? null,
        notes: b.notes,
        createdBy: manager.id,
        createdAt: b.createdAt,
      },
    });

    if (b.storageKey) {
      await prisma.medicalBill.update({
        where: { id: bill.id },
        data: { fileUrl: `/api/v1/documents/bill/${bill.id}/download` },
      });
    }

    await prisma.billItem.deleteMany({ where: { billId: bill.id } });
    for (const item of b.items) {
      await prisma.billItem.create({
        data: {
          billId: bill.id,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          amount: item.amount,
          category: item.category,
        },
      });
    }
  }

  // Master Invoices (used by /admin/billing, /admin/revenue, /hospital/finance, /compliance/fema)
  const invoiceSpecs: Array<{
    id: string;
    caseId: string;
    hospitalId?: string | null;
    invoiceNumber: string;
    invoiceType: InvoiceType;
    status: InvoiceStatus;
    subtotal: number;
    taxRate: number;
    taxAmount: number;
    commissionRate: number;
    commissionAmount: number;
    hotelCommissionRate?: number | null;
    hotelCommissionAmount?: number | null;
    facilitationFeeAmount?: number | null;
    milestoneName: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    currency: string;
    notes: string;
    dueDate: Date;
    issuedAt: Date;
    createdAt: Date;
    lineItems: Array<{ description: string; quantity: number; unitPrice: number; totalPrice: number; category: string }>;
    payments: Array<{ amount: number; paymentMethod: PaymentMethod; referenceNo: string; paidAt: Date; notes: string }>;
  }> = [
    {
      id: 'seed-invoice-001',
      caseId: 'seed-case-001',
      hospitalId: 'seed-hospital-001',
      invoiceNumber: 'MR-INV-2026-00001',
      invoiceType: 'TREATMENT',
      status: 'PARTIALLY_PAID',
      subtotal: 418000,
      taxRate: 0,
      taxAmount: 0,
      commissionRate: 14.0,
      commissionAmount: 58520,
      facilitationFeeAmount: 18500,
      milestoneName: 'Surgical Admission & Cath Lab Settlement',
      totalAmount: 418000,
      paidAmount: 172400,
      balanceDue: 245600,
      currency: 'INR',
      notes: 'Export medical healthcare service (zero-rated under GST LUT). $2,000 USD deposit realized from UAE.',
      dueDate: offsetDate(4 * DAY_MS, now),
      issuedAt: offsetDate(-8 * DAY_MS, now),
      createdAt: offsetDate(-8 * DAY_MS, now),
      lineItems: [
        { description: 'Pre-op Cardiology Evaluation & Angiography', quantity: 1, unitPrice: 56000, totalPrice: 56000, category: 'PROCEDURE' },
        { description: 'PCI Catheterization & 2x Drug-Eluting Stents', quantity: 1, unitPrice: 280000, totalPrice: 280000, category: 'PROCEDURE' },
        { description: 'CCU Telemetry + Private Ward Room (3 nights)', quantity: 3, unitPrice: 22000, totalPrice: 66000, category: 'ROOM' },
        { description: 'Discharge Cardiac Medications', quantity: 1, unitPrice: 16000, totalPrice: 16000, category: 'MEDICATION' },
      ],
      payments: [
        { amount: 172400, paymentMethod: 'INTERNATIONAL_WIRE', referenceNo: 'ENBD-WIRE-2026-4410', paidAt: offsetDate(-7 * DAY_MS, now), notes: 'UAE pre-arrival wire deposit ($2,000 USD)' },
      ],
    },
    {
      id: 'seed-invoice-002',
      caseId: 'seed-case-001',
      hospitalId: null,
      invoiceNumber: 'MR-INV-2026-00002',
      invoiceType: 'ACCOMMODATION',
      status: 'PAID',
      subtotal: 51200,
      taxRate: 18,
      taxAmount: 9216,
      commissionRate: 15,
      commissionAmount: 7680,
      hotelCommissionRate: 15,
      hotelCommissionAmount: 7680,
      milestoneName: 'Taj Palace & Grand HealthSuites Recovery Stay',
      totalAmount: 60416,
      paidAmount: 60416,
      balanceDue: 0,
      currency: 'INR',
      notes: 'Settled by card for 5 nights suite + halal low-sodium cardiac catering.',
      dueDate: offsetDate(2 * DAY_MS, now),
      issuedAt: offsetDate(-5 * DAY_MS, now),
      createdAt: offsetDate(-5 * DAY_MS, now),
      lineItems: [
        { description: 'Taj Palace Luxury Recovery Suite (5 nights)', quantity: 5, unitPrice: 10240, totalPrice: 51200, category: 'ACCOMMODATION' },
      ],
      payments: [
        { amount: 60416, paymentMethod: 'CARD', referenceNo: 'TXN-VISA-8824', paidAt: offsetDate(-4 * DAY_MS, now), notes: 'Paid at patient check-in' },
      ],
    },
    {
      id: 'seed-invoice-003',
      caseId: 'seed-case-003',
      hospitalId: 'seed-hospital-003',
      invoiceNumber: 'MR-INV-2026-00003',
      invoiceType: 'TREATMENT',
      status: 'PAID',
      subtotal: 965000,
      taxRate: 0,
      taxAmount: 0,
      commissionRate: 11.5,
      commissionAmount: 110975,
      facilitationFeeAmount: 35000,
      milestoneName: 'Renal Transplant Full Package',
      totalAmount: 965000,
      paidAmount: 965000,
      balanceDue: 0,
      currency: 'INR',
      notes: 'Full transplant settlement realized via HDFC inward remittance (FIRC-HDFC-IN-2026-89412).',
      dueDate: offsetDate(-6 * DAY_MS, now),
      issuedAt: offsetDate(-12 * DAY_MS, now),
      createdAt: offsetDate(-12 * DAY_MS, now),
      lineItems: [
        { description: 'Recipient & Living Donor Transplant Surgery', quantity: 1, unitPrice: 725000, totalPrice: 725000, category: 'PROCEDURE' },
        { description: 'Sterile Transplant ICU & Ward Stay (11 nights)', quantity: 11, unitPrice: 15000, totalPrice: 165000, category: 'ROOM' },
        { description: 'Induction & Maintenance Immunosuppression', quantity: 1, unitPrice: 75000, totalPrice: 75000, category: 'MEDICATION' },
      ],
      payments: [
        { amount: 520000, paymentMethod: 'INTERNATIONAL_WIRE', referenceNo: 'HDFCINBBA0984214', paidAt: offsetDate(-11 * DAY_MS, now), notes: 'First Bank of Nigeria tranche 1' },
        { amount: 445000, paymentMethod: 'INTERNATIONAL_WIRE', referenceNo: 'HDFCINBBA0984990', paidAt: offsetDate(-9 * DAY_MS, now), notes: 'First Bank of Nigeria final settlement' },
      ],
    },
    {
      id: 'seed-invoice-004',
      caseId: 'seed-case-004',
      hospitalId: 'seed-hospital-001',
      invoiceNumber: 'MR-INV-2026-00004',
      invoiceType: 'TREATMENT',
      status: 'SENT',
      subtotal: 655000,
      taxRate: 0,
      taxAmount: 0,
      commissionRate: 14.0,
      commissionAmount: 91700,
      milestoneName: 'Spinal Decompression Embassy Letter of Guarantee',
      totalAmount: 655000,
      paidAmount: 258600,
      balanceDue: 396400,
      currency: 'INR',
      notes: 'Embassy Baghdad partial wire received; balance guaranteed under Ministry LoG.',
      dueDate: offsetDate(10 * DAY_MS, now),
      issuedAt: offsetDate(-4 * DAY_MS, now),
      createdAt: offsetDate(-4 * DAY_MS, now),
      lineItems: [
        { description: 'L3-L5 Decompression & Titanium Stabilization', quantity: 1, unitPrice: 545000, totalPrice: 545000, category: 'PROCEDURE' },
        { description: 'Spine Suite & Rehabilitation (7 nights)', quantity: 7, unitPrice: 15714.28, totalPrice: 110000, category: 'ROOM' },
      ],
      payments: [
        { amount: 258600, paymentMethod: 'INTERNATIONAL_WIRE', referenceNo: 'IRQ-EMB-WIRE-904', paidAt: offsetDate(-3 * DAY_MS, now), notes: 'Embassy advance $3,000 USD' },
      ],
    },
    {
      id: 'seed-invoice-005',
      caseId: 'seed-case-005',
      hospitalId: 'seed-hospital-001',
      invoiceNumber: 'MR-INV-2026-00005',
      invoiceType: 'TREATMENT',
      status: 'PAID',
      subtotal: 551680,
      taxRate: 0,
      taxAmount: 0,
      commissionRate: 12.5,
      commissionAmount: 68960,
      milestoneName: 'Bilateral Total Knee Replacement',
      totalAmount: 551680,
      paidAmount: 551680,
      balanceDue: 0,
      currency: 'INR',
      notes: 'Full settlement completed prior to Kenya return.',
      dueDate: offsetDate(-15 * DAY_MS, now),
      issuedAt: offsetDate(-24 * DAY_MS, now),
      createdAt: offsetDate(-10 * DAY_MS, now),
      lineItems: [
        { description: 'Robotic Bilateral Total Knee Arthroplasty', quantity: 1, unitPrice: 448000, totalPrice: 448000, category: 'PROCEDURE' },
        { description: 'Private Recovery Ward & Gait Rehab (6 nights)', quantity: 6, unitPrice: 17280, totalPrice: 103680, category: 'ROOM' },
      ],
      payments: [
        { amount: 551680, paymentMethod: 'INTERNATIONAL_WIRE', referenceNo: 'KCB-NAIROBI-7741', paidAt: offsetDate(-20 * DAY_MS, now), notes: 'KCB Bank Nairobi SWIFT realization' },
      ],
    },
    {
      id: 'seed-invoice-006',
      caseId: 'seed-case-001',
      hospitalId: null,
      invoiceNumber: 'MR-INV-2026-00006',
      invoiceType: 'LOGISTICS',
      status: 'PAID',
      subtotal: 12500,
      taxRate: 18,
      taxAmount: 2250,
      commissionRate: 20,
      commissionAmount: 2500,
      facilitationFeeAmount: 4500,
      milestoneName: 'Airport Chauffeur, WCHR & Interpreter Concierge',
      totalAmount: 14750,
      paidAmount: 14750,
      balanceDue: 0,
      currency: 'INR',
      notes: 'DEL T3 concierge transfer + Arabic interpreter support covered.',
      dueDate: offsetDate(-2 * DAY_MS, now),
      issuedAt: offsetDate(-6 * DAY_MS, now),
      createdAt: offsetDate(-6 * DAY_MS, now),
      lineItems: [
        { description: 'Airport VIP Concierge Sedan/SUV + WCHR Assistance', quantity: 2, unitPrice: 3500, totalPrice: 7000, category: 'TRANSPORT' },
        { description: 'Dedicated Arabic Medical Interpreter (2 sessions)', quantity: 2, unitPrice: 2750, totalPrice: 5500, category: 'FEE' },
      ],
      payments: [
        { amount: 14750, paymentMethod: 'UPI', referenceNo: 'UPI-CONCIERGE-2291', paidAt: offsetDate(-5 * DAY_MS, now), notes: 'Paid locally at Delhi arrival desk' },
      ],
    },
  ];

  for (const inv of invoiceSpecs) {
    const invData = {
      caseId: inv.caseId,
      hospitalId: inv.hospitalId ?? null,
      invoiceNumber: inv.invoiceNumber,
      invoiceType: inv.invoiceType,
      status: inv.status,
      subtotal: inv.subtotal,
      taxRate: inv.taxRate,
      taxAmount: inv.taxAmount,
      commissionRate: inv.commissionRate,
      commissionAmount: inv.commissionAmount,
      hotelCommissionRate: inv.hotelCommissionRate ?? null,
      hotelCommissionAmount: inv.hotelCommissionAmount ?? null,
      facilitationFeeAmount: inv.facilitationFeeAmount ?? null,
      milestoneName: inv.milestoneName,
      totalAmount: inv.totalAmount,
      paidAmount: inv.paidAmount,
      balanceDue: inv.balanceDue,
      currency: inv.currency,
      notes: inv.notes,
      dueDate: inv.dueDate,
      issuedAt: inv.issuedAt,
      createdAt: inv.createdAt,
      createdBy: manager.id,
    };

    const upsertedInv = await prisma.invoice.upsert({
      where: { invoiceNumber: inv.invoiceNumber },
      update: invData,
      create: { id: inv.id, ...invData },
    });

    await prisma.invoiceLineItem.deleteMany({ where: { invoiceId: upsertedInv.id } });
    for (let idx = 0; idx < inv.lineItems.length; idx++) {
      const li = inv.lineItems[idx];
      await prisma.invoiceLineItem.create({
        data: {
          invoiceId: upsertedInv.id,
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          totalPrice: li.totalPrice,
          category: li.category,
          sortOrder: idx,
        },
      });
    }

    await prisma.payment.deleteMany({ where: { invoiceId: upsertedInv.id } });
    for (const pay of inv.payments) {
      await prisma.payment.create({
        data: {
          invoiceId: upsertedInv.id,
          amount: pay.amount,
          paymentMethod: pay.paymentMethod,
          referenceNo: pay.referenceNo,
          paidAt: pay.paidAt,
          notes: pay.notes,
          recordedBy: manager.id,
        },
      });
    }
  }

  // FEMA Inward Remittances
  const femaSpecs = [
    {
      id: 'seed-fema-001',
      invoiceId: 'seed-invoice-001',
      fircNumber: 'FIRC-HDFC-IN-2026-89410',
      swiftReference: 'EBILAEADXXX90124',
      remittingBank: 'Emirates NBD Bank, Dubai',
      remittingCountry: 'United Arab Emirates (AE)',
      foreignCurrency: 'USD',
      foreignAmount: 2000.0,
      inrRealizedAmount: 172400.0,
      exchangeRateApplied: 86.2,
      isLutExportCovered: true,
      fircCertificateUrl: '/api/v1/documents',
      realizedAt: offsetDate(-7 * DAY_MS, now),
    },
    {
      id: 'seed-fema-002',
      invoiceId: 'seed-invoice-003',
      fircNumber: 'FIRC-HDFC-IN-2026-89412',
      swiftReference: 'HDFCINBBA0984214',
      remittingBank: 'First Bank of Nigeria, Lagos',
      remittingCountry: 'Nigeria (NG)',
      foreignCurrency: 'USD',
      foreignAmount: 11200.0,
      inrRealizedAmount: 965000.0,
      exchangeRateApplied: 86.16071429,
      isLutExportCovered: true,
      fircCertificateUrl: '/api/v1/documents',
      realizedAt: offsetDate(-9 * DAY_MS, now),
    },
    {
      id: 'seed-fema-003',
      invoiceId: 'seed-invoice-005',
      fircNumber: 'FIRC-ICICI-IN-2026-89415',
      swiftReference: 'KCBLKENXXXX55821',
      remittingBank: 'KCB Bank Kenya Ltd, Nairobi',
      remittingCountry: 'Kenya (KE)',
      foreignCurrency: 'USD',
      foreignAmount: 6400.0,
      inrRealizedAmount: 551680.0,
      exchangeRateApplied: 86.2,
      isLutExportCovered: true,
      fircCertificateUrl: '/api/v1/documents',
      realizedAt: offsetDate(-20 * DAY_MS, now),
    },
  ];
  for (const f of femaSpecs) {
    await prisma.femaRemittance.upsert({
      where: { id: f.id },
      update: f,
      create: f,
    });
  }

  // Commission Rules
  const commissionRuleSpecs: Array<{
    id: string;
    ruleName: string;
    category: CommissionCategory;
    partnerId: string | null;
    partnerName: string | null;
    ratePercent: number;
    notes: string;
  }> = [
    {
      id: 'seed-rule-001',
      ruleName: 'Global Hospital Surgical Standard Cut',
      category: 'HOSPITAL_SURGICAL',
      partnerId: null,
      partnerName: null,
      ratePercent: 12.5,
      notes: 'Standard 12.5% facilitation margin on tertiary inpatient hospital packages.',
    },
    {
      id: 'seed-rule-002',
      ruleName: 'Fortis Escorts Heart Institute Contracted Rate',
      category: 'HOSPITAL_SURGICAL',
      partnerId: 'seed-hospital-001',
      partnerName: 'Fortis Escorts Heart Institute',
      ratePercent: 12.5,
      notes: 'NABH/JCI contracted rate for cardiac & spine interventions.',
    },
    {
      id: 'seed-rule-003',
      ruleName: 'Global Recovery Hotel & Guest House Cut',
      category: 'HOTEL_ACCOMMODATION',
      partnerId: null,
      partnerName: null,
      ratePercent: 15.0,
      notes: 'Standard 15% booking margin on sanitized recovery suites.',
    },
    {
      id: 'seed-rule-004',
      ruleName: 'Taj Palace Luxury Recovery Suites Partner Rate',
      category: 'HOTEL_ACCOMMODATION',
      partnerId: 'seed-hotel-001',
      partnerName: 'Taj Palace Luxury Recovery Suites',
      ratePercent: 15.0,
      notes: 'Preferred 5-star hotel partner offering Halal low-sodium cardiac recovery diets.',
    },
    {
      id: 'seed-rule-005',
      ruleName: 'Airport Transit & Ambulance Logistics Markup',
      category: 'LOGISTICS_TRANSFER',
      partnerId: null,
      partnerName: null,
      ratePercent: 20.0,
      notes: 'Logistics coordination cut for wheelchair & cardiac-escort airport transfers.',
    },
    {
      id: 'seed-rule-006',
      ruleName: 'International B2B Referral Partner Share',
      category: 'AFFILIATE_BROKER',
      partnerId: 'seed-partner-001',
      partnerName: 'Gulf MedConnect Muscat',
      ratePercent: 12.0,
      notes: 'GCC B2B referral partner payout schedule upon invoice realization.',
    },
  ];
  for (const r of commissionRuleSpecs) {
    await prisma.commissionRule.upsert({
      where: { id: r.id },
      update: {
        ruleName: r.ruleName,
        category: r.category,
        partnerId: r.partnerId,
        partnerName: r.partnerName,
        ratePercent: r.ratePercent,
        isActive: true,
        notes: r.notes,
      },
      create: {
        id: r.id,
        ruleName: r.ruleName,
        category: r.category,
        partnerId: r.partnerId,
        partnerName: r.partnerName,
        ratePercent: r.ratePercent,
        isActive: true,
        notes: r.notes,
      },
    });
  }

  // Partner Settlements
  const settlementSpecs: Array<{
    id: string;
    settlementNumber: string;
    partnerType: string;
    partnerId: string;
    partnerName: string;
    invoiceId: string;
    grossAmount: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
    status: SettlementStatus;
    paymentReference?: string | null;
    paidAt?: Date | null;
    processedBy?: string | null;
    notes: string;
  }> = [
    {
      id: 'seed-settlement-001',
      settlementNumber: 'MR-SET-2026-0001',
      partnerType: 'HOSPITAL',
      partnerId: 'seed-hospital-001',
      partnerName: 'Fortis Escorts Heart Institute',
      invoiceId: 'seed-invoice-005',
      grossAmount: 551680,
      commissionRate: 12.5,
      commissionAmount: 68960,
      netPayable: 482720,
      status: 'PROCESSED',
      paymentReference: 'NEFT-HDFC-984214589',
      paidAt: offsetDate(-16 * DAY_MS, now),
      processedBy: admin.email,
      notes: 'Full inpatient knee arthroplasty settlement remitted for Grace Muthoni.',
    },
    {
      id: 'seed-settlement-002',
      settlementNumber: 'MR-SET-2026-0002',
      partnerType: 'HOTEL',
      partnerId: 'seed-hotel-001',
      partnerName: 'Taj Palace Luxury Recovery Suites',
      invoiceId: 'seed-invoice-002',
      grossAmount: 51200,
      commissionRate: 15.0,
      commissionAmount: 7680,
      netPayable: 43520,
      status: 'APPROVED',
      paymentReference: 'IMPS-ICICI-339104',
      paidAt: offsetDate(-2 * DAY_MS, now),
      processedBy: admin.email,
      notes: 'Deluxe medical recovery suite stay + Halal low-sodium meal plan for Ranya Al-Hassan.',
    },
    {
      id: 'seed-settlement-003',
      settlementNumber: 'MR-SET-2026-0003',
      partnerType: 'HOSPITAL',
      partnerId: 'seed-hospital-003',
      partnerName: 'Apollo Hospitals Greams Road',
      invoiceId: 'seed-invoice-003',
      grossAmount: 965000,
      commissionRate: 11.5,
      commissionAmount: 110975,
      netPayable: 854025,
      status: 'PENDING',
      notes: 'Living-donor renal transplant payout batch queued for Friday NEFT clearance.',
    },
    {
      id: 'seed-settlement-004',
      settlementNumber: 'MR-SET-2026-0004',
      partnerType: 'HOSPITAL',
      partnerId: 'seed-hospital-001',
      partnerName: 'Fortis Escorts Heart Institute',
      invoiceId: 'seed-invoice-001',
      grossAmount: 172400,
      commissionRate: 14.0,
      commissionAmount: 24136,
      netPayable: 148264,
      status: 'DISPUTED',
      notes: 'Hospital reconciliation team verifying Q4 tier override rate (14.0% vs standard 12.5%).',
    },
  ];
  for (const s of settlementSpecs) {
    await prisma.partnerSettlement.upsert({
      where: { settlementNumber: s.settlementNumber },
      update: {
        partnerType: s.partnerType,
        partnerId: s.partnerId,
        partnerName: s.partnerName,
        invoiceId: s.invoiceId,
        grossAmount: s.grossAmount,
        commissionRate: s.commissionRate,
        commissionAmount: s.commissionAmount,
        netPayable: s.netPayable,
        currency: 'INR',
        status: s.status,
        paymentReference: s.paymentReference ?? null,
        paidAt: s.paidAt ?? null,
        processedBy: s.processedBy ?? null,
        notes: s.notes,
      },
      create: {
        id: s.id,
        settlementNumber: s.settlementNumber,
        partnerType: s.partnerType,
        partnerId: s.partnerId,
        partnerName: s.partnerName,
        invoiceId: s.invoiceId,
        grossAmount: s.grossAmount,
        commissionRate: s.commissionRate,
        commissionAmount: s.commissionAmount,
        netPayable: s.netPayable,
        currency: 'INR',
        status: s.status,
        paymentReference: s.paymentReference ?? null,
        paidAt: s.paidAt ?? null,
        processedBy: s.processedBy ?? null,
        notes: s.notes,
      },
    });
  }
  console.log(`   -> ${medicalBillSpecs.length} bills, ${invoiceSpecs.length} invoices, ${femaSpecs.length} FEMA & ${settlementSpecs.length} settlements ready`);

  // ─── 14. Partner Hotel Bookings, Visa & Transfers ────────────────
  console.log('14. Seeding partner hotel stays, airport transfers & Visa invitations...');
  const hotelBookingSpecs = [
    {
      bookingNo: 'HTL-2026-8801',
      patientId: ranya.patient.id,
      hotelId: 'seed-hotel-001',
      caseId: 'seed-case-001',
      checkInDate: offsetDate(-2 * DAY_MS, now),
      checkOutDate: outboundDepartureAt,
      roomType: 'Deluxe Medical Suite with Recliner',
      numGuests: 2,
      numNights: 6,
      totalAmountUsd: 840.0,
      commissionAmountUsd: 126.0,
      status: 'CHECKED_IN',
      specialRequests: 'Ground floor suite required. Wheelchair access and Arabic halal low-sodium breakfast.',
    },
    {
      bookingNo: 'HTL-2026-8802',
      patientId: amara.patient.id,
      hotelId: 'seed-hotel-004',
      caseId: 'seed-case-003',
      checkInDate: offsetDate(-20 * HOUR_MS, now),
      checkOutDate: offsetDate(14 * DAY_MS, now),
      roomType: 'HEPA-Filtered Post-Transplant Suite',
      numGuests: 2,
      numNights: 15,
      totalAmountUsd: 1800.0,
      commissionAmountUsd: 252.0,
      status: 'CHECKED_IN',
      specialRequests: 'Sterile room protocol required prior to Apollo isolation step-down.',
    },
    {
      bookingNo: 'HTL-2026-8803',
      patientId: grace.patient.id,
      hotelId: 'seed-hotel-001',
      caseId: 'seed-case-005',
      checkInDate: offsetDate(-24 * DAY_MS, now),
      checkOutDate: offsetDate(-14 * DAY_MS, now),
      roomType: 'Executive Attendant Family Suite',
      numGuests: 2,
      numNights: 10,
      totalAmountUsd: 1400.0,
      commissionAmountUsd: 210.0,
      status: 'COMPLETED',
      specialRequests: 'Walker clearance & elevated toilet seat frame.',
    },
    {
      bookingNo: 'HTL-2026-8804',
      patientId: youssef.patient.id,
      hotelId: 'seed-hotel-002',
      caseId: 'seed-case-007',
      checkInDate: offsetDate(12 * DAY_MS, now),
      checkOutDate: offsetDate(22 * DAY_MS, now),
      roomType: 'Executive Care Apartment with Kitchenette',
      numGuests: 2,
      numNights: 10,
      totalAmountUsd: 950.0,
      commissionAmountUsd: 118.75,
      status: 'PENDING',
      specialRequests: 'Soft low-residue recovery diet & Medanta shuttle.',
    },
    {
      bookingNo: 'HTL-2026-8805',
      patientId: tariq.patient.id,
      hotelId: 'seed-hotel-001',
      caseId: 'seed-case-004',
      checkInDate: offsetDate(-30 * HOUR_MS, now),
      checkOutDate: offsetDate(11 * DAY_MS, now),
      roomType: 'Accessible Clinical Recovery King',
      numGuests: 2,
      numNights: 12,
      totalAmountUsd: 1680.0,
      commissionAmountUsd: 252.0,
      status: 'CHECKED_IN',
      specialRequests: 'Late-evening shift from Fortis guest lounge; urgent FRRO Form C required for attendant.',
    },
    {
      bookingNo: 'HTL-2026-8806',
      patientId: youssef.patient.id,
      hotelId: 'seed-hotel-001',
      caseId: 'seed-case-007',
      checkInDate: offsetDate(0, now),
      checkOutDate: offsetDate(5 * DAY_MS, now),
      roomType: 'Standard Attendant Twin Room',
      numGuests: 2,
      numNights: 5,
      totalAmountUsd: 700.0,
      commissionAmountUsd: 105.0,
      status: 'CONFIRMED',
      specialRequests: 'Scheduled arrival today; airport wheelchair escort arranged.',
    },
    {
      bookingNo: 'HTL-2026-8807',
      patientId: amara.patient.id,
      hotelId: 'seed-hotel-001',
      caseId: 'seed-case-003',
      checkInDate: offsetDate(15 * DAY_MS, now),
      checkOutDate: offsetDate(20 * DAY_MS, now),
      roomType: 'Pre-Departure Transit Deluxe Suite',
      numGuests: 2,
      numNights: 5,
      totalAmountUsd: 700.0,
      commissionAmountUsd: 105.0,
      status: 'PENDING',
      specialRequests: 'New Delhi pre-flight transit stay prior to Fit-to-Fly clearance.',
    },
  ];
  const hotelBookingsByNo = new Map<string, string>();
  for (const hb of hotelBookingSpecs) {
    const upsertedBooking = await prisma.hotelBooking.upsert({
      where: { bookingNo: hb.bookingNo },
      update: hb,
      create: hb,
    });
    hotelBookingsByNo.set(hb.bookingNo, upsertedBooking.id);
  }

  // Visa Assistance Records (encrypted passports matching API expectations)
  const visaSpecs: Array<{
    id: string;
    caseId: string;
    hospitalId: string;
    status: VisaLetterStatus;
    patientFullName: string;
    passportNumber: string;
    nationality: string;
    treatmentDescription: string;
    estimatedArrival: Date;
    estimatedDeparture: Date;
    frroRequired: boolean;
    frroRegistered: boolean;
    attendantCount: number;
    attendantDetails: Array<{ name: string; passport: string; relation: string }>;
    notes: string;
    generatedAt?: Date | null;
    sentAt?: Date | null;
    invitationLetterUrl?: string | null;
  }> = [
    {
      id: 'seed-visa-001',
      caseId: 'seed-case-001',
      hospitalId: 'seed-hospital-001',
      status: 'SENT',
      patientFullName: 'Ranya Al-Hassan',
      passportNumber: encrypt('A12345678'),
      nationality: 'UAE',
      treatmentDescription: 'Percutaneous Coronary Intervention (PCI x2 DES) and post-op cardiac telemetry.',
      estimatedArrival: inboundArrivalAt,
      estimatedDeparture: outboundDepartureAt,
      frroRequired: false,
      frroRegistered: true,
      attendantCount: 1,
      attendantDetails: [{ name: 'Ahmed Al-Hassan', passport: encrypt('M99887766'), relation: 'Husband' }],
      notes: 'Consulate General of India, Dubai — M-Visa & MED-X issued.',
      generatedAt: offsetDate(-10 * DAY_MS, now),
      sentAt: offsetDate(-9 * DAY_MS, now),
      invitationLetterUrl: '/api/v1/patient/documents',
    },
    {
      id: 'seed-visa-002',
      caseId: 'seed-case-002',
      hospitalId: 'seed-hospital-001',
      status: 'REQUESTED',
      patientFullName: 'Omar Al-Harthy',
      passportNumber: encrypt('B77665544'),
      nationality: 'Oman',
      treatmentDescription: 'Elective Diagnostic Coronary Angiography & FFR evaluation at Fortis Escorts.',
      estimatedArrival: offsetDate(14 * DAY_MS, now),
      estimatedDeparture: offsetDate(21 * DAY_MS, now),
      frroRequired: false,
      frroRegistered: false,
      attendantCount: 1,
      attendantDetails: [{ name: 'Salim Al-Harthy', passport: encrypt('P66112233'), relation: 'Brother' }],
      notes: 'Embassy of India, Muscat — awaiting Hospital IPS official stamp & seal.',
    },
    {
      id: 'seed-visa-003',
      caseId: 'seed-case-007',
      hospitalId: 'seed-hospital-002',
      status: 'GENERATED',
      patientFullName: 'Youssef El-Sayed',
      passportNumber: encrypt('G88442266'),
      nationality: 'Egypt',
      treatmentDescription: 'Laparoscopic anterior resection & oncology recovery.',
      estimatedArrival: offsetDate(8 * DAY_MS, now),
      estimatedDeparture: offsetDate(22 * DAY_MS, now),
      frroRequired: false,
      frroRegistered: false,
      attendantCount: 1,
      attendantDetails: [{ name: 'Mona El-Sayed', passport: encrypt('G11229944'), relation: 'Wife' }],
      notes: 'Embassy of India, Cairo — generated by Medanta IPS desk, ready to dispatch.',
      generatedAt: offsetDate(-1 * DAY_MS, now),
      invitationLetterUrl: '/api/v1/hospital/visa',
    },
    {
      id: 'seed-visa-004',
      caseId: 'seed-case-005',
      hospitalId: 'seed-hospital-001',
      status: 'EXPIRED',
      patientFullName: 'Grace Muthoni',
      passportNumber: encrypt('E99114477'),
      nationality: 'Kenya',
      treatmentDescription: 'Bilateral Total Knee Arthroplasty (Completed).',
      estimatedArrival: offsetDate(-34 * DAY_MS, now),
      estimatedDeparture: offsetDate(-14 * DAY_MS, now),
      frroRequired: false,
      frroRegistered: true,
      attendantCount: 1,
      attendantDetails: [{ name: 'Peter Kamau', passport: encrypt('E44332211'), relation: 'Son' }],
      notes: 'High Commission of India, Nairobi — journey concluded and returned home.',
      generatedAt: offsetDate(-44 * DAY_MS, now),
      sentAt: offsetDate(-43 * DAY_MS, now),
    },
  ];
  for (const v of visaSpecs) {
    await prisma.visaAssistance.upsert({
      where: { id: v.id },
      update: {
        ...v,
        attendantDetails: v.attendantDetails as unknown as Prisma.InputJsonValue,
      },
      create: {
        ...v,
        attendantDetails: v.attendantDetails as unknown as Prisma.InputJsonValue,
      },
    });
  }

  const transferSpecs: Array<{
    id: string;
    caseId: string;
    transferType: TransferType;
    status: TransferStatus;
    scheduledAt: Date;
    pickupLocation: string;
    dropLocation: string;
    vehicleType: string;
    driverName?: string;
    driverPhone?: string;
    estimatedCost: number;
    actualCost?: number;
    passengerCount: number;
    specialRequests?: string;
    completedAt?: Date | null;
  }> = [
    {
      id: 'seed-transfer-001',
      caseId: 'seed-case-001',
      transferType: 'AIRPORT_PICKUP',
      status: 'COMPLETED',
      scheduledAt: inboundArrivalAt,
      pickupLocation: 'Indira Gandhi International Airport (DEL), Terminal 3 Gate 4',
      dropLocation: 'Fortis Escorts Heart Institute, Okhla Road, New Delhi',
      vehicleType: 'SUV',
      driverName: 'Rajesh Kumar',
      driverPhone: '+91 98765 43210',
      estimatedCost: 2200,
      actualCost: 2200,
      passengerCount: 2,
      specialRequests: 'Emirates EK512 VIP Meet & Greet + WCHR Wheelchair + Arabic Interpreter',
      completedAt: offsetDate(2 * HOUR_MS, inboundArrivalAt),
    },
    {
      id: 'seed-transfer-002',
      caseId: 'seed-case-001',
      transferType: 'HOSPITAL_TRANSFER',
      status: 'COMPLETED',
      scheduledAt: offsetDate(-2 * DAY_MS, now),
      pickupLocation: 'Fortis Escorts Heart Institute, New Delhi',
      dropLocation: 'Taj Palace Luxury Recovery Suites, Diplomatic Enclave',
      vehicleType: 'SEDAN',
      driverName: 'Sandeep Singh',
      driverPhone: '+91 98111 45012',
      estimatedCost: 1200,
      actualCost: 1200,
      passengerCount: 2,
      completedAt: offsetDate(-2 * DAY_MS + HOUR_MS, now),
    },
    {
      id: 'seed-transfer-003',
      caseId: 'seed-case-001',
      transferType: 'AIRPORT_DROP',
      status: 'SCHEDULED',
      scheduledAt: outboundDepartureAt,
      pickupLocation: 'Taj Palace Luxury Recovery Suites, New Delhi',
      dropLocation: 'Indira Gandhi International Airport (DEL), Terminal 3 Departure',
      vehicleType: 'SUV',
      driverName: 'Rajesh Kumar',
      driverPhone: '+91 98765 43210',
      estimatedCost: 2200,
      passengerCount: 2,
      specialRequests: 'Emirates EK511 WCHR Curbside Wheel-Assist',
    },
    {
      id: 'seed-transfer-004',
      caseId: 'seed-case-006',
      transferType: 'HOTEL_TRANSFER',
      status: 'SCHEDULED',
      scheduledAt: offsetDate(1 * DAY_MS, now),
      pickupLocation: 'Grand HealthSuites & Recovery Inn, Saket',
      dropLocation: 'Fortis Escorts Heart Institute, Cath Lab Wing',
      vehicleType: 'SEDAN',
      driverName: 'Vikram Chauhan',
      driverPhone: '+91 98711 78230',
      estimatedCost: 900,
      passengerCount: 2,
    },
    {
      id: 'seed-transfer-005',
      caseId: 'seed-case-004',
      transferType: 'AIRPORT_PICKUP',
      status: 'COMPLETED',
      scheduledAt: offsetDate(-3 * DAY_MS, now),
      pickupLocation: 'Indira Gandhi International Airport (DEL), Terminal 3',
      dropLocation: 'Fortis Escorts Heart Institute Spine Unit',
      vehicleType: 'AMBULANCE',
      driverName: 'Arjun Paramedic Fleet',
      driverPhone: '+91 98100 99102',
      estimatedCost: 4500,
      actualCost: 4500,
      passengerCount: 2,
      specialRequests: 'ALS Stretcher Ambulance with spine board & Arabic coordinator.',
      completedAt: offsetDate(-3 * DAY_MS + 2 * HOUR_MS, now),
    },
  ];
  for (const t of transferSpecs) {
    await prisma.transferBooking.upsert({
      where: { id: t.id },
      update: t,
      create: t,
    });
  }
  console.log(`   -> ${hotelBookingSpecs.length} partner hotel bookings, ${visaSpecs.length} visas & ${transferSpecs.length} transfers ready`);

  // ─── 15. Clinical Discharge Summaries & Structured Follow-Ups ────
  console.log('15. Seeding discharge summaries & structured follow-ups...');
  const dischargeSpecs = [
    {
      id: 'seed-discharge-001',
      caseId: 'seed-case-001',
      doctorId: 'seed-doctor-001',
      admissionDate: offsetDate(-5 * DAY_MS, now),
      dischargeDate: offsetDate(-1 * DAY_MS, now),
      diagnosis: encrypt('Double-vessel coronary artery disease — critical proximal LAD stenosis (85%), Hypertension, Type 2 DM'),
      procedurePerformed: 'Percutaneous Coronary Intervention (PCI) with 2 Drug-Eluting Stents (Xience) via right radial approach',
      findings: 'TIMI III distal flow restored. Post-procedure echo demonstrates LVEF 58%, zero pericardial effusion.',
      conditionAtDischarge: 'IMPROVED',
      dischargeMedications: [
        { name: 'Aspirin', dosage: '81mg', frequency: 'Once daily after breakfast', duration: 'Indefinite' },
        { name: 'Clopidogrel', dosage: '75mg', frequency: 'Once daily', duration: '12 months strict DAPT' },
        { name: 'Rosuvastatin', dosage: '20mg', frequency: 'Nightly', duration: 'Ongoing' },
        { name: 'Metoprolol Succinate', dosage: '25mg', frequency: 'Once daily', duration: 'Review Day 30' },
      ],
      dietaryInstructions: 'Strict Halal low-sodium (<1,500mg/day), Mediterranean low-saturated fat diabetic diet.',
      activityRestrictions: 'No heavy lifting (>5kg) with right arm for 7 days. Graded 15-min daily walking cleared.',
      woundCareInstructions: 'Keep right radial puncture site clean and dry; avoid soaking for 72 hours.',
      warningSignsToWatch: ['Recurrent chest pressure or dyspnea', 'Radial swelling or bleeding', 'Dizziness or syncope'],
      nextReviewDate: offsetDate(2 * DAY_MS, now),
      followUpInstructions: 'Teleconsultation review prior to EK511 departure + Day 30 local lipid/HbA1c panel.',
      fitToTravel: true,
      fitToTravelDate: outboundDepartureAt,
    },
    {
      id: 'seed-discharge-002',
      caseId: 'seed-case-005',
      doctorId: 'seed-doctor-003',
      admissionDate: offsetDate(-32 * DAY_MS, now),
      dischargeDate: offsetDate(-24 * DAY_MS, now),
      diagnosis: encrypt('Bilateral severe tricompartmental knee osteoarthritis'),
      procedurePerformed: 'Bilateral Robotic-Assisted Posterior-Stabilized Total Knee Arthroplasty',
      findings: 'Neutral mechanical alignment restored bilaterally; surgical staples removed Day +14 without erythema.',
      conditionAtDischarge: 'STABLE',
      dischargeMedications: [
        { name: 'Rivaroxaban', dosage: '10mg', frequency: 'Once daily (DVT prophylaxis)', duration: '21 days' },
        { name: 'Paracetamol', dosage: '650mg', frequency: 'As needed max TDS', duration: '14 days' },
      ],
      dietaryInstructions: 'High-protein balanced meals to accelerate quadriceps recovery.',
      activityRestrictions: 'Use front-wheeled walker during outdoor transit for 3 weeks; full weight-bearing allowed.',
      woundCareInstructions: 'Dry sterile dressing over healed bilateral incisions.',
      warningSignsToWatch: ['Unilateral calf swelling', 'Fever > 100.8F', 'Purulent incision drainage'],
      nextReviewDate: offsetDate(-16 * DAY_MS, now),
      followUpInstructions: 'Remote Nairobi tele-physiotherapy check at Day 30 & Day 90.',
      fitToTravel: true,
      fitToTravelDate: offsetDate(-14 * DAY_MS, now),
    },
  ];
  for (const ds of dischargeSpecs) {
    await prisma.dischargeSummary.upsert({
      where: { id: ds.id },
      update: {
        ...ds,
        dischargeMedications: ds.dischargeMedications as Prisma.InputJsonValue,
        warningSignsToWatch: ds.warningSignsToWatch as Prisma.InputJsonValue,
      },
      create: {
        ...ds,
        dischargeMedications: ds.dischargeMedications as Prisma.InputJsonValue,
        warningSignsToWatch: ds.warningSignsToWatch as Prisma.InputJsonValue,
      },
    });
  }

  const followUpSpecs: Array<{
    id: string;
    caseId: string;
    doctorId: string;
    followUpType: FollowUpType;
    status: FollowUpStatus;
    scheduledAt: Date;
    completedAt?: Date | null;
    notes: string;
    vitalSigns?: Prisma.InputJsonValue;
    patientFeedback?: string | null;
    meetingLink?: string | null;
  }> = [
    {
      id: 'seed-followup-001',
      caseId: 'seed-case-001',
      doctorId: 'seed-doctor-001',
      followUpType: 'VIDEO_CALL',
      status: 'COMPLETED',
      scheduledAt: offsetDate(-1 * DAY_MS, now),
      completedAt: offsetDate(-1 * DAY_MS + HOUR_MS, now),
      notes: 'Day-7 post-PCI radial site check & vitals verification completed with Arabic translator.',
      vitalSigns: { bp: '124/78', heartRate: '72 bpm', temp: '98.2 F', weight: '67 kg' },
      patientFeedback: 'Feeling energetic and angina-free. Concierge meals at Taj Palace are excellent.',
      meetingLink: 'https://meet.afzalhealthcare.in/followup-ranya-day7',
    },
    {
      id: 'seed-followup-002',
      caseId: 'seed-case-001',
      doctorId: 'seed-doctor-001',
      followUpType: 'VIDEO_CALL',
      status: 'SCHEDULED',
      scheduledAt: offsetDate(28 * DAY_MS, now),
      notes: 'Day-30 post-return lipid profile & ECG review with Dubai cardiology clinic.',
      meetingLink: 'https://meet.afzalhealthcare.in/followup-ranya-day30',
    },
    {
      id: 'seed-followup-003',
      caseId: 'seed-case-005',
      doctorId: 'seed-doctor-003',
      followUpType: 'VIDEO_CALL',
      status: 'COMPLETED',
      scheduledAt: offsetDate(-5 * DAY_MS, now),
      completedAt: offsetDate(-5 * DAY_MS + HOUR_MS, now),
      notes: 'Day-30 remote gait assessment: knee flexion 115 deg bilaterally, walking independently.',
      vitalSigns: { bp: '128/80', heartRate: '76 bpm', temp: '98.4 F', weight: '72 kg' },
      patientFeedback: 'No pain on stairs anymore. Very grateful to Dr. Rajan and Nairobi coordinator.',
      meetingLink: 'https://meet.afzalhealthcare.in/followup-grace-day30',
    },
    {
      id: 'seed-followup-004',
      caseId: 'seed-case-005',
      doctorId: 'seed-doctor-003',
      followUpType: 'PHONE_CALL',
      status: 'SCHEDULED',
      scheduledAt: offsetDate(55 * DAY_MS, now),
      notes: 'Day-90 outcome check & annual implant registry logging.',
    },
  ];
  for (const fu of followUpSpecs) {
    await prisma.followUp.upsert({
      where: { id: fu.id },
      update: fu,
      create: fu,
    });
  }
  console.log(`   -> ${dischargeSpecs.length} discharge summaries & ${followUpSpecs.length} follow-ups ready`);

  // ─── 16. Legal Consents, Form C, THOTA & NABH Grievances ─────────
  console.log('16. Seeding statutory compliance (Consents, Form C, THOTA & Grievances)...');

  const ranyaPlanStatement =
    'I, Ranya Al-Hassan, hereby formally accept and confirm Treatment Plan "Percutaneous Coronary Intervention (PCI) with 2 Drug-Eluting Stents" with an estimated cost of USD 4,850 at Fortis Escorts Heart Institute, New Delhi. I authorize Afzal Healthcare (MediRoute India) to coordinate and transmit my clinical records to the designated hospital cardiac board.';
  const ranyaTravelStatement =
    'I, Ranya Al-Hassan (Nationality: UAE, Passport: A12345678), hereby consent to medical tourism travel to India coordinated by Afzal Healthcare / MediRoute India Pvt. Ltd. I acknowledge that MediRoute acts strictly as an accredited healthcare facilitator and travel concierge, and all clinical care rests with the treating hospital.';
  const amaraPhiStatement =
    'I, Amara Okafor (Nationality: Nigeria), authorize encrypted disclosure of my HLA tissue typing, renal serology, and THOTA Form 21 Embassy documentation to Apollo Hospitals Greams Road Authorisation Committee.';
  const graceDischargeStatement =
    'I, Grace Muthoni (Nationality: Kenya), acknowledge receipt of my Hospital Discharge Summary, anticoagulation schedule, and IATA Fit-to-Fly Medical Clearance Certificate for return travel.';

  const consentSpecs: Array<{
    id: string;
    verificationCode: string;
    consentType: LegalConsentType;
    caseId: string;
    patientId: string;
    entityType: string | null;
    entityId: string | null;
    signerFullName: string;
    signerEmail: string;
    signerRole: string;
    statement: string;
    metadata: Record<string, unknown>;
    ipAddress: string;
    geoCountry: string;
    signedAt: Date;
  }> = [
    {
      id: 'seed-consent-001',
      verificationCode: 'MR-PROOF-2026-N8K3X',
      consentType: 'TREATMENT_PLAN_ACCEPTANCE',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      entityType: 'TreatmentPlan',
      entityId: 'seed-plan-001',
      signerFullName: 'Ranya Al-Hassan',
      signerEmail: 'patient@afzalhealthcare.in',
      signerRole: 'PATIENT',
      statement: ranyaPlanStatement,
      metadata: {
        planTitle: 'Percutaneous Coronary Intervention (PCI) — 2 DES Stents',
        totalEstimatedCost: 4850,
        currency: 'USD',
        hospitalName: 'Fortis Escorts Heart Institute',
      },
      ipAddress: '94.200.142.88',
      geoCountry: 'AE',
      signedAt: offsetDate(-12 * DAY_MS, now),
    },
    {
      id: 'seed-consent-002',
      verificationCode: 'MR-PROOF-2026-TRV91',
      consentType: 'MEDICAL_TRAVEL_AGREEMENT',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      entityType: 'Case',
      entityId: 'seed-case-001',
      signerFullName: 'Ranya Al-Hassan',
      signerEmail: 'patient@afzalhealthcare.in',
      signerRole: 'PATIENT',
      statement: ranyaTravelStatement,
      metadata: {
        nationality: 'UAE',
        purpose: 'Medical Travel Facilitation',
        attendant: 'Ahmed Al-Hassan (MED-X)',
      },
      ipAddress: '94.200.142.88',
      geoCountry: 'AE',
      signedAt: offsetDate(-13 * DAY_MS, now),
    },
    {
      id: 'seed-consent-003',
      verificationCode: 'MR-PROOF-2026-K9M4P',
      consentType: 'PHI_DISCLOSURE_AUTHORIZATION',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      entityType: 'TransplantCompliance',
      entityId: 'seed-thota-001',
      signerFullName: 'Amara Okafor',
      signerEmail: 'amara@afzalhealthcare.in',
      signerRole: 'PATIENT',
      statement: amaraPhiStatement,
      metadata: {
        organType: 'KIDNEY (Living Related Donor)',
        hospitalName: 'Apollo Hospitals Greams Road',
        nocNumber: 'NOC-THOTA-CHN-2026-1049',
      },
      ipAddress: '197.210.226.45',
      geoCountry: 'NG',
      signedAt: offsetDate(-18 * DAY_MS, now),
    },
    {
      id: 'seed-consent-004',
      verificationCode: 'MR-PROOF-2026-F2F88',
      consentType: 'DISCHARGE_ACKNOWLEDGEMENT',
      caseId: 'seed-case-005',
      patientId: grace.patient.id,
      entityType: 'FitToFlyClearance',
      entityId: 'seed-case-005',
      signerFullName: 'Grace Muthoni',
      signerEmail: 'grace@afzalhealthcare.in',
      signerRole: 'PATIENT',
      statement: graceDischargeStatement,
      metadata: {
        flightNumber: 'KQ221',
        ssrCode: 'WCHS',
        hospitalName: 'Fortis Escorts Heart Institute',
      },
      ipAddress: '41.90.172.14',
      geoCountry: 'KE',
      signedAt: offsetDate(-15 * DAY_MS, now),
    },
  ];
  for (const lc of consentSpecs) {
    const documentHash = computeSha256({
      statement: lc.statement,
      metadata: lc.metadata,
      verificationCode: lc.verificationCode,
    });
    await prisma.legalConsent.upsert({
      where: { verificationCode: lc.verificationCode },
      update: {
        consentType: lc.consentType,
        caseId: lc.caseId,
        patientId: lc.patientId,
        entityType: lc.entityType,
        entityId: lc.entityId,
        documentHash,
        signerFullName: lc.signerFullName,
        signerEmail: lc.signerEmail,
        signerRole: lc.signerRole,
        statement: lc.statement,
        metadata: lc.metadata as Prisma.InputJsonValue,
        ipAddress: lc.ipAddress,
        geoCountry: lc.geoCountry,
        signedAt: lc.signedAt,
      },
      create: {
        id: lc.id,
        verificationCode: lc.verificationCode,
        consentType: lc.consentType,
        caseId: lc.caseId,
        patientId: lc.patientId,
        entityType: lc.entityType,
        entityId: lc.entityId,
        documentHash,
        signerFullName: lc.signerFullName,
        signerEmail: lc.signerEmail,
        signerRole: lc.signerRole,
        statement: lc.statement,
        metadata: lc.metadata as Prisma.InputJsonValue,
        ipAddress: lc.ipAddress,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        geoCountry: lc.geoCountry,
        signedAt: lc.signedAt,
      },
    });
  }

  // e-FRRO Form 'C' 24h Immigration Compliance Records
  const formCSpecs: Array<{
    id: string;
    caseId: string;
    patientId: string;
    hotelId?: string | null;
    bookingId?: string | null;
    hotelName: string;
    guestFullName: string;
    nationality: string;
    passportNumber: string;
    visaNumber: string;
    visaType: string;
    arrivalDate: Date;
    departureDate: Date;
    deadline: Date;
    status: FormCStatus;
    formCApplicationNumber?: string | null;
    submittedAt?: Date | null;
    submittedBy?: string | null;
    notes: string;
  }> = [
    {
      id: 'seed-formc-001',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      hotelId: 'seed-hotel-001',
      bookingId: hotelBookingsByNo.get('HTL-2026-8801') ?? null,
      hotelName: 'Taj Palace Luxury Recovery Suites, New Delhi',
      guestFullName: 'Ranya Al-Hassan',
      nationality: 'UAE',
      passportNumber: encrypt('A12345678'),
      visaNumber: 'IND-MED-2026-44190',
      visaType: 'MEDICAL',
      arrivalDate: inboundArrivalAt,
      departureDate: outboundDepartureAt,
      deadline: offsetDate(24 * HOUR_MS, inboundArrivalAt),
      status: 'SUBMITTED_TO_BOI',
      formCApplicationNumber: 'BOI-DEL-2026-89412',
      submittedAt: formCSubmittedAt,
      submittedBy: tajHotelUser.email,
      notes: 'Form C filed within 6 hours of DEL arrival at Taj Palace Luxury Recovery Suites.',
    },
    {
      id: 'seed-formc-002',
      caseId: 'seed-case-001',
      patientId: ranya.patient.id,
      hotelId: 'seed-hotel-001',
      bookingId: hotelBookingsByNo.get('HTL-2026-8801') ?? null,
      hotelName: 'Taj Palace Luxury Recovery Suites, New Delhi',
      guestFullName: 'Ahmed Al-Hassan (Attendant)',
      nationality: 'UAE',
      passportNumber: encrypt('M99887766'),
      visaNumber: 'IND-MEDX-2026-44191',
      visaType: 'MEDICAL_ATTENDANT',
      arrivalDate: inboundArrivalAt,
      departureDate: outboundDepartureAt,
      deadline: offsetDate(24 * HOUR_MS, inboundArrivalAt),
      status: 'ACKNOWLEDGED',
      formCApplicationNumber: 'BOI-DEL-2026-89413',
      submittedAt: offsetDate(6.5 * HOUR_MS, inboundArrivalAt),
      submittedBy: tajHotelUser.email,
      notes: 'MED-X companion Form C acknowledged by FRRO Delhi.',
    },
    {
      id: 'seed-formc-003',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      hotelId: 'seed-hotel-004',
      bookingId: hotelBookingsByNo.get('HTL-2026-8802') ?? null,
      hotelName: 'Taj Connemara Clinical Recovery Wing, Chennai',
      guestFullName: 'Emeka Okafor (Living Donor)',
      nationality: 'Nigeria',
      passportNumber: encrypt('A87654321'),
      visaNumber: 'IND-MEDX-2026-77301',
      visaType: 'MEDICAL_ATTENDANT',
      arrivalDate: offsetDate(-20 * HOUR_MS, now),
      departureDate: offsetDate(14 * DAY_MS, now),
      deadline: offsetDate(4 * HOUR_MS, now), // CRITICAL_URGENT (4h left in 24h SLA!)
      status: 'PENDING_SUBMISSION',
      notes: 'Donor discharged from surgical ward to Taj Connemara; Form C filing due within 4 hours.',
    },
    {
      id: 'seed-formc-004',
      caseId: 'seed-case-004',
      patientId: tariq.patient.id,
      hotelId: 'seed-hotel-001',
      bookingId: hotelBookingsByNo.get('HTL-2026-8805') ?? null,
      hotelName: 'Taj Palace Luxury Recovery Suites, New Delhi',
      guestFullName: 'Huda Al-Mansoor (Attendant)',
      nationality: 'Iraq',
      passportNumber: encrypt('D11002299'),
      visaNumber: 'IND-MEDX-2026-99104',
      visaType: 'MEDICAL_ATTENDANT',
      arrivalDate: offsetDate(-30 * HOUR_MS, now),
      departureDate: offsetDate(11 * DAY_MS, now),
      deadline: offsetDate(-6 * HOUR_MS, now), // OVERDUE SLA alert!
      status: 'PENDING_SUBMISSION',
      notes: 'Attendant shifted late evening from Fortis guest lounge; urgent BoI portal upload needed.',
    },
  ];
  for (const fc of formCSpecs) {
    await prisma.formCRegistration.upsert({
      where: { id: fc.id },
      update: fc,
      create: fc,
    });
  }

  // THOTA Statutory Compliance (handle unique caseId swap cleanly if old seed pointed seed-thota-001 to seed-case-001)
  const existingThota1 = await prisma.transplantCompliance.findUnique({ where: { id: 'seed-thota-001' } });
  if (existingThota1 && existingThota1.caseId !== 'seed-case-003') {
    await prisma.transplantCompliance.delete({ where: { id: 'seed-thota-001' } });
  }

  const thotaSpecs: Array<{
    id: string;
    caseId: string;
    patientId: string;
    organType: string;
    donorFullName: string;
    donorNationality: string;
    donorPassport: string;
    donorRelation: string;
    donorAge: number;
    form21EmbassyNocUrl: string;
    form11JointApplicationUrl: string;
    dnaTissueTypingReportUrl: string;
    approvalStatus: TransplantApprovalStatus;
    committeeMeetingDate: Date;
    committeeNocNumber?: string | null;
    committeeDecisionNotes: string;
    verifiedAt?: Date | null;
    verifiedBy?: string | null;
  }> = [
    {
      id: 'seed-thota-001',
      caseId: 'seed-case-003',
      patientId: amara.patient.id,
      organType: 'KIDNEY (Living Donor)',
      donorFullName: 'Emeka Okafor',
      donorNationality: 'Nigeria',
      donorPassport: encrypt('A87654321'),
      donorRelation: 'BROTHER (Near Relative)',
      donorAge: 32,
      form21EmbassyNocUrl: '/api/v1/patient/documents',
      form11JointApplicationUrl: '/api/v1/patient/documents',
      dnaTissueTypingReportUrl: '/api/v1/patient/documents',
      approvalStatus: 'APPROVED_NOC_ISSUED',
      committeeMeetingDate: offsetDate(-14 * DAY_MS, now),
      committeeNocNumber: 'NOC-THOTA-CHN-2026-1049',
      committeeDecisionNotes:
        'Authorisation committee verified sibling relationship via Nigerian High Commission Form 21. Video consent recorded.',
      verifiedAt: offsetDate(-13 * DAY_MS, now),
      verifiedBy: admin.email,
    },
    {
      id: 'seed-thota-002',
      caseId: 'seed-case-008',
      patientId: dawit.patient.id,
      organType: 'LIVER (Living Related Right Lobe)',
      donorFullName: 'Hanna Bekele',
      donorNationality: 'Ethiopia',
      donorPassport: encrypt('H77661100'),
      donorRelation: 'SISTER (Near Relative)',
      donorAge: 29,
      form21EmbassyNocUrl: '/api/v1/patient/documents',
      form11JointApplicationUrl: '/api/v1/patient/documents',
      dnaTissueTypingReportUrl: '/api/v1/patient/documents',
      approvalStatus: 'COMMITTEE_SCHEDULED',
      committeeMeetingDate: offsetDate(4 * DAY_MS, now),
      committeeNocNumber: null,
      committeeDecisionNotes:
        'Ethiopian Embassy Form 21 verified; Donor CT volumetry 36% remnant safe; Medanta Authorisation Board video hearing scheduled.',
      verifiedAt: offsetDate(-2 * DAY_MS, now),
      verifiedBy: manager2.email,
    },
  ];
  for (const th of thotaSpecs) {
    await prisma.transplantCompliance.upsert({
      where: { caseId: th.caseId },
      update: th,
      create: th,
    });
  }

  // NABH Grievances
  const grv1Created = offsetDate(-5 * DAY_MS, now);
  const grv2Created = offsetDate(-36 * HOUR_MS, now);
  const grv3Created = offsetDate(-18 * HOUR_MS, now);
  const grv4Created = offsetDate(-11 * DAY_MS, now);

  const grievanceSpecs: Array<{
    id: string;
    ticketNumber: string;
    patientId: string;
    caseId: string;
    category: GrievanceCategory;
    severity: GrievanceSeverity;
    subject: string;
    description: string;
    status: GrievanceStatus;
    acknowledgedAt?: Date | null;
    acknowledgedBy?: string | null;
    resolutionNotes?: string | null;
    resolvedAt?: Date | null;
    resolvedBy?: string | null;
    slaAcknowledgeDeadline: Date;
    slaResolutionDeadline: Date;
    createdAt: Date;
  }> = [
    {
      id: 'seed-grv-001',
      ticketNumber: 'MR-GRV-2026-0042',
      patientId: ranya.patient.id,
      caseId: 'seed-case-001',
      category: 'ACCOMMODATION_TRANSPORT',
      severity: 'MEDIUM',
      subject: 'Specialized Halal low-sodium cardiac diet request at Taj Palace',
      description: 'Patient requires strictly low-sodium Halal meals during post-PCI recovery stay.',
      status: 'RESOLVED',
      acknowledgedAt: offsetDate(3 * HOUR_MS, grv1Created),
      acknowledgedBy: manager.email,
      resolutionNotes: 'Coordinated directly with Executive Chef at Taj Palace. Dedicated low-sodium cardiac menu confirmed.',
      resolvedAt: offsetDate(18 * HOUR_MS, grv1Created),
      resolvedBy: manager.email,
      slaAcknowledgeDeadline: offsetDate(48 * HOUR_MS, grv1Created),
      slaResolutionDeadline: offsetDate(7 * DAY_MS, grv1Created),
      createdAt: grv1Created,
    },
    {
      id: 'seed-grv-002',
      ticketNumber: 'MR-GRV-2026-0043',
      patientId: tariq.patient.id,
      caseId: 'seed-case-004',
      category: 'BILLING_TRANSPARENCY',
      severity: 'HIGH',
      subject: 'Embassy requires itemized titanium screw SKU breakdown on spine bill',
      description: 'Baghdad Embassy Medical Desk requested manufacturer catalog numbers alongside package invoice.',
      status: 'UNDER_INVESTIGATION',
      acknowledgedAt: offsetDate(4 * HOUR_MS, grv2Created),
      acknowledgedBy: manager.email,
      slaAcknowledgeDeadline: offsetDate(48 * HOUR_MS, grv2Created),
      slaResolutionDeadline: offsetDate(7 * DAY_MS, grv2Created),
      createdAt: grv2Created,
    },
    {
      id: 'seed-grv-003',
      ticketNumber: 'MR-GRV-2026-0044',
      patientId: youssef.patient.id,
      caseId: 'seed-case-007',
      category: 'CLINICAL_COORDINATION',
      severity: 'HIGH',
      subject: 'Ensure Arabic female medical interpreter assigned for pre-op PAC',
      description: 'Spouse requested female Arabic translator for Medanta Pre-Anesthesia Consultation.',
      status: 'SUBMITTED',
      slaAcknowledgeDeadline: offsetDate(48 * HOUR_MS, grv3Created),
      slaResolutionDeadline: offsetDate(7 * DAY_MS, grv3Created),
      createdAt: grv3Created,
    },
    {
      id: 'seed-grv-004',
      ticketNumber: 'MR-GRV-2026-0045',
      patientId: amara.patient.id,
      caseId: 'seed-case-003',
      category: 'PRIVACY_DATA',
      severity: 'CRITICAL',
      subject: 'Verify restricted access to Donor HLA & Embassy Form 21 dossier',
      description: 'Requested confirmation that donor passport data is AES-256 encrypted and masked in non-coordinator views.',
      status: 'RESOLVED',
      acknowledgedAt: offsetDate(1 * HOUR_MS, grv4Created),
      acknowledgedBy: admin.email,
      resolutionNotes: 'Confirmed AES-256-GCM ciphertext and role-based masking verified across Hospital and Doctor APIs.',
      resolvedAt: offsetDate(10 * HOUR_MS, grv4Created),
      resolvedBy: admin.email,
      slaAcknowledgeDeadline: offsetDate(48 * HOUR_MS, grv4Created),
      slaResolutionDeadline: offsetDate(7 * DAY_MS, grv4Created),
      createdAt: grv4Created,
    },
  ];
  for (const grv of grievanceSpecs) {
    await prisma.grievanceRecord.upsert({
      where: { ticketNumber: grv.ticketNumber },
      update: grv,
      create: grv,
    });
  }
  console.log('   -> Legal consents, Form C, THOTA & NABH grievances ready');

  // ─── 17. Advanced Leads CRM & Legacy Marketing LeadQuery ─────────
  console.log('17. Seeding Advanced Leads CRM pipeline, activities & web LeadQuery records...');
  const crmLeadSpecs: Array<{
    id: string;
    referenceNo: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    whatsappNumber: string | null;
    nationality: string;
    countryOfResidence: string | null;
    preferredLanguage: string | null;
    medicalCondition: string;
    specialtyInterest: string | null;
    urgencyLevel: UrgencyLevel;
    hasDiagnosticReports: boolean;
    passportReady: boolean;
    preferredTravelWindow: string | null;
    estimatedBudgetUsd: number | null;
    preliminaryQuoteUsd: number | null;
    preliminaryQuoteNotes: string | null;
    targetHospitalId: string | null;
    targetDoctorId: string | null;
    status: LeadStatus;
    source: LeadSource;
    assignedManagerId: string | null;
    referralPartnerId: string | null;
    utmSource?: string | null;
    utmCampaign?: string | null;
    createdAt: Date;
    forceFirstResponseDueAt?: Date;
    firstRespondedAt: Date | null;
    lastContactedAt: Date | null;
    nextFollowUpAt: Date | null;
    lostReason?: string | null;
    lostNotes?: string | null;
    convertedPatientId?: string | null;
    convertedCaseId?: string | null;
    convertedAt?: Date | null;
    activities: Array<{
      activityType: LeadActivityType;
      summary: string;
      actorId: string | null;
      dueAt?: Date | null;
      completedAt?: Date | null;
      createdAt: Date;
    }>;
  }> = [
    {
      id: 'seed-lead-001',
      referenceNo: 'LD-2026-SEED01',
      fullName: 'Amina Abubakar',
      email: 'amina.abubakar@example.ng',
      phone: '+2348035550192',
      whatsappNumber: '+2348035550192',
      nationality: 'Nigeria',
      countryOfResidence: 'Nigeria',
      preferredLanguage: 'English',
      medicalCondition:
        'Stage II invasive ductal breast carcinoma; biopsy & PET-CT completed in Abuja, seeking surgical oncology + radiation opinion.',
      specialtyInterest: 'ONCOLOGY',
      urgencyLevel: 'URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'IMMEDIATE_7D',
      estimatedBudgetUsd: 9500,
      preliminaryQuoteUsd: null,
      preliminaryQuoteNotes: null,
      targetHospitalId: 'seed-hospital-004',
      targetDoctorId: 'seed-doctor-005',
      status: 'NEW',
      source: 'WEBSITE_INQUIRY',
      assignedManagerId: null,
      referralPartnerId: null,
      utmSource: 'google',
      utmCampaign: 'ng-oncology-care-2026',
      createdAt: offsetDate(-3 * HOUR_MS, now),
      forceFirstResponseDueAt: offsetDate(-2 * HOUR_MS, now), // Demonstrates live SLA breach badge
      firstRespondedAt: null,
      lastContactedAt: null,
      nextFollowUpAt: offsetDate(1 * HOUR_MS, now),
      activities: [
        {
          activityType: 'NOTE',
          summary: 'Public web inquiry captured (WEBSITE_INQUIRY) — urgent oncology triage requested',
          actorId: null,
          createdAt: offsetDate(-3 * HOUR_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-002',
      referenceNo: 'LD-2026-SEED02',
      fullName: 'Khalid Al-Qahtani',
      email: 'khalid.qahtani@example.sa',
      phone: '+966505551144',
      whatsappNumber: '+966505551144',
      nationality: 'Saudi Arabia',
      countryOfResidence: 'Saudi Arabia',
      preferredLanguage: 'Arabic',
      medicalCondition:
        'Severe tricompartmental osteoarthritis right knee; seeking robotic total knee replacement.',
      specialtyInterest: 'ORTHOPEDICS',
      urgencyLevel: 'SEMI_URGENT',
      hasDiagnosticReports: false,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_30D',
      estimatedBudgetUsd: 7800,
      preliminaryQuoteUsd: null,
      preliminaryQuoteNotes: null,
      targetHospitalId: 'seed-hospital-001',
      targetDoctorId: 'seed-doctor-003',
      status: 'CONTACTED',
      source: 'WHATSAPP',
      assignedManagerId: manager.id,
      referralPartnerId: null,
      createdAt: offsetDate(-18 * HOUR_MS, now),
      firstRespondedAt: offsetDate(-17.5 * HOUR_MS, now),
      lastContactedAt: offsetDate(-16 * HOUR_MS, now),
      nextFollowUpAt: offsetDate(18 * HOUR_MS, now),
      activities: [
        {
          activityType: 'WHATSAPP',
          summary: 'Initial Arabic WhatsApp triage completed; requested standing knee X-ray DICOM files',
          actorId: manager.id,
          completedAt: offsetDate(-17.5 * HOUR_MS, now),
          createdAt: offsetDate(-17.5 * HOUR_MS, now),
        },
        {
          activityType: 'FOLLOW_UP_SCHEDULED',
          summary: 'Follow up with family on X-ray upload and companion passport copy',
          actorId: manager.id,
          dueAt: offsetDate(18 * HOUR_MS, now),
          createdAt: offsetDate(-16 * HOUR_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-003',
      referenceNo: 'LD-2026-SEED03',
      fullName: 'Samuel Ochieng',
      email: 'samuel.ochieng@example.ke',
      phone: '+254712555830',
      whatsappNumber: '+254712555830',
      nationality: 'Kenya',
      countryOfResidence: 'Kenya',
      preferredLanguage: 'English',
      medicalCondition:
        'L4-L5 lumbar disc herniation with progressive bilateral radiculopathy; MRI uploaded via Nairobi clinic.',
      specialtyInterest: 'NEUROSURGERY',
      urgencyLevel: 'SEMI_URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_30D',
      estimatedBudgetUsd: 6500,
      preliminaryQuoteUsd: 5900,
      preliminaryQuoteNotes: 'Microdiscectomy package estimate pending Dr. Rana Patir review',
      targetHospitalId: 'seed-hospital-001',
      targetDoctorId: 'seed-doctor-006',
      status: 'CLINICAL_REVIEW',
      source: 'B2B_PARTNER',
      assignedManagerId: manager.id,
      referralPartnerId: partnerByCode.get('NAIROBI-HEART') ?? null,
      createdAt: offsetDate(-2 * DAY_MS, now),
      firstRespondedAt: offsetDate(-2 * DAY_MS + 25 * 60000, now),
      lastContactedAt: offsetDate(-1 * DAY_MS, now),
      nextFollowUpAt: offsetDate(12 * HOUR_MS, now),
      activities: [
        {
          activityType: 'PHONE_CALL',
          summary: 'Coordinated referral intake call with Nairobi Heart & Ortho Clinic nurse desk',
          actorId: manager.id,
          completedAt: offsetDate(-2 * DAY_MS + 25 * 60000, now),
          createdAt: offsetDate(-2 * DAY_MS + 25 * 60000, now),
        },
        {
          activityType: 'STATUS_CHANGE',
          summary: 'Moved to CLINICAL_REVIEW with lumbar MRI forwarded to Neuro-Spine board',
          actorId: manager.id,
          createdAt: offsetDate(-1 * DAY_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-004',
      referenceNo: 'LD-2026-SEED04',
      fullName: 'Zainab Al-Khatib',
      email: 'zainab.alkhatib@example.iq',
      phone: '+9647715550911',
      whatsappNumber: '+9647715550911',
      nationality: 'Iraq',
      countryOfResidence: 'Iraq',
      preferredLanguage: 'Arabic',
      medicalCondition:
        'Recurrent pituitary macroadenoma requiring endoscopic transsphenoidal resection & endocrinology follow-up.',
      specialtyInterest: 'NEUROSURGERY',
      urgencyLevel: 'URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_30D',
      estimatedBudgetUsd: 11000,
      preliminaryQuoteUsd: 8800,
      preliminaryQuoteNotes: 'Includes endoscopic neurosurgery, 48h neuro-ICU, 4d private ward, Arabic interpreter.',
      targetHospitalId: 'seed-hospital-002',
      targetDoctorId: 'seed-doctor-002',
      status: 'QUOTE_SHARED',
      source: 'EMBASSY_SPONSOR',
      assignedManagerId: manager.id,
      referralPartnerId: partnerByCode.get('EMBASSY-IRQ') ?? null,
      createdAt: offsetDate(-4 * DAY_MS, now),
      firstRespondedAt: offsetDate(-4 * DAY_MS + 10 * 60000, now),
      lastContactedAt: offsetDate(-8 * HOUR_MS, now),
      nextFollowUpAt: offsetDate(24 * HOUR_MS, now),
      activities: [
        {
          activityType: 'EMAIL',
          summary: 'Confirmed embassy medical sponsorship letter receipt with Baghdad desk',
          actorId: manager.id,
          completedAt: offsetDate(-4 * DAY_MS + 10 * 60000, now),
          createdAt: offsetDate(-4 * DAY_MS + 10 * 60000, now),
        },
        {
          activityType: 'QUOTE_ESTIMATE',
          summary: 'Shared $8,800 USD neurosurgery pro-forma estimate with Embassy attaché',
          actorId: manager.id,
          completedAt: offsetDate(-8 * HOUR_MS, now),
          createdAt: offsetDate(-8 * HOUR_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-005',
      referenceNo: 'LD-2026-SEED05',
      fullName: 'Omar Al-Harthy',
      email: 'omar@afzalhealthcare.in',
      phone: '+96891234567',
      whatsappNumber: '+96891234567',
      nationality: 'Oman',
      countryOfResidence: 'Oman',
      preferredLanguage: 'Arabic',
      medicalCondition: 'Exertional angina — pre-travel cardiology workup & angiography review',
      specialtyInterest: 'CARDIOLOGY',
      urgencyLevel: 'ROUTINE',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_30D',
      estimatedBudgetUsd: 3000,
      preliminaryQuoteUsd: 2400,
      preliminaryQuoteNotes: 'Diagnostic Coronary Angiography & FFR at Fortis Escorts',
      targetHospitalId: 'seed-hospital-001',
      targetDoctorId: 'seed-doctor-001',
      status: 'CONVERTED',
      source: 'B2B_PARTNER',
      assignedManagerId: manager.id,
      referralPartnerId: partnerByCode.get('GULF-MUSCAT') ?? null,
      createdAt: offsetDate(-12 * DAY_MS, now),
      firstRespondedAt: offsetDate(-12 * DAY_MS + 20 * 60000, now),
      lastContactedAt: offsetDate(-7 * DAY_MS, now),
      nextFollowUpAt: null,
      convertedPatientId: omar.patient.id,
      convertedCaseId: 'seed-case-002',
      convertedAt: offsetDate(-7 * DAY_MS, now),
      activities: [
        {
          activityType: 'WHATSAPP',
          summary: 'Received Oman stress echo & referral packet from Gulf MedConnect Muscat',
          actorId: manager.id,
          completedAt: offsetDate(-12 * DAY_MS + 20 * 60000, now),
          createdAt: offsetDate(-12 * DAY_MS + 20 * 60000, now),
        },
        {
          activityType: 'CONVERSION',
          summary: 'Converted to Patient & Case seed-case-002 (UNDER_REVIEW)',
          actorId: manager.id,
          completedAt: offsetDate(-7 * DAY_MS, now),
          createdAt: offsetDate(-7 * DAY_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-006',
      referenceNo: 'LD-2026-SEED06',
      fullName: 'Farhana Rahman',
      email: 'farhana.rahman@example.bd',
      phone: '+8801711550234',
      whatsappNumber: '+8801711550234',
      nationality: 'Bangladesh',
      countryOfResidence: 'Bangladesh',
      preferredLanguage: 'Bengali',
      medicalCondition: 'Symptomatic gallstones requesting elective laparoscopic cholecystectomy.',
      specialtyInterest: 'GENERAL',
      urgencyLevel: 'ROUTINE',
      hasDiagnosticReports: false,
      passportReady: false,
      preferredTravelWindow: 'EXPLORING',
      estimatedBudgetUsd: 2500,
      preliminaryQuoteUsd: 2200,
      preliminaryQuoteNotes: 'Elective laparoscopic cholecystectomy package estimate',
      targetHospitalId: 'seed-hospital-002',
      targetDoctorId: null,
      status: 'LOST',
      source: 'META_GOOGLE_ADS',
      assignedManagerId: manager.id,
      referralPartnerId: null,
      utmSource: 'facebook',
      utmCampaign: 'bd-gi-surgery-q4',
      createdAt: offsetDate(-15 * DAY_MS, now),
      firstRespondedAt: offsetDate(-15 * DAY_MS + 90 * 60000, now),
      lastContactedAt: offsetDate(-9 * DAY_MS, now),
      nextFollowUpAt: null,
      lostReason: 'TIMELINE_POSTPONED',
      lostNotes: 'Family postponed international travel by 6 months due to passport renewal.',
      activities: [
        {
          activityType: 'PHONE_CALL',
          summary: 'Spoke with patient spouse regarding passport validity and travel window',
          actorId: manager.id,
          completedAt: offsetDate(-15 * DAY_MS + 90 * 60000, now),
          createdAt: offsetDate(-15 * DAY_MS + 90 * 60000, now),
        },
        {
          activityType: 'STATUS_CHANGE',
          summary: 'Marked LOST (TIMELINE_POSTPONED) — passport renewal pending',
          actorId: manager.id,
          completedAt: offsetDate(-9 * DAY_MS, now),
          createdAt: offsetDate(-9 * DAY_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-007',
      referenceNo: 'LD-2026-SEED07',
      fullName: 'Meherunnisa Begum',
      email: 'meherunnisa@example.bd',
      phone: '+8801719988412',
      whatsappNumber: '+8801719988412',
      nationality: 'Bangladesh',
      countryOfResidence: 'Bangladesh',
      preferredLanguage: 'Bengali',
      medicalCondition: 'Primary infertility (4 years) — requesting IVF / ICSI hormonal protocol review.',
      specialtyInterest: 'IVF',
      urgencyLevel: 'ROUTINE',
      hasDiagnosticReports: false,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_90D',
      estimatedBudgetUsd: 4000,
      preliminaryQuoteUsd: 3600,
      preliminaryQuoteNotes: 'International IVF & ICSI package at Max Saket',
      targetHospitalId: 'seed-hospital-004',
      targetDoctorId: 'seed-doctor-007',
      status: 'MEDICAL_RECORDS_REQUESTED',
      source: 'DOCTOR_REFERRAL',
      assignedManagerId: manager2.id,
      referralPartnerId: null,
      createdAt: offsetDate(-3 * DAY_MS, now),
      firstRespondedAt: offsetDate(-3 * DAY_MS + 40 * 60000, now),
      lastContactedAt: offsetDate(-2 * DAY_MS, now),
      nextFollowUpAt: offsetDate(1 * DAY_MS, now),
      activities: [
        {
          activityType: 'EMAIL',
          summary: 'Sent AMH, HSG & semen analysis checklist in Bengali/English to patient',
          actorId: manager2.id,
          completedAt: offsetDate(-2 * DAY_MS, now),
          createdAt: offsetDate(-2 * DAY_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-008',
      referenceNo: 'LD-2026-SEED08',
      fullName: 'Mansoor Al-Nuaimi',
      email: 'mansoor.nuaimi@example.ae',
      phone: '+971557712233',
      whatsappNumber: '+971557712233',
      nationality: 'UAE',
      countryOfResidence: 'UAE',
      preferredLanguage: 'Arabic',
      medicalCondition: 'Bicuspid aortic valve surveillance & preventive coronary CT review.',
      specialtyInterest: 'CARDIOLOGY',
      urgencyLevel: 'ROUTINE',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_90D',
      estimatedBudgetUsd: 5500,
      preliminaryQuoteUsd: 4200,
      preliminaryQuoteNotes: 'Comprehensive Cardiac CT & Valve Board consult at Fortis',
      targetHospitalId: 'seed-hospital-001',
      targetDoctorId: 'seed-doctor-001',
      status: 'NURTURING',
      source: 'EMAIL_CAMPAIGN',
      assignedManagerId: manager.id,
      referralPartnerId: partnerByCode.get('GULF-MUSCAT') ?? null,
      createdAt: offsetDate(-6 * DAY_MS, now),
      firstRespondedAt: offsetDate(-6 * DAY_MS + 35 * 60000, now),
      lastContactedAt: offsetDate(-2 * DAY_MS, now),
      nextFollowUpAt: offsetDate(2 * DAY_MS, now),
      activities: [
        {
          activityType: 'NOTE',
          summary: 'Waiting for winter leave approval from Abu Dhabi employer before confirming travel dates',
          actorId: manager.id,
          createdAt: offsetDate(-2 * DAY_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-009',
      referenceNo: 'LD-2026-SEED09',
      fullName: 'Selam Hailemariam',
      email: 'selam.haile@example.et',
      phone: '+251911776655',
      whatsappNumber: '+251911776655',
      nationality: 'Ethiopia',
      countryOfResidence: 'Ethiopia',
      preferredLanguage: 'English',
      medicalCondition: 'Living donor kidney evaluation with matching sibling; ready to travel this month.',
      specialtyInterest: 'TRANSPLANT',
      urgencyLevel: 'SEMI_URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'IMMEDIATE_7D',
      estimatedBudgetUsd: 12000,
      preliminaryQuoteUsd: 11200,
      preliminaryQuoteNotes: 'Apollo Greams Road Renal Transplant package approved by corporate insurer',
      targetHospitalId: 'seed-hospital-003',
      targetDoctorId: 'seed-doctor-004',
      status: 'QUALIFIED',
      source: 'B2B_PARTNER',
      assignedManagerId: manager2.id,
      referralPartnerId: partnerByCode.get('ADDIS-CARE') ?? null,
      createdAt: offsetDate(-5 * DAY_MS, now),
      firstRespondedAt: offsetDate(-5 * DAY_MS + 18 * 60000, now),
      lastContactedAt: offsetDate(-12 * HOUR_MS, now),
      nextFollowUpAt: offsetDate(6 * HOUR_MS, now),
      activities: [
        {
          activityType: 'QUOTE_ESTIMATE',
          summary: 'Corporate insurer ADDIS-CARE issued Guarantee of Payment letter; ready for conversion',
          actorId: manager2.id,
          completedAt: offsetDate(-12 * HOUR_MS, now),
          createdAt: offsetDate(-12 * HOUR_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-010',
      referenceNo: 'LD-2026-SEED10',
      fullName: 'Otabek Rakhimov',
      email: 'otabek.rakhimov@example.uz',
      phone: '+998935554433',
      whatsappNumber: '+998935554433',
      nationality: 'Uzbekistan',
      countryOfResidence: 'Uzbekistan',
      preferredLanguage: 'Uzbek',
      medicalCondition: 'Mitral qopqoq yetishmovchiligi — kardiologiya boʻyicha ikkinchi fikr soʻralmoqda.',
      specialtyInterest: 'CARDIOLOGY',
      urgencyLevel: 'SEMI_URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'WITHIN_30D',
      estimatedBudgetUsd: 7800,
      preliminaryQuoteUsd: 7400,
      preliminaryQuoteNotes: 'Fortis Escorts Valve Evaluation Package',
      targetHospitalId: 'seed-hospital-001',
      targetDoctorId: 'seed-doctor-001',
      status: 'CONTACTED',
      source: 'WEBSITE_INQUIRY',
      assignedManagerId: manager.id,
      referralPartnerId: null,
      utmSource: 'google',
      utmCampaign: 'uz-cardiac-care-2026',
      createdAt: offsetDate(-2 * DAY_MS, now),
      firstRespondedAt: offsetDate(-2 * DAY_MS + 25 * 60000, now),
      lastContactedAt: offsetDate(-8 * HOUR_MS, now),
      nextFollowUpAt: offsetDate(1 * DAY_MS, now),
      activities: [
        {
          activityType: 'WHATSAPP',
          summary: 'Sent Uzbek pre-eval checklist and E-Medical Visa guidance',
          actorId: manager.id,
          createdAt: offsetDate(-8 * HOUR_MS, now),
        },
      ],
    },
    {
      id: 'seed-lead-011',
      referenceNo: 'LD-2026-SEED11',
      fullName: 'Сергей Волков',
      email: 'sergey.volkov@example.ru',
      phone: '+79264443322',
      whatsappNumber: '+79264443322',
      nationality: 'Russia',
      countryOfResidence: 'Russia',
      preferredLanguage: 'Russian',
      medicalCondition: 'Заболевание печени и желчевыводящих путей — оценка трансплантации печени.',
      specialtyInterest: 'GASTROENTEROLOGY',
      urgencyLevel: 'URGENT',
      hasDiagnosticReports: true,
      passportReady: true,
      preferredTravelWindow: 'IMMEDIATE_7D',
      estimatedBudgetUsd: 26000,
      preliminaryQuoteUsd: null,
      preliminaryQuoteNotes: null,
      targetHospitalId: 'seed-hospital-002',
      targetDoctorId: 'seed-doctor-004',
      status: 'NEW',
      source: 'WEBSITE_INQUIRY',
      assignedManagerId: null,
      referralPartnerId: null,
      utmSource: 'yandex',
      utmCampaign: 'ru-hepatology-2026',
      createdAt: offsetDate(-5 * HOUR_MS, now),
      firstRespondedAt: null,
      lastContactedAt: null,
      nextFollowUpAt: offsetDate(2 * HOUR_MS, now),
      activities: [
        {
          activityType: 'NOTE',
          summary: 'Заявка из Москвы (Russian locale) — требуется консультация гепатолога',
          actorId: null,
          createdAt: offsetDate(-5 * HOUR_MS, now),
        },
      ],
    },
  ];

  for (const spec of crmLeadSpecs) {
    const scoreResult = computeLeadScoreAndTemperature({
      urgencyLevel: spec.urgencyLevel,
      hasDiagnosticReports: spec.hasDiagnosticReports,
      medicalCondition: spec.medicalCondition,
      specialtyInterest: spec.specialtyInterest,
      passportReady: spec.passportReady,
      preferredTravelWindow: spec.preferredTravelWindow,
      estimatedBudgetUsd: spec.estimatedBudgetUsd,
      source: spec.source,
      email: spec.email,
      phone: spec.phone,
      whatsappNumber: spec.whatsappNumber,
    });
    const firstResponseDueAt =
      spec.forceFirstResponseDueAt ??
      computeLeadFirstResponseDueAt(spec.urgencyLevel, scoreResult.temperature, spec.createdAt);

    const leadPayload = {
      fullName: spec.fullName,
      email: spec.email,
      phone: spec.phone,
      whatsappNumber: spec.whatsappNumber,
      nationality: spec.nationality,
      countryOfResidence: spec.countryOfResidence,
      preferredLanguage: spec.preferredLanguage,
      medicalCondition: spec.medicalCondition,
      specialtyInterest: spec.specialtyInterest,
      urgencyLevel: spec.urgencyLevel,
      hasDiagnosticReports: spec.hasDiagnosticReports,
      passportReady: spec.passportReady,
      preferredTravelWindow: spec.preferredTravelWindow,
      estimatedBudgetUsd: spec.estimatedBudgetUsd,
      preliminaryQuoteUsd: spec.preliminaryQuoteUsd,
      preliminaryQuoteNotes: spec.preliminaryQuoteNotes,
      targetHospitalId: spec.targetHospitalId,
      targetDoctorId: spec.targetDoctorId,
      status: spec.status,
      source: spec.source,
      leadScore: scoreResult.score,
      temperature: scoreResult.temperature,
      assignedManagerId: spec.assignedManagerId,
      referralPartnerId: spec.referralPartnerId,
      utmSource: spec.utmSource ?? null,
      utmCampaign: spec.utmCampaign ?? null,
      firstResponseDueAt,
      firstRespondedAt: spec.firstRespondedAt,
      lastContactedAt: spec.lastContactedAt,
      nextFollowUpAt: spec.nextFollowUpAt,
      lostReason: spec.lostReason ?? null,
      lostNotes: spec.lostNotes ?? null,
      convertedPatientId: spec.convertedPatientId ?? null,
      convertedCaseId: spec.convertedCaseId ?? null,
      convertedAt: spec.convertedAt ?? null,
      createdAt: spec.createdAt,
    };

    const upsertedLead = await prisma.lead.upsert({
      where: { referenceNo: spec.referenceNo },
      update: leadPayload,
      create: { id: spec.id, referenceNo: spec.referenceNo, ...leadPayload },
    });

    await prisma.leadActivity.deleteMany({ where: { leadId: upsertedLead.id } });
    for (const act of spec.activities) {
      await prisma.leadActivity.create({
        data: {
          leadId: upsertedLead.id,
          actorId: act.actorId,
          activityType: act.activityType,
          summary: act.summary,
          dueAt: act.dueAt ?? null,
          completedAt: act.completedAt ?? null,
          createdAt: act.createdAt,
        },
      });
    }
  }

  // Legacy Marketing LeadQuery Records (for /api/v1/admin/leads)
  const leadQuerySpecs: Array<{
    id: string;
    fullName: string;
    email: string;
    phone: string;
    nationality: string;
    city: string;
    medicalCondition: string;
    preferredHospitalCity: string;
    estimatedBudget: string;
    source: string;
    message: string;
    status: LeadStatus;
    adminNotes?: string | null;
    convertedUserId?: string | null;
  }> = [
    {
      id: 'seed-leadq-001',
      fullName: 'Ibrahim Al-Mazrouei',
      email: 'ibrahim.maz@example.ae',
      phone: '+971504491122',
      nationality: 'UAE',
      city: 'Abu Dhabi',
      medicalCondition: 'Robotic radical prostatectomy consultation',
      preferredHospitalCity: 'New Delhi',
      estimatedBudget: '$6,000 - $9,000',
      source: 'google_ads',
      message: 'Seeking JCI center quote and medical visa timelines for next month.',
      status: 'NEW',
      adminNotes: 'Assign to UAE Arabic desk coordinator.',
    },
    {
      id: 'seed-leadq-002',
      fullName: 'Chinedu Eze',
      email: 'chinedu.eze@example.ng',
      phone: '+2348091122334',
      nationality: 'Nigeria',
      city: 'Lagos',
      medicalCondition: 'Pediatric ASD closure evaluation',
      preferredHospitalCity: 'Chennai',
      estimatedBudget: '$5,000 - $7,500',
      source: 'website',
      message: 'Echo report attached in follow-up email.',
      status: 'CONTACTED',
      adminNotes: 'Paediatric cardiologist opinion requested.',
    },
    {
      id: 'seed-leadq-003',
      fullName: 'Omar Al-Harthy',
      email: 'omar@afzalhealthcare.in',
      phone: '+96891234567',
      nationality: 'Oman',
      city: 'Muscat',
      medicalCondition: 'Coronary angiography & FFR workup',
      preferredHospitalCity: 'New Delhi',
      estimatedBudget: '$2,500 - $3,500',
      source: 'referral',
      message: 'Referred by Gulf MedConnect Muscat.',
      status: 'CONVERTED',
      adminNotes: 'Onboarded into seed-case-002.',
      convertedUserId: omar.user.id,
    },
    {
      id: 'seed-leadq-004',
      fullName: 'Samira Hassan',
      email: 'samira.hassan@example.sd',
      phone: '+249912334455',
      nationality: 'Sudan',
      city: 'Port Sudan',
      medicalCondition: 'Retinal detachment vitrectomy inquiry',
      preferredHospitalCity: 'Gurugram',
      estimatedBudget: '$2,000',
      source: 'facebook',
      message: 'Seeking eye hospital comparison.',
      status: 'LOST',
      adminNotes: 'Flight suspension delayed travel plans.',
    },
  ];
  for (const lq of leadQuerySpecs) {
    await prisma.leadQuery.upsert({
      where: { id: lq.id },
      update: lq,
      create: lq,
    });
  }
  console.log(`   -> ${crmLeadSpecs.length} CRM leads & ${leadQuerySpecs.length} marketing LeadQueries ready`);

  // ─── 18. Email Templates, Campaigns, Messages & Notifications ────
  console.log('18. Seeding email templates, campaigns, messages & multi-role notifications...');
  const emailTemplateSpecs = [
    {
      id: 'seed-tpl-001',
      name: 'International Patient Welcome & Portal Onboarding',
      locale: 'en',
      subject: 'Welcome to Afzal Healthcare Care Portal, {{fullName}}',
      category: 'onboarding',
      placeholders: ['fullName', 'email', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Welcome to Afzal Healthcare, {{fullName}}</h2><p>Your dedicated international patient portal is now active for travel and clinical coordination from <strong>{{nationality}}</strong>.</p><p>You can securely upload your passport, view hospital estimates, and message your care coordinator directly at <a href="{{portalUrl}}">{{portalUrl}}</a>.</p><p>Need assistance? Write to {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-001-uz',
      name: 'International Patient Welcome & Portal Onboarding (UZ)',
      locale: 'uz',
      subject: 'Afzal Healthcare bemorlar portaliga xush kelibsiz, {{fullName}}',
      category: 'onboarding',
      placeholders: ['fullName', 'email', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Afzal Healthcare portaliga xush kelibsiz, {{fullName}}</h2><p>Sizning xalqaro bemorlar kabinetingiz <strong>{{nationality}}</strong> dan tibbiy safar va davolanishni muvofiqlashtirish uchun faollashtirildi.</p><p>Pasportingizni xavfsiz yuklashingiz, klinika smetalarini koʻrishingiz va koordinator bilan bogʻlanishingiz mumkin: <a href="{{portalUrl}}">{{portalUrl}}</a>.</p><p>Yordam uchun: {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-001-ru',
      name: 'International Patient Welcome & Portal Onboarding (RU)',
      locale: 'ru',
      subject: 'Добро пожаловать на портал Afzal Healthcare, {{fullName}}',
      category: 'onboarding',
      placeholders: ['fullName', 'email', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Добро пожаловать в Afzal Healthcare, {{fullName}}</h2><p>Ваш личный кабинет международного пациента активен для организации поездки и лечения из страны <strong>{{nationality}}</strong>.</p><p>Загружайте документы, просматривайте сметы клиник и общайтесь с координатором на <a href="{{portalUrl}}">{{portalUrl}}</a>.</p><p>Служба поддержки: {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-002',
      name: 'Medical Visa Invitation Letter (VIL) Dispatch',
      locale: 'en',
      subject: 'Your Indian Medical Visa Invitation Letter is Ready — {{fullName}}',
      category: 'operational',
      placeholders: ['fullName', 'caseStatus', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Hospital Visa Invitation Letter Issued</h2><p>Dear {{fullName}},</p><p>Your NABH/JCI accredited partner hospital has issued your official Visa Invitation Letter for Indian Embassy submission. Current case status: <strong>{{caseStatus}}</strong>.</p><p>Download your verified PDF certificate inside your Document Vault: <a href="{{portalUrl}}/patient/documents">Open Document Vault</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-002-uz',
      name: 'Medical Visa Invitation Letter (VIL) Dispatch (UZ)',
      locale: 'uz',
      subject: 'Hindiston tibbiy vizasi taklif xatingiz tayyor — {{fullName}}',
      category: 'operational',
      placeholders: ['fullName', 'caseStatus', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Rasmiy Viza Taklif Xati (VIL) berildi</h2><p>Hurmatli {{fullName}},</p><p>NABH/JCI akkreditatsiyali hamkor klinikamiz Hindiston elchixonasi uchun rasmiy Viza Taklif Xatingizni rasmiylashtirdi. Joriy holat: <strong>{{caseStatus}}</strong>.</p><p>Tasdiqlangan PDF hujjatni yuklab oling: <a href="{{portalUrl}}/patient/documents">Hujjatlar ombori</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-002-ru',
      name: 'Medical Visa Invitation Letter (VIL) Dispatch (RU)',
      locale: 'ru',
      subject: 'Ваше приглашение на медицинскую визу в Индию готово — {{fullName}}',
      category: 'operational',
      placeholders: ['fullName', 'caseStatus', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Выдано официальное приглашение на визу (VIL)</h2><p>Уважаемый(ая) {{fullName}},</p><p>Аккредитованная клиника NABH/JCI оформила официальное приглашение для подачи в Посольство Индии. Текущий статус: <strong>{{caseStatus}}</strong>.</p><p>Скачайте PDF-сертификат в разделе документов: <a href="{{portalUrl}}/patient/documents">Открыть документы</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-003',
      name: 'Pro-Forma Cost Estimate & Remittance Receipt',
      locale: 'en',
      subject: 'Payment & Pro-Forma Ledger Update — Afzal Healthcare',
      category: 'transactional',
      placeholders: ['fullName', 'email', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Billing & Wire Verification Receipt</h2><p>Dear {{fullName}},</p><p>Our finance desk has updated your treatment invoice ledger and FEMA FIRC documentation.</p><p>Review your itemized hospital bills anytime at <a href="{{portalUrl}}/patient/billing">Patient Billing & Invoices</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-003-uz',
      name: 'Pro-Forma Cost Estimate & Remittance Receipt (UZ)',
      locale: 'uz',
      subject: 'Toʻlov va Pro-Forma hisob-faktura yangilanishi — Afzal Healthcare',
      category: 'transactional',
      placeholders: ['fullName', 'email', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Toʻlov va smeta tasdigʻi</h2><p>Hurmatli {{fullName}},</p><p>Moliya boʻlimimiz davolash smetangiz va bank oʻtkazmasi hujjatlarini yangiladi.</p><p>Batafsil hisob-fakturalarni koʻring: <a href="{{portalUrl}}/patient/billing">Toʻlovlar va hisoblar</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-003-ru',
      name: 'Pro-Forma Cost Estimate & Remittance Receipt (RU)',
      locale: 'ru',
      subject: 'Обновление счёта и квитанции об оплате — Afzal Healthcare',
      category: 'transactional',
      placeholders: ['fullName', 'email', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Квитанция об оплате и обновлении сметы</h2><p>Уважаемый(ая) {{fullName}},</p><p>Финансовый отдел обновил детализацию ваших счетов на лечение и платёжных документов.</p><p>Просмотреть счета можно в разделе: <a href="{{portalUrl}}/patient/billing">Счета и оплаты</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-004',
      name: 'Post-Discharge Tele-Rehab Follow-Up Reminder',
      locale: 'en',
      subject: 'Tele-Rehabilitation Check-In Reminder for {{fullName}}',
      category: 'reminder',
      placeholders: ['fullName', 'caseStatus', 'portalUrl'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Upcoming Recovery Tele-Consultation</h2><p>Hello {{fullName}},</p><p>Your post-return recovery milestone check-in is approaching. Please upload recent vitals or pain score notes in <a href="{{portalUrl}}/patient/appointments">Appointments</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-004-uz',
      name: 'Post-Discharge Tele-Rehab Follow-Up Reminder (UZ)',
      locale: 'uz',
      subject: 'Tiklanish boʻyicha tele-maslahat eslatmasi — {{fullName}}',
      category: 'reminder',
      placeholders: ['fullName', 'caseStatus', 'portalUrl'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Rejalashtirilgan tiklanish tele-koʻrigi</h2><p>Salom {{fullName}},</p><p>Uyga qaytgandan keyingi tibbiy nazorat muddati yaqinlashmoqda. Soʻnggi tahlillarni yuklang: <a href="{{portalUrl}}/patient/appointments">Qabullar</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-004-ru',
      name: 'Post-Discharge Tele-Rehab Follow-Up Reminder (RU)',
      locale: 'ru',
      subject: 'Напоминание о телемедицинском осмотре — {{fullName}}',
      category: 'reminder',
      placeholders: ['fullName', 'caseStatus', 'portalUrl'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Предстоящая телеконсультация после выписки</h2><p>Здравствуйте, {{fullName}},</p><p>Приближается плановая проверка восстановления. Загрузите свежие показатели в разделе <a href="{{portalUrl}}/patient/appointments">Приёмы</a>.</p></div>`,
    },
    {
      id: 'seed-tpl-005',
      name: 'Q4 International Cardiac & Transplant Outreach',
      locale: 'en',
      subject: 'Accredited Indian Cardiac & Transplant Second Opinions — {{fullName}}',
      category: 'marketing',
      placeholders: ['fullName', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Complimentary Specialist Video Second Opinion</h2><p>Dear {{fullName}},</p><p>Our partner senior specialists at Fortis Escorts, Medanta, and Apollo Chennai provide 48-hour MDT reviews for patients traveling from <strong>{{nationality}}</strong>.</p><p>Submit updated scans via <a href="{{portalUrl}}">{{portalUrl}}</a> or reply to {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-005-uz',
      name: 'Q4 International Cardiac & Transplant Outreach (UZ)',
      locale: 'uz',
      subject: 'Hindiston yetakchi kardiolog va transplantologlaridan ikkinchi fikr — {{fullName}}',
      category: 'marketing',
      placeholders: ['fullName', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Mutaxassis bilan bepul video-maslahat</h2><p>Hurmatli {{fullName}},</p><p>Fortis Escorts, Medanta va Apollo Chennai shifokorlari <strong>{{nationality}}</strong> dan keluvchi bemorlar uchun 48 soat ichida MDT xulosasini tayyorlaydi.</p><p>Tekshiruvlarni yuboring: <a href="{{portalUrl}}">{{portalUrl}}</a> yoki {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-005-ru',
      name: 'Q4 International Cardiac & Transplant Outreach (RU)',
      locale: 'ru',
      subject: 'Второе мнение ведущих кардиологов и трансплантологов Индии — {{fullName}}',
      category: 'marketing',
      placeholders: ['fullName', 'nationality', 'portalUrl', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Видеоконсультация профильного консилиума за 48 часов</h2><p>Уважаемый(ая) {{fullName}},</p><p>Ведущие специалисты Fortis Escorts, Medanta и Apollo Chennai проводят разбор случаев для пациентов из страны <strong>{{nationality}}</strong>.</p><p>Отправьте обследования через <a href="{{portalUrl}}">{{portalUrl}}</a> или на {{supportEmail}}.</p></div>`,
    },
    {
      id: 'seed-tpl-006',
      name: 'General Compliance & FRRO Arrival Advisory',
      locale: 'en',
      subject: 'Important FRRO 24-Hour Form C Notice — {{fullName}}',
      category: 'general',
      placeholders: ['fullName', 'caseStatus', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Arrival & Statutory Form C Check-In</h2><p>Dear {{fullName}},</p><p>Per Government of India immigration guidelines, please confirm hotel check-in details with your coordinator immediately upon landing so Form C can be submitted within 24 hours.</p><p>Support desk: {{supportEmail}}</p></div>`,
    },
    {
      id: 'seed-tpl-006-uz',
      name: 'General Compliance & FRRO Arrival Advisory (UZ)',
      locale: 'uz',
      subject: 'Muhim FRRO 24 soatlik Form C eslatmasi — {{fullName}}',
      category: 'general',
      placeholders: ['fullName', 'caseStatus', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Yetib kelish va majburiy Form C roʻyxati</h2><p>Hurmatli {{fullName}},</p><p>Hindiston immigratsiya qoidalariga muvofiq, Form C 24 soat ichida topshirilishi uchun mehmonxonaga joylashganingiz haqida darhol koordinatorga xabar bering.</p><p>Aloqa markazi: {{supportEmail}}</p></div>`,
    },
    {
      id: 'seed-tpl-006-ru',
      name: 'General Compliance & FRRO Arrival Advisory (RU)',
      locale: 'ru',
      subject: 'Важное уведомление FRRO Form C (24 часа) — {{fullName}}',
      category: 'general',
      placeholders: ['fullName', 'caseStatus', 'supportEmail'],
      body: `<div style="font-family:Inter,sans-serif;max-width:600px;color:#0f172a"><h2>Регистрация по прилёту и форма FRRO Form C</h2><p>Уважаемый(ая) {{fullName}},</p><p>Согласно миграционным правилам Индии, сообщите координатору о заселении в отель сразу после прибытия для оформления Form C в течение 24 часов.</p><p>Служба поддержки: {{supportEmail}}</p></div>`,
    },
  ];

  for (const tpl of emailTemplateSpecs) {
    await prisma.emailTemplate.upsert({
      where: { name: tpl.name },
      update: {
        locale: tpl.locale,
        subject: tpl.subject,
        body: tpl.body,
        category: tpl.category,
        placeholders: tpl.placeholders as Prisma.InputJsonValue,
        isActive: true,
        createdBy: admin.id,
      },
      create: {
        id: tpl.id,
        name: tpl.name,
        locale: tpl.locale,
        subject: tpl.subject,
        body: tpl.body,
        category: tpl.category,
        placeholders: tpl.placeholders as Prisma.InputJsonValue,
        isActive: true,
        createdBy: admin.id,
      },
    });
  }

  const campaignSpecs: Array<{
    id: string;
    name: string;
    templateId: string;
    targetRole: string;
    status: CampaignStatus;
    sentCount: number;
    failedCount: number;
    scheduledAt: Date | null;
    sentAt: Date | null;
  }> = [
    {
      id: 'seed-camp-001',
      name: 'Q4 International Patient Portal Onboarding Digest',
      templateId: 'seed-tpl-001',
      targetRole: 'PATIENT',
      status: 'SENT',
      sentCount: 8,
      failedCount: 0,
      scheduledAt: null,
      sentAt: offsetDate(-10 * DAY_MS, now),
    },
    {
      id: 'seed-camp-002',
      name: 'Active Leads MDT Second Opinion Nurture',
      templateId: 'seed-tpl-005',
      targetRole: 'LEADS_ACTIVE',
      status: 'SENT',
      sentCount: 7,
      failedCount: 0,
      scheduledAt: null,
      sentAt: offsetDate(-4 * DAY_MS, now),
    },
    {
      id: 'seed-camp-003',
      name: 'Monthly FRRO & Statutory Compliance Refresher',
      templateId: 'seed-tpl-006',
      targetRole: 'MANAGER',
      status: 'QUEUED',
      sentCount: 0,
      failedCount: 0,
      scheduledAt: offsetDate(5 * DAY_MS, now),
      sentAt: null,
    },
    {
      id: 'seed-camp-004',
      name: 'Year-End Post-Op Tele-Rehab Checkup Campaign',
      templateId: 'seed-tpl-004',
      targetRole: 'PATIENT',
      status: 'DRAFT',
      sentCount: 0,
      failedCount: 0,
      scheduledAt: null,
      sentAt: null,
    },
  ];
  for (const camp of campaignSpecs) {
    // Resolve templateId by name just in case name already existed with another id
    const tplMatch = emailTemplateSpecs.find((t) => t.id === camp.templateId);
    const actualTpl = tplMatch
      ? await prisma.emailTemplate.findUnique({ where: { name: tplMatch.name }, select: { id: true } })
      : null;
    const resolvedTemplateId = actualTpl?.id ?? camp.templateId;

    await prisma.emailCampaign.upsert({
      where: { id: camp.id },
      update: {
        name: camp.name,
        templateId: resolvedTemplateId,
        targetRole: camp.targetRole,
        status: camp.status,
        sentCount: camp.sentCount,
        failedCount: camp.failedCount,
        scheduledAt: camp.scheduledAt,
        sentAt: camp.sentAt,
        createdBy: admin.id,
      },
      create: {
        id: camp.id,
        name: camp.name,
        templateId: resolvedTemplateId,
        targetRole: camp.targetRole,
        status: camp.status,
        sentCount: camp.sentCount,
        failedCount: camp.failedCount,
        scheduledAt: camp.scheduledAt,
        sentAt: camp.sentAt,
        createdBy: admin.id,
      },
    });
  }

  // Patient <-> Coordinator Messages (refresh only for our seeded threads safely)
  const chatUserIds = [ranya.user.id, omar.user.id, amara.user.id, tariq.user.id];
  await prisma.message.deleteMany({
    where: {
      OR: [{ senderId: { in: chatUserIds } }, { receiverId: { in: chatUserIds } }],
    },
  });

  const chatMessages: Array<{
    senderId: string;
    receiverId: string;
    subject: string;
    body: string;
    isRead: boolean;
    createdAt: Date;
  }> = [
    {
      senderId: manager.id,
      receiverId: ranya.user.id,
      subject: 'Welcome to Delhi & Emirates EK512 Concierge',
      body: 'Marhaba Ranya! Our Arabic interpreter & cardiac SUV chauffeur are confirmed at Terminal 3 Gate 4 for your arrival.',
      isRead: true,
      createdAt: offsetDate(-6 * DAY_MS, now),
    },
    {
      senderId: ranya.user.id,
      receiverId: manager.id,
      subject: 'Diet preference at Taj Palace',
      body: 'Thank you Priya. Could we also ensure strictly low-sodium Halal meals during recovery stay after discharge?',
      isRead: true,
      createdAt: offsetDate(-5 * DAY_MS, now),
    },
    {
      senderId: manager.id,
      receiverId: ranya.user.id,
      subject: 'Diet Confirmed + Discharge Summary Uploaded',
      body: 'Confirmed directly with Taj Palace Executive Chef! Also Dr. Ashok Seth has uploaded your signed Discharge Summary and Fit-to-Fly clearance in your Document Vault.',
      isRead: true,
      createdAt: offsetDate(-12 * HOUR_MS, now),
    },
    {
      senderId: manager.id,
      receiverId: ranya.user.id,
      subject: 'Post-Op Video Review Reminder',
      body: 'Your pre-departure tele-rehab review with Dr. Ashok Seth is confirmed in 2 days. Please keep your blood pressure readings handy.',
      isRead: false,
      createdAt: offsetDate(-1 * HOUR_MS, now),
    },
    {
      senderId: omar.user.id,
      receiverId: manager.id,
      subject: 'Muscat Stress Echo & Video Consult',
      body: 'Hello Priya, I uploaded my Muscat passport and stress echocardiogram PDF. Looking forward to speaking with Dr. Ashok Seth today.',
      isRead: false,
      createdAt: offsetDate(-3 * HOUR_MS, now),
    },
    {
      senderId: manager.id,
      receiverId: amara.user.id,
      subject: 'Transplant ICU Update — Creatinine Improving',
      body: 'Dr. Kulkarni confirmed Day +3 creatinine dropped to 1.1 mg/dL. Remember Emeka Form C hotel registration needs final sign-off within 4 hours.',
      isRead: false,
      createdAt: offsetDate(-2 * HOUR_MS, now),
    },
    {
      senderId: tariq.user.id,
      receiverId: manager.id,
      subject: 'Embassy Baghdad Billing Clarification',
      body: 'Baghdad Embassy attaché asked for implant lot SKU details on the spine bill before wiring the remaining $4,600.',
      isRead: false,
      createdAt: offsetDate(-4 * HOUR_MS, now),
    },
  ];
  await prisma.message.createMany({ data: chatMessages });

  // Multi-role Notifications (Inbox & Admin Broadcast History)
  await prisma.notification.deleteMany({
    where: {
      triggerEvent: {
        in: [
          'CASE_STATUS_CHANGE',
          'APPOINTMENT_REMINDER_2H',
          'DOCUMENT_REQUIRED',
          'ESCALATION_RAISED',
          'APPOINTMENT_BOOKED',
          'BROADCAST',
        ],
      },
    },
  });

  const notificationSpecs: Array<{
    userId: string;
    channel: NotificationChannel;
    title: string;
    body: string;
    isRead: boolean;
    sentAt: Date;
    triggerEvent: string;
  }> = [
    {
      userId: ranya.user.id,
      channel: 'IN_APP',
      title: 'Fit-to-Fly Certificate Signed',
      body: 'Dr. Ashok Seth signed your IATA Fit-to-Fly Clearance (WCHR) for Emirates flight EK511.',
      isRead: false,
      sentAt: offsetDate(-3 * HOUR_MS, now),
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
    {
      userId: ranya.user.id,
      channel: 'IN_APP',
      title: 'Upcoming Tele-Rehab Consultation',
      body: 'Your Post-Op Cardiology Review with Dr. Ashok Seth is scheduled in 2 days.',
      isRead: false,
      sentAt: offsetDate(-2 * HOUR_MS, now),
      triggerEvent: 'APPOINTMENT_REMINDER_2H',
    },
    {
      userId: ranya.user.id,
      channel: 'EMAIL',
      title: 'Discharge Summary Available in Vault',
      body: 'Official hospital discharge summary & DAPT medication plan uploaded and SHA-256 verified.',
      isRead: true,
      sentAt: offsetDate(-12 * HOUR_MS, now),
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
    {
      userId: manager.id,
      channel: 'IN_APP',
      title: 'Urgent Form C SLA Alert (4h Remaining)',
      body: 'Donor Emeka Okafor (Case seed-case-003) Form C BoI deadline expires in 4 hours.',
      isRead: false,
      sentAt: offsetDate(-30 * 60000, now),
      triggerEvent: 'DOCUMENT_REQUIRED',
    },
    {
      userId: manager.id,
      channel: 'IN_APP',
      title: 'SLA Breach: New Urgent Oncology Lead',
      body: 'Lead LD-2026-SEED01 (Amina Abubakar, Nigeria) is unclaimed past initial response SLA.',
      isRead: false,
      sentAt: offsetDate(-45 * 60000, now),
      triggerEvent: 'ESCALATION_RAISED',
    },
    {
      userId: doctorUser.id,
      channel: 'IN_APP',
      title: '2 Clinical Visits Scheduled Today',
      body: 'Omar Al-Harthy (Teleconsultation) & Nusrat Jahan (TAVR Pre-Op PAC) are on your schedule today.',
      isRead: false,
      sentAt: offsetDate(-2 * HOUR_MS, now),
      triggerEvent: 'APPOINTMENT_BOOKED',
    },
    {
      userId: doctorUser.id,
      channel: 'IN_APP',
      title: 'Patient Submitted Day-7 Recovery Notes',
      body: 'Ranya Al-Hassan submitted Day-7 cardiac access recovery notes (Pain score 2/10).',
      isRead: false,
      sentAt: offsetDate(-5 * HOUR_MS, now),
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
    {
      userId: fortisIpsUser.id,
      channel: 'IN_APP',
      title: 'Pending Visa Invitation Letter Request',
      body: 'Coordinator Priya Sharma requested an official VIL stamp for Omar Al-Harthy (Cardiology).',
      isRead: false,
      sentAt: offsetDate(-1 * HOUR_MS, now),
      triggerEvent: 'DOCUMENT_REQUIRED',
    },
    {
      userId: fortisIpsUser.id,
      channel: 'IN_APP',
      title: 'Hospital Quote Accepted ($7,600)',
      body: 'Baghdad Embassy case Tariq Al-Mansoor accepted spine package & is admitted in treatment.',
      isRead: true,
      sentAt: offsetDate(-2 * DAY_MS, now),
      triggerEvent: 'CASE_STATUS_CHANGE',
    },
    {
      userId: admin.id,
      channel: 'IN_APP',
      title: '2 High-Priority Case Escalations Require Oversight',
      body: 'Amara Okafor (Renal ICU) and Tariq Al-Mansoor (Embassy Billing Breakdown) flagged for review.',
      isRead: false,
      sentAt: offsetDate(-20 * 60000, now),
      triggerEvent: 'ESCALATION_RAISED',
    },
    {
      userId: admin.id,
      channel: 'IN_APP',
      title: 'Q4 Commission Override Active (Fortis 14%)',
      body: 'Seasonal tier commission override applied to new Fortis Escorts invoices.',
      isRead: true,
      sentAt: offsetDate(-4 * DAY_MS, now),
      triggerEvent: 'BROADCAST',
    },
  ];
  await prisma.notification.createMany({ data: notificationSpecs });
  console.log(`   -> ${emailTemplateSpecs.length} email templates, ${campaignSpecs.length} campaigns, ${chatMessages.length} messages & ${notificationSpecs.length} notifications ready`);

  // ─── 19. Cryptographically Chained Tamper-Evident Audit Trail ────
  console.log('19. Seeding tamper-evident chained audit logs...');
  const auditMarker = await prisma.auditLog.findFirst({
    where: { entityId: 'seed-case-001', action: 'SIGN_FIT_TO_FLY' },
  });

  if (!auditMarker) {
    const latestAudit = await prisma.auditLog.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { id: true, hash: true, createdAt: true },
    });

    let prevHash = latestAudit?.hash || GENESIS_HASH;
    let cursorMs = Math.max(Date.now() - 1000, (latestAudit?.createdAt.getTime() ?? 0) + 50);

    const curatedEvents = [
      { actorId: admin.id, action: 'SETTINGS_UPDATE', entityType: 'SystemConfig', entityId: 'defaultCommissionRate', newValue: { rate: '12.5%' }, route: '/api/v1/admin/settings' },
      { actorId: fortisIpsUser.id, action: 'ISSUE_DOCUMENT', entityType: 'VisaAssistance', entityId: 'seed-visa-001', newValue: { patient: 'Ranya Al-Hassan', status: 'SENT' }, route: '/api/v1/hospital/visa' },
      { actorId: doctorUser.id, action: 'CONFIGURE_PATHWAY', entityType: 'Case', entityId: 'seed-case-001', newValue: { preset: 'CARDIOLOGY', stepCount: 14 }, route: '/api/v1/cases/seed-case-001/pathway' },
      { actorId: manager.id, action: 'VERIFY_DOCUMENT', entityType: 'Document', entityId: 'seed-case-001', newValue: { category: 'PASSPORT', status: 'VERIFIED' }, route: '/api/v1/documents/verify' },
      { actorId: manager.id, action: 'UPDATE_BILL', entityType: 'MedicalBill', entityId: 'INV-2026-0042', newValue: { paidAmount: 2000, status: 'PARTIALLY_PAID' }, route: '/api/v1/manager/billing' },
      { actorId: admin.id, action: 'SETTLE_BILL', entityType: 'PartnerSettlement', entityId: 'MR-SET-2026-0001', newValue: { status: 'PROCESSED', netPayable: 482720 }, route: '/api/v1/finance/settlements' },
      { actorId: manager.id, action: 'UPDATE_BOOKING', entityType: 'HotelBooking', entityId: 'HTL-2026-8801', newValue: { status: 'CHECKED_IN', hotel: 'Taj Palace Luxury Recovery Suites' }, route: '/api/v1/accommodations/bookings' },
      { actorId: doctorUser.id, action: 'VIEW_CLINICAL_NOTES', entityType: 'Case', entityId: 'seed-case-003', newValue: { patient: 'Amara Okafor', organ: 'KIDNEY' }, route: '/api/v1/doctor/patients' },
      { actorId: doctorUser.id, action: 'SIGN_FIT_TO_FLY', entityType: 'FitToFlyClearance', entityId: 'seed-case-001', newValue: { ssrCode: 'WCHR', flightNumber: 'EK511', isCleared: true }, route: '/api/v1/cases/seed-case-001/fit-to-fly' },
      { actorId: manager.id, action: 'CONVERT_LEAD', entityType: 'Lead', entityId: 'LD-2026-SEED05', newValue: { convertedCaseId: 'seed-case-002', patient: 'Omar Al-Harthy' }, route: '/api/v1/leads/convert' },
      { actorId: admin.id, action: 'TEMPLATE_CREATE', entityType: 'EmailTemplate', entityId: 'seed-tpl-001', newValue: { category: 'onboarding' }, route: '/api/v1/admin/email-templates' },
      { actorId: admin.id, action: 'CAMPAIGN_SEND', entityType: 'EmailCampaign', entityId: 'seed-camp-001', newValue: { sentCount: 8, targetRole: 'PATIENT' }, route: '/api/v1/admin/email-campaigns' },
    ];

    for (const evt of curatedEvents) {
      cursorMs += 15;
      const timestamp = new Date(cursorMs);
      const entryId = crypto.randomUUID();
      const hash = computeAuditEntryHash({
        id: entryId,
        actorId: evt.actorId,
        action: evt.action,
        entityType: evt.entityType,
        entityId: evt.entityId,
        timestamp,
        newValue: evt.newValue,
        previousHash: prevHash,
      });

      await prisma.auditLog.create({
        data: {
          id: entryId,
          actorId: evt.actorId,
          action: evt.action,
          entityType: evt.entityType,
          entityId: evt.entityId,
          newValue: evt.newValue as Prisma.InputJsonValue,
          ipAddress: '127.0.0.1',
          requestMethod: 'POST',
          route: evt.route,
          status: 'SUCCESS',
          hash,
          previousHash: prevHash,
          createdAt: timestamp,
        },
      });
      prevHash = hash;
    }
    await prisma.auditChainHead.upsert({
      where: { id: 'MAIN' },
      update: {
        lastHash: prevHash,
        lastCreatedAt: new Date(cursorMs),
      },
      create: {
        id: 'MAIN',
        lastHash: prevHash,
        lastCreatedAt: new Date(cursorMs),
      },
    });
    console.log(`   -> ${curatedEvents.length} cryptographically chained audit entries appended`);
  } else {
    console.log('   -> Audit chain marker already present; skipping duplicate append');
  }

  console.log('\nDatabase seeded successfully!\n');
  if (isProduction) {
    console.log('Production seed completed (existing user passwords and active flags were preserved).');
  } else {
    console.log('Seeded portal accounts (existing user passwords and active flags were preserved):');
    console.log('  Patient (Ranya):       patient@afzalhealthcare.in');
    console.log('  Manager (Priya):       manager@afzalhealthcare.in');
    console.log('  Doctor (Dr. Seth):     doctor@afzalhealthcare.in');
    console.log('  Hospital (Fortis IPS): fortis.ips@mediroute.in');
    console.log('  Hotel (Taj Concierge): taj.concierge@afzalhealthcare.in');
    console.log('  Admin (Rahul):         admin@afzalhealthcare.in');
    console.log('\nAdditional seeded portal accounts:');
    console.log('  Manager 2 (Ananya):    ananya.coordinator@afzalhealthcare.in');
    console.log('  Doctor 2 (Dr. Rohit):  dr.rohit.nephro@afzalhealthcare.in');
    console.log('  Hospital 2 (Medanta):  medanta.ips@mediroute.in');
    console.log('  Hotel 2 (Radisson):    radisson.concierge@afzalhealthcare.in');
    console.log('  Patients 2..8:         omar / amara / tariq / grace / nusrat / youssef / dawit @afzalhealthcare.in');
  }
  console.log('\nPublic legal verification URL:');
  console.log('  http://localhost:3000/verify/MR-PROOF-2026-N8K3X');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error('Seed error:', e);
    await prisma.$disconnect();
    process.exit(1);
  });
