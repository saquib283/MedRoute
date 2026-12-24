'use client';

/**
 * Afzal Healthcare — Forgot Password Page
 * OTP-based password reset flow.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ArrowLeft, CheckCircle2, Eye, EyeOff } from 'lucide-react';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth.forgotPassword');
  const tErrors = useTranslations('errors');
  const [step, setStep] = useState<'email' | 'otp' | 'success'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleRequestOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();

      if (!data.success) {
        setError(translateApiError(data.error, tErrors, t('sendFailed')));
        return;
      }

      setStep('otp');
    } catch {
      setError(t('networkError'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, newPassword }),
      });
      const data = await res.json();

      if (!data.success) {
        setError(translateApiError(data.error, tErrors, t('resetFailed')));
        return;
      }

      setStep('success');
    } catch {
      setError(t('networkError'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {step === 'email' && (
        <>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">{t('title')}</h1>
            <p className="text-sm text-surface-500">
              {t('subtitle')}
            </p>
          </div>

          <form onSubmit={handleRequestOTP} className="space-y-4">
            <Input
              label={t('emailLabel')}
              type="email"
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />

            {error && (
              <div role="alert" className="bg-danger-50 border border-danger-200 rounded-md px-3.5 py-3 text-xs text-danger-800 animate-slide-down">
                {error}
              </div>
            )}

            <Button type="submit" fullWidth isLoading={isLoading} size="lg">
              {t('sendCode')}
            </Button>
          </form>
        </>
      )}

      {step === 'otp' && (
        <>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">{t('otpTitle')}</h1>
            <p className="text-sm text-surface-500">
              {t('otpSubtitle', { email })}
            </p>
          </div>

          <form onSubmit={handleResetPassword} className="space-y-4">
            <Input
              label={t('codeLabel')}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('otpPlaceholder')}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              maxLength={6}
              className="text-center text-lg tracking-[0.4em] font-mono tabular-nums"
            />

            <Input
              label={t('newPasswordLabel')}
              type={showPassword ? 'text' : 'password'}
              placeholder={t('passwordPlaceholder')}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              autoComplete="new-password"
              helperText={t('passwordHelper')}
              endAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="w-11 h-11 flex items-center justify-center text-surface-500 hover:text-surface-800 transition-colors rounded-md"
                  aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              }
            />

            {error && (
              <div role="alert" className="bg-danger-50 border border-danger-200 rounded-md px-3.5 py-3 text-xs text-danger-800 animate-slide-down">
                {error}
              </div>
            )}

            <Button type="submit" fullWidth isLoading={isLoading} size="lg">
              {t('resetButton')}
            </Button>
          </form>
        </>
      )}

      {step === 'success' && (
        <div className="space-y-4">
          <div className="w-10 h-10 bg-success-50 border border-success-200 rounded-md flex items-center justify-center text-success-700">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">{t('successHeading')}</h1>
            <p className="text-sm text-surface-500">
              {t('successSubtext')}
            </p>
          </div>
          <div className="pt-1">
            <Link
              href="/login"
              className="w-full min-h-[44px] px-6 py-3 text-base font-medium rounded-md inline-flex items-center justify-center gap-2 bg-primary-600 text-white hover:bg-primary-700 border border-primary-700/20 shadow-2xs transition-colors"
            >
              {t('backToLogin')}
            </Link>
          </div>
        </div>
      )}

      {step !== 'success' && (
        <div className="pt-1 border-t border-surface-100">
          <Link
            href="/login"
            className="min-h-11 inline-flex items-center gap-1.5 text-xs font-medium text-surface-600 hover:text-surface-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" /> {t('backToLogin')}
          </Link>
        </div>
      )}
    </div>
  );
}
