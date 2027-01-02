-- Migration: 20270102150000_airport_arrivals_and_routing
-- Additive MySQL 8.0 migration for airport arrival reception, coordinator self-assignment,
-- structured destinations (Guest House / Hotel vs Direct to Hospital / Doctor), urgency,
-- flight/terminal snapshot, and picked_up_at tracking.

ALTER TABLE `transfer_bookings`
  ADD COLUMN `hotel_booking_id` VARCHAR(191) NULL,
  ADD COLUMN `assigned_receiver_id` VARCHAR(191) NULL,
  ADD COLUMN `destination_type` ENUM(
    'GUEST_HOUSE',
    'HOTEL',
    'HOSPITAL_DIRECT',
    'AIRPORT',
    'OTHER'
  ) NULL,
  ADD COLUMN `routing_reason` ENUM(
    'STANDARD_RECOVERY_STAY',
    'PATIENT_REQUEST',
    'CLINICAL_URGENCY',
    'SAME_DAY_APPOINTMENT',
    'COORDINATOR_DECISION'
  ) NULL,
  ADD COLUMN `is_urgent` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `flight_number` VARCHAR(191) NULL,
  ADD COLUMN `terminal_info` VARCHAR(191) NULL,
  ADD COLUMN `picked_up_at` DATETIME(3) NULL;

CREATE INDEX `transfer_bookings_hotel_booking_id_idx` ON `transfer_bookings`(`hotel_booking_id`);
CREATE INDEX `transfer_bookings_assigned_receiver_id_idx` ON `transfer_bookings`(`assigned_receiver_id`);
CREATE INDEX `transfer_bookings_destination_type_idx` ON `transfer_bookings`(`destination_type`);
CREATE INDEX `transfer_bookings_is_urgent_idx` ON `transfer_bookings`(`is_urgent`);

ALTER TABLE `transfer_bookings`
  ADD CONSTRAINT `transfer_bookings_hotel_booking_id_fkey`
    FOREIGN KEY (`hotel_booking_id`) REFERENCES `hotel_bookings`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `transfer_bookings`
  ADD CONSTRAINT `transfer_bookings_assigned_receiver_id_fkey`
    FOREIGN KEY (`assigned_receiver_id`) REFERENCES `users`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;
