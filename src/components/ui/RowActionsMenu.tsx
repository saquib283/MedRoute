'use client';

/**
 * Afzal Healthcare — Unified Accessible Row Actions Menu
 * Replaces cluttered multi-button table action cells with a single calm trigger button
 * rendering a portal-mounted menu (never clipped by overflow-hidden or table containers).
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';

export interface RowActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  variant?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  hidden?: boolean;
  dividerBefore?: boolean;
}

export interface RowActionsMenuProps {
  items: RowActionItem[];
  ariaLabel?: string;
  buttonLabel?: string;
  disabled?: boolean;
}

export function RowActionsMenu({
  items,
  ariaLabel = 'Open actions',
  buttonLabel,
  disabled = false,
}: RowActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const visibleItems = items.filter((item) => !item.hidden);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedHeight = Math.min(340, visibleItems.length * 40 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp ? rect.top - 6 : rect.bottom + 6;
    const isRtl = document.documentElement.dir === 'rtl';
    let left = isRtl ? rect.left : rect.right - menuWidth;
    left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
    setCoords({ top, left, openUp });
  }, [visibleItems.length]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const focusables = Array.from(
          menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') || []
        );
        if (focusables.length === 0) return;
        e.preventDefault();
        const idx = focusables.indexOf(document.activeElement as HTMLElement);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % focusables.length
            : (idx - 1 + focusables.length) % focusables.length;
        focusables[nextIdx]?.focus();
      }
    };
    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const first = menuRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])'
      );
      first?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  if (visibleItems.length === 0) return null;

  const itemClasses = (item: RowActionItem) => {
    const tone = item.disabled
      ? 'text-surface-400 cursor-not-allowed'
      : item.variant === 'danger'
      ? 'text-danger-700 hover:bg-danger-50 focus:bg-danger-50'
      : item.variant === 'primary'
      ? 'text-primary-800 font-semibold hover:bg-primary-50 focus:bg-primary-50'
      : 'text-surface-700 hover:bg-surface-50 focus:bg-surface-50';
    return `w-full px-3 py-2 text-start text-xs font-medium rounded-md flex items-center gap-2.5 transition-colors focus:outline-none ${tone}`;
  };

  return (
    <div className="inline-flex justify-end">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-md border text-xs font-medium transition-colors shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed ${
          buttonLabel ? 'px-3' : 'w-[38px]'
        } ${
          open
            ? 'border-primary-600 bg-primary-50 text-primary-800'
            : 'border-surface-300 bg-white text-surface-700 hover:bg-surface-50 hover:border-surface-400'
        }`}
      >
        <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
        {buttonLabel && <span>{buttonLabel}</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 224,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="p-1.5 rounded-lg border border-surface-200 bg-white shadow-md animate-scale-in"
          >
            {visibleItems.map((item, idx) => {
              const showDivider = Boolean(item.dividerBefore && idx > 0);
              const content = (
                <>
                  {item.icon && (
                    <span className="w-4 h-4 shrink-0 flex items-center justify-center" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </>
              );

              return (
                <React.Fragment key={item.key}>
                  {showDivider && <div className="my-1 border-t border-surface-150" role="separator" />}
                  {item.href && !item.disabled ? (
                    item.external ? (
                      <a
                        role="menuitem"
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setOpen(false)}
                        className={itemClasses(item)}
                      >
                        {content}
                      </a>
                    ) : (
                      <Link
                        role="menuitem"
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className={itemClasses(item)}
                      >
                        {content}
                      </Link>
                    )
                  ) : (
                    <button
                      role="menuitem"
                      type="button"
                      disabled={item.disabled}
                      aria-disabled={item.disabled || undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (item.disabled) return;
                        setOpen(false);
                        item.onClick?.();
                      }}
                      className={itemClasses(item)}
                    >
                      {content}
                    </button>
                  )}
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
