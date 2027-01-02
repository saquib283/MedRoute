'use client';

/**
 * Afzal Healthcare — Patient Care Portal Shell
 * Unified via PortalShell with intuitive task groups, plain-language labels, and live currency switching.
 */

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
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
  MessageSquareQuote,
} from 'lucide-react';

export default function PatientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const tNav = useTranslations('patient.nav');
  const tCommon = useTranslations('common');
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
        label: tNav('sections.carePlan'),
        items: [
          {
            label: tNav('overview'),
            shortLabel: tNav('homeShort'),
            href: '/patient/dashboard',
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            label: tNav('journey'),
            shortLabel: tNav('journeyShort'),
            href: '/patient/journey',
            icon: <Milestone className="w-4 h-4" />,
          },
          {
            label: tNav('appointments'),
            shortLabel: tNav('visitsShort'),
            href: '/patient/appointments',
            icon: <Calendar className="w-4 h-4" />,
          },
        ],
      },
      {
        label: tNav('sections.teamRecords'),
        items: [
          {
            label: tNav('messages'),
            shortLabel: tNav('messagesShort'),
            href: '/patient/messages',
            icon: <MessageSquare className="w-4 h-4" />,
          },
          {
            label: tNav('documents'),
            shortLabel: tNav('documentsShort'),
            href: '/patient/documents',
            icon: <FolderLock className="w-4 h-4" />,
          },
          {
            label: tNav('profile'),
            shortLabel: tNav('profileShort'),
            href: '/patient/profile',
            icon: <User className="w-4 h-4" />,
          },
        ],
      },
      {
        label: tNav('sections.paymentsStays'),
        items: [
          {
            label: tNav('billing'),
            shortLabel: tNav('billingShort'),
            href: '/patient/billing',
            icon: <Receipt className="w-4 h-4" />,
          },
          {
            label: tNav('accommodations'),
            shortLabel: tNav('accommodationsShort'),
            href: '/patient/accommodations',
            icon: <Building2 className="w-4 h-4" />,
          },
        ],
      },
      {
        label: tNav('sections.supportPrivacy'),
        items: [
          {
            label: tNav('grievance'),
            shortLabel: tNav('supportShort'),
            href: '/patient/grievance',
            icon: <AlertTriangle className="w-4 h-4" />,
          },
          {
            label: tNav('testimonials'),
            shortLabel: tNav('testimonialsShort'),
            href: '/patient/testimonials',
            icon: <MessageSquareQuote className="w-4 h-4" />,
          },
          {
            label: tNav('privacy'),
            shortLabel: tNav('privacyShort'),
            href: '/patient/privacy',
            icon: <Shield className="w-4 h-4" />,
          },
        ],
      },
    ],
    [tNav]
  );

  const activeBreadcrumbLabel = useMemo(() => {
    if (pathname.startsWith('/patient/accommodations/')) {
      return tNav('stayDetails');
    }
    return undefined;
  }, [pathname, tNav]);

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
        portalName={tCommon('portals.patient')}
        portalHomeLabel={tCommon('portals.patientHome')}
        homeHref="/patient/dashboard"
        sections={sections}
        user={{
          fullName: userName || tNav('myCareAccount'),
          email: userEmail || tNav('viewHealthProfile'),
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
            <span className="sm:hidden">{tNav('bookShort')}</span>
            <span className="hidden sm:inline">{tNav('bookConsultation')}</span>
          </Link>
        }
        onSignOut={handleLogout}
      >
        {children}
      </PortalShell>
    </PatientSessionContext.Provider>
  );
}
