-- Migration: 20270102000000_crm_demo_production_ready
-- Additive MySQL 8.0 migration for:
-- 1. Discharge Testimonials (`testimonials` table + `TestimonialStatus` enum)
-- 2. Follow-Up Reminder tracking (`reminder_sent_at`, `reminder_count` + composite index)
-- 3. ClinicalStep daily plan fields (`scheduled_date`, `time_slot` + composite index)
-- 4. TransferBooking optional appointment link (`appointment_id` FK -> `appointments.id`)

ALTER TABLE `transfer_bookings`
  ADD COLUMN `appointment_id` VARCHAR(191) NULL;

ALTER TABLE `follow_ups`
  ADD COLUMN `reminder_sent_at` DATETIME(3) NULL,
  ADD COLUMN `reminder_count` INTEGER NOT NULL DEFAULT 0;

ALTER TABLE `clinical_steps`
  ADD COLUMN `scheduled_date` DATETIME(3) NULL,
  ADD COLUMN `time_slot` VARCHAR(60) NULL;

CREATE TABLE `testimonials` (
  `id` VARCHAR(191) NOT NULL,
  `case_id` VARCHAR(191) NOT NULL,
  `patient_id` VARCHAR(191) NOT NULL,
  `hospital_id` VARCHAR(191) NULL,
  `specialisation_name` VARCHAR(120) NULL,
  `rating` INTEGER NOT NULL,
  `headline` VARCHAR(160) NOT NULL,
  `story` TEXT NOT NULL,
  `display_name` VARCHAR(120) NOT NULL,
  `country` VARCHAR(80) NOT NULL,
  `locale` VARCHAR(10) NOT NULL DEFAULT 'en',
  `consent_to_publish` BOOLEAN NOT NULL DEFAULT false,
  `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  `reviewed_by` VARCHAR(191) NULL,
  `reviewed_at` DATETIME(3) NULL,
  `review_notes` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `testimonials_case_id_key`(`case_id`),
  INDEX `testimonials_status_consent_to_publish_idx`(`status`, `consent_to_publish`),
  INDEX `testimonials_patient_id_idx`(`patient_id`),
  INDEX `testimonials_hospital_id_idx`(`hospital_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `transfer_bookings_appointment_id_idx` ON `transfer_bookings`(`appointment_id`);
CREATE INDEX `follow_ups_status_scheduled_at_idx` ON `follow_ups`(`status`, `scheduled_at`);
CREATE INDEX `clinical_steps_case_id_scheduled_date_idx` ON `clinical_steps`(`case_id`, `scheduled_date`);

ALTER TABLE `transfer_bookings`
  ADD CONSTRAINT `transfer_bookings_appointment_id_fkey`
  FOREIGN KEY (`appointment_id`) REFERENCES `appointments`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `testimonials`
  ADD CONSTRAINT `testimonials_case_id_fkey`
  FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `testimonials`
  ADD CONSTRAINT `testimonials_patient_id_fkey`
  FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `testimonials`
  ADD CONSTRAINT `testimonials_hospital_id_fkey`
  FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;
