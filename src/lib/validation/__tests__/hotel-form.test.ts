import { COUNTRY_CODES } from '@/components/ui/PhoneInput';
import {
  calculateHotelCommercials,
  combineInternationalPhone,
  isSafeHotelImageUrl,
  parseInternationalPhone,
  sanitizeHotelImageUrl,
  validatePartnerHotelDraft,
} from '@/lib/validation/hotel-form';

describe('hotel-form helpers', () => {
  it('validates safe hotel image URLs and rejects unsafe schemes', () => {
    expect(isSafeHotelImageUrl('https://images.unsplash.com/photo-1.jpg')).toBe(true);
    expect(isSafeHotelImageUrl('http://cdn.example.com/room.png')).toBe(true);
    expect(isSafeHotelImageUrl('/assets/hotel.jpg')).toBe(true);

    expect(isSafeHotelImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHotelImageUrl('data:image/png;base64,AAA')).toBe(false);
    expect(isSafeHotelImageUrl('//evil.example/img.png')).toBe(false);
    expect(isSafeHotelImageUrl('')).toBe(false);

    expect(sanitizeHotelImageUrl('https://cdn.example.com/a(1).jpg')).toBe(
      'https://cdn.example.com/a1.jpg'
    );
    expect(sanitizeHotelImageUrl('javascript:alert(1)')).toBeNull();
  });

  it('parses and recombines international phone numbers with longest country code match', () => {
    expect(parseInternationalPhone('+971501234567', COUNTRY_CODES)).toEqual({
      countryCode: '+971',
      nationalNumber: '501234567',
    });
    expect(parseInternationalPhone('+91 1126110202', COUNTRY_CODES)).toEqual({
      countryCode: '+91',
      nationalNumber: '1126110202',
    });
    expect(parseInternationalPhone('+998 90 123 45 67', COUNTRY_CODES)).toEqual({
      countryCode: '+998',
      nationalNumber: '901234567',
    });

    expect(combineInternationalPhone('+971', '50 123 4567')).toBe('+971 50 123 4567');
    expect(combineInternationalPhone('+91', '   ')).toBeNull();
  });

  it('computes commercial nightly and 5-night splits cleanly', () => {
    expect(calculateHotelCommercials('120', '15')).toEqual({
      validRate: true,
      nightlyRateUsd: 120,
      commissionPercent: 15,
      commissionPerNightUsd: 18,
      partnerNetPerNightUsd: 102,
      fiveNightGrossUsd: 600,
      fiveNightCommissionUsd: 90,
      fiveNightPartnerNetUsd: 510,
    });

    expect(calculateHotelCommercials('0', '15').validRate).toBe(false);
  });

  it('validates draft hotel form inputs and surfaces specific error codes', () => {
    const emptyErrors = validatePartnerHotelDraft({
      name: ' ',
      city: '',
      address: '',
      distanceKm: '-1',
      starRating: '6',
      nightlyRateUsd: '0',
      commissionPercent: '120',
      contactEmail: 'invalid-email',
      description: 'ok',
      images: ['javascript:alert(1)'],
    });

    expect(emptyErrors).toEqual({
      name: 'nameRequired',
      city: 'cityRequired',
      address: 'addressRequired',
      distanceKm: 'distanceInvalid',
      starRating: 'starInvalid',
      nightlyRateUsd: 'rateInvalid',
      commissionPercent: 'feeInvalid',
      contactEmail: 'emailInvalid',
      images: 'imagesInvalid',
    });

    const validErrors = validatePartnerHotelDraft({
      name: 'Taj Recovery Wing',
      city: 'New Delhi',
      address: '1 Mansingh Road',
      distanceKm: '1.2',
      starRating: '4.5',
      nightlyRateUsd: '140',
      commissionPercent: '15',
      contactEmail: 'concierge@tajrecovery.example',
      description: 'Dedicated quiet recovery floor.',
      images: ['https://images.unsplash.com/photo-1566073771259-6a8506099945'],
    });

    expect(validErrors).toEqual({});
  });
});
