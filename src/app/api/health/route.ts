import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Lightweight production healthcheck for CloudPanel/Nginx, PM2, and CI/CD post-deploy gates.
 * Intentionally avoids exposing secrets, versions, hostnames, or stack traces.
 */
export async function GET() {
  const timestamp = new Date().toISOString();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { status: 'ok', db: 'connected', timestamp },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    console.error('[Health Check] Database connectivity check failed:', err);
    return NextResponse.json(
      { status: 'degraded', db: 'disconnected', timestamp },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
