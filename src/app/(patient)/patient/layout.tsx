'use client';

/**
 * Afzal Healthcare — Patient Care Portal Shell
 * Unified via PortalShell with intuitive task groups, plain-language labels, and live currency switching.
 */

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';
import { PatientSessionContext } from './patient-session-context';
import {
  LayoutDashboard,
  Milestone,
  AlertTriangle,
  Shield,
  User,
  Calendar,
  FolderLock,
  MessageSquare,
  Receipt,
  Building2,
} from 'lucide-react';

export default function PatientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [isUserLoading, setIsUserLoading] = useState(true);
  const [alertBannerText, setAlertBannerText] = useState('');

  useEffect(() => {
    let cancelled = false;

    const fetchProfile = async () => {
      try {
        const res = await fetch('/api/v1/auth/me');
        if (res.status === 503) {
          if (!cancelled) router.push('/login?reason=maintenance');
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.success && data.data?.user) {
          setUserId(data.data.user.id || null);
          setUserName(data.data.user.fullName || '');
          setUserEmail(data.data.user.email || '');
          setAlertBannerText(data.data?.alertBannerText || '');
        }
      } catch (err) {
        console.error('Failed to load profile in layout', err);
      } finally {
        if (!cancelled) {
          setIsUserLoading(false);
        }
      }
    };

    const timer = setTimeout(() => {
      void fetchProfile();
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
      console.error('Logout error', err);
    } finally {
      router.push('/login');
    }
  };

  const sections: PortalNavSection[] = useMemo(
    () => [
      {
        label: 'Care Plan & Visits',
        items: [
          {
            label: 'Home Overview',
            shortLabel: 'Home',
            href: '/patient/dashboard',
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            label: 'Treatment & Travel Steps',
            shortLabel: 'Care Steps',
            href: '/patient/journey',
            icon: <Milestone className="w-4 h-4" />,
          },
          {
            label: 'Appointments',
            shortLabel: 'Visits',
            href: '/patient/appointments',
            icon: <Calendar className="w-4 h-4" />,
          },
        ],
      },
      {
        label: 'Team & Records',
        items: [
          {
            label: 'Coordinator Messages',
            shortLabel: 'Messages',
            href: '/patient/messages',
            icon: <MessageSquare className="w-4 h-4" />,
          },
          {
            label: 'Medical Records & Passport',
            shortLabel: 'Records',
            href: '/patient/documents',
            icon: <FolderLock className="w-4 h-4" />,
          },
          {
            label: 'Health Profile',
            shortLabel: 'Profile',
            href: '/patient/profile',
            icon: <User className="w-4 h-4" />,
          },
        ],
      },
      {
        label: 'Payments & Stays',
        items: [
          {
            label: 'Invoices & Payments',
            shortLabel: 'Billing',
            href: '/patient/billing',
            icon: <Receipt className="w-4 h-4" />,
          },
          {
            label: 'Recovery Stays',
            shortLabel: 'Stays',
            href: '/patient/accommodations',
            icon: <Building2 className="w-4 h-4" />,
          },
        ],
      },
      {
        label: 'Support & Privacy',
        items: [
          {
            label: 'Help & Urgent Concerns',
            shortLabel: 'Support',
            href: '/patient/grievance',
            icon: <AlertTriangle className="w-4 h-4" />,
          },
          {
            label: 'Privacy & Data Exports',
            shortLabel: 'Privacy',
            href: '/patient/privacy',
            icon: <Shield className="w-4 h-4" />,
          },
        ],
      },
    ],
    []
  );

  const activeBreadcrumbLabel = useMemo(() => {
    if (pathname.startsWith('/patient/accommodations/')) {
      return 'Recovery Stay Details';
    }
    return undefined;
  }, [pathname]);

  const sessionValue = useMemo(
    () => ({
      userId,
      fullName: userName,
      email: userEmail,
      isLoading: isUserLoading,
    }),
    [userId, userName, userEmail, isUserLoading]
  );

  return (
    <PatientSessionContext.Provider value={sessionValue}>
      <PortalShell
        portalName="Care Portal"
        portalHomeLabel="Care Portal"
        homeHref="/patient/dashboard"
        sections={sections}
        user={{
          fullName: userName || 'My Care Account',
          email: userEmail || 'View health profile',
          profileHref: '/patient/profile',
          isLoading: isUserLoading,
        }}
        activeBreadcrumbLabel={activeBreadcrumbLabel}
        showCurrencySelector
        showNotifications
        alertBanner={<GlobalAlertBanner text={alertBannerText} />}
        headerActions={
          <Link
            href="/patient/appointments"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 sm:px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 shadow-2xs transition-colors"
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Book</span>
            <span className="hidden sm:inline">Book Consultation</span>
          </Link>
        }
        onSignOut={handleLogout}
      >
        {children}
      </PortalShell>
    </PatientSessionContext.Provider>
  );
}
