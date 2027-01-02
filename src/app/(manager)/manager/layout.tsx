'use client';

/**
 * Afzal Healthcare — Coordinator (Manager) Portal Shell
 * Unified via PortalShell with accessible drawer, breadcrumbs, and responsive workspace.
 */

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';
import { PageLoader } from '@/components/ui/PageLoader';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  Briefcase,
  Building2,
  Calendar,
  Car,
  MessageSquare,
  MessageSquareQuote,
  Receipt,
} from 'lucide-react';

export default function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('portals.manager');
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [alertBannerText, setAlertBannerText] = useState('');
  const [leadsBadgeCount, setLeadsBadgeCount] = useState(0);
  const [leadsHasSlaAlert, setLeadsHasSlaAlert] = useState(false);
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
        if (res.ok) {
          const data = await res.json();
          const role = data.data?.user?.role;
          if (role !== 'MANAGER' && role !== 'ADMIN') {
            if (!cancelled) router.push('/login');
            return;
          }
          if (!cancelled) {
            setUserName(data.data?.user?.fullName || '');
            setUserEmail(data.data?.user?.email || '');
            setAlertBannerText(data.data?.alertBannerText || '');
          }

          try {
            const leadsRes = await fetch('/api/v1/leads?limit=1');
            if (leadsRes.ok) {
              const leadsData = await leadsRes.json();
              const kpis = leadsData.data?.kpis;
              if (!cancelled && kpis) {
                const sla = Number(kpis.slaAttention || 0);
                const unclaimed = Number(kpis.newUnclaimed || 0);
                setLeadsHasSlaAlert(sla > 0);
                setLeadsBadgeCount(sla > 0 ? sla : unclaimed);
              }
            }
          } catch {
            // Non-fatal leads badge failure
          }
        } else {
          if (!cancelled) router.push('/login');
        }
      } catch (err) {
        console.error('Failed to load manager info:', err);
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
        label: t('nav.operationsSection'),
        items: [
          { label: t('nav.dashboard'), href: '/manager/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
          {
            label: t('nav.leads'),
            href: '/manager/leads',
            icon: <UserPlus className="w-4 h-4" />,
            badge: leadsBadgeCount > 0 ? leadsBadgeCount : undefined,
            badgeTone: leadsHasSlaAlert ? 'danger' : 'primary',
          },
          { label: t('nav.patients'), href: '/manager/patients', icon: <Users className="w-4 h-4" /> },
          { label: t('nav.cases'), href: '/manager/cases', icon: <Briefcase className="w-4 h-4" /> },
        ],
      },
      {
        label: t('nav.coordinationSection'),
        items: [
          { label: t('nav.appointments'), href: '/manager/appointments', icon: <Calendar className="w-4 h-4" /> },
          { label: t('nav.billing'), href: '/manager/billing', icon: <Receipt className="w-4 h-4" /> },
          { label: t('nav.accommodations'), href: '/manager/accommodations', icon: <Building2 className="w-4 h-4" /> },
          { label: t('nav.transfers'), href: '/manager/transfers', icon: <Car className="w-4 h-4" /> },
        ],
      },
      {
        label: t('nav.communicationSection'),
        items: [
          { label: t('nav.chat'), href: '/manager/chat', icon: <MessageSquare className="w-4 h-4" /> },
          { label: t('nav.testimonials'), href: '/manager/testimonials', icon: <MessageSquareQuote className="w-4 h-4" /> },
        ],
      },
    ],
    [leadsBadgeCount, leadsHasSlaAlert, t]
  );

  const activeBreadcrumbLabel = useMemo(() => {
    if (pathname.startsWith('/manager/cases/') && pathname.endsWith('/pathway')) {
      return t('layout.breadcrumbs.pathway');
    }
    if (pathname.startsWith('/manager/cases/') && pathname.endsWith('/treatment-plan')) {
      return t('layout.breadcrumbs.treatmentPlan');
    }
    if (pathname.startsWith('/manager/cases/') && pathname.endsWith('/visa')) {
      return t('layout.breadcrumbs.visa');
    }
    if (pathname.startsWith('/manager/cases/') && pathname.endsWith('/billing')) {
      return t('layout.breadcrumbs.billing');
    }
    if (pathname.startsWith('/manager/cases/')) {
      return t('layout.breadcrumbs.caseWorkspace');
    }
    if (pathname.startsWith('/manager/leads/create')) {
      return t('layout.breadcrumbs.createLead');
    }
    if (pathname.startsWith('/manager/leads/')) {
      return t('layout.breadcrumbs.leadDossier');
    }
    if (pathname.startsWith('/manager/billing/create')) {
      return t('layout.breadcrumbs.createBill');
    }
    if (pathname.startsWith('/manager/appointments/create')) {
      return t('layout.breadcrumbs.createAppointment');
    }
    if (pathname.startsWith('/manager/transfers')) {
      return t('layout.breadcrumbs.transfers');
    }
    return undefined;
  }, [pathname, t]);

  if (loading) {
    return <PageLoader fullScreen label={t('layout.verifyingSession')} />;
  }

  return (
    <PortalShell
      portalName={t('layout.portalName')}
      portalHomeLabel={t('layout.portalHomeLabel')}
      homeHref="/manager/dashboard"
      sections={sections}
      user={{
        fullName: userName || t('layout.coordinatorFallback'),
        email: userEmail,
        roleLabel: t('layout.roleLabel'),
      }}
      activeBreadcrumbLabel={activeBreadcrumbLabel}
      showCurrencySelector
      showNotifications
      alertBanner={<GlobalAlertBanner text={alertBannerText} />}
      headerActions={
        <Link
          href="/manager/appointments/create"
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 sm:px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 shadow-2xs transition-colors"
        >
          <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">{t('layout.scheduleShort')}</span>
          <span className="hidden sm:inline">{t('layout.scheduleFull')}</span>
        </Link>
      }
      onSignOut={handleLogout}
    >
      {children}
    </PortalShell>
  );
}
