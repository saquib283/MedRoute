'use client';

/**
 * Afzal Healthcare — Accessible Native Modal Dialog
 * Crisp 8px radius, hairline border, and restrained clinical header.
 */

import React, { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
  maxWidthClass?: string;
  footer?: React.ReactNode;
  preventClose?: boolean;
  lightDismiss?: boolean;
  printSurface?: boolean;
  children: React.ReactNode;
}

let activeBodyScrollLocks = 0;
let previousBodyOverflow = '';

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (activeBodyScrollLocks === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeBodyScrollLocks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeBodyScrollLocks = Math.max(0, activeBodyScrollLocks - 1);
    if (activeBodyScrollLocks === 0) {
      document.body.style.overflow = previousBodyOverflow;
    }
  };
}

const MAX_WIDTH_MAP: Record<NonNullable<ModalProps['maxWidth']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidth,
  maxWidthClass,
  footer,
  preventClose = false,
  lightDismiss = true,
  printSurface = false,
  children,
}: ModalProps) {
  const tCommon = useTranslations('common');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingRef = useRef(false);
  const titleId = useId();
  const descId = useId();
  const resolvedMaxWidth = maxWidthClass ?? (maxWidth ? MAX_WIDTH_MAP[maxWidth] : 'max-w-lg');

  useEffect(() => {
    if (!open) return;
    return acquireBodyScrollLock();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      closingRef.current = false;
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      closingRef.current = true;
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open || !lightDismiss) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!preventClose && pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [open, lightDismiss, preventClose]);

  const handleCancel = (e: React.SyntheticEvent<HTMLDialogElement, Event>) => {
    e.preventDefault();
    if (preventClose || closingRef.current) {
      return;
    }
    closingRef.current = true;
    onClose();
  };

  const handleNativeClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    if (closingRef.current) {
      closingRef.current = false;
      return;
    }
    if (open && !preventClose) {
      onClose();
    }
  };

  const closedByMode = preventClose ? 'none' : lightDismiss ? 'any' : 'closerequest';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={subtitle ? descId : undefined}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      {...({ closedby: closedByMode } as Record<string, unknown>)}
      className={`
        m-auto w-[calc(100%-2rem)] ${resolvedMaxWidth}
        rounded-lg border border-surface-200 bg-white p-0 text-surface-900 shadow-md
        max-h-[min(90dvh,48rem)] overflow-hidden overscroll-contain
        open:flex open:flex-col open:animate-scale-in
        ${printSurface ? 'print-dialog-surface' : ''}
      `}
    >
      <div className={`flex items-start justify-between gap-4 border-b border-surface-200 px-5 py-4 bg-white shrink-0 ${printSurface ? 'no-print' : ''}`}>
        <div className="min-w-0">
          <h2
            id={titleId}
            className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2"
          >
            {icon && <span className="text-primary-600 shrink-0" aria-hidden="true">{icon}</span>}
            <span>{title}</span>
          </h2>
          {subtitle && (
            <p id={descId} className="text-[13px] text-surface-500 mt-1 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (!preventClose) onClose();
          }}
          disabled={preventClose}
          aria-label={tCommon('closeDialog')}
          className="inline-flex items-center justify-center w-11 h-11 -me-2 -mt-1.5 rounded-md text-surface-500 hover:text-surface-800 hover:bg-surface-100 transition-colors disabled:opacity-50"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto flex-1 min-h-0 overscroll-contain">{children}</div>

      {footer && (
        <div className={`px-5 py-4 border-t border-surface-200 bg-surface-50 flex flex-wrap items-center justify-end gap-3 shrink-0 ${printSurface ? 'no-print' : ''}`}>
          {footer}
        </div>
      )}
    </dialog>
  );
}
