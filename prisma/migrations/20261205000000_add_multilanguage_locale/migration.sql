-- Add preferred_locale on users and locale on email_templates
ALTER TABLE `users`
  ADD COLUMN `preferred_locale` VARCHAR(191) NOT NULL DEFAULT 'en';

ALTER TABLE `email_templates`
  ADD COLUMN `locale` VARCHAR(191) NOT NULL DEFAULT 'en';

CREATE INDEX `email_templates_locale_idx` ON `email_templates`(`locale`);
