-- Add Google Meet Calendar event tracking fields to appointments
ALTER TABLE `appointments`
  ADD COLUMN `google_calendar_event_id` VARCHAR(255) NULL AFTER `meeting_url`,
  ADD COLUMN `meeting_provider` VARCHAR(40) NULL AFTER `google_calendar_event_id`;
