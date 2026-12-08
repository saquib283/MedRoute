'use client';

/**
 * Afzal Healthcare — Partner Hotel Portal Shell
 * Shared navigation for hotel concierge, reservation desk, e-FRRO Form 'C', and settlements.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  BedDouble,
  Building2,
  FileCheck2,
  LayoutDashboard,
  Receipt,
  Star,
} from 'lucide-react';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';

const ROUTE_TITLE_KEYS: Array<[string, 'dashboard' | 'bookings' | 'formC' | 'finance' | 'property']> = [
  ['/hotel/dashboard', 'dashboard'],
  ['/hotel/bookings', 'bookings'],
  ['/hotel/form-c', 'formC'],
  ['/hotel/finance', 'finance'],
  ['/hotel/property', 'property'],
];

interface HotelSummary {
  id: string;
  name: string;
  city: string;
  starRating: number;
}

interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  hotelId?: string | null;
  hotel?: HotelSummary | null;
}

export default function HotelLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const tNav = useTranslations('portals.hotel.nav');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [pendingBookings, setPendingBookings] = useState(0);
  const [pendingFormC, setPendingFormC] = useState(0);
  const [overdueFormC, setOverdueFormC] = useState(0);
  const [hotelSummary, setHotelSummary] = useState<HotelSummary | null>(null);
  const [alertBannerText, setAlertBannerText] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadSessionAndSummary = async () => {
      try {
        const res = await fetch('/api/v1/auth/me');
        if (res.status === 503) {
          if (!cancelled) router.push('/login?reason=maintenance');
          return;
        }
        if (!res.ok) {
          if (!cancelled) router.push('/login');
          return;
        }
        const data = await res.json();
        const me = data.data?.user as AuthUser | undefined;
        if (!me || (me.role !== 'HOTEL' && me.role !== 'ADMIN')) {
          if (!cancelled) router.push('/login');
          return;
        }
        if (!cancelled) {
          setUser(me);
          setAlertBannerText(data.data?.alertBannerText || '');
          if (me.hotel) {
            setHotelSummary(me.hotel);
          }
        }

        const dashRes = await fetch('/api/v1/hotel/dashboard');
        const dashData = await dashRes.json().catch(() => null);
        if (!cancelled && dashData?.success && dashData.data) {
          if (dashData.data.hotel) {
            setHotelSummary({
              id: dashData.data.hotel.id,
              name: dashData.data.hotel.name,
              city: dashData.data.hotel.city,
              starRating: Number(dashData.data.hotel.starRating ?? 4.5),
            });
          }
          if (dashData.data.stats) {
            setPendingBookings(Number(dashData.data.stats.pendingCount ?? 0));
            setPendingFormC(Number(dashData.data.stats.pendingFormCCount ?? 0));
            setOverdueFormC(Number(dashData.data.stats.overdueFormCCount ?? 0));
          }
        }
      } catch (err) {
        console.error('Failed to load hotel profile in layout', err);
        if (!cancelled) router.push('/login');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const timer = setTimeout(() => {
      void loadSessionAndSummary();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [router]);

  useEffect(() => {
    if (loading || !user) return;
    let active = true;
    const timer = setTimeout(() => {
      fetch('/api/v1/hotel/dashboard')
        .then((r) => r.json())
        .then((res) => {
          if (!active || !res?.success || !res.data?.stats) return;
          setPendingBookings(Number(res.data.stats.pendingCount ?? 0));
          setPendingFormC(Number(res.data.stats.pendingFormCCount ?? 0));
          setOverdueFormC(Number(res.data.stats.overdueFormCCount ?? 0));
        })
        .catch(() => {});
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pathname, loading, user]);

  const handleSignOut = async () => {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('Logout error', err);
    } finally {
      router.push('/login');
    }
  };

  const navSections: PortalNavSection[] = useMemo(
    () => [
      {
        id: 'operations',
        label: tNav('operationsSection'),
        items: [
          {
            label: tNav('overview'),
            href: '/hotel/dashboard',
            icon: <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />,
          },
          {
            label: tNav('bookings'),
            shortLabel: tNav('bookingsShort'),
            href: '/hotel/bookings',
            badge: pendingBookings > 0 ? pendingBookings : undefined,
            icon: <BedDouble className="w-4 h-4 shrink-0" aria-hidden="true" />,
          },
          {
            label: tNav('formC'),
            shortLabel: tNav('formCShort'),
            href: '/hotel/form-c',
            badge: pendingFormC > 0 ? pendingFormC : undefined,
            badgeTone: overdueFormC > 0 ? 'danger' : 'primary',
            icon: <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
          },
        ],
      },
      {
        id: 'management',
        label: tNav('managementSection'),
        items: [
          {
            label: tNav('finance'),
            shortLabel: tNav('financeShort'),
            href: '/hotel/finance',
            icon: <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />,
          },
          {
            label: tNav('property'),
            shortLabel: tNav('propertyShort'),
            href: '/hotel/property',
            icon: <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
          },
        ],
      },
    ],
    [tNav, pendingBookings, pendingFormC, overdueFormC]
  );

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-100">
        <div className="flex items-center gap-2.5 text-xs text-surface-600">
          <div className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <span>{tNav('verifyingSession')}</span>
        </div>
      </div>
    );
  }

  const hotelLabel = hotelSummary
    ? `${hotelSummary.name} · ${hotelSummary.city}`
    : tNav('conciergeDefault');
  const matchedRoute = ROUTE_TITLE_KEYS.find(([prefix]) => pathname.startsWith(prefix))?.[1];
  const routeTitle = matchedRoute ? tNav(`routes.${matchedRoute}`) : tNav('portalName');

  return (
    <PortalShell
      portalName={tNav('portalName')}
      portalHomeLabel={tNav('portalHomeLabel')}
      homeHref="/hotel/dashboard"
      sections={navSections}
      user={
        user
          ? {
              fullName: user.fullName,
              email: user.email,
              roleLabel: hotelLabel,
            }
          : { isLoading: true }
      }
      activeBreadcrumbLabel={routeTitle}
      roleBadge={tNav('roleBadge')}
      showCurrencySelector={true}
      alertBanner={<GlobalAlertBanner text={alertBannerText} />}
      headerActions={
        hotelSummary ? (
          <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-100 border border-surface-200 text-xs font-medium text-surface-700 max-w-60 truncate">
            <Star className="w-3.5 h-3.5 text-warning-600 fill-warning-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{hotelSummary.name}</span>
          </div>
        ) : null
      }
      onSignOut={handleSignOut}
    >
      {children}
    </PortalShell>
  );
}
