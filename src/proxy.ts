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
import type { UserRole } from '@prisma/client';

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip static assets and internal Next.js routes
  if (SKIP_ROUTES.some((route) => pathname.startsWith(route))) {
    return NextResponse.next();
  }

  // Allow public routes (strip any client-spoofed internal auth headers first)
  if (PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(route + '/'))) {
    const cleanHeaders = new Headers(request.headers);
    cleanHeaders.delete('x-user-id');
    cleanHeaders.delete('x-user-role');
    cleanHeaders.delete('x-user-email');
    cleanHeaders.delete('x-user-hospital-id');
    cleanHeaders.delete('x-user-hotel-id');
    cleanHeaders.delete('x-user-full-name');
    return NextResponse.next({ request: { headers: cleanHeaders } });
  }

  // Root path — redirect to login
  if (pathname === '/') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // ─── Extract and verify JWT ───────────────────────────────────

  // Extract JWT (HttpOnly cookie first for browser requests, fallback header for API clients)
  const cookieToken = request.cookies.get('access_token')?.value;
  const authHeader = request.headers.get('authorization');
  const token = cookieToken || authHeader?.replace('Bearer ', '');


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
    const isProtectedRoute = Object.keys(ROUTE_ROLES).some((prefix) =>
      pathname.startsWith(prefix) || pathname.startsWith(`/api/v1${prefix}`)
    );

    if (isProtectedRoute) {
      // For API routes, check /api/v1/admin -> /admin etc.
      const routeToCheck = pathname.startsWith('/api/v1')
        ? pathname.replace('/api/v1', '')
        : pathname;

      if (!canAccessRoute(role, routeToCheck)) {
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

    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete('x-user-hospital-id');
    requestHeaders.delete('x-user-hotel-id');
    requestHeaders.delete('x-user-full-name');
    requestHeaders.set('x-user-id', payload.userId);
    requestHeaders.set('x-user-role', payload.role);
    requestHeaders.set('x-user-email', payload.email);
    if (payload.hospitalId) {
      requestHeaders.set('x-user-hospital-id', payload.hospitalId as string);
    }
    if (payload.hotelId) {
      requestHeaders.set('x-user-hotel-id', payload.hotelId as string);
    }
    if (payload.fullName) {
      requestHeaders.set('x-user-full-name', payload.fullName as string);
    }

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
