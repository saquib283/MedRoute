'use client';

/**
 * Afzal Healthcare — Admin Portal Shell
 * Powered by unified PortalShell with collapsible section groups and longest-prefix nav matching.
 */

import { useState, useEffect, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PortalShell, type PortalNavSection } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';
import { PageLoader } from '@/components/ui/PageLoader';
import {
  LayoutDashboard,
  Receipt,
  ShieldCheck,
  Briefcase,
  Calendar,
  Car,
  AlertTriangle,
  Users,
  UserPlus,
  UserCheck,
  Building2,
  Handshake,
  Hotel,
  Stethoscope,
  BarChart3,
  MessageSquareQuote,
  Settings,
} from 'lucide-react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('admin.layout');
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userRole, setUserRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [escalationCount, setEscalationCount] = useState(0);
  const [leadsBadgeCount, setLeadsBadgeCount] = useState(0);
  const [leadsHasSlaAlert, setLeadsHasSlaAlert] = useState(false);
  const [alertBannerText, setAlertBannerText] = useState('');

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
          if (role !== 'ADMIN') {
            if (!cancelled) router.push('/login');
            return;
          }
          if (!cancelled) {
            setUserName(data.data?.user?.fullName || '');
            setUserEmail(data.data?.user?.email || '');
            setUserRole(role);
            setAlertBannerText(data.data?.alertBannerText || '');
          }
        } else {
          if (!cancelled) router.push('/login');
        }
      } catch (err) {
        console.error('Failed to load admin info:', err);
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

  useEffect(() => {
    if (!userRole) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch('/api/v1/admin/escalations?limit=1')
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled && d.success) setEscalationCount(d.data.pagination.total);
        })
        .catch(() => {});

      fetch('/api/v1/leads?limit=1')
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled && d.success && d.data?.kpis) {
            const sla = Number(d.data.kpis.slaAttention || 0);
            const unclaimed = Number(d.data.kpis.newUnclaimed || 0);
            setLeadsHasSlaAlert(sla > 0);
            setLeadsBadgeCount(sla > 0 ? sla : unclaimed);
          }
        })
        .catch(() => {});
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userRole]);

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      router.push('/login');
    }
  };

  const sections: PortalNavSection[] = useMemo(
    () => [
      {
        id: 'operations',
        label: t('groups.operations'),
        collapsible: true,
        defaultOpen: true,
        items: [
          {
            href: '/admin/dashboard',
            icon: <LayoutDashboard className="w-4 h-4" />,
            label: t('items.dashboard'),
          },
          {
            href: '/admin/leads',
            icon: <UserPlus className="w-4 h-4" />,
            label: t('items.leads'),
            badge: leadsBadgeCount > 0 ? leadsBadgeCount : undefined,
            badgeTone: leadsHasSlaAlert ? 'danger' : 'primary',
          },
          {
            href: '/admin/cases',
            icon: <Briefcase className="w-4 h-4" />,
            label: t('items.cases'),
          },
          {
            href: '/admin/appointments',
            icon: <Calendar className="w-4 h-4" />,
            label: t('items.appointments'),
          },
          {
            href: '/admin/transfers',
            icon: <Car className="w-4 h-4" />,
            label: t('items.transfers'),
          },
          {
            href: '/admin/escalations',
            icon: <AlertTriangle className="w-4 h-4" />,
            label: t('items.escalations'),
            badge: escalationCount > 0 ? escalationCount : undefined,
            badgeTone: 'danger',
          },
        ],
      },
      {
        id: 'people',
        label: t('groups.people'),
        collapsible: true,
        defaultOpen: false,
        items: [
          { href: '/admin/users', icon: <Users className="w-4 h-4" />, label: t('items.users') },
          { href: '/admin/patients', icon: <UserCheck className="w-4 h-4" />, label: t('items.patients') },
        ],
      },
      {
        id: 'network',
        label: t('groups.network'),
        collapsible: true,
        defaultOpen: false,
        items: [
          { href: '/admin/hospitals', icon: <Building2 className="w-4 h-4" />, label: t('items.hospitals') },
          {
            href: '/admin/doctors',
            icon: <Stethoscope className="w-4 h-4" />,
            label: t('items.doctors'),
            matchPrefixes: ['/admin/doctors', '/admin/specialisations'],
          },
          { href: '/admin/referral-partners', icon: <Handshake className="w-4 h-4" />, label: t('items.referralPartners') },
          {
            href: '/admin/accommodations',
            icon: <Hotel className="w-4 h-4" />,
            label: t('items.accommodations'),
            matchPrefixes: ['/admin/accommodations'],
          },
        ],
      },
      {
        id: 'finance',
        label: t('groups.finance'),
        collapsible: true,
        defaultOpen: false,
        items: [
          {
            href: '/admin/analytics',
            icon: <BarChart3 className="w-4 h-4" />,
            label: t('items.analytics'),
            matchPrefixes: ['/admin/analytics', '/admin/revenue'],
          },
          {
            href: '/admin/billing',
            icon: <Receipt className="w-4 h-4" />,
            label: t('items.billing'),
            matchPrefixes: ['/admin/billing'],
          },
        ],
      },
      {
        id: 'governance',
        label: t('groups.governance'),
        collapsible: true,
        defaultOpen: false,
        items: [
          {
            href: '/admin/compliance',
            icon: <ShieldCheck className="w-4 h-4" />,
            label: t('items.compliance'),
            matchPrefixes: ['/admin/compliance', '/admin/audit-logs'],
          },
          {
            href: '/admin/testimonials',
            icon: <MessageSquareQuote className="w-4 h-4" />,
            label: t('items.testimonials'),
          },
          {
            href: '/admin/settings',
            icon: <Settings className="w-4 h-4" />,
            label: t('items.settings'),
            matchPrefixes: [
              '/admin/settings',
              '/admin/notifications',
              '/admin/email-campaigns',
              '/admin/email-templates',
            ],
          },
        ],
      },
    ],
    [escalationCount, leadsBadgeCount, leadsHasSlaAlert, t]
  );

  const activeBreadcrumbLabel = useMemo(() => {
    if (pathname.startsWith('/admin/cases/') && pathname.endsWith('/pathway')) {
      return t('breadcrumbs.clinicalPathway');
    }
    if (pathname.startsWith('/admin/cases/')) {
      return t('breadcrumbs.caseWorkspace');
    }
    if (pathname.startsWith('/admin/leads/create')) {
      return t('breadcrumbs.createLead');
    }
    if (pathname.startsWith('/admin/leads/import')) {
      return t('breadcrumbs.importLeads');
    }
    if (pathname.startsWith('/admin/leads/') && pathname.endsWith('/convert')) {
      return t('breadcrumbs.convertLead');
    }
    if (pathname.startsWith('/admin/leads/')) {
      return t('breadcrumbs.leadDossier');
    }
    if (pathname.startsWith('/admin/hospitals/create')) {
      return t('breadcrumbs.createHospital');
    }
    if (pathname.startsWith('/admin/doctors/create')) {
      return t('breadcrumbs.createDoctor');
    }
    if (pathname.startsWith('/admin/patients/create')) {
      return t('breadcrumbs.createPatient');
    }
    if (pathname.startsWith('/admin/users/create')) {
      return t('breadcrumbs.createUser');
    }
    if (pathname.startsWith('/admin/referral-partners/create')) {
      return t('breadcrumbs.createReferralPartner');
    }
    if (pathname.startsWith('/admin/accommodations/create')) {
      return t('breadcrumbs.createAccommodation');
    }
    if (pathname.startsWith('/admin/accommodations/') && pathname.endsWith('/edit')) {
      return t('breadcrumbs.editAccommodation');
    }
    if (pathname.startsWith('/admin/billing/create')) {
      return t('breadcrumbs.createInvoice');
    }
    if (pathname.startsWith('/admin/specialisations')) {
      return t('breadcrumbs.specialisations');
    }
    if (pathname.startsWith('/admin/revenue')) {
      return t('breadcrumbs.revenueReports');
    }
    if (pathname.startsWith('/admin/audit-logs')) {
      return t('breadcrumbs.auditLogs');
    }
    if (pathname.startsWith('/admin/settings/currency')) {
      return t('breadcrumbs.exchangeRates');
    }
    if (pathname.startsWith('/admin/notifications')) {
      return t('breadcrumbs.notifications');
    }
    if (pathname.startsWith('/admin/email-campaigns/create')) {
      return t('breadcrumbs.createEmailCampaign');
    }
    if (pathname.startsWith('/admin/email-campaigns')) {
      return t('breadcrumbs.emailCampaigns');
    }
    if (pathname.startsWith('/admin/email-templates/create')) {
      return t('breadcrumbs.createEmailTemplate');
    }
    if (pathname.startsWith('/admin/email-templates')) {
      return t('breadcrumbs.emailTemplates');
    }
    return undefined;
  }, [pathname, t]);

  if (loading) {
    return <PageLoader fullScreen label={t('verifyingSession')} />;
  }

  return (
    <PortalShell
      portalName={t('portalName')}
      portalHomeLabel={t('portalHomeLabel')}
      homeHref="/admin/dashboard"
      sections={sections}
      user={{
        fullName: userName || t('adminFallback'),
        email: userEmail,
        roleLabel: t('roleLabel'),
      }}
      activeBreadcrumbLabel={activeBreadcrumbLabel}
      roleBadge={t('roleLabel')}
      showCurrencySelector
      showNotifications
      alertBanner={<GlobalAlertBanner text={alertBannerText} />}
      onSignOut={handleLogout}
    >
      {children}
    </PortalShell>
  );
}
