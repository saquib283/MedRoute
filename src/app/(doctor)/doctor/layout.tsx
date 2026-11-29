'use client';

/**
 * Afzal Healthcare — Doctor Portal Shell
 * Unified via PortalShell with accessible drawer, specialist header indicator, and skip-link target.
 */

import { useState, useEffect, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Calendar, Users } from 'lucide-react';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';

export default function DoctorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [alertBannerText, setAlertBannerText] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadUserData() {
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
        const user = data.data?.user;
        if (user?.role !== 'DOCTOR') {
          if (!cancelled) router.push('/login');
          return;
        }
        if (!cancelled) {
          setUserName(formatDoctorDisplayName(user.fullName || 'Doctor'));
          setUserEmail(user.email || '');
          setAlertBannerText(data.data?.alertBannerText || '');
        }
      } catch (err) {
        console.error('Failed to load doctor info:', err);
        if (!cancelled) router.push('/login');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    const timer = setTimeout(() => {
      void loadUserData();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [router]);

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('Logout failed:', err);
    } finally {
      router.push('/login');
    }
  };

  const sections: PortalNavSection[] = useMemo(
    () => [
      {
        label: 'Clinical Workspace',
        items: [
          { label: 'Overview', href: '/doctor/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
          { label: 'Appointments', href: '/doctor/appointments', icon: <Calendar className="w-4 h-4" /> },
          {
            label: 'My Patients',
            href: '/doctor/patients',
            icon: <Users className="w-4 h-4" />,
            matchPrefixes: ['/doctor/cases/'],
          },
        ],
      },
    ],
    []
  );

  const activeBreadcrumbLabel = useMemo(() => {
    if (pathname.startsWith('/doctor/cases/')) return 'Case Review & Clearance';
    return undefined;
  }, [pathname]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-100 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-xs text-surface-600">
          <div className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <span>Verifying specialist session…</span>
        </div>
      </div>
    );
  }

  return (
    <PortalShell
      portalName="Specialist"
      portalHomeLabel="Specialist Portal"
      homeHref="/doctor/dashboard"
      sections={sections}
      user={{
        fullName: userName,
        email: userEmail,
        roleLabel: 'Attending Physician',
      }}
      activeBreadcrumbLabel={activeBreadcrumbLabel}
      showNotifications
      alertBanner={<GlobalAlertBanner text={alertBannerText} />}
      headerActions={
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-100 text-surface-700 border border-surface-200 text-xs font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-success-600" aria-hidden="true" />
          Attending Physician
        </span>
      }
      onSignOut={() => void handleLogout()}
    >
      {children}
    </PortalShell>
  );
}
