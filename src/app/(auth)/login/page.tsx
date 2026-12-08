'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { toast } from '@/components/ui/Toast';
import {
  User,
  Briefcase,
  ShieldCheck,
  Building2,
  Stethoscope,
  Hotel as HotelIcon,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';

const SHOW_DEMO_ACCOUNTS =
  process.env.NODE_ENV !== 'production' ||
  process.env.NEXT_PUBLIC_ENABLE_DEMO_ACCOUNTS === 'true';

const DEMO_ACCOUNTS = [
  { roleKey: 'PATIENT', email: 'patient@afzalhealthcare.in', pass: 'Patient@123', icon: User },
  { roleKey: 'MANAGER', email: 'manager@afzalhealthcare.in', pass: 'Manager@123', icon: Briefcase },
  { roleKey: 'DOCTOR', email: 'doctor@afzalhealthcare.in', pass: 'Doctor@123', icon: Stethoscope },
  { roleKey: 'HOSPITAL', email: 'fortis.ips@mediroute.in', pass: 'Hospital@123', icon: Building2 },
  { roleKey: 'HOTEL', email: 'taj.concierge@afzalhealthcare.in', pass: 'Hotel@123', icon: HotelIcon },
  { roleKey: 'ADMIN', email: 'admin@afzalhealthcare.in', pass: 'Admin@123', icon: ShieldCheck },
];

export default function LoginPage() {
  const router = useRouter();
  const t = useTranslations('auth.login');
  const tEnums = useTranslations('enums');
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

  const fillDemoAccount = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError('');
  };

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
        <>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-surface-900 tracking-tight">{t('title')}</h2>
            <p className="text-sm text-surface-500">
              {t('subtitle')}
            </p>
          </div>

          {/* Developer / QA Demo Role Credentials Disclosure (non-production or explicitly enabled) */}
          {SHOW_DEMO_ACCOUNTS && (
            <details className="bg-surface-50 rounded-lg border border-surface-200 group">
              <summary className="cursor-pointer list-none min-h-11 px-3 py-2.5 flex items-center justify-between text-[13px] font-medium text-surface-700 select-none">
                <span>{t('demoAccountsHeading')}</span>
                <span className="text-primary-700 font-semibold group-open:hidden">{t('show')}</span>
                <span className="text-surface-500 font-medium hidden group-open:inline">{t('hide')}</span>
              </summary>
              <div className="px-3 pb-3 pt-1 border-t border-surface-200/70 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2">
                  {DEMO_ACCOUNTS.map((acc) => {
                    const IconComponent = acc.icon;
                    const isSelected = email === acc.email;
                    return (
                      <button
                        key={acc.roleKey}
                        type="button"
                        onClick={() => fillDemoAccount(acc.email, acc.pass)}
                        className={`min-h-11 px-1.5 sm:px-2.5 py-1.5 rounded-md text-[13px] font-medium border transition-colors flex items-center justify-center gap-1 sm:gap-1.5 ${
                          isSelected
                            ? 'bg-primary-600 text-white border-primary-600'
                            : 'bg-white text-surface-700 hover:bg-surface-100 border-surface-300'
                        }`}
                      >
                        <IconComponent className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{localizeEnumLabel(acc.roleKey, tEnums, 'role')}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            {reasonNotice && (
              <div
                role="status"
                className="bg-warning-50 border border-warning-200 text-warning-900 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t(reasonNotice)}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md text-sm flex items-start gap-2 animate-slide-down"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Input
              label={t('emailLabel')}
              type="email"
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              icon={<Mail className="w-4 h-4" />}
            />

            <div className="relative">
              <Input
                label={t('passwordLabel')}
                type={showPassword ? 'text' : 'password'}
                placeholder={t('passwordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                icon={<Lock className="w-4 h-4" />}
                className="pe-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute end-0 bottom-0 w-11 h-11 flex items-center justify-center text-surface-500 hover:text-surface-800 transition-colors"
                aria-label={showPassword ? t('hidePassword') : t('showPassword')}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between text-[13px] pt-0.5">
              <label className="min-h-11 inline-flex items-center gap-2 cursor-pointer font-medium text-surface-600">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-surface-400 bg-white text-primary-600 focus:ring-primary-500 focus:ring-offset-0"
                />
                <span>{t('rememberEmail')}</span>
              </label>
              <Link
                href="/forgot-password"
                className="min-h-11 inline-flex items-center font-medium text-primary-700 hover:text-primary-800 transition-colors"
              >
                {t('forgotPassword')}
              </Link>
            </div>

            <Button type="submit" fullWidth isLoading={isLoading} size="lg">
              {t('signInButton')}
            </Button>

            <p className="text-sm text-center text-surface-600 pt-1">
              {t('newPatientPrompt')}{' '}
              <Link href="/register" className="font-medium text-primary-700 hover:text-primary-800 transition-colors">
                {t('createAccount')}
              </Link>
            </p>

            <div className="bg-surface-50 border border-surface-200 rounded-lg p-3">
              <Link
                href="/inquiry"
                className="min-h-11 flex items-center justify-between gap-2 text-[13px] font-medium text-surface-700 hover:text-primary-700 transition-colors"
              >
                <span className="leading-relaxed">
                  {t('inquiryPrompt')}{' '}
                  <span className="text-primary-700 font-semibold">
                    {t('inquiryCta')}
                  </span>
                </span>
              </Link>
            </div>
          </form>
        </>
      )}

      {/* STEP 2: 2FA TOTP Verification */}
      {step === '2fa' && (
        <div className="space-y-5 animate-fade-in">
          <div className="w-10 h-10 bg-surface-100 border border-surface-200 rounded-lg flex items-center justify-center text-primary-600">
            <ShieldCheck className="w-5 h-5" />
          </div>

          <div>
            <h2 className="text-xl font-semibold text-surface-900 tracking-tight">{t('twoFaTitle')}</h2>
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
                className="w-full h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-white border border-surface-400 rounded-md focus:outline-none focus:border-primary-600 transition-colors tabular-nums"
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
          <div className="w-10 h-10 bg-warning-50 border border-warning-200 rounded-lg flex items-center justify-center text-warning-700">
            <ShieldCheck className="w-5 h-5" />
          </div>

          <div>
            <h2 className="text-xl font-semibold text-surface-900 tracking-tight">{t('twoFaSetupTitle')}</h2>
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
                  className="w-full h-12 text-center text-xl font-mono tracking-[0.4em] font-semibold bg-white border border-surface-400 rounded-md focus:outline-none focus:border-primary-600 transition-colors tabular-nums"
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
