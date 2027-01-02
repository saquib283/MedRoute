import {
  formatDateTimeLocalInIst,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';

describe('IST datetime helpers for airport, flights & transfers', () => {
  it('parses naive datetime-local values strictly as IST (+05:30)', () => {
    expect(parseIstDateTimeInputToIso('2027-01-15T14:00')).toBe('2027-01-15T08:30:00.000Z');
    expect(parseIstDateTimeInputToIso('2027-01-15')).toBe('2027-01-14T18:30:00.000Z');
  });

  it('preserves timestamps that already contain an explicit offset or Z', () => {
    expect(parseIstDateTimeInputToIso('2027-01-15T08:30:00.000Z')).toBe('2027-01-15T08:30:00.000Z');
    expect(parseIstDateTimeInputToIso('2027-01-15T14:00:00+05:30')).toBe('2027-01-15T08:30:00.000Z');
  });

  it('formats UTC timestamps back into Asia/Kolkata (IST) datetime-local strings', () => {
    expect(formatDateTimeLocalInIst('2027-01-15T08:30:00.000Z')).toBe('2027-01-15T14:00');
    expect(formatDateTimeLocalInIst('2027-01-15T20:15:00.000Z')).toBe('2027-01-16T01:45');
    expect(formatDateTimeLocalInIst(null)).toBe('');
    expect(formatDateTimeLocalInIst('not-a-date')).toBe('');
  });
});
