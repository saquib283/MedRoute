'use client';

/**
 * Afzal Healthcare — Partner Hotel Portal Shell
 * Shared navigation for hotel concierge, reservation desk, e-FRRO Form 'C', and settlements.
 */

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  BedDouble,
  Building2,
  FileCheck2,
  LayoutDashboard,
  Receipt,
  Star,
} from 'lucide-react';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';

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
  const [user, setUser] = useState<AuthUser | null>(null);
  const [pendingBookings, setPendingBookings] = useState(0);
  const [pendingFormC, setPendingFormC] = useState(0);
  const [overdueFormC, setOverdueFormC] = useState(0);
  const [hotelSummary, setHotelSummary] = useState<HotelSummary | null>(null);

  useEffect(() => {
    let active = true;

    fetch('/api/v1/auth/me')
      .then((r) => r.json())
      .then((res) => {
        if (!active || !res.success || !res.data?.user) return;
        const me = res.data.user as AuthUser;
        setUser(me);
        if (me.hotel) {
          setHotelSummary(me.hotel);
        }
      })
      .catch(() => {});

    fetch('/api/v1/hotel/dashboard')
      .then((r) => r.json())
      .then((res) => {
        if (!active || !res.success || !res.data) return;
        if (res.data.hotel) {
          setHotelSummary({
            id: res.data.hotel.id,
            name: res.data.hotel.name,
            city: res.data.hotel.city,
            starRating: Number(res.data.hotel.starRating ?? 4.5),
          });
        }
        if (res.data.stats) {
          setPendingBookings(Number(res.data.stats.pendingCount ?? 0));
          setPendingFormC(Number(res.data.stats.pendingFormCCount ?? 0));
          setOverdueFormC(Number(res.data.stats.overdueFormCCount ?? 0));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [pathname]);

  const handleSignOut = async () => {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  const navSections: PortalNavSection[] = [
    {
      id: 'operations',
      label: 'Hotel Operations',
      items: [
        {
          label: 'Overview',
          href: '/hotel/dashboard',
          icon: <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
        {
          label: 'Reservations & Check-In',
          shortLabel: 'Bookings',
          href: '/hotel/bookings',
          badge: pendingBookings > 0 ? pendingBookings : undefined,
          icon: <BedDouble className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
        {
          label: "FRRO Form 'C' Desk",
          shortLabel: "Form 'C'",
          href: '/hotel/form-c',
          badge: pendingFormC > 0 ? pendingFormC : undefined,
          badgeTone: overdueFormC > 0 ? 'danger' : 'primary',
          icon: <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      id: 'management',
      label: 'Finance & Property',
      items: [
        {
          label: 'Billing & Settlements',
          shortLabel: 'Billing',
          href: '/hotel/finance',
          icon: <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
        {
          label: 'Property & Rates',
          shortLabel: 'Property',
          href: '/hotel/property',
          icon: <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
  ];

  const hotelLabel = hotelSummary
    ? `${hotelSummary.name} · ${hotelSummary.city}`
    : 'Partner Hotel Concierge';

  return (
    <PortalShell
      portalName="Partner Hotel Desk"
      portalHomeLabel="Hotel Desk"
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
      roleBadge="Partner Hotel"
      showCurrencySelector={true}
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
