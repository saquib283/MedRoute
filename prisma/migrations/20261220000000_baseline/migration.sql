-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(191) NOT NULL,
    `role` ENUM('PATIENT', 'MANAGER', 'ADMIN', 'DOCTOR', 'HOSPITAL', 'HOTEL') NOT NULL,
    `full_name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `totp_secret` VARCHAR(191) NULL,
    `totp_enabled` BOOLEAN NOT NULL DEFAULT false,
    `hospital_id` VARCHAR(191) NULL,
    `hotel_id` VARCHAR(191) NULL,
    `preferred_locale` VARCHAR(191) NOT NULL DEFAULT 'en',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_hotel_id_idx`(`hotel_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `patients` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `nationality` VARCHAR(191) NOT NULL,
    `passport_no` VARCHAR(191) NOT NULL,
    `passport_expiry` DATETIME(3) NULL,
    `dob` DATETIME(3) NOT NULL,
    `blood_group` VARCHAR(191) NULL,
    `medical_condition` TEXT NULL,
    `urgency_level` ENUM('ROUTINE', 'SEMI_URGENT', 'URGENT') NOT NULL DEFAULT 'ROUTINE',
    `emergency_contact` JSON NULL,
    `primary_language` VARCHAR(191) NULL,
    `preferred_currency` VARCHAR(191) NULL DEFAULT 'USD',
    `country_code` VARCHAR(191) NULL,
    `assigned_manager_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `patients_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `patient_medical_profiles` (
    `id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `allergies` JSON NULL,
    `medications` JSON NULL,
    `surgeries` JSON NULL,
    `chronic_conditions` JSON NULL,
    `specialisations_required` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `patient_medical_profiles_patient_id_key`(`patient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cases` (
    `id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `manager_id` VARCHAR(191) NULL,
    `hospital_id` VARCHAR(191) NULL,
    `primary_doctor_id` VARCHAR(191) NULL,
    `referral_partner_id` VARCHAR(191) NULL,
    `status` ENUM('INQUIRY_RECEIVED', 'UNDER_REVIEW', 'PRE_OP_CLEARANCE', 'PLAN_CONFIRMED', 'IN_TREATMENT', 'ICU_RECOVERY', 'WARD_RECOVERY', 'POST_TREATMENT', 'OUTPATIENT_RECUPERATION', 'FIT_TO_FLY_CLEARED', 'REMOTE_REHAB', 'CLOSED') NOT NULL DEFAULT 'INQUIRY_RECEIVED',
    `notes` TEXT NULL,
    `is_urgent` BOOLEAN NOT NULL DEFAULT false,
    `escalation_note` TEXT NULL,
    `arrival_date` DATETIME(3) NULL,
    `departure_date` DATETIME(3) NULL,
    `total_estimated_cost` DECIMAL(12, 2) NULL,
    `total_billed_amount` DECIMAL(12, 2) NULL,
    `total_paid_amount` DECIMAL(12, 2) NULL,
    `treatment_plan` JSON NULL,
    `travel_logistics` JSON NULL,
    `post_return_follow_ups` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_updated_at` DATETIME(3) NOT NULL,

    INDEX `cases_patient_id_idx`(`patient_id`),
    INDEX `cases_manager_id_idx`(`manager_id`),
    INDEX `cases_hospital_id_idx`(`hospital_id`),
    INDEX `cases_primary_doctor_id_idx`(`primary_doctor_id`),
    INDEX `cases_referral_partner_id_idx`(`referral_partner_id`),
    INDEX `cases_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `specialisations` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `specialisations_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hospitals` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `address` TEXT NOT NULL,
    `accreditation` VARCHAR(191) NULL,
    `contact_person` VARCHAR(191) NULL,
    `contact_email` VARCHAR(191) NULL,
    `contact_phone` VARCHAR(191) NULL,
    `commission_rate` DECIMAL(5, 2) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `departments` JSON NULL,
    `bank_details` JSON NULL,
    `contract_start_date` DATETIME(3) NULL,
    `contract_end_date` DATETIME(3) NULL,
    `special_packages` JSON NULL,
    `website_url` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `hospitals_city_idx`(`city`),
    INDEX `hospitals_is_active_idx`(`is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `doctors` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NULL,
    `hospital_id` VARCHAR(191) NOT NULL,
    `full_name` VARCHAR(191) NOT NULL,
    `specialisation_id` VARCHAR(191) NOT NULL,
    `qualification` VARCHAR(191) NULL,
    `languages` JSON NULL,
    `consultation_fee` DECIMAL(10, 2) NULL,
    `available_days` JSON NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `doctors_user_id_key`(`user_id`),
    INDEX `doctors_hospital_id_idx`(`hospital_id`),
    INDEX `doctors_specialisation_id_idx`(`specialisation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `appointments` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NOT NULL,
    `doctor_id` VARCHAR(191) NOT NULL,
    `appointment_type` ENUM('CONSULTATION', 'PRE_OP_ASSESSMENT', 'SURGERY', 'POST_OP_REVIEW') NOT NULL,
    `mode` ENUM('TELECONSULTATION', 'IN_PERSON') NOT NULL DEFAULT 'IN_PERSON',
    `meeting_url` VARCHAR(500) NULL,
    `interpreter_language` VARCHAR(100) NULL,
    `scheduled_at` DATETIME(3) NOT NULL,
    `status` ENUM('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED') NOT NULL DEFAULT 'SCHEDULED',
    `cancellation_reason` VARCHAR(191) NULL,
    `clinical_notes` TEXT NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `appointments_case_id_idx`(`case_id`),
    INDEX `appointments_patient_id_idx`(`patient_id`),
    INDEX `appointments_doctor_id_idx`(`doctor_id`),
    INDEX `appointments_scheduled_at_idx`(`scheduled_at`),
    INDEX `appointments_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `documents` (
    `id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `uploaded_by` VARCHAR(191) NOT NULL,
    `category` ENUM('PASSPORT', 'VISA', 'VISA_INVITATION_LETTER', 'PROFORMA_INVOICE', 'MEDICAL_OPINION', 'MEDICAL_REPORT', 'PRESCRIPTION', 'DISCHARGE_SUMMARY', 'TREATMENT_PLAN', 'INVOICE', 'VISA_LETTER', 'FIT_TO_FLY_CERTIFICATE', 'FRRO_REGISTRATION', 'INSURANCE') NOT NULL,
    `file_url` VARCHAR(191) NOT NULL,
    `storage_key` VARCHAR(191) NULL,
    `file_name` VARCHAR(191) NOT NULL,
    `file_size` INTEGER NOT NULL,
    `mime_type` VARCHAR(191) NULL,
    `sha256_hash` VARCHAR(191) NULL,
    `verification_status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `verified_by` VARCHAR(191) NULL,
    `verification_notes` TEXT NULL,
    `verified_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `documents_patient_id_idx`(`patient_id`),
    INDEX `documents_category_idx`(`category`),
    INDEX `documents_verification_status_idx`(`verification_status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `channel` ENUM('IN_APP', 'EMAIL', 'SMS') NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT false,
    `sent_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `trigger_event` VARCHAR(191) NULL,

    INDEX `notifications_user_id_idx`(`user_id`),
    INDEX `notifications_is_read_idx`(`is_read`),
    INDEX `notifications_sent_at_idx`(`sent_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `actor_id` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `entity_type` VARCHAR(191) NOT NULL,
    `entity_id` VARCHAR(191) NOT NULL,
    `old_value` JSON NULL,
    `new_value` JSON NULL,
    `ip_address` VARCHAR(191) NULL,
    `user_agent` VARCHAR(191) NULL,
    `request_method` VARCHAR(191) NULL,
    `route` VARCHAR(191) NULL,
    `status` VARCHAR(191) NULL DEFAULT 'SUCCESS',
    `hash` VARCHAR(191) NULL,
    `previous_hash` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `audit_logs_actor_id_idx`(`actor_id`),
    INDEX `audit_logs_created_at_idx`(`created_at`),
    INDEX `audit_logs_hash_idx`(`hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_tokens` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `refresh_tokens_token_key`(`token`),
    INDEX `refresh_tokens_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_tokens` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `otp_hash` VARCHAR(191) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `password_reset_tokens_user_id_expires_at_idx`(`user_id`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `messages` (
    `id` VARCHAR(191) NOT NULL,
    `sender_id` VARCHAR(191) NOT NULL,
    `receiver_id` VARCHAR(191) NOT NULL,
    `subject` VARCHAR(191) NULL,
    `body` TEXT NOT NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `messages_sender_id_idx`(`sender_id`),
    INDEX `messages_receiver_id_idx`(`receiver_id`),
    INDEX `messages_is_read_idx`(`is_read`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_templates` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `locale` VARCHAR(191) NOT NULL DEFAULT 'en',
    `subject` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `category` VARCHAR(191) NOT NULL DEFAULT 'general',
    `placeholders` JSON NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `email_templates_name_key`(`name`),
    INDEX `email_templates_category_idx`(`category`),
    INDEX `email_templates_locale_idx`(`locale`),
    INDEX `email_templates_is_active_idx`(`is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_campaigns` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `template_id` VARCHAR(191) NOT NULL,
    `target_role` VARCHAR(191) NOT NULL,
    `status` ENUM('DRAFT', 'QUEUED', 'SENT', 'FAILED') NOT NULL DEFAULT 'DRAFT',
    `sent_count` INTEGER NOT NULL DEFAULT 0,
    `failed_count` INTEGER NOT NULL DEFAULT 0,
    `scheduled_at` DATETIME(3) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `email_campaigns_status_idx`(`status`),
    INDEX `email_campaigns_template_id_idx`(`template_id`),
    INDEX `email_campaigns_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `commission_overrides` (
    `id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `start_date` DATETIME(3) NOT NULL,
    `end_date` DATETIME(3) NOT NULL,
    `description` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `commission_overrides_hospital_id_idx`(`hospital_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lead_queries` (
    `id` VARCHAR(191) NOT NULL,
    `full_name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `nationality` VARCHAR(191) NOT NULL,
    `city` VARCHAR(191) NULL,
    `medical_condition` TEXT NOT NULL,
    `preferred_hospital_city` VARCHAR(191) NULL,
    `estimated_budget` VARCHAR(191) NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'website',
    `message` TEXT NULL,
    `status` ENUM('NEW', 'CONTACTED', 'MEDICAL_RECORDS_REQUESTED', 'CLINICAL_REVIEW', 'QUOTE_SHARED', 'NURTURING', 'QUALIFIED', 'CONVERTED', 'LOST', 'CLOSED') NOT NULL DEFAULT 'NEW',
    `admin_notes` TEXT NULL,
    `converted_user_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `lead_queries_status_idx`(`status`),
    INDEX `lead_queries_source_idx`(`source`),
    INDEX `lead_queries_email_idx`(`email`),
    INDEX `lead_queries_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_configs` (
    `key` VARCHAR(191) NOT NULL,
    `value` TEXT NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `treatment_plans` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('DRAFT', 'SENT_TO_PATIENT', 'ACCEPTED', 'REJECTED', 'REVISED') NOT NULL DEFAULT 'DRAFT',
    `total_estimated_cost` DECIMAL(12, 2) NULL,
    `estimated_duration` VARCHAR(191) NULL,
    `estimated_hospital_stay` VARCHAR(191) NULL,
    `estimated_recovery` VARCHAR(191) NULL,
    `patient_notes` TEXT NULL,
    `sent_at` DATETIME(3) NULL,
    `responded_at` DATETIME(3) NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `treatment_plans_case_id_idx`(`case_id`),
    INDEX `treatment_plans_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `treatment_plan_items` (
    `id` VARCHAR(191) NOT NULL,
    `treatment_plan_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NULL,
    `doctor_id` VARCHAR(191) NULL,
    `item_type` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `unit_cost` DECIMAL(10, 2) NOT NULL,
    `total_cost` DECIMAL(10, 2) NOT NULL,
    `notes` TEXT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `treatment_plan_items_treatment_plan_id_idx`(`treatment_plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NULL,
    `invoice_number` VARCHAR(191) NOT NULL,
    `invoice_type` ENUM('TREATMENT', 'ACCOMMODATION', 'LOGISTICS', 'FACILITATION_FEE') NOT NULL,
    `status` ENUM('DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED') NOT NULL DEFAULT 'DRAFT',
    `subtotal` DECIMAL(12, 2) NOT NULL,
    `tax_rate` DECIMAL(5, 2) NULL,
    `tax_amount` DECIMAL(12, 2) NULL,
    `commission_rate` DECIMAL(5, 2) NULL,
    `commission_amount` DECIMAL(12, 2) NULL,
    `hotel_commission_rate` DECIMAL(5, 2) NULL,
    `hotel_commission_amount` DECIMAL(12, 2) NULL,
    `facilitation_fee_amount` DECIMAL(12, 2) NULL,
    `milestone_name` VARCHAR(191) NULL,
    `installment_number` INTEGER NULL DEFAULT 1,
    `total_installments` INTEGER NULL DEFAULT 1,
    `total_amount` DECIMAL(12, 2) NOT NULL,
    `paid_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `balance_due` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `notes` TEXT NULL,
    `due_date` DATETIME(3) NULL,
    `issued_at` DATETIME(3) NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoices_invoice_number_key`(`invoice_number`),
    INDEX `invoices_case_id_idx`(`case_id`),
    INDEX `invoices_hospital_id_idx`(`hospital_id`),
    INDEX `invoices_status_idx`(`status`),
    INDEX `invoices_invoice_type_idx`(`invoice_type`),
    INDEX `invoices_issued_at_idx`(`issued_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_line_items` (
    `id` VARCHAR(191) NOT NULL,
    `invoice_id` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `unit_price` DECIMAL(10, 2) NOT NULL,
    `total_price` DECIMAL(10, 2) NOT NULL,
    `category` VARCHAR(191) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `invoice_line_items_invoice_id_idx`(`invoice_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` VARCHAR(191) NOT NULL,
    `invoice_id` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `payment_method` ENUM('CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'INTERNATIONAL_WIRE') NOT NULL,
    `reference_no` VARCHAR(191) NULL,
    `paid_at` DATETIME(3) NOT NULL,
    `notes` TEXT NULL,
    `recorded_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payments_invoice_id_idx`(`invoice_id`),
    INDEX `payments_paid_at_idx`(`paid_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `visa_assistances` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NULL,
    `status` ENUM('REQUESTED', 'GENERATED', 'SENT', 'EXPIRED') NOT NULL DEFAULT 'REQUESTED',
    `patient_full_name` VARCHAR(191) NOT NULL,
    `passport_number` VARCHAR(191) NULL,
    `nationality` VARCHAR(191) NOT NULL,
    `treatment_description` TEXT NULL,
    `estimated_arrival` DATETIME(3) NULL,
    `estimated_departure` DATETIME(3) NULL,
    `invitation_letter_url` VARCHAR(191) NULL,
    `frro_required` BOOLEAN NOT NULL DEFAULT false,
    `frro_registered` BOOLEAN NOT NULL DEFAULT false,
    `attendant_count` INTEGER NOT NULL DEFAULT 0,
    `attendant_details` JSON NULL,
    `notes` TEXT NULL,
    `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `generated_at` DATETIME(3) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `visa_assistances_case_id_idx`(`case_id`),
    INDEX `visa_assistances_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transfer_bookings` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `transfer_type` ENUM('AIRPORT_PICKUP', 'AIRPORT_DROP', 'HOSPITAL_TRANSFER', 'HOTEL_TRANSFER') NOT NULL,
    `status` ENUM('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
    `scheduled_at` DATETIME(3) NOT NULL,
    `pickup_location` VARCHAR(191) NOT NULL,
    `drop_location` VARCHAR(191) NOT NULL,
    `vehicle_type` VARCHAR(191) NULL,
    `driver_name` VARCHAR(191) NULL,
    `driver_phone` VARCHAR(191) NULL,
    `estimated_cost` DECIMAL(10, 2) NULL,
    `actual_cost` DECIMAL(10, 2) NULL,
    `passenger_count` INTEGER NOT NULL DEFAULT 1,
    `special_requests` TEXT NULL,
    `notes` TEXT NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `transfer_bookings_case_id_idx`(`case_id`),
    INDEX `transfer_bookings_transfer_type_idx`(`transfer_type`),
    INDEX `transfer_bookings_scheduled_at_idx`(`scheduled_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `discharge_summaries` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `doctor_id` VARCHAR(191) NOT NULL,
    `admission_date` DATETIME(3) NOT NULL,
    `discharge_date` DATETIME(3) NOT NULL,
    `diagnosis` TEXT NOT NULL,
    `procedure_performed` TEXT NULL,
    `findings` TEXT NULL,
    `condition_at_discharge` VARCHAR(191) NULL,
    `discharge_medications` JSON NULL,
    `dietary_instructions` TEXT NULL,
    `activity_restrictions` TEXT NULL,
    `wound_care_instructions` TEXT NULL,
    `warning_signs_to_watch` JSON NULL,
    `next_review_date` DATETIME(3) NULL,
    `follow_up_instructions` TEXT NULL,
    `fit_to_travel` BOOLEAN NOT NULL DEFAULT false,
    `fit_to_travel_date` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `discharge_summaries_case_id_idx`(`case_id`),
    INDEX `discharge_summaries_doctor_id_idx`(`doctor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `follow_ups` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `doctor_id` VARCHAR(191) NULL,
    `follow_up_type` ENUM('IN_PERSON', 'VIDEO_CALL', 'PHONE_CALL') NOT NULL,
    `status` ENUM('SCHEDULED', 'COMPLETED', 'MISSED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
    `scheduled_at` DATETIME(3) NOT NULL,
    `completed_at` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `vital_signs` JSON NULL,
    `patient_feedback` TEXT NULL,
    `meeting_link` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `follow_ups_case_id_idx`(`case_id`),
    INDEX `follow_ups_doctor_id_idx`(`doctor_id`),
    INDEX `follow_ups_scheduled_at_idx`(`scheduled_at`),
    INDEX `follow_ups_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exchange_rates` (
    `id` VARCHAR(191) NOT NULL,
    `from_currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `to_currency` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(18, 8) NOT NULL,
    `inverse_rate` DECIMAL(18, 8) NOT NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'AUTO_FEED',
    `is_locked` BOOLEAN NOT NULL DEFAULT false,
    `markup_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `last_fetched_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `exchange_rates_to_currency_key`(`to_currency`),
    INDEX `exchange_rates_from_currency_to_currency_idx`(`from_currency`, `to_currency`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `legal_consents` (
    `id` VARCHAR(191) NOT NULL,
    `verification_code` VARCHAR(191) NOT NULL,
    `consent_type` ENUM('TREATMENT_PLAN_ACCEPTANCE', 'MEDICAL_TRAVEL_AGREEMENT', 'PHI_DISCLOSURE_AUTHORIZATION', 'FINANCIAL_TERMS_AGREEMENT', 'VISA_LETTER_REQUEST', 'DISCHARGE_ACKNOWLEDGEMENT') NOT NULL,
    `case_id` VARCHAR(191) NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `entity_type` VARCHAR(191) NULL,
    `entity_id` VARCHAR(191) NULL,
    `document_hash` VARCHAR(191) NOT NULL,
    `signer_full_name` VARCHAR(191) NOT NULL,
    `signer_email` VARCHAR(191) NOT NULL,
    `signer_role` VARCHAR(191) NOT NULL DEFAULT 'PATIENT',
    `statement` TEXT NOT NULL,
    `metadata` JSON NULL,
    `ip_address` VARCHAR(191) NULL,
    `user_agent` VARCHAR(191) NULL,
    `geo_country` VARCHAR(191) NULL,
    `signed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `legal_consents_verification_code_key`(`verification_code`),
    INDEX `legal_consents_patient_id_idx`(`patient_id`),
    INDEX `legal_consents_case_id_idx`(`case_id`),
    INDEX `legal_consents_verification_code_idx`(`verification_code`),
    INDEX `legal_consents_consent_type_idx`(`consent_type`),
    INDEX `legal_consents_signed_at_idx`(`signed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `form_c_registrations` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `hotel_id` VARCHAR(191) NULL,
    `booking_id` VARCHAR(191) NULL,
    `hotel_name` VARCHAR(191) NOT NULL,
    `guest_full_name` VARCHAR(191) NOT NULL,
    `nationality` VARCHAR(191) NOT NULL,
    `passport_number` VARCHAR(191) NOT NULL,
    `visa_number` VARCHAR(191) NOT NULL,
    `visa_type` VARCHAR(191) NOT NULL DEFAULT 'MEDICAL',
    `arrival_date` DATETIME(3) NOT NULL,
    `departure_date` DATETIME(3) NULL,
    `deadline` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING_SUBMISSION', 'SUBMITTED_TO_BOI', 'ACKNOWLEDGED', 'OVERDUE') NOT NULL DEFAULT 'PENDING_SUBMISSION',
    `form_c_app_number` VARCHAR(191) NULL,
    `acknowledgement_doc_url` VARCHAR(191) NULL,
    `submitted_at` DATETIME(3) NULL,
    `submitted_by` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `form_c_registrations_case_id_idx`(`case_id`),
    INDEX `form_c_registrations_patient_id_idx`(`patient_id`),
    INDEX `form_c_registrations_hotel_id_idx`(`hotel_id`),
    INDEX `form_c_registrations_booking_id_idx`(`booking_id`),
    INDEX `form_c_registrations_status_idx`(`status`),
    INDEX `form_c_registrations_deadline_idx`(`deadline`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transplant_compliances` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `organ_type` VARCHAR(191) NOT NULL,
    `donor_full_name` VARCHAR(191) NOT NULL,
    `donor_nationality` VARCHAR(191) NOT NULL,
    `donor_passport` VARCHAR(191) NOT NULL,
    `donor_relation` VARCHAR(191) NOT NULL,
    `donor_age` INTEGER NULL,
    `form_21_embassy_noc_url` VARCHAR(191) NULL,
    `form_11_joint_app_url` VARCHAR(191) NULL,
    `dna_tissue_typing_url` VARCHAR(191) NULL,
    `notarized_affidavit_url` VARCHAR(191) NULL,
    `approval_status` ENUM('DOCS_PENDING', 'EMBASSY_VERIFIED', 'COMMITTEE_SCHEDULED', 'APPROVED_NOC_ISSUED', 'REJECTED') NOT NULL DEFAULT 'DOCS_PENDING',
    `committee_meeting_date` DATETIME(3) NULL,
    `committee_noc_number` VARCHAR(191) NULL,
    `committee_decision_notes` TEXT NULL,
    `verified_at` DATETIME(3) NULL,
    `verified_by` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `transplant_compliances_case_id_key`(`case_id`),
    INDEX `transplant_compliances_patient_id_idx`(`patient_id`),
    INDEX `transplant_compliances_approval_status_idx`(`approval_status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `grievance_records` (
    `id` VARCHAR(191) NOT NULL,
    `ticket_number` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NULL,
    `category` ENUM('CLINICAL_COORDINATION', 'BILLING_TRANSPARENCY', 'ACCOMMODATION_TRANSPORT', 'STAFF_CONDUCT', 'PRIVACY_DATA', 'VISA_DELAYS') NOT NULL,
    `severity` ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'MEDIUM',
    `subject` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `status` ENUM('SUBMITTED', 'UNDER_INVESTIGATION', 'RESOLVED', 'ESCALATED_TO_NABH') NOT NULL DEFAULT 'SUBMITTED',
    `acknowledged_at` DATETIME(3) NULL,
    `acknowledged_by` VARCHAR(191) NULL,
    `resolution_notes` TEXT NULL,
    `resolved_at` DATETIME(3) NULL,
    `resolved_by` VARCHAR(191) NULL,
    `sla_ack_deadline` DATETIME(3) NOT NULL,
    `sla_res_deadline` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `grievance_records_ticket_number_key`(`ticket_number`),
    INDEX `grievance_records_patient_id_idx`(`patient_id`),
    INDEX `grievance_records_case_id_idx`(`case_id`),
    INDEX `grievance_records_status_idx`(`status`),
    INDEX `grievance_records_ticket_number_idx`(`ticket_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fema_remittances` (
    `id` VARCHAR(191) NOT NULL,
    `invoice_id` VARCHAR(191) NOT NULL,
    `firc_number` VARCHAR(191) NULL,
    `swift_reference` VARCHAR(191) NOT NULL,
    `remitting_bank` VARCHAR(191) NOT NULL,
    `remitting_country` VARCHAR(191) NOT NULL,
    `foreign_currency` VARCHAR(191) NOT NULL,
    `foreign_amount` DECIMAL(12, 2) NOT NULL,
    `inr_realized_amount` DECIMAL(12, 2) NOT NULL,
    `exchange_rate_applied` DECIMAL(18, 8) NOT NULL,
    `is_lut_export_covered` BOOLEAN NOT NULL DEFAULT true,
    `firc_certificate_url` VARCHAR(191) NULL,
    `realized_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fema_remittances_invoice_id_idx`(`invoice_id`),
    INDEX `fema_remittances_swift_reference_idx`(`swift_reference`),
    INDEX `fema_remittances_firc_number_idx`(`firc_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `clinical_steps` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `stage_name` VARCHAR(191) NOT NULL DEFAULT 'Stage 1: Pre-Procedure Triage & Medical Clearance',
    `stage_order` INTEGER NOT NULL DEFAULT 1,
    `step_order` INTEGER NOT NULL DEFAULT 1,
    `title` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `decision_branch` VARCHAR(191) NULL,
    `doctor_notes` TEXT NULL,
    `action_type` VARCHAR(191) NULL,
    `required_role` VARCHAR(191) NULL,
    `action_url` VARCHAR(191) NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `clinical_steps_case_id_idx`(`case_id`),
    INDEX `clinical_steps_category_idx`(`category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fit_to_fly_clearances` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `is_cleared` BOOLEAN NOT NULL DEFAULT false,
    `cleared_by` VARCHAR(191) NULL,
    `clearance_date` DATETIME(3) NULL,
    `restrictions` TEXT NULL,
    `re_eval_date` DATETIME(3) NULL,
    `checklist` JSON NULL,
    `ssr_code` VARCHAR(32) NULL DEFAULT 'NONE',
    `requires_medif` BOOLEAN NOT NULL DEFAULT false,
    `flight_number` VARCHAR(64) NULL,
    `departure_date` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fit_to_fly_clearances_case_id_key`(`case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `medical_bills` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NULL,
    `bill_number` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL DEFAULT 'HOSPITAL_SURGERY',
    `total_amount` DECIMAL(12, 2) NOT NULL,
    `paid_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'USD',
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `due_date` DATETIME(3) NULL,
    `file_url` VARCHAR(191) NULL,
    `storage_key` VARCHAR(191) NULL,
    `file_name` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `medical_bills_bill_number_key`(`bill_number`),
    INDEX `medical_bills_case_id_idx`(`case_id`),
    INDEX `medical_bills_patient_id_idx`(`patient_id`),
    INDEX `medical_bills_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bill_items` (
    `id` VARCHAR(191) NOT NULL,
    `bill_id` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `unit_price` DECIMAL(12, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `category` VARCHAR(191) NULL,

    INDEX `bill_items_bill_id_idx`(`bill_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hotels` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `address` TEXT NOT NULL,
    `near_hospital_id` VARCHAR(191) NULL,
    `distance_km` DOUBLE NOT NULL DEFAULT 2.5,
    `star_rating` DOUBLE NOT NULL DEFAULT 4.5,
    `nightly_rate_usd` DECIMAL(10, 2) NOT NULL,
    `commission_percent` DECIMAL(5, 2) NOT NULL DEFAULT 15.0,
    `amenities` JSON NULL,
    `images` JSON NULL,
    `description` TEXT NULL,
    `contact_phone` VARCHAR(191) NULL,
    `contact_email` VARCHAR(191) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `hotels_near_hospital_id_idx`(`near_hospital_id`),
    INDEX `hotels_city_idx`(`city`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hotel_bookings` (
    `id` VARCHAR(191) NOT NULL,
    `booking_no` VARCHAR(191) NOT NULL,
    `patient_id` VARCHAR(191) NOT NULL,
    `hotel_id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NULL,
    `check_in_date` DATETIME(3) NOT NULL,
    `check_out_date` DATETIME(3) NOT NULL,
    `room_type` VARCHAR(191) NOT NULL DEFAULT 'Deluxe Recovery Suite',
    `num_guests` INTEGER NOT NULL DEFAULT 2,
    `num_nights` INTEGER NOT NULL DEFAULT 3,
    `total_amount_usd` DECIMAL(10, 2) NOT NULL,
    `commission_amount_usd` DECIMAL(10, 2) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'CONFIRMED',
    `special_requests` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `hotel_bookings_booking_no_key`(`booking_no`),
    INDEX `hotel_bookings_patient_id_idx`(`patient_id`),
    INDEX `hotel_bookings_hotel_id_idx`(`hotel_id`),
    INDEX `hotel_bookings_case_id_idx`(`case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hospital_quotes` (
    `id` VARCHAR(191) NOT NULL,
    `case_id` VARCHAR(191) NOT NULL,
    `hospital_id` VARCHAR(191) NOT NULL,
    `doctor_id` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `estimated_stay_days` INTEGER NOT NULL,
    `icu_days` INTEGER NOT NULL DEFAULT 0,
    `room_category` VARCHAR(191) NOT NULL DEFAULT 'DELUXE_SINGLE',
    `estimated_cost` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `inclusions` JSON NULL,
    `exclusions` JSON NULL,
    `status` ENUM('SUBMITTED', 'ACCEPTED_BY_PATIENT', 'REJECTED', 'EXPIRED') NOT NULL DEFAULT 'SUBMITTED',
    `valid_until` DATETIME(3) NULL,
    `submitted_by` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `hospital_quotes_case_id_idx`(`case_id`),
    INDEX `hospital_quotes_hospital_id_idx`(`hospital_id`),
    INDEX `hospital_quotes_doctor_id_idx`(`doctor_id`),
    INDEX `hospital_quotes_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `commission_rules` (
    `id` VARCHAR(191) NOT NULL,
    `rule_name` VARCHAR(191) NOT NULL,
    `category` ENUM('HOSPITAL_SURGICAL', 'HOTEL_ACCOMMODATION', 'LOGISTICS_TRANSFER', 'FACILITATION_FEE', 'AFFILIATE_BROKER') NOT NULL,
    `partner_id` VARCHAR(191) NULL,
    `partner_name` VARCHAR(191) NULL,
    `rate_percent` DECIMAL(5, 2) NOT NULL,
    `flat_fee` DECIMAL(10, 2) NULL,
    `min_fee` DECIMAL(10, 2) NULL,
    `max_fee` DECIMAL(10, 2) NULL,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `start_date` DATETIME(3) NULL,
    `end_date` DATETIME(3) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `commission_rules_category_idx`(`category`),
    INDEX `commission_rules_partner_id_idx`(`partner_id`),
    INDEX `commission_rules_is_active_idx`(`is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `partner_settlements` (
    `id` VARCHAR(191) NOT NULL,
    `settlement_number` VARCHAR(191) NOT NULL,
    `partner_type` VARCHAR(191) NOT NULL,
    `partner_id` VARCHAR(191) NOT NULL,
    `partner_name` VARCHAR(191) NOT NULL,
    `invoice_id` VARCHAR(191) NOT NULL,
    `gross_amount` DECIMAL(12, 2) NOT NULL,
    `commission_rate` DECIMAL(5, 2) NOT NULL,
    `commission_amount` DECIMAL(12, 2) NOT NULL,
    `net_payable` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `status` ENUM('PENDING', 'APPROVED', 'PROCESSED', 'DISPUTED') NOT NULL DEFAULT 'PENDING',
    `payment_reference` VARCHAR(191) NULL,
    `paid_at` DATETIME(3) NULL,
    `processed_by` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `partner_settlements_settlement_number_key`(`settlement_number`),
    INDEX `partner_settlements_partner_id_idx`(`partner_id`),
    INDEX `partner_settlements_invoice_id_idx`(`invoice_id`),
    INDEX `partner_settlements_status_idx`(`status`),
    INDEX `partner_settlements_partner_type_idx`(`partner_type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `referral_partners` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `partner_type` VARCHAR(191) NOT NULL,
    `country` VARCHAR(191) NOT NULL,
    `contact_name` VARCHAR(191) NULL,
    `contact_email` VARCHAR(191) NULL,
    `contact_phone` VARCHAR(191) NULL,
    `commission_percent` DECIMAL(5, 2) NOT NULL DEFAULT 10.00,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `referral_partners_code_key`(`code`),
    INDEX `referral_partners_partner_type_idx`(`partner_type`),
    INDEX `referral_partners_is_active_idx`(`is_active`),
    INDEX `referral_partners_country_idx`(`country`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leads` (
    `id` VARCHAR(191) NOT NULL,
    `reference_no` VARCHAR(191) NOT NULL,
    `full_name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `whatsapp_number` VARCHAR(191) NULL,
    `nationality` VARCHAR(191) NOT NULL,
    `country_of_residence` VARCHAR(191) NULL,
    `preferred_language` VARCHAR(191) NULL,
    `medical_condition` TEXT NOT NULL,
    `specialty_interest` VARCHAR(191) NULL,
    `urgency_level` ENUM('ROUTINE', 'SEMI_URGENT', 'URGENT') NOT NULL DEFAULT 'ROUTINE',
    `has_diagnostic_reports` BOOLEAN NOT NULL DEFAULT false,
    `passport_ready` BOOLEAN NOT NULL DEFAULT false,
    `preferred_travel_window` VARCHAR(191) NULL,
    `estimated_budget_usd` DECIMAL(12, 2) NULL,
    `preliminary_quote_usd` DECIMAL(12, 2) NULL,
    `preliminary_quote_notes` TEXT NULL,
    `target_hospital_id` VARCHAR(191) NULL,
    `target_doctor_id` VARCHAR(191) NULL,
    `status` ENUM('NEW', 'CONTACTED', 'MEDICAL_RECORDS_REQUESTED', 'CLINICAL_REVIEW', 'QUOTE_SHARED', 'NURTURING', 'QUALIFIED', 'CONVERTED', 'LOST', 'CLOSED') NOT NULL DEFAULT 'NEW',
    `source` ENUM('WEBSITE_INQUIRY', 'WHATSAPP', 'PHONE_CALL', 'B2B_PARTNER', 'DOCTOR_REFERRAL', 'EMBASSY_SPONSOR', 'META_GOOGLE_ADS', 'EMAIL_CAMPAIGN', 'WALK_IN') NOT NULL DEFAULT 'WEBSITE_INQUIRY',
    `lead_score` INTEGER NOT NULL DEFAULT 0,
    `temperature` ENUM('HOT', 'WARM', 'COLD') NOT NULL DEFAULT 'WARM',
    `assigned_manager_id` VARCHAR(191) NULL,
    `referral_partner_id` VARCHAR(191) NULL,
    `utm_source` VARCHAR(191) NULL,
    `utm_medium` VARCHAR(191) NULL,
    `utm_campaign` VARCHAR(191) NULL,
    `first_response_due_at` DATETIME(3) NOT NULL,
    `first_responded_at` DATETIME(3) NULL,
    `last_contacted_at` DATETIME(3) NULL,
    `next_follow_up_at` DATETIME(3) NULL,
    `lost_reason` VARCHAR(191) NULL,
    `lost_notes` TEXT NULL,
    `converted_patient_id` VARCHAR(191) NULL,
    `converted_case_id` VARCHAR(191) NULL,
    `converted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `leads_reference_no_key`(`reference_no`),
    UNIQUE INDEX `leads_converted_case_id_key`(`converted_case_id`),
    INDEX `leads_status_idx`(`status`),
    INDEX `leads_assigned_manager_id_idx`(`assigned_manager_id`),
    INDEX `leads_source_idx`(`source`),
    INDEX `leads_temperature_lead_score_idx`(`temperature`, `lead_score`),
    INDEX `leads_first_response_due_at_idx`(`first_response_due_at`),
    INDEX `leads_next_follow_up_at_idx`(`next_follow_up_at`),
    INDEX `leads_email_idx`(`email`),
    INDEX `leads_phone_idx`(`phone`),
    INDEX `leads_referral_partner_id_idx`(`referral_partner_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lead_activities` (
    `id` VARCHAR(191) NOT NULL,
    `lead_id` VARCHAR(191) NOT NULL,
    `actor_id` VARCHAR(191) NULL,
    `activity_type` ENUM('NOTE', 'WHATSAPP', 'PHONE_CALL', 'EMAIL', 'QUOTE_ESTIMATE', 'STATUS_CHANGE', 'FOLLOW_UP_SCHEDULED', 'CONVERSION') NOT NULL,
    `summary` VARCHAR(191) NOT NULL,
    `details` JSON NULL,
    `due_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lead_activities_lead_id_created_at_idx`(`lead_id`, `created_at`),
    INDEX `lead_activities_due_at_idx`(`due_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_hotel_id_fkey` FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `patients` ADD CONSTRAINT `patients_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `patients` ADD CONSTRAINT `patients_assigned_manager_id_fkey` FOREIGN KEY (`assigned_manager_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `patient_medical_profiles` ADD CONSTRAINT `patient_medical_profiles_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cases` ADD CONSTRAINT `cases_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cases` ADD CONSTRAINT `cases_manager_id_fkey` FOREIGN KEY (`manager_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cases` ADD CONSTRAINT `cases_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cases` ADD CONSTRAINT `cases_primary_doctor_id_fkey` FOREIGN KEY (`primary_doctor_id`) REFERENCES `doctors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cases` ADD CONSTRAINT `cases_referral_partner_id_fkey` FOREIGN KEY (`referral_partner_id`) REFERENCES `referral_partners`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `doctors` ADD CONSTRAINT `doctors_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `doctors` ADD CONSTRAINT `doctors_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `doctors` ADD CONSTRAINT `doctors_specialisation_id_fkey` FOREIGN KEY (`specialisation_id`) REFERENCES `specialisations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `doctors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_uploaded_by_fkey` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `messages` ADD CONSTRAINT `messages_sender_id_fkey` FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `messages` ADD CONSTRAINT `messages_receiver_id_fkey` FOREIGN KEY (`receiver_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_campaigns` ADD CONSTRAINT `email_campaigns_template_id_fkey` FOREIGN KEY (`template_id`) REFERENCES `email_templates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commission_overrides` ADD CONSTRAINT `commission_overrides_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `treatment_plans` ADD CONSTRAINT `treatment_plans_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `treatment_plan_items` ADD CONSTRAINT `treatment_plan_items_treatment_plan_id_fkey` FOREIGN KEY (`treatment_plan_id`) REFERENCES `treatment_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `treatment_plan_items` ADD CONSTRAINT `treatment_plan_items_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `treatment_plan_items` ADD CONSTRAINT `treatment_plan_items_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `doctors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_line_items` ADD CONSTRAINT `invoice_line_items_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `visa_assistances` ADD CONSTRAINT `visa_assistances_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `visa_assistances` ADD CONSTRAINT `visa_assistances_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transfer_bookings` ADD CONSTRAINT `transfer_bookings_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discharge_summaries` ADD CONSTRAINT `discharge_summaries_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discharge_summaries` ADD CONSTRAINT `discharge_summaries_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `doctors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `follow_ups` ADD CONSTRAINT `follow_ups_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `follow_ups` ADD CONSTRAINT `follow_ups_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `doctors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `legal_consents` ADD CONSTRAINT `legal_consents_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `legal_consents` ADD CONSTRAINT `legal_consents_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `form_c_registrations` ADD CONSTRAINT `form_c_registrations_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `form_c_registrations` ADD CONSTRAINT `form_c_registrations_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `form_c_registrations` ADD CONSTRAINT `form_c_registrations_hotel_id_fkey` FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `form_c_registrations` ADD CONSTRAINT `form_c_registrations_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `hotel_bookings`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transplant_compliances` ADD CONSTRAINT `transplant_compliances_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transplant_compliances` ADD CONSTRAINT `transplant_compliances_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `grievance_records` ADD CONSTRAINT `grievance_records_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `grievance_records` ADD CONSTRAINT `grievance_records_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fema_remittances` ADD CONSTRAINT `fema_remittances_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `clinical_steps` ADD CONSTRAINT `clinical_steps_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fit_to_fly_clearances` ADD CONSTRAINT `fit_to_fly_clearances_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medical_bills` ADD CONSTRAINT `medical_bills_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medical_bills` ADD CONSTRAINT `medical_bills_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medical_bills` ADD CONSTRAINT `medical_bills_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `medical_bills` ADD CONSTRAINT `medical_bills_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bill_items` ADD CONSTRAINT `bill_items_bill_id_fkey` FOREIGN KEY (`bill_id`) REFERENCES `medical_bills`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hotels` ADD CONSTRAINT `hotels_near_hospital_id_fkey` FOREIGN KEY (`near_hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hotel_bookings` ADD CONSTRAINT `hotel_bookings_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hotel_bookings` ADD CONSTRAINT `hotel_bookings_hotel_id_fkey` FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hotel_bookings` ADD CONSTRAINT `hotel_bookings_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hospital_quotes` ADD CONSTRAINT `hospital_quotes_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hospital_quotes` ADD CONSTRAINT `hospital_quotes_hospital_id_fkey` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hospital_quotes` ADD CONSTRAINT `hospital_quotes_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `doctors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `partner_settlements` ADD CONSTRAINT `partner_settlements_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_assigned_manager_id_fkey` FOREIGN KEY (`assigned_manager_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_referral_partner_id_fkey` FOREIGN KEY (`referral_partner_id`) REFERENCES `referral_partners`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

