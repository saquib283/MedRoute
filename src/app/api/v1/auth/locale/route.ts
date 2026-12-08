import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  LOCALE_COOKIE,
  isSupportedLocale,
  normalizeLocale,
} from '@/i18n/config';
import { getRequestLocale } from '@/i18n/request';

export async function GET(request: NextRequest) {
  try {
    const authUser = getAuthUser(request);
    if (authUser) {
      const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
      if (cookieLocale && isSupportedLocale(cookieLocale)) {
        return apiSuccess({ locale: normalizeLocale(cookieLocale) });
      }
      const user = await prisma.user.findUnique({
        where: { id: authUser.userId },
        select: { preferredLocale: true },
      });
      if (user?.preferredLocale) {
        return apiSuccess({ locale: normalizeLocale(user.preferredLocale) });
      }
    }

    const locale = await getRequestLocale();
    return apiSuccess({ locale });
  } catch (err) {
    console.error('[Auth Locale GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to resolve locale', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    let body: { locale?: unknown };
    try {
      body = (await request.json()) as { locale?: unknown };
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    if (!isSupportedLocale(body?.locale)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Unsupported locale. Supported values: en, uz, ru',
        400
      );
    }

    const locale = normalizeLocale(body.locale);

    const cookieStore = await cookies();
    cookieStore.set(LOCALE_COOKIE, locale, {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });

    const authUser = getAuthUser(request);
    if (authUser) {
      await prisma.user.update({
        where: { id: authUser.userId },
        data: { preferredLocale: locale },
      });
    }

    return apiSuccess({ locale, persistedToProfile: Boolean(authUser) });
  } catch (err) {
    console.error('[Auth Locale PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to save language preference', 500);
  }
}
