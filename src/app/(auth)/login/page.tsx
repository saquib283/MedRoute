'use client';

import { useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { translateApiError } from '@/lib/i18n/format';
import { Input } from '@/components/ui/Input';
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
  const [totpQrCode, setTotpQrCode] = useState('');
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
        setTotpQrCode(data.data.qrCodeDataUrl || '');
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

      try {
        if (rememberEmail && email.trim()) {
          window.localStorage.setItem('afzal_remembered_email', email.trim());
        } else {
          window.localStorage.removeItem('afzal_remembered_email');
        }
      } catch {
        // Ignore storage write errors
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

  const handleCopyText = (text: string, onSuccess: () => void) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error(tErrors('INTERNAL_ERROR'));
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        onSuccess();
      })
      .catch(() => {
        toast.error(tErrors('INTERNAL_ERROR'));
      });
  };

  return (
    <div className="space-y-5">
      {/* STEP 1: Credentials */}
      {step === 'credentials' && (
        <div className="space-y-4 sm:space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl leading-tight font-bold tracking-[-0.02em] text-surface-900">
              {t('title')}
            </h1>
            <p className="text-sm text-surface-600 leading-snug">
              {t('subtitle')}
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3.5">
            {reasonNotice && (
              <div
                role="status"
                className="bg-warning-50 border border-warning-200 text-warning-900 px-3.5 py-3 rounded-md text-[13px] leading-snug flex items-start gap-2.5 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t(reasonNotice)}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 px-3.5 py-3 rounded-md text-[13px] leading-snug flex items-start gap-2.5 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Input
              id="login-email"
              label={t('emailLabel')}
              type="email"
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              icon={<Mail className="w-4 h-4" />}
            />

            <Input
              id="login-password"
              label={t('passwordLabel')}
              type={showPassword ? 'text' : 'password'}
              placeholder={t('passwordPlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              icon={<Lock className="w-4 h-4" />}
              endAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="w-11 h-11 flex items-center justify-center text-surface-500 hover:text-surface-800 transition-colors rounded-md"
                  aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="min-h-[44px] inline-flex items-center gap-2.5 cursor-pointer select-none text-[13px] text-surface-600 hover:text-surface-900 transition-colors">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-surface-400 accent-primary-600 text-primary-600 cursor-pointer"
                />
                <span>{t('rememberEmailShort')}</span>
              </label>

              <Link
                href="/forgot-password"
                className="min-h-[44px] inline-flex items-center px-1 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors rounded-md"
              >
                {t('forgotPassword')}
              </Link>
            </div>

            <Button type="submit" fullWidth isLoading={isLoading} size="lg">
              <span>{t('signInButton')}</span>
              {!isLoading && (
                <ArrowRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
              )}
            </Button>
          </form>

          <div className="border-t border-surface-200 pt-3 flex items-center justify-center gap-2 text-xs text-surface-500">
            <ShieldCheck className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{tShell('securityBadge')}</span>
          </div>
        </div>
      )}

      {/* STEP 2: 2FA TOTP Verification */}
      {step === '2fa' && (
        <div className="space-y-5 animate-fade-in">
          <div className="w-10 h-10 bg-surface-100 border border-surface-200 rounded-md flex items-center justify-center text-primary-600">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">{t('twoFaTitle')}</h1>
            <p className="text-sm text-surface-600 mt-1">
              {t('twoFaSubtitle')}
            </p>
          </div>

          <form onSubmit={handle2FAVerify} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="totp-verify-input" className="block text-xs font-semibold text-surface-600">
                {t('twoFaCodeLabel')}
              </label>
              <input
                id="totp-verify-input"
                type="text"
                inputMode="numeric"
                placeholder="000000"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                autoFocus
                autoComplete="one-time-code"
                className="w-full min-h-[44px] h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-white border border-surface-400 hover:border-surface-600 rounded-md focus:border-primary-600 transition-colors tabular-nums placeholder:text-surface-500"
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
              className="min-h-11 px-3 text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors mx-auto flex items-center justify-center gap-1.5 rounded-md"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
              <span>{t('backToSignIn')}</span>
            </button>
          </form>
        </div>
      )}

      {/* STEP 3: 2FA Setup Form */}
      {step === '2fa-setup' && (
        <div className="space-y-5 animate-fade-in">
          <div className="w-10 h-10 bg-warning-50 border border-warning-200 rounded-md flex items-center justify-center text-warning-700">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-surface-900">{t('twoFaSetupTitle')}</h1>
            <p className="text-sm text-surface-600 mt-1 leading-relaxed">
              {t('twoFaSetupSubtitle')}
            </p>
          </div>

          {isFetchingSecret ? (
            <div role="status" className="flex flex-col items-center justify-center py-6 gap-2">
              <div
                aria-hidden="true"
                className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
              />
              <p className="text-sm text-surface-600 font-medium">{t('generatingSecret')}</p>
            </div>
          ) : !totpSecret && error ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>

              <Button type="button" fullWidth size="lg" onClick={() => void fetch2FASecret()}>
                Retry
              </Button>

              <button
                type="button"
                onClick={() => {
                  setStep('credentials');
                  setError('');
                  setTotpCode('');
                }}
                className="min-h-11 px-3 text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors mx-auto flex items-center justify-center gap-1.5 rounded-md"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                <span>{t('backToSignIn')}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handle2FAVerify} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
                >
                  <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {totpQrCode && (
                <div className="flex flex-col items-center gap-2.5 rounded-lg border border-surface-200 bg-surface-50 p-4 text-center">
                  <div className="inline-flex items-center justify-center rounded-md border border-surface-200 bg-white p-2.5 shadow-2xs">
                    <Image
                      src={totpQrCode}
                      alt={t('qrCodeAlt')}
                      width={184}
                      height={184}
                      unoptimized
                      className="block h-[184px] w-[184px]"
                    />
                  </div>
                  <p className="text-[13px] text-surface-600 leading-relaxed max-w-[30ch]">
                    {t('qrScanHint')}
                  </p>
                </div>
              )}

              {(totpSecret || totpUri) && (
                <details className="rounded-md border border-surface-200 bg-surface-50/60 group">
                  <summary className="cursor-pointer list-none min-h-11 px-3 flex items-center justify-between text-[13px] font-medium text-surface-700 hover:text-surface-900 select-none">
                    <span>{t('manualEntryHeading')}</span>
                    <span className="text-primary-700 font-semibold group-open:hidden">{t('show')}</span>
                    <span className="text-surface-500 font-medium hidden group-open:inline">{t('hide')}</span>
                  </summary>
                  <div className="space-y-3 border-t border-surface-200 p-3">
                    {totpSecret && (
                      <div className="space-y-1.5">
                        <label htmlFor="totp-secret-value" className="block text-xs font-semibold text-surface-600">
                          {t('secretKeyLabel')}
                        </label>
                        <p className="text-xs text-surface-600">
                          {t('secretKeyHint')}
                        </p>
                        <div className="bg-white border border-surface-200 p-2 rounded-md flex items-center justify-between gap-2">
                          <input
                            id="totp-secret-value"
                            type="text"
                            readOnly
                            value={totpSecret.replace(/(.{4})/g, '$1 ').trim()}
                            className="min-w-0 flex-1 bg-transparent px-1 font-mono text-[13px] tracking-wider text-surface-800 select-all"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(totpSecret, () => {
                                setCopied(true);
                                setTimeout(() => setCopied(false), 2000);
                              })
                            }
                            className="min-h-11 px-3 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors shrink-0 rounded-md"
                          >
                            {copied ? t('copied') : t('copy')}
                          </button>
                        </div>
                      </div>
                    )}

                    {totpUri && (
                      <div className="space-y-1.5">
                        <label htmlFor="totp-uri-value" className="block text-xs font-semibold text-surface-600">
                          {t('setupUriLabel')}
                        </label>
                        <div className="bg-white border border-surface-200 p-2 rounded-md flex items-center justify-between gap-2 text-[13px]">
                          <input
                            id="totp-uri-value"
                            type="text"
                            readOnly
                            value={totpUri}
                            className="min-w-0 flex-1 bg-transparent px-1 font-mono text-xs text-surface-700 truncate select-all"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(totpUri, () => {
                                setCopiedUri(true);
                                setTimeout(() => setCopiedUri(false), 2000);
                              })
                            }
                            className="min-h-11 px-3 text-[13px] font-medium text-primary-700 hover:text-primary-800 transition-colors shrink-0 rounded-md"
                          >
                            {copiedUri ? t('copied') : t('copyUri')}
                          </button>
                        </div>
                        <a
                          href={totpUri}
                          className="inline-flex items-center min-h-11 px-1 text-[13px] font-medium text-primary-700 hover:text-primary-800 underline"
                        >
                          {t('openAuthenticator')}
                        </a>
                      </div>
                    )}
                  </div>
                </details>
              )}

              <div className="space-y-1.5">
                <label htmlFor="totp-setup-input" className="block text-xs font-semibold text-surface-600">
                  {t('verifySetupCodeLabel')}
                </label>
                <input
                  id="totp-setup-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  className="w-full min-h-[44px] h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-white border border-surface-400 hover:border-surface-600 rounded-md focus:border-primary-600 transition-colors tabular-nums placeholder:text-surface-500"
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
                className="min-h-11 px-3 text-[13px] font-medium text-surface-600 hover:text-surface-900 transition-colors mx-auto flex items-center justify-center gap-1.5 rounded-md"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                <span>{t('backToSignIn')}</span>
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
