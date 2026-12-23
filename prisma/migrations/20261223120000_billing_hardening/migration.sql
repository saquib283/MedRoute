-- Billing & Payments Hardening Migration (Phases 1-4)
-- Adds currency tracking, idempotency keys, simulation flags, quote/hotel links,
-- settlement uniqueness/restrict FK, rate snapshots, and payment verification claims.

ALTER TABLE `cases`
  ADD COLUMN `estimated_cost_currency` VARCHAR(10) NULL DEFAULT 'INR' AFTER `total_estimated_cost`;

ALTER TABLE `invoices`
  ADD COLUMN `hotel_id` VARCHAR(191) NULL AFTER `hospital_id`,
  ADD COLUMN `quote_id` VARCHAR(191) NULL AFTER `hotel_id`,
  ADD COLUMN `idempotency_key` VARCHAR(120) NULL AFTER `invoice_number`,
  ADD COLUMN `request_hash` VARCHAR(64) NULL AFTER `idempotency_key`,
  ADD UNIQUE INDEX `invoices_idempotency_key_key` (`idempotency_key`),
  ADD INDEX `invoices_hotel_id_idx` (`hotel_id`),
  ADD INDEX `invoices_quote_id_idx` (`quote_id`),
  ADD CONSTRAINT `invoices_hotel_id_fkey` FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `invoices_quote_id_fkey` FOREIGN KEY (`quote_id`) REFERENCES `hospital_quotes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `payments`
  ADD COLUMN `idempotency_key` VARCHAR(120) NULL AFTER `reference_no`,
  ADD COLUMN `is_simulated` BOOLEAN NOT NULL DEFAULT false AFTER `idempotency_key`,
  ADD UNIQUE INDEX `payments_idempotency_key_key` (`idempotency_key`);

ALTER TABLE `hotel_bookings`
  ADD COLUMN `invoice_id` VARCHAR(191) NULL AFTER `case_id`,
  ADD COLUMN `nightly_rate_usd` DECIMAL(10, 2) NULL AFTER `num_nights`,
  ADD COLUMN `commission_percent` DECIMAL(5, 2) NULL AFTER `nightly_rate_usd`,
  ADD INDEX `hotel_bookings_invoice_id_idx` (`invoice_id`),
  ADD CONSTRAINT `hotel_bookings_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `partner_settlements`
  DROP FOREIGN KEY `partner_settlements_invoice_id_fkey`;

ALTER TABLE `partner_settlements`
  MODIFY COLUMN `payment_reference` VARCHAR(191) NULL,
  ADD UNIQUE INDEX `partner_settlements_payment_reference_key` (`payment_reference`),
  ADD UNIQUE INDEX `partner_settlements_invoice_id_partner_type_partner_id_key` (`invoice_id`, `partner_type`, `partner_id`),
  ADD CONSTRAINT `partner_settlements_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE `payment_claims` (
  `id` VARCHAR(191) NOT NULL,
  `invoice_id` VARCHAR(191) NULL,
  `medical_bill_id` VARCHAR(191) NULL,
  `patient_id` VARCHAR(191) NOT NULL,
  `case_id` VARCHAR(191) NOT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  `payment_method` VARCHAR(40) NOT NULL,
  `reference_no` VARCHAR(120) NOT NULL,
  `notes` TEXT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING_VERIFICATION',
  `reviewed_by` VARCHAR(191) NULL,
  `reviewed_at` DATETIME(3) NULL,
  `review_notes` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `payment_claims_invoice_id_idx` (`invoice_id`),
  INDEX `payment_claims_medical_bill_id_idx` (`medical_bill_id`),
  INDEX `payment_claims_patient_id_idx` (`patient_id`),
  INDEX `payment_claims_case_id_idx` (`case_id`),
  INDEX `payment_claims_status_idx` (`status`),
  INDEX `payment_claims_reference_no_idx` (`reference_no`),
  PRIMARY KEY (`id`),
  CONSTRAINT `payment_claims_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payment_claims_medical_bill_id_fkey` FOREIGN KEY (`medical_bill_id`) REFERENCES `medical_bills`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payment_claims_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payment_claims_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
