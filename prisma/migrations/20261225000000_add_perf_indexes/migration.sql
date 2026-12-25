-- Phase 2 Performance Indexes & DB-Level Audit Chain Head Lock (MySQL 8.0)

-- Dedicated single-row lock head for serializing all chained audit writes across workers/transactions
CREATE TABLE `audit_chain_head` (
  `id` VARCHAR(32) NOT NULL,
  `last_hash` VARCHAR(64) NOT NULL,
  `last_created_at` DATETIME(3) NULL,

  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seed MAIN head from the latest existing audit log row, or GENESIS_HASH if audit_logs is empty
INSERT INTO `audit_chain_head` (`id`, `last_hash`, `last_created_at`)
SELECT 'MAIN', COALESCE(`hash`, '0000000000000000000000000000000000000000000000000000000000000000'), `created_at`
FROM `audit_logs`
ORDER BY `created_at` DESC, `id` DESC
LIMIT 1;

INSERT IGNORE INTO `audit_chain_head` (`id`, `last_hash`, `last_created_at`)
VALUES ('MAIN', '0000000000000000000000000000000000000000000000000000000000000000', NULL);

-- Payment reference lookup (cross-bill/invoice duplicate collision checks)
CREATE INDEX `payments_reference_no_idx` ON `payments`(`reference_no`);

-- AuditLog cursor pagination index for verifyAuditChainIntegrity()
CREATE INDEX `audit_logs_created_at_id_idx` ON `audit_logs`(`created_at`, `id`);

-- Message unread counts & per-peer latest message ordering
CREATE INDEX `messages_sender_id_is_read_idx` ON `messages`(`sender_id`, `is_read`);
CREATE INDEX `messages_receiver_id_is_read_idx` ON `messages`(`receiver_id`, `is_read`);
CREATE INDEX `messages_sender_id_created_at_idx` ON `messages`(`sender_id`, `created_at`);
CREATE INDEX `messages_receiver_id_created_at_idx` ON `messages`(`receiver_id`, `created_at`);

-- Notification unread inbox ordering
CREATE INDEX `notifications_user_id_is_read_sent_at_idx` ON `notifications`(`user_id`, `is_read`, `sent_at`);

-- RefreshToken active-session lookup & expiry cleanup
CREATE INDEX `refresh_tokens_user_id_revoked_at_idx` ON `refresh_tokens`(`user_id`, `revoked_at`);
CREATE INDEX `refresh_tokens_expires_at_idx` ON `refresh_tokens`(`expires_at`);

-- Appointment schedule queries by doctor and patient
CREATE INDEX `appointments_doctor_id_scheduled_at_idx` ON `appointments`(`doctor_id`, `scheduled_at`);
CREATE INDEX `appointments_patient_id_scheduled_at_idx` ON `appointments`(`patient_id`, `scheduled_at`);

-- Invoice open-balance / status checks per case
CREATE INDEX `invoices_case_id_status_idx` ON `invoices`(`case_id`, `status`);
