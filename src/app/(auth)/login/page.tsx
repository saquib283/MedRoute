'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import {
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Loader2,
} from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const t = useTranslations('auth.login');
  const tShell = useTranslations('auth.shell');
  const tErrors = useTranslations('errors');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState<'credentials' | '2fa' | '2fa-setup'>('credentials');
  const [totpCode, setTotpCode] = useState('');
  const [tempSessionId, setTempSessionId] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [totpUri, setTotpUri] = useState('');
  const [isFetchingSecret, setIsFetchingSecret] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [reasonNotice, setReasonNotice] = useState<'maintenanceNotice' | 'timeoutNotice' | 'expiredNotice' | ''>('');

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const savedEmail = window.localStorage.getItem('afzal_remembered_email');
        if (savedEmail) {
          setEmail(savedEmail);
          setRememberEmail(true);
        }
      } catch {
        // Ignore storage read errors
      }
      const reason = new URLSearchParams(window.location.search).get('reason');
      if (reason === 'maintenance') {
        setReasonNotice('maintenanceNotice');
      } else if (reason === 'timeout') {
        setReasonNotice('timeoutNotice');
      } else if (reason === 'expired') {
        setReasonNotice('expiredNotice');
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!data.success) {
        const errMsg = translateApiError(
          data.error,
          tErrors,
          tErrors('INVALID_CREDENTIALS')
        );
        setError(errMsg);
        toast.error(errMsg);
        return;
      }

      if (data.data.requires2FA) {
        setTempSessionId(data.data.tempSessionId);
        setStep('2fa');
        return;
      }

      if (data.data.requires2FASetup) {
        setTempSessionId(data.data.tempSessionId);
        setStep('2fa-setup');
        return;
      }

      const role = data.data.user.role;
      switch (role) {
        case 'PATIENT':
          router.push('/patient/dashboard');
          break;
        case 'DOCTOR':
          router.push('/doctor/dashboard');
          break;
        case 'HOSPITAL':
          router.push('/hospital/dashboard');
          break;
        case 'HOTEL':
          router.push('/hotel/dashboard');
          break;
        case 'MANAGER':
          router.push('/manager/dashboard');
          break;
        case 'ADMIN':
          router.push('/admin/dashboard');
          break;
        default:
          router.push('/login');
      }
      try {
        if (rememberEmail && email.trim()) {
          window.localStorage.setItem('afzal_remembered_email', email.trim());
        } else {
          window.localStorage.removeItem('afzal_remembered_email');
        }
      } catch {
        // Ignore storage write errors
      }
    } catch {
      const msg = tErrors('NETWORK_ERROR');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const fetch2FASecret = useCallback(async () => {
    setIsFetchingSecret(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/2fa/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempSessionId }),
      });
      const data = await res.json();
      if (data.success) {
        setTotpSecret(data.data.secret);
        setTotpUri(data.data.totpUri || '');
      } else {
        setError(translateApiError(data.error, tErrors, tErrors('INTERNAL_ERROR')));
      }
    } catch {
      setError(tErrors('NETWORK_ERROR'));
    } finally {
      setIsFetchingSecret(false);
    }
  }, [tempSessionId, tErrors]);

  useEffect(() => {
    if (step === '2fa-setup' && tempSessionId) {
      const timer = setTimeout(() => {
        void fetch2FASecret();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [step, tempSessionId, fetch2FASecret]);

  const handle2FAVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/2fa/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempSessionId, code: totpCode }),
      });

      const data = await res.json();

      if (!data.success) {
        setError(translateApiError(data.error, tErrors, tErrors('TOTP_INVALID')));
        return;
      }

      const role = data.data.user.role;
      switch (role) {
        case 'PATIENT':
          router.push('/patient/dashboard');
          break;
        case 'MANAGER':
          router.push('/manager/dashboard');
          break;
        case 'HOSPITAL':
          router.push('/hospital/dashboard');
          break;
        case 'HOTEL':
          router.push('/hotel/dashboard');
          break;
        case 'DOCTOR':
          router.push('/doctor/dashboard');
          break;
        case 'ADMIN':
          router.push('/admin/dashboard');
          break;
        default:
          router.push('/login');
      }
    } catch {
      setError(tErrors('NETWORK_ERROR'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* STEP 1: Credentials */}
      {step === 'credentials' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-50 border border-primary-100 text-primary-700 text-[11px] font-semibold tracking-wide">
              <span className="w-1.5 h-1.5 rounded-full bg-primary-500" aria-hidden="true" />
              <span>{tShell('portalBadge')}</span>
            </div>
            <div className="space-y-1.5">
              <h1 className="text-[26px] leading-tight font-semibold text-surface-900 tracking-[-0.02em]">
                {t('title')}
              </h1>
              <p className="text-sm text-surface-500 leading-relaxed">
                {t('subtitle')}
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {reasonNotice && (
              <div
                role="status"
                className="bg-warning-50 border border-warning-200/80 text-warning-900 px-3.5 py-3 rounded-xl text-[13px] leading-snug flex items-start gap-2.5 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t(reasonNotice)}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200/80 text-danger-800 px-3.5 py-3 rounded-xl text-[13px] leading-snug flex items-start gap-2.5 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-[13px] font-medium text-surface-700"
              >
                {t('emailLabel')}
              </label>
              <div className="relative group">
                <Mail
                  className="pointer-events-none w-4 h-4 text-surface-400 group-focus-within:text-primary-600 transition-colors absolute top-1/2 -translate-y-1/2 start-3.5"
                  aria-hidden="true"
                />
                <input
                  id="login-email"
                  type="email"
                  placeholder={t('emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  className="w-full h-12 ps-10 pe-4 text-sm text-surface-900 placeholder:text-surface-400 bg-surface-50/70 hover:bg-surface-50 focus:bg-white border border-surface-200 hover:border-surface-300 focus:border-primary-600 rounded-xl transition-all duration-150 focus:outline-none focus:ring-4 focus:ring-primary-500/12"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-medium text-surface-700"
                >
                  {t('passwordLabel')}
                </label>
                <Link
                  href="/forgot-password"
                  className="text-[12.5px] font-medium text-primary-700 hover:text-primary-800 transition-colors rounded px-0.5 py-0.5"
                >
                  {t('forgotPassword')}
                </Link>
              </div>
              <div className="relative group">
                <Lock
                  className="pointer-events-none w-4 h-4 text-surface-400 group-focus-within:text-primary-600 transition-colors absolute top-1/2 -translate-y-1/2 start-3.5"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('passwordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full h-12 ps-10 pe-12 text-sm text-surface-900 placeholder:text-surface-400 bg-surface-50/70 hover:bg-surface-50 focus:bg-white border border-surface-200 hover:border-surface-300 focus:border-primary-600 rounded-xl transition-all duration-150 focus:outline-none focus:ring-4 focus:ring-primary-500/12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="w-11 h-11 absolute top-1/2 -translate-y-1/2 end-0.5 flex items-center justify-center text-surface-400 hover:text-surface-700 transition-colors rounded-lg"
                  aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="pt-0.5">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-[13px] text-surface-600 hover:text-surface-800 transition-colors py-1">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-surface-300 accent-primary-600 text-primary-600 cursor-pointer"
                />
                <span>{t('rememberEmailShort')}</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="group w-full h-12 rounded-xl bg-gradient-to-b from-primary-600 to-primary-700 hover:from-primary-700 hover:to-primary-800 text-white text-sm font-semibold shadow-[0_8px_18px_-8px_rgba(20,108,98,0.55)] hover:shadow-[0_10px_22px_-8px_rgba(16,70,65,0.6)] transition-all duration-150 active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : null}
              <span>{t('signInButton')}</span>
              {!isLoading && (
                <ArrowRight
                  className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5 rtl-flip"
                  aria-hidden="true"
                />
              )}
            </button>
          </form>

          <div className="border-t border-surface-100 pt-4 flex items-center justify-center gap-2 text-xs text-surface-500">
            <ShieldCheck className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{tShell('securityBadge')}</span>
          </div>
        </div>
      )}

      {/* STEP 2: 2FA TOTP Verification */}
      {step === '2fa' && (
        <div className="space-y-5 animate-fade-in">
          <div className="w-10 h-10 bg-surface-100 border border-surface-200 rounded-md flex items-center justify-center text-primary-600">
            <ShieldCheck className="w-5 h-5" />
          </div>

          <div>
            <h1 className="text-xl font-semibold text-surface-900 tracking-tight">{t('twoFaTitle')}</h1>
            <p className="text-sm text-surface-500 mt-1">
              {t('twoFaSubtitle')}
            </p>
          </div>

          <form onSubmit={handle2FAVerify} className="space-y-4">
            {error && (
              <div className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down">
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="totp-verify-input" className="block text-[13px] font-medium text-surface-700">
                {t('twoFaCodeLabel')}
              </label>
              <input
                id="totp-verify-input"
                type="text"
                placeholder="000000"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                autoFocus
                autoComplete="one-time-code"
                className="w-full h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-surface-50/70 focus:bg-white border border-surface-200 hover:border-surface-300 rounded-xl focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary-500/12 transition-all tabular-nums"
                maxLength={6}
              />
            </div>

            <Button type="submit" fullWidth isLoading={isLoading} size="lg">
              {t('twoFaVerifyButton')}
            </Button>

            <button
              type="button"
              onClick={() => {
                setStep('credentials');
                setError('');
                setTotpCode('');
              }}
              className="min-h-11 px-3 text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors mx-auto flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {t('backToSignIn')}
            </button>
          </form>
        </div>
      )}

      {/* STEP 3: 2FA Setup Form */}
      {step === '2fa-setup' && (
        <div className="space-y-5 animate-fade-in">
          <div className="w-10 h-10 bg-warning-50 border border-warning-200 rounded-md flex items-center justify-center text-warning-700">
            <ShieldCheck className="w-5 h-5" />
          </div>

          <div>
            <h1 className="text-xl font-semibold text-surface-900 tracking-tight">{t('twoFaSetupTitle')}</h1>
            <p className="text-sm text-surface-500 mt-1 leading-relaxed">
              {t('twoFaSetupSubtitle')}
            </p>
          </div>

          {isFetchingSecret ? (
            <div className="flex flex-col items-center justify-center py-6 gap-2">
              <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-surface-500 font-medium">{t('generatingSecret')}</p>
            </div>
          ) : (
            <form onSubmit={handle2FAVerify} className="space-y-4">
              {error && (
                <div className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down">
                  <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {totpSecret && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-surface-700">{t('secretKeyLabel')}</label>
                  <p className="text-[13px] text-surface-500">
                    {t('secretKeyHint')}
                  </p>
                  <div className="bg-surface-50 border border-surface-200 p-3 rounded-md flex items-center justify-between font-mono text-[13px] tracking-wider text-surface-800">
                    <span className="select-all break-all pe-2">{totpSecret.replace(/(.{4})/g, '$1 ').trim()}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(totpSecret);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="min-h-11 px-3 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors shrink-0"
                    >
                      {copied ? t('copied') : t('copy')}
                    </button>
                  </div>
                </div>
              )}

              {totpUri && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-surface-700">{t('setupUriLabel')}</label>
                  <div className="bg-surface-50 border border-surface-200 p-3 rounded-md flex items-center justify-between gap-2 text-[13px]">
                    <a
                      href={totpUri}
                      className="font-mono text-primary-700 hover:text-primary-800 underline break-all"
                    >
                      {t('openAuthenticator')}
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(totpUri);
                        setCopiedUri(true);
                        setTimeout(() => setCopiedUri(false), 2000);
                      }}
                      className="min-h-11 px-3 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors shrink-0"
                    >
                      {copiedUri ? t('copied') : t('copyUri')}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="totp-setup-input" className="block text-[13px] font-medium text-surface-700">
                  {t('verifySetupCodeLabel')}
                </label>
                <input
                  id="totp-setup-input"
                  type="text"
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  className="w-full h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-surface-50/70 focus:bg-white border border-surface-200 hover:border-surface-300 rounded-xl focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary-500/12 transition-all tabular-nums"
                  maxLength={6}
                />
              </div>

              <Button type="submit" fullWidth isLoading={isLoading} size="lg">
                {t('verifyAndEnable2Fa')}
              </Button>

              <button
                type="button"
                onClick={() => {
                  setStep('credentials');
                  setError('');
                  setTotpCode('');
                }}
                className="min-h-11 px-3 text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors mx-auto flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t('backToSignIn')}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
