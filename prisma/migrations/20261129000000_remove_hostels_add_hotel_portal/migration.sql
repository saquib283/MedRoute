-- Expand UserRole enum with HOTEL and link users to hotels
ALTER TABLE `users`
  MODIFY COLUMN `role` ENUM('PATIENT', 'MANAGER', 'ADMIN', 'DOCTOR', 'HOSPITAL', 'HOTEL') NOT NULL,
  ADD COLUMN `hotel_id` VARCHAR(191) NULL;

CREATE INDEX `users_hotel_id_idx` ON `users`(`hotel_id`);

ALTER TABLE `users`
  ADD CONSTRAINT `users_hotel_id_fkey`
  FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Migrate FormCRegistration from legacy hostels/accommodation_bookings to Partner Hotels & HotelBookings
ALTER TABLE `form_c_registrations`
  DROP FOREIGN KEY `form_c_registrations_booking_id_fkey`;

ALTER TABLE `form_c_registrations`
  CHANGE COLUMN `hostel_name` `hotel_name` VARCHAR(191) NOT NULL,
  ADD COLUMN `hotel_id` VARCHAR(191) NULL;

CREATE INDEX `form_c_registrations_hotel_id_idx` ON `form_c_registrations`(`hotel_id`);
CREATE INDEX `form_c_registrations_booking_id_idx` ON `form_c_registrations`(`booking_id`);

ALTER TABLE `form_c_registrations`
  ADD CONSTRAINT `form_c_registrations_hotel_id_fkey`
  FOREIGN KEY (`hotel_id`) REFERENCES `hotels`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `form_c_registrations`
  ADD CONSTRAINT `form_c_registrations_booking_id_fkey`
  FOREIGN KEY (`booking_id`) REFERENCES `hotel_bookings`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Drop legacy hostel accommodation tables
DROP TABLE IF EXISTS `accommodation_bookings`;
DROP TABLE IF EXISTS `hostels`;
