'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
  reset: () => void;
}) {
  const t = useTranslations('common.errorBoundary');

  useEffect(() => {
    console.error('[AppErrorBoundary]', error.digest ?? error.name);
  }, [error]);

  return (
    <main
      id="main-content"
      className="min-h-screen bg-surface-50 flex items-center justify-center px-4 py-12"
    >
      <div className="w-full max-w-md bg-white border border-surface-200 rounded-lg shadow-2xs p-6 sm:p-8 text-center space-y-5">
        <div
          className="w-12 h-12 rounded-md bg-danger-50 border border-danger-200 text-danger-600 flex items-center justify-center mx-auto"
          aria-hidden="true"
        >
          <AlertTriangle className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-sm text-surface-600 leading-relaxed">
            {t('description')}
          </p>
          {error.digest && (
            <p className="text-xs text-surface-500 font-mono tabular-nums pt-1">
              {t('referenceLabel')}: {error.digest}
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>{t('retry')}</span>
          </button>
          <Link
            href="/login"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 text-sm font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('goHome')}</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
