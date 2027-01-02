'use client';

/**
 * Afzal Healthcare — Accessible Native Modal Dialog
 * Refined institutional sheet: layered shadow, soft blurred backdrop, clean header
 * with optional tonal icon badge, thin scrollbar body, and calm pinned footer band.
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
    if (preventClose) {
      return;
    }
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
        modal-surface modal-shadow
        m-auto w-[calc(100%-2rem)] ${resolvedMaxWidth}
        rounded-xl border border-surface-200/90 bg-white p-0 text-surface-900
        max-h-[min(90dvh,52rem)] overflow-hidden overscroll-contain
        open:flex open:flex-col
        ${printSurface ? 'print-dialog-surface' : ''}
      `}
    >
      {/* Header */}
      <div
        className={`flex items-start justify-between gap-4 border-b border-surface-150 px-6 pt-5 pb-4 bg-white shrink-0 ${
          printSurface ? 'no-print' : ''
        }`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          {icon && (
            <div
              aria-hidden="true"
              className="w-9 h-9 rounded-lg bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shrink-0 mt-0.5"
            >
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-[17px] font-semibold tracking-[-0.02em] leading-[1.3] text-surface-900 text-balance"
            >
              {title}
            </h2>
            {subtitle && (
              <p
                id={descId}
                className="text-[13px] text-surface-500 mt-1 leading-[1.45]"
              >
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!preventClose) onClose();
          }}
          disabled={preventClose}
          aria-label={tCommon('closeDialog')}
          className="inline-flex items-center justify-center w-9 h-9 -me-1.5 -mt-0.5 rounded-lg text-surface-400 hover:text-surface-700 hover:bg-surface-100 active:bg-surface-150 transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="px-6 py-5 overflow-y-auto flex-1 min-h-0 overscroll-contain chat-scrollbar">
        {children}
      </div>

      {/* Pinned Footer */}
      {footer && (
        <div
          className={`px-6 py-3.5 border-t border-surface-150 bg-surface-50/70 flex flex-wrap items-center justify-end gap-2.5 shrink-0 ${
            printSurface ? 'no-print' : ''
          }`}
        >
          {footer}
        </div>
      )}
    </dialog>
  );
}
