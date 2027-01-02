-- Migration: 20270102120000_flexible_care_pathways
-- Additive MySQL 8.0 migration for flexible pre-surgery & non-surgical care tracks:
-- 1. Add `care_path_type` ENUM column on `cases` (defaults safely to 'UNDECIDED')
-- 2. Extend `appointments.appointment_type` ENUM with SECOND_OPINION, DIAGNOSTIC_TESTS, THERAPY_SESSION

ALTER TABLE `cases`
  ADD COLUMN `care_path_type` ENUM(
    'UNDECIDED',
    'SECOND_OPINION',
    'DIAGNOSTIC_EVALUATION',
    'NON_SURGICAL_CARE',
    'SURGICAL_PROCEDURE'
  ) NOT NULL DEFAULT 'UNDECIDED';

CREATE INDEX `cases_care_path_type_idx` ON `cases`(`care_path_type`);

ALTER TABLE `appointments`
  MODIFY COLUMN `appointment_type` ENUM(
    'CONSULTATION',
    'SECOND_OPINION',
    'DIAGNOSTIC_TESTS',
    'PRE_OP_ASSESSMENT',
    'THERAPY_SESSION',
    'SURGERY',
    'POST_OP_REVIEW'
  ) NOT NULL;
