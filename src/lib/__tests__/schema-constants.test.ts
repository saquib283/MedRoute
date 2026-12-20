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

  it('ships the baseline migration creating all required tables including Phase 1 and compliance models', () => {
    const migPath = path.join(
      process.cwd(),
      'prisma',
      'migrations',
      '20261220000000_baseline',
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
      'form_c_registrations',
      'invoices',
      'payments',
      'legal_consents',
      'commission_rules',
      'partner_settlements',
    ]) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
    }
  });

  it('removes legacy Hostel models and excludes legacy Hostel tables from baseline migration', () => {
    expect(schemaText).not.toContain('model Hostel');
    expect(schemaText).not.toContain('model AccommodationBooking');
    expect(schemaText).not.toContain('enum RoomType');
    expect(schemaText).toMatch(/enum UserRole[\s\S]*?HOTEL/);
    expect(schemaText).toMatch(/model User[\s\S]*?hotelId\s+String\?\s+@map\("hotel_id"\)/);
    expect(schemaText).toMatch(/model FormCRegistration[\s\S]*?hotelName\s+String\s+@map\("hotel_name"\)/);

    const baselinePath = path.join(
      process.cwd(),
      'prisma',
      'migrations',
      '20261220000000_baseline',
      'migration.sql'
    );
    expect(fs.existsSync(baselinePath)).toBe(true);
    const migSql = fs.readFileSync(baselinePath, 'utf-8');
    expect(migSql).not.toContain('CREATE TABLE `accommodation_bookings`');
    expect(migSql).not.toContain('CREATE TABLE `hostels`');
    expect(migSql).toContain('`hotel_id`');
    expect(migSql).toContain('`hotel_name`');
  });
});
