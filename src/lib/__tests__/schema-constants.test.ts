import fs from 'fs';
import path from 'path';

describe('Phase 1 Schema & Migration Sync', () => {
  const schemaText = fs.readFileSync(
    path.join(process.cwd(), 'prisma', 'schema.prisma'),
    'utf-8'
  );

  it('defines PasswordResetToken model and storageKey fields on Document and MedicalBill', () => {
    expect(schemaText).toContain('model PasswordResetToken');
    expect(schemaText).toMatch(/model Document[\s\S]*?storageKey\s+String\?\s+@map\("storage_key"\)/);
    expect(schemaText).toMatch(/model MedicalBill[\s\S]*?storageKey\s+String\?\s+@map\("storage_key"\)/);
  });

  it('ships the Phase 1 reconciliation migration creating all missing tables', () => {
    const migPath = path.join(
      process.cwd(),
      'prisma',
      'migrations',
      '20261123000000_sync_schema_phase1',
      'migration.sql'
    );
    expect(fs.existsSync(migPath)).toBe(true);
    const sql = fs.readFileSync(migPath, 'utf-8');
    for (const table of [
      'clinical_steps',
      'fit_to_fly_clearances',
      'medical_bills',
      'bill_items',
      'hotels',
      'hotel_bookings',
      'password_reset_tokens',
    ]) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
    }
  });

  it('removes legacy Hostel models and ships the Hotel Partner migration', () => {
    expect(schemaText).not.toContain('model Hostel');
    expect(schemaText).not.toContain('model AccommodationBooking');
    expect(schemaText).not.toContain('enum RoomType');
    expect(schemaText).toMatch(/enum UserRole[\s\S]*?HOTEL/);
    expect(schemaText).toMatch(/model User[\s\S]*?hotelId\s+String\?\s+@map\("hotel_id"\)/);
    expect(schemaText).toMatch(/model FormCRegistration[\s\S]*?hotelName\s+String\s+@map\("hotel_name"\)/);

    const hotelMigPath = path.join(
      process.cwd(),
      'prisma',
      'migrations',
      '20261129000000_remove_hostels_add_hotel_portal',
      'migration.sql'
    );
    expect(fs.existsSync(hotelMigPath)).toBe(true);
    const migSql = fs.readFileSync(hotelMigPath, 'utf-8');
    expect(migSql).toContain('accommodation_bookings');
    expect(migSql).toContain('hostels');
    expect(migSql).toContain('hotel_id');
  });
});
