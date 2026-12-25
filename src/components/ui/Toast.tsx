'use client';

/**
 * Afzal Healthcare — Modern Toast Notification System
 * Global toast with Zustand store. Supports success, error, warning, info, and secure API error abstraction.
 */

import React, { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useTranslations } from 'next-intl';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  X,
} from 'lucide-react';

// ─── Types ──────────────────────────────────────────────────────────

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title?: string;
  duration?: number;
}

export interface ToastItemData {
  id: string;
  title?: string;
  message: string;
  variant: ToastVariant;
  duration: number;
}

interface ToastStore {
  toasts: ToastItemData[];
  addToast: (message: string, variant?: ToastVariant, options?: ToastOptions) => void;
  removeToast: (id: string) => void;
}

// ─── Store ──────────────────────────────────────────────────────────

let counter = 0;

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  addToast: (message, variant = 'success', options = {}) => {
    const id = `toast-${++counter}-${Date.now()}`;
    const duration = options.duration ?? 4500;
    const title = options.title;

    set((state) => ({
      // Limit visible toasts to 4 max
      toasts: [...state.toasts.slice(-3), { id, title, message, variant, duration }],
    }));
  },
  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));

// ─── Security Error Sanitizer ────────────────────────────────────────

const INTERNAL_ERROR_PATTERNS = [
  /prisma/i,
  /mysql/i,
  /mariadb/i,
  /postgres/i,
  /syntax\s+error/i,
  /econnrefused/i,
  /fatal/i,
  /uncaught/i,
  /stack\s+trace/i,
  /at\s+[a-z0-9_$./]+\:[0-9]+/i,
  /select\s+.*from/i,
  /insert\s+into/i,
  /update\s+.*set/i,
  /delete\s+from/i,
  /table\s+.*doesn't\s+exist/i,
  /column\s+.*not\s+found/i,
];

/**
 * Sanitizes an error message to prevent leaking internal database schemas,
 * query syntax, or server tracebacks to end users.
 */
export function sanitizeErrorMessage(rawMessage: string, fallback = 'An unexpected error occurred. Please try again.'): string {
  if (!rawMessage || typeof rawMessage !== 'string') {
    return fallback;
  }

  const isSensitive = INTERNAL_ERROR_PATTERNS.some((pattern) => pattern.test(rawMessage));
  if (isSensitive) {
    return 'A secure processing issue occurred. Please try again or contact support.';
  }

  // Truncate overly long error strings for UI safety
  if (rawMessage.length > 250) {
    return rawMessage.slice(0, 247) + '...';
  }

  return rawMessage;
}

// ─── Convenience Helpers ────────────────────────────────────────────

export const toast = {
  success: (msg: string, titleOrOpts?: string | ToastOptions, duration?: number) => {
    const opts: ToastOptions = typeof titleOrOpts === 'string' ? { title: titleOrOpts, duration } : (titleOrOpts || {});
    useToastStore.getState().addToast(msg, 'success', opts);
  },
  error: (msg: string, titleOrOpts?: string | ToastOptions, duration?: number) => {
    const opts: ToastOptions = typeof titleOrOpts === 'string' ? { title: titleOrOpts, duration } : (titleOrOpts || {});
    const cleanMsg = sanitizeErrorMessage(msg, 'An error occurred while processing your request.');
    useToastStore.getState().addToast(cleanMsg, 'error', opts);
  },
  warning: (msg: string, titleOrOpts?: string | ToastOptions, duration?: number) => {
    const opts: ToastOptions = typeof titleOrOpts === 'string' ? { title: titleOrOpts, duration } : (titleOrOpts || {});
    useToastStore.getState().addToast(msg, 'warning', opts);
  },
  info: (msg: string, titleOrOpts?: string | ToastOptions, duration?: number) => {
    const opts: ToastOptions = typeof titleOrOpts === 'string' ? { title: titleOrOpts, duration } : (titleOrOpts || {});
    useToastStore.getState().addToast(msg, 'info', opts);
  },
  /**
   * Helper to handle API response error objects or catches cleanly with security abstraction
   */
  apiError: (errorObj: unknown, fallback = 'Action failed. Please try again.', title = 'Request Error') => {
    let msg = fallback;
    if (typeof errorObj === 'string') {
      msg = errorObj;
    } else if (errorObj && typeof errorObj === 'object') {
      const err = errorObj as { error?: string | { message?: unknown }; message?: unknown };
      if (err.error && typeof err.error === 'object' && typeof err.error.message === 'string') {
        msg = err.error.message;
      } else if (typeof err.error === 'string') {
        msg = err.error;
      } else if (typeof err.message === 'string') {
        msg = err.message;
      }
    }

    const safeMessage = sanitizeErrorMessage(msg, fallback);
    useToastStore.getState().addToast(safeMessage, 'error', { title, duration: 5500 });
  },
};

// ─── Variant Design Metadata ────────────────────────────────────────

const VARIANT_CONFIG: Record<
  ToastVariant,
  {
    bg: string;
    border: string;
    text: string;
    titleColor: string;
    iconBg: string;
    progressColor: string;
    IconComponent: React.ComponentType<{ className?: string }>;
    defaultTitle: string;
  }
> = {
  success: {
    bg: 'bg-white',
    border: 'border-surface-200 shadow-md',
    text: 'text-surface-600',
    titleColor: 'text-surface-900 font-semibold',
    iconBg: 'bg-success-50 text-success-600 border border-success-200',
    progressColor: 'bg-success-600',
    IconComponent: CheckCircle2,
    defaultTitle: 'Success',
  },
  error: {
    bg: 'bg-white',
    border: 'border-surface-200 shadow-md',
    text: 'text-surface-600',
    titleColor: 'text-surface-900 font-semibold',
    iconBg: 'bg-danger-50 text-danger-600 border border-danger-200',
    progressColor: 'bg-danger-600',
    IconComponent: XCircle,
    defaultTitle: 'Error',
  },
  warning: {
    bg: 'bg-white',
    border: 'border-surface-200 shadow-md',
    text: 'text-surface-600',
    titleColor: 'text-surface-900 font-semibold',
    iconBg: 'bg-warning-50 text-warning-600 border border-warning-200',
    progressColor: 'bg-warning-500',
    IconComponent: AlertTriangle,
    defaultTitle: 'Warning',
  },
  info: {
    bg: 'bg-white',
    border: 'border-surface-200 shadow-md',
    text: 'text-surface-600',
    titleColor: 'text-surface-900 font-semibold',
    iconBg: 'bg-info-50 text-info-600 border border-info-200',
    progressColor: 'bg-info-600',
    IconComponent: Info,
    defaultTitle: 'Notice',
  },
};

// ─── Single Toast Item ──────────────────────────────────────────────

function ToastCard({ t }: { t: ToastItemData }) {
  const removeToast = useToastStore((s) => s.removeToast);
  const tCommon = useTranslations('common');
  const config = VARIANT_CONFIG[t.variant];
  const Icon = config.IconComponent;
  const fallbackTitle = tCommon(`toastTitles.${t.variant}`);
  const [isPaused, setIsPaused] = useState(false);
  const remainingRef = useRef(t.duration);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (isPaused) return;
    startedAtRef.current = Date.now();
    const timer = setTimeout(() => {
      removeToast(t.id);
    }, Math.max(0, remainingRef.current));

    return () => {
      clearTimeout(timer);
      if (startedAtRef.current > 0) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      }
    };
  }, [t.id, isPaused, removeToast]);

  const ariaRole = t.variant === 'error' || t.variant === 'warning' ? 'alert' : 'status';

  return (
    <div
      className={`
        relative overflow-hidden group
        flex items-start gap-3 p-3.5 rounded-lg border
        transition-opacity duration-200 motion-reduce:transition-none
        w-[340px] sm:w-[380px] max-w-full
        ${config.bg} ${config.border}
      `}
      role={ariaRole}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
    >
      {/* Accent Icon Badge */}
      <div className={`p-1.5 rounded-md shrink-0 mt-0.5 ${config.iconBg}`} aria-hidden="true">
        <Icon className="w-4 h-4" />
      </div>

      {/* Message Content */}
      <div className="flex-1 pe-2 min-w-0">
        <p className={`text-sm font-semibold ${config.titleColor}`}>
          {t.title || fallbackTitle}
        </p>
        <p className={`text-sm font-medium leading-relaxed mt-0.5 break-words ${config.text}`}>
          {t.message}
        </p>
      </div>

      {/* Dismiss Button */}
      <button
        type="button"
        onClick={() => removeToast(t.id)}
        className="relative shrink-0 inline-flex items-center justify-center w-8 h-8 after:content-[''] after:absolute after:-inset-1.5 text-surface-500 hover:text-surface-700 hover:bg-surface-100 rounded-md transition-colors"
        aria-label={tCommon('dismissNotification')}
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>

      {/* Auto-dismiss Animated Progress Bar */}
      <div className="absolute bottom-0 start-0 end-0 h-1 bg-surface-100/60 overflow-hidden" aria-hidden="true">
        <div
          className={`h-full ${config.progressColor} motion-reduce:animate-none`}
          style={{
            animation: `shrink-progress ${t.duration}ms linear forwards`,
            animationPlayState: isPaused ? 'paused' : 'running',
          }}
        />
      </div>
    </div>
  );
}

// ─── Toast Container Component ──────────────────────────────────────

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);

  if (toasts.length === 0) return null;

  const politeToasts = toasts.filter((t) => t.variant !== 'error' && t.variant !== 'warning');
  const assertiveToasts = toasts.filter((t) => t.variant === 'error' || t.variant === 'warning');

  return (
    <div className="fixed top-5 end-5 z-[99999] flex flex-col gap-3 pointer-events-auto max-w-[calc(100vw-2.5rem)]">
      {assertiveToasts.length > 0 && (
        <div aria-live="assertive" aria-atomic="false" className="flex flex-col gap-3">
          {assertiveToasts.map((t) => (
            <ToastCard key={t.id} t={t} />
          ))}
        </div>
      )}
      {politeToasts.length > 0 && (
        <div aria-live="polite" aria-atomic="false" className="flex flex-col gap-3">
          {politeToasts.map((t) => (
            <ToastCard key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
