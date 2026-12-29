-- Add currency column to treatment_plans (defaults to USD for international quotes)
ALTER TABLE `treatment_plans`
  ADD COLUMN `currency` VARCHAR(191) NOT NULL DEFAULT 'USD';
