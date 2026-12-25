import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { FileQuestion, ArrowLeft } from 'lucide-react';

export default async function NotFound() {
  const t = await getTranslations('common.notFound');

  return (
    <main
      id="main-content"
      className="min-h-screen bg-surface-50 flex items-center justify-center px-4 py-12"
    >
      <div className="w-full max-w-md bg-white border border-surface-200 rounded-lg shadow-2xs p-6 sm:p-8 text-center space-y-5">
        <div
          className="w-12 h-12 rounded-md bg-primary-50 border border-primary-200 text-primary-700 flex items-center justify-center mx-auto"
          aria-hidden="true"
        >
          <FileQuestion className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 tabular-nums">
            {t('code')}
          </p>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-sm text-surface-600 leading-relaxed">
            {t('description')}
          </p>
        </div>

        <div className="pt-2">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('backHome')}</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
