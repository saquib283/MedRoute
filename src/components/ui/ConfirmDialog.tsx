'use client';

/**
 * Afzal Healthcare — Confirmation Dialog
 * Matches Modal.tsx institutional sheet: layered shadow, blurred backdrop,
 * clean tonal icon badge, optional hairline details well, and dedicated footer band.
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
      ? 'bg-danger-600 hover:bg-danger-700 text-white border border-danger-700/20 shadow-2xs'
      : variant === 'primary'
      ? 'bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 shadow-2xs'
      : 'bg-warning-600 hover:bg-warning-700 text-white border border-warning-700/20 shadow-2xs';

  const iconTone =
    variant === 'danger'
      ? 'bg-danger-50 text-danger-600 ring-1 ring-danger-200/70'
      : variant === 'primary'
      ? 'bg-primary-50 text-primary-700 ring-1 ring-primary-200/70'
      : 'bg-warning-50 text-warning-700 ring-1 ring-warning-200/70';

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
      className="modal-surface modal-shadow m-auto w-[calc(100%-2rem)] max-w-md max-h-[min(90dvh,34rem)] overflow-hidden overscroll-contain rounded-xl border border-surface-200/90 bg-white p-0 text-surface-900 open:flex open:flex-col"
    >
      <div className="px-6 pt-6 pb-5 space-y-4 overflow-y-auto chat-scrollbar">
        <div className="flex items-start gap-4">
          <div
            aria-hidden="true"
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${iconTone}`}
          >
            {variant === 'primary' ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0 flex-1 pt-0.5">
            <h2
              id={titleId}
              className="text-[17px] font-semibold tracking-[-0.02em] leading-[1.3] text-surface-900 text-balance"
            >
              {title}
            </h2>
            <p
              id={descId}
              className="text-[13.5px] text-surface-600 mt-1.5 leading-relaxed"
            >
              {message}
            </p>
          </div>
        </div>

        {details && details.length > 0 && (
          <dl className="rounded-lg bg-surface-50/80 border border-surface-200/80 px-4 divide-y divide-surface-200/70 text-[13px]">
            {details.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className="py-2.5 flex items-baseline justify-between gap-4"
              >
                <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500 shrink-0">
                  {item.label}
                </dt>
                <dd className="text-surface-900 font-semibold tabular-nums text-end break-words">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="px-6 py-3.5 border-t border-surface-150 bg-surface-50/70 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
        <button
          ref={cancelBtnRef}
          type="button"
          autoFocus
          onClick={onCancel}
          disabled={loading}
          className="min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 hover:border-surface-400 active:scale-[0.97] motion-reduce:active:scale-100 transition-[background-color,border-color,color,transform] duration-150 disabled:opacity-50"
        >
          {cancelLabel ?? tActions('cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-semibold active:scale-[0.97] motion-reduce:active:scale-100 transition-[background-color,border-color,color,transform] duration-150 disabled:opacity-50 ${confirmColor}`}
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
          <span>{loading ? tActions('processing') : (confirmLabel ?? tActions('confirm'))}</span>
        </button>
      </div>
    </dialog>
  );
}
