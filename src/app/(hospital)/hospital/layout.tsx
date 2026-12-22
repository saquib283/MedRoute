'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Plane,
} from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { GlobalAlertBanner } from '@/components/ui/GlobalAlertBanner';
import { PageLoader } from '@/components/ui/PageLoader';

const ROUTE_TITLE_KEYS: Array<
  [string, 'dashboard' | 'cases' | 'opinionQuote' | 'visa' | 'issueVil' | 'doctors' | 'finance']
> = [
  ['/hospital/dashboard', 'dashboard'],
  ['/hospital/cases/', 'opinionQuote'],
  ['/hospital/cases', 'cases'],
  ['/hospital/visa/create', 'issueVil'],
  ['/hospital/visa', 'visa'],
  ['/hospital/doctors', 'doctors'],
  ['/hospital/finance', 'finance'],
];

export default function HospitalLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const tNav = useTranslations('portals.hospital.nav');
  const [hospitalName, setHospitalName] = useState('');
  const [accreditation, setAccreditation] = useState('');
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [alertBannerText, setAlertBannerText] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchProfile = async () => {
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
        if (!user || (user.role !== 'HOSPITAL' && user.role !== 'ADMIN')) {
          if (!cancelled) router.push('/login');
          return;
        }
        if (!cancelled) {
          setUserName(user.fullName || '');
          setUserEmail(user.email || '');
          setAlertBannerText(data.data?.alertBannerText || '');
        }

        const dashRes = await fetch('/api/v1/hospital/dashboard');
        const dashData = await dashRes.json();
        if (!cancelled && dashData.success && dashData.data?.hospital) {
          setHospitalName(dashData.data.hospital.name);
          if (dashData.data.hospital.accreditation) {
            setAccreditation(dashData.data.hospital.accreditation);
          }
        }
      } catch (err) {
        console.error('Failed to load hospital profile in layout', err);
        if (!cancelled) router.push('/login');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchProfile();
    return () => {
      cancelled = true;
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

  const sections = useMemo(
    () => [
      {
        label: tNav('operationsSection'),
        items: [
          {
            label: tNav('dashboard'),
            href: '/hospital/dashboard',
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            label: tNav('cases'),
            shortLabel: tNav('casesShort'),
            href: '/hospital/cases',
            icon: <FileSpreadsheet className="w-4 h-4" />,
          },
          {
            label: tNav('visa'),
            shortLabel: tNav('visaShort'),
            href: '/hospital/visa',
            icon: <Plane className="w-4 h-4" />,
          },
          {
            label: tNav('doctors'),
            shortLabel: tNav('doctorsShort'),
            href: '/hospital/doctors',
            icon: <Stethoscope className="w-4 h-4" />,
          },
          {
            label: tNav('finance'),
            shortLabel: tNav('financeShort'),
            href: '/hospital/finance',
            icon: <Receipt className="w-4 h-4" />,
          },
        ],
      },
    ],
    [tNav]
  );

  if (loading) {
    return <PageLoader fullScreen label={tNav('verifyingSession')} />;
  }

  const resolvedHospitalName = hospitalName || tNav('defaultHospitalName');
  const matchedRoute = ROUTE_TITLE_KEYS.find(([prefix]) => pathname.startsWith(prefix))?.[1];
  const routeTitle = matchedRoute ? tNav(matchedRoute) : tNav('defaultTitle');

  return (
    <PortalShell
      portalName={tNav('portalName')}
      portalHomeLabel={resolvedHospitalName}
      homeHref="/hospital/dashboard"
      sections={sections}
      user={{
        fullName: userName || resolvedHospitalName,
        email: userEmail,
        roleLabel: resolvedHospitalName,
      }}
      activeBreadcrumbLabel={routeTitle}
      roleBadge={tNav('roleLabel')}
      showCurrencySelector
      showNotifications
      alertBanner={<GlobalAlertBanner text={alertBannerText} />}
      headerActions={
        accreditation ? (
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-success-50 text-success-800 border border-success-200 text-xs font-medium">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{accreditation}</span>
          </div>
        ) : undefined
      }
      onSignOut={handleLogout}
    >
      {children}
    </PortalShell>
  );
}
