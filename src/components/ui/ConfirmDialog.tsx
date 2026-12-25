'use client';

/**
 * Afzal Healthcare — Confirmation Dialog
 * Restrained native <dialog> confirmation with 8px panel radius and 6px buttons.
 */

import React, { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { acquireBodyScrollLock } from './Modal';

export interface ConfirmDialogDetail {
  label: string;
  value: string;
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  details?: ConfirmDialogDetail[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  details,
  confirmLabel,
  cancelLabel,
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const tActions = useTranslations('common.actions');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const closingRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    return acquireBodyScrollLock();
  }, [open]);

  const confirmColor =
    variant === 'danger'
      ? 'bg-danger-600 hover:bg-danger-700 text-white'
      : variant === 'primary'
      ? 'bg-primary-600 hover:bg-primary-700 text-white'
      : 'bg-warning-600 hover:bg-warning-700 text-white';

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
      cancelBtnRef.current?.focus();
    } else if (dialog.open) {
      closingRef.current = true;
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        e.preventDefault();
        if (loading) {
          return;
        }
        onCancel();
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = '';
        }
        if (closingRef.current) {
          closingRef.current = false;
          return;
        }
        if (open && !loading) {
          onCancel();
        }
      }}
      {...({ closedby: loading ? 'none' : 'closerequest' } as Record<string, unknown>)}
      className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[min(90dvh,32rem)] overflow-y-auto overscroll-contain rounded-lg border border-surface-200 bg-white p-0 text-surface-900 shadow-md open:animate-scale-in"
    >
      <div className="p-5 space-y-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${
              variant === 'danger'
                ? 'bg-danger-50 text-danger-600 border border-danger-200'
                : variant === 'primary'
                ? 'bg-primary-50 text-primary-600 border border-primary-200'
                : 'bg-warning-50 text-warning-700 border border-warning-200'
            }`}
          >
            {variant === 'primary' ? (
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
              {title}
            </h2>
            <p id={descId} className="text-sm text-surface-600 mt-1.5 leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        {details && details.length > 0 && (
          <dl className="border-y border-surface-200 divide-y divide-surface-100 text-sm">
            {details.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className="py-2.5 flex items-baseline justify-between gap-4"
              >
                <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 shrink-0">{item.label}</dt>
                <dd className="text-surface-900 font-semibold tabular-nums text-end break-words">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
          <button
            ref={cancelBtnRef}
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={loading}
            className="min-h-[44px] px-4 py-2 rounded-md text-sm font-medium bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 active:scale-[0.97] motion-reduce:active:scale-100 transition-[background-color,border-color,color,transform] duration-150 disabled:opacity-50"
          >
            {cancelLabel ?? tActions('cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md text-sm font-medium active:scale-[0.97] motion-reduce:active:scale-100 transition-[background-color,border-color,color,transform] duration-150 disabled:opacity-50 ${confirmColor}`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
            <span>{loading ? tActions('processing') : (confirmLabel ?? tActions('confirm'))}</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
