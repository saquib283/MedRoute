/**
 * Afzal Healthcare — Next.js Proxy
 * Route protection with JWT validation, role-based access control, and maintenance enforcement.
 * Runs on the Node.js runtime, using `jose` for JWT verification.
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import {
  canAccessRoute,
  getDefaultRoute,
  PUBLIC_ROUTES,
  ROUTE_ROLES,
  SKIP_ROUTES,
} from '@/lib/auth/rbac';
import { checkMaintenanceActive } from '@/lib/services/system-settings.service';
import { isSupportedLocale, LOCALE_COOKIE } from '@/i18n/config';
import type { UserRole } from '@prisma/client';

function stripUserHeaders(headers: Headers): Headers {
  const cleanHeaders = new Headers(headers);
  cleanHeaders.delete('x-user-id');
  cleanHeaders.delete('x-user-role');
  cleanHeaders.delete('x-user-email');
  cleanHeaders.delete('x-user-hospital-id');
  cleanHeaders.delete('x-user-hotel-id');
  cleanHeaders.delete('x-user-full-name');
  cleanHeaders.delete('x-medroute-locale');
  return cleanHeaders;
}

function attachUserHeaders(
  headers: Headers,
  payload: Awaited<ReturnType<typeof verifyAccessToken>>
): void {
  headers.set('x-user-id', payload.userId);
  headers.set('x-user-role', payload.role);
  headers.set('x-user-email', payload.email);
  if (payload.hospitalId) {
    headers.set('x-user-hospital-id', payload.hospitalId as string);
  }
  if (payload.hotelId) {
    headers.set('x-user-hotel-id', payload.hotelId as string);
  }
  if (payload.fullName) {
    headers.set('x-user-full-name', payload.fullName as string);
  }
}

function extractToken(request: NextRequest): string | undefined {
  const cookieToken = request.cookies.get('access_token')?.value;
  if (cookieToken) return cookieToken;
  const authHeader = request.headers.get('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim() || undefined;
  }
  return undefined;
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip static assets and internal Next.js routes
  if (SKIP_ROUTES.some((route) => pathname.startsWith(route))) {
    return NextResponse.next();
  }

  // Hybrid cron/admin route: strip spoofed x-user-* headers, attach verified JWT headers if present,
  // and let the route handler enforce either valid `x-cron-secret` or ADMIN session.
  if (pathname === '/api/v1/reminders/follow-ups/dispatch' && request.method === 'POST') {
    const cleanHeaders = stripUserHeaders(request.headers);
    const token = extractToken(request);
    if (token) {
      try {
        const payload = await verifyAccessToken(token);
        attachUserHeaders(cleanHeaders, payload);
      } catch {
        // Handler will require valid x-cron-secret if JWT is missing/invalid
      }
    }
    return NextResponse.next({ request: { headers: cleanHeaders } });
  }

  // Hybrid public route: allow unauthenticated locale read/write,
  // but attach verified x-user-* headers when a valid JWT is present.
  if (pathname === '/api/v1/auth/locale') {
    const cleanHeaders = stripUserHeaders(request.headers);
    const token = extractToken(request);
    if (token) {
      try {
        const payload = await verifyAccessToken(token);
        attachUserHeaders(cleanHeaders, payload);
      } catch {
        // Ignore invalid/expired token and continue as unauthenticated
      }
    }
    return NextResponse.next({ request: { headers: cleanHeaders } });
  }

  // Public read access for exchange rates (mutations require JWT auth + ADMIN role in handler)
  const isPublicCurrencyRatesRead =
    (pathname === '/api/v1/currency/rates' || pathname.startsWith('/api/v1/currency/rates/')) &&
    (request.method === 'GET' || request.method === 'HEAD');

  // Public read access for non-PHI partner accommodation gallery photos (uploads/deletes require JWT auth)
  const isPublicAccommodationMediaRead =
    pathname.startsWith('/api/v1/accommodations/media/') &&
    (request.method === 'GET' || request.method === 'HEAD');

  // Allow public routes (strip any client-spoofed internal auth headers first)
  if (
    isPublicCurrencyRatesRead ||
    isPublicAccommodationMediaRead ||
    PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(route + '/'))
  ) {
    const cleanHeaders = stripUserHeaders(request.headers);
    const langParam = request.nextUrl.searchParams.get('lang')?.trim().toLowerCase();
    const shouldApplyLangParam =
      !pathname.startsWith('/api/') && Boolean(langParam && isSupportedLocale(langParam));
    if (shouldApplyLangParam && langParam) {
      cleanHeaders.set('x-medroute-locale', langParam);
    }
    const response = NextResponse.next({ request: { headers: cleanHeaders } });
    if (shouldApplyLangParam && langParam) {
      response.cookies.set(LOCALE_COOKIE, langParam, {
        path: '/',
        maxAge: 31536000,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
    }
    return response;
  }

  // Root path — redirect to login
  if (pathname === '/') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // ─── Extract and verify JWT ───────────────────────────────────

  // Extract JWT (HttpOnly cookie first for browser requests, fallback header for API clients)
  const token = extractToken(request);

  if (!token) {
    // API routes return 401, page routes redirect to login
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  try {
    const payload = await verifyAccessToken(token);

    // ─── Role-based route access ──────────────────────────────

    const role = payload.role as UserRole;

    // Check if the route requires a specific role
    const isProtectedRoute = Object.keys(ROUTE_ROLES).some(
      (prefix) =>
        pathname === prefix ||
        pathname.startsWith(`${prefix}/`) ||
        pathname === `/api/v1${prefix}` ||
        pathname.startsWith(`/api/v1${prefix}/`)
    );

    if (isProtectedRoute) {
      // For API routes, check /api/v1/admin -> /admin etc.
      const routeToCheck = pathname.startsWith('/api/v1')
        ? pathname.replace('/api/v1', '')
        : pathname;

      if (!canAccessRoute(role, routeToCheck, request.method)) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json(
            {
              success: false,
              error: {
                code: 'FORBIDDEN',
                message: 'Insufficient permissions',
              },
            },
            { status: 403 }
          );
        }
        // Redirect to user's appropriate dashboard
        return NextResponse.redirect(
          new URL(getDefaultRoute(role), request.url)
        );
      }
    }

    // ─── Maintenance Mode Enforcement (ADMIN always bypasses) ───
    if (role !== 'ADMIN') {
      const inMaintenance = await checkMaintenanceActive(role);
      if (inMaintenance) {
        if (pathname.startsWith('/api/')) {
          if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
            return NextResponse.json(
              {
                success: false,
                error: {
                  code: 'MAINTENANCE_MODE',
                  message: 'System is currently undergoing scheduled maintenance. Please try again later.',
                },
              },
              { status: 503 }
            );
          }
        } else {
          return NextResponse.redirect(new URL('/login?reason=maintenance', request.url));
        }
      }
    }

    // ─── Inject user info into request headers ──────────────────

    const requestHeaders = stripUserHeaders(request.headers);
    attachUserHeaders(requestHeaders, payload);

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  } catch {
    // Token invalid or expired
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'TOKEN_EXPIRED', message: 'Token expired or invalid' },
        },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|public/).*)',
  ],
};
