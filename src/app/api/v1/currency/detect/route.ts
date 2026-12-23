import { NextRequest } from 'next/server';
import { detectCountryFromHeaders, resolveCurrency } from '@/lib/currency/detector';
import { COUNTRIES, getCurrencyMeta } from '@/lib/currency/currencies';
import { apiSuccess } from '@/lib/api/response';

export async function GET(request: NextRequest) {
  try {
    const country = detectCountryFromHeaders(request.headers);
    const currencyCode = resolveCurrency(country.code);
    const currency = getCurrencyMeta(currencyCode);

    return apiSuccess({
      country,
      currency,
      isFallback: false,
    });
  } catch (err) {
    console.error('Geo detect error:', err);
    return apiSuccess({
      country: COUNTRIES['US'],
      currency: getCurrencyMeta('USD'),
      isFallback: true,
    });
  }
}
