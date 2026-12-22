'use client';

/**
 * Afzal Healthcare — Unified Institutional Portal Shell
 * Shared accessible navigation drawer, sticky hairline-aligned top bar,
 * breadcrumbs, currency switcher, notification bell, and max-w-7xl workspace.
 */

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, LogOut, Menu, X } from 'lucide-react';
import { CurrencySelector } from '@/components/ui/CurrencySelector';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { acquireBodyScrollLock } from '@/components/ui/Modal';
import { PortalShellPresenceContext } from '@/components/ui/PageHeader';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import logoImg from '../../public/assets/logo.png';

export interface PortalNavItem {
  label: string;
  shortLabel?: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
  badgeTone?: 'primary' | 'danger';
  matchPrefixes?: string[];
}

export interface PortalNavSection {
  id?: string;
  label?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  items: PortalNavItem[];
}

export interface PortalUserSummary {
  fullName?: string;
  email?: string;
  roleLabel?: string;
  profileHref?: string;
  isLoading?: boolean;
}

interface PortalShellProps {
  portalName: string;
  portalHomeLabel?: string;
  homeHref: string;
  sections: PortalNavSection[];
  user: PortalUserSummary | null;
  pageTitle?: string;
  pageSubtitle?: string;
  activeBreadcrumbLabel?: string;
  showBreadcrumbs?: boolean;
  showCurrencySelector?: boolean;
  showNotifications?: boolean;
  roleBadge?: string;
  alertBanner?: React.ReactNode;
  headerActions?: React.ReactNode;
  defaultAccountLabel?: string;
  navigationAriaLabel?: string;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function PortalShell({
  portalName,
  portalHomeLabel,
  homeHref,
  sections,
  user,
  pageTitle,
  pageSubtitle,
  activeBreadcrumbLabel,
  showBreadcrumbs = true,
  showCurrencySelector = false,
  showNotifications = true,
  roleBadge,
  alertBanner,
  headerActions,
  defaultAccountLabel = 'Account',
  navigationAriaLabel,
  onSignOut,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const tCommon = useTranslations('common');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const closeDrawerRef = useRef<HTMLButtonElement>(null);

  const allItems = sections.flatMap((s) => s.items);

  const matchesItem = (item: PortalNavItem): boolean => {
    if (pathname === item.href) return true;
    if (item.matchPrefixes?.some((p) => pathname.startsWith(p))) return true;
    if (item.href === homeHref) return false;
    return pathname.startsWith(`${item.href}/`);
  };

  // Pick the most specific matching nav href so sibling prefixes (/admin/settings vs /admin/settings/currency) never double-highlight.
  const activeHref = allItems
    .filter(matchesItem)
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const isNavActive = (item: PortalNavItem) => activeHref === item.href;

  const [userToggles, setUserToggles] = useState<
    Record<string, { open: boolean; atPath: string }>
  >({});

  useEffect(() => {
    if (!mobileOpen) return;
    const releaseLock = acquireBodyScrollLock();
    closeDrawerRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmSignOutOpen) return;
        setMobileOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      releaseLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen, confirmSignOutOpen]);

  const closeMobileDrawer = () => {
    setMobileOpen(false);
    menuTriggerRef.current?.focus();
  };

  const toggleSection = (key: string, currentOpen: boolean) => {
    setUserToggles((prev) => ({
      ...prev,
      [key]: { open: !currentOpen, atPath: pathname },
    }));
  };

  const activeItem = allItems.find((item) => item.href === activeHref);
  const resolvedBreadcrumb =
    activeBreadcrumbLabel || activeItem?.label || pageTitle || portalName;
  const resolvedShortBreadcrumb =
    activeBreadcrumbLabel || activeItem?.shortLabel || activeItem?.label || portalName;

  const displayName = user?.fullName || user?.email || defaultAccountLabel;
  const cleanInitialSource = displayName.replace(/^Dr\.\s*/i, '').trim();
  const initials =
    cleanInitialSource
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'A';

  const renderSidebarBody = (isMobileDrawer = false) => (
    <div className="flex flex-col h-full">
      {/* Brand header — 56px hairline aligned */}
      <div className="h-14 px-4 border-b border-surface-200 flex items-center justify-between gap-2 bg-white shrink-0">
        <Link
          href={homeHref}
          onClick={() => setMobileOpen(false)}
          className="inline-flex items-center gap-2.5 min-h-[44px] rounded-md min-w-0"
        >
          <Image
            src={logoImg}
            alt={tCommon('brandName')}
            className="h-6 w-auto object-contain shrink-0"
            priority
          />
          <span className="h-4 w-px bg-surface-200 shrink-0" aria-hidden="true" />
          <span className="text-xs font-medium text-surface-600 truncate max-w-[116px]">
            {portalName}
          </span>
        </Link>
        {isMobileDrawer && (
          <button
            ref={closeDrawerRef}
            type="button"
            onClick={closeMobileDrawer}
            aria-label={tCommon('closeMenu')}
            className="inline-flex items-center justify-center w-11 h-11 -me-2 rounded-md text-surface-500 hover:text-surface-900 hover:bg-surface-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav
        className="sidebar-scroll flex-1 overflow-y-auto overscroll-contain px-2.5 py-3"
        aria-label={navigationAriaLabel ?? tCommon('navigationMenu', { portal: portalName })}
      >
        {sections.map((section, sIdx) => {
          const secKey = section.id || section.label || `sec-${sIdx}`;
          const isCollapsible = Boolean(section.collapsible && section.label);
          const containsActive = section.items.some((i) => matchesItem(i));
          const toggle = userToggles[secKey];
          const baseOpen = toggle ? toggle.open : section.defaultOpen !== false;
          const isOpen = isCollapsible
            ? containsActive && toggle?.atPath !== pathname
              ? true
              : baseOpen
            : true;
          const totalBadges = section.items.reduce(
            (sum, i) => sum + (i.badge && i.badge > 0 ? i.badge : 0),
            0
          );

          return (
            <div
              key={secKey}
              className={sIdx > 0 ? 'mt-2.5 pt-2.5 border-t border-surface-100' : ''}
            >
              {section.label &&
                (isCollapsible ? (
                  <button
                    type="button"
                    onClick={() => toggleSection(secKey, isOpen)}
                    aria-expanded={isOpen}
                    className={`w-full flex items-center justify-between gap-2 px-2 rounded-md text-xs font-medium text-surface-500 hover:text-surface-900 hover:bg-surface-50 transition-colors ${
                      isMobileDrawer ? 'min-h-[44px]' : 'min-h-[30px] mb-0.5'
                    }`}
                  >
                    <span className="truncate">{section.label}</span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {!isOpen && totalBadges > 0 && (
                        <span className="px-1.5 py-px rounded-full bg-danger-50 text-danger-700 border border-danger-200 text-xs font-semibold tabular-nums leading-4">
                          {totalBadges}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-surface-400 transition-transform duration-150 ${
                          isOpen ? '' : '-rotate-90 rtl:rotate-90'
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                ) : (
                  <p className="px-2 pb-1 text-xs font-medium text-surface-500">
                    {section.label}
                  </p>
                ))}

              {isOpen && (
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const active = isNavActive(item);
                    const hasBadge = item.badge !== undefined && item.badge > 0;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setMobileOpen(false)}
                          className={`group flex items-center justify-between gap-2 px-2.5 rounded-md text-[13px] transition-colors ${
                            isMobileDrawer ? 'min-h-[44px]' : 'min-h-[36px]'
                          } ${
                            active
                              ? 'bg-primary-50 text-primary-800 font-semibold'
                              : 'text-surface-700 font-medium hover:bg-surface-100/80 hover:text-surface-900'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`shrink-0 transition-colors ${
                                active
                                  ? 'text-primary-700'
                                  : 'text-surface-500 group-hover:text-surface-700'
                              }`}
                              aria-hidden="true"
                            >
                              {item.icon}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {hasBadge ? (
                            <span
                              className={`px-1.5 py-px text-xs font-semibold rounded-full border tabular-nums leading-4 shrink-0 ${
                                item.badgeTone === 'primary'
                                  ? 'bg-primary-50 text-primary-800 border-primary-200'
                                  : 'bg-danger-50 text-danger-700 border-danger-200'
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : active ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-primary-600 shrink-0"
                              aria-hidden="true"
                            />
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Unified compact account footer */}
      <div className="border-t border-surface-200 bg-white px-2.5 py-2.5 shrink-0">
        {isMobileDrawer && (
          <div className="flex items-center gap-2 pb-2.5 mb-2 border-b border-surface-100">
            <LanguageSwitcher variant="compact" />
            {showCurrencySelector && <CurrencySelector variant="compact" />}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {user?.isLoading ? (
            <div className="flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1">
              <div className="w-8 h-8 rounded-md bg-surface-200 animate-pulse shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="h-3 w-24 rounded bg-surface-200 animate-pulse" />
                <div className="h-2.5 w-28 rounded bg-surface-100 animate-pulse" />
              </div>
            </div>
          ) : user?.profileHref ? (
            <Link
              href={user.profileHref}
              onClick={() => setMobileOpen(false)}
              className="flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1 min-h-[44px] rounded-md hover:bg-surface-100/80 transition-colors"
            >
              <div className="w-8 h-8 rounded-md bg-primary-50 text-primary-800 border border-primary-200/80 flex items-center justify-center text-xs font-semibold shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-surface-900 truncate leading-tight" title={displayName}>
                  {displayName}
                </p>
                <p className="text-xs text-surface-500 truncate leading-tight mt-0.5" title={user.email || user.roleLabel}>
                  {user.email || user.roleLabel || portalName}
                </p>
              </div>
            </Link>
          ) : (
            <div className="flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1">
              <div className="w-8 h-8 rounded-md bg-primary-50 text-primary-800 border border-primary-200/80 flex items-center justify-center text-xs font-semibold shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-surface-900 truncate leading-tight" title={displayName}>
                  {displayName}
                </p>
                <p className="text-xs text-surface-500 truncate leading-tight mt-0.5" title={user?.email || user?.roleLabel}>
                  {user?.email || user?.roleLabel || portalName}
                </p>
              </div>
            </div>
          )}

          {!isMobileDrawer && (
            <button
              type="button"
              onClick={() => setConfirmSignOutOpen(true)}
              aria-label={tCommon('signOut')}
              title={tCommon('signOut')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-md text-surface-500 hover:text-danger-700 hover:bg-danger-50 active:scale-[0.96] transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setConfirmSignOutOpen(true)}
            className="w-full min-h-[44px] mt-1.5 flex items-center justify-center gap-2 px-2.5 rounded-md text-[13px] font-medium text-surface-700 hover:bg-danger-50 hover:text-danger-700 border border-surface-200 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{tCommon('signOut')}</span>
          </button>
        )}
      </div>
    </div>
  );

  const handleConfirmSignOut = async () => {
    setIsSigningOut(true);
    try {
      await Promise.resolve(onSignOut());
    } finally {
      setIsSigningOut(false);
      setConfirmSignOutOpen(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-50 flex font-sans overflow-x-clip">
      {/* Desktop Sticky Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-e border-surface-200 sticky top-0 h-dvh shrink-0 z-30 no-print">
        {renderSidebarBody(false)}
      </aside>

      {/* Accessible Mobile Drawer Dialog */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tCommon('navigationMenu', { portal: portalName })}
          className="fixed inset-0 z-50 lg:hidden flex no-print"
        >
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-surface-950/40"
            onClick={closeMobileDrawer}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-white border-e border-surface-200 shadow-md flex flex-col">
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderSidebarBody(true)}
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip" inert={mobileOpen || undefined}>
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-surface-200 px-4 sm:px-6 lg:px-8 flex items-center shrink-0 no-print">
          <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                ref={menuTriggerRef}
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={tCommon('openMenu')}
                aria-expanded={mobileOpen}
                className="lg:hidden inline-flex items-center justify-center w-11 h-11 -ms-2 rounded-md text-surface-600 hover:text-surface-900 hover:bg-surface-100 shrink-0"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              {showBreadcrumbs ? (
                <nav aria-label={tCommon('breadcrumbAria')} className="flex items-center gap-1.5 text-sm min-w-0">
                  <Link
                    href={homeHref}
                    className="hidden sm:inline-flex items-center min-h-[44px] px-1.5 rounded-md text-surface-500 hover:text-surface-900 transition-colors shrink-0"
                  >
                    {portalHomeLabel || portalName}
                  </Link>
                  <ChevronRight
                    className="hidden sm:block w-3.5 h-3.5 text-surface-500 shrink-0 rtl-flip"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-surface-900 truncate">
                    <span className="sm:hidden">{resolvedShortBreadcrumb}</span>
                    <span className="hidden sm:inline">{resolvedBreadcrumb}</span>
                  </span>
                </nav>
              ) : (
                <div className="min-w-0">
                  {pageTitle && (
                    <p className="text-sm font-semibold text-surface-900 truncate">{pageTitle}</p>
                  )}
                  {pageSubtitle && (
                    <p className="text-xs text-surface-500 truncate hidden sm:block">
                      {pageSubtitle}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {roleBadge && (
                <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md bg-surface-100 text-surface-700 border border-surface-200 text-xs font-medium">
                  {roleBadge}
                </span>
              )}
              <div className="hidden md:flex items-center gap-2">
                <LanguageSwitcher variant="compact" />
                {showCurrencySelector && <CurrencySelector variant="compact" />}
              </div>
              {showNotifications && <NotificationBell />}
              {headerActions}
            </div>
          </div>
        </header>

        {alertBanner}

        <main id="main-content" className="flex-1 px-4 sm:px-6 lg:px-8 py-6 min-w-0">
          <div className="max-w-7xl mx-auto w-full min-w-0">
            <PortalShellPresenceContext.Provider value={true}>
              {children}
            </PortalShellPresenceContext.Provider>
          </div>
        </main>
      </div>

      <ConfirmDialog
        open={confirmSignOutOpen}
        title={tCommon('signOutConfirmTitle')}
        message={tCommon('signOutConfirmMessage')}
        confirmLabel={isSigningOut ? tCommon('signingOut') : tCommon('signOut')}
        variant="warning"
        loading={isSigningOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOutOpen(false)}
      />
    </div>
  );
}
