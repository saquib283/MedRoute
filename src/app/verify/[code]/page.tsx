'use client';

/**
 * Afzal Healthcare (MediRoute India) — Public Digital Certificate of Proof Verification Portal
 * Verifies authenticity of legal consents, treatment plan e-signatures, and cross-border authorizations.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import logoImg from '../../../../public/assets/logo.png';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PageLoader } from '@/components/ui/PageLoader';
import {
  ShieldCheck,
  CheckCircle2,
  Calendar,
  User,
  Printer,
  Globe2,
  Building2,
  AlertCircle,
  Hash,
  Search,
  RefreshCw,
} from 'lucide-react';

interface VerificationData {
  verificationCode: string;
  isValid: boolean;
  status: string;
  consentType: string;
  signerFullName: string;
  signerEmailMasked: string;
  signerRole: string;
  statement: string;
  documentHash: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddressMasked: string;
  geoCountry: string;
  signedAt: string;
  verifiedAt: string;
  issuer: {
    organization: string;
    jurisdiction: string;
    complianceStandard: string;
    registryUrl: string;
  };
}

export default function VerificationPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [lookupInput, setLookupInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<VerificationData | null>(null);
  const locale = useLocale();
  const tVerify = useTranslations('auth.verify');
  const tEnums = useTranslations('enums');
  const [error, setError] = useState('');
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const verifyCode = useCallback((targetCode: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError('');
    fetch(`/api/v1/legal/verify/${encodeURIComponent(targetCode)}`, {
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((json) => {
        if (!mountedRef.current || controller.signal.aborted) return;
        if (json.success && json.data?.verification) {
          setData(json.data.verification);
        } else {
          setData(null);
          setError(
            json.error?.message ||
              (typeof json.error === 'string'
                ? json.error
                : '__CERT_NOT_FOUND__')
          );
        }
      })
      .catch((err: unknown) => {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setData(null);
        setError('__REGISTRY_ERROR__');
      })
      .finally(() => {
        if (mountedRef.current && !controller.signal.aborted) {
          setLoading(false);
        }
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    params.then((p) => {
      if (cancelled || !mountedRef.current) return;
      setCode(p.code);
      setLookupInput(p.code);
      verifyCode(p.code);
    });
    return () => {
      cancelled = true;
    };
  }, [params, verifyCode]);

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lookupInput.trim().toUpperCase();
    if (!cleaned) return;
    if (cleaned === code.toUpperCase()) {
      verifyCode(cleaned);
    } else {
      router.push(`/verify/${encodeURIComponent(cleaned)}`);
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <div className="min-h-screen bg-surface-50 font-sans text-surface-900 pb-16">
      {/* Top Brand Bar */}
      <header className="bg-white border-b border-surface-200 print:hidden">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-h-11">
            <Image
              src={logoImg}
              alt="Afzal Healthcare (MediRoute India)"
              className="h-8 w-auto object-contain"
              priority
            />
          </Link>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <LanguageSwitcher variant="compact" />
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-success-50 text-success-700 text-xs font-semibold border border-success-200">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tVerify('officialRegistry')}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main id="main-content" className="max-w-3xl mx-auto px-4 sm:px-6 mt-8 space-y-6">
        {loading ? (
          <Card className="p-12 text-center bg-white border border-surface-200">
            <PageLoader compact label={tVerify('verifyingLoader')} />
            <p className="text-xs text-surface-500 font-mono">{code}</p>
          </Card>
        ) : error || !data ? (
          <Card className="p-8 text-center bg-white border border-danger-200 space-y-5">
            <div>
              <div className="w-12 h-12 rounded-md bg-danger-100 text-danger-600 flex items-center justify-center mx-auto mb-3">
                <AlertCircle className="w-6 h-6" aria-hidden="true" />
              </div>
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{tVerify('failedHeading')}</h1>
              <p className="text-sm text-surface-600 mt-1 max-w-md mx-auto">
                {error === '__CERT_NOT_FOUND__'
                  ? tVerify('certNotFound')
                  : error === '__REGISTRY_ERROR__'
                  ? tVerify('registryError')
                  : error}
              </p>
              <p className="text-xs text-surface-500 font-mono mt-2">{tVerify('codeChecked', { code })}</p>
            </div>

            <form
              onSubmit={handleManualLookup}
              className="max-w-md mx-auto flex flex-col sm:flex-row items-stretch sm:items-end gap-2 text-start pt-2 border-t border-surface-100"
            >
              <div className="flex-1">
                <Input
                  label={tVerify('verifyAnotherLabel')}
                  placeholder={tVerify('searchPlaceholder')}
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  icon={<Search className="w-4 h-4" />}
                />
              </div>
              <Button type="submit" size="sm" className="shrink-0">
                {tVerify('verifyCodeBtn')}
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => verifyCode(code)}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tVerify('retryLookup')}</span>
              </Button>
              <Link
                href="/"
                className="inline-flex items-center justify-center min-h-11 px-4 rounded-md bg-white border border-surface-400 text-xs font-medium text-surface-700 hover:bg-surface-50 transition-colors"
              >
                {tVerify('returnHome')}
              </Link>
            </div>
          </Card>
        ) : (
          <div className="space-y-6">
            {/* Verification Banner Card */}
            <Card
              className={`bg-white border p-6 sm:p-8 rounded-lg shadow-sm space-y-6 ${
                data.isValid ? 'border-success-500' : 'border-danger-500'
              }`}
            >
              {/* Certificate Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
                      {tVerify('certificateTitle')}
                    </h1>
                    {data.isValid ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-success-50 text-success-700 text-xs font-semibold border border-success-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-success-600" aria-hidden="true" />
                        <span>{tVerify('verifiedBadge')}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-danger-50 text-danger-700 text-xs font-semibold border border-danger-200">
                        <AlertCircle className="w-3.5 h-3.5 text-danger-600" aria-hidden="true" />
                        <span>{tVerify('failedHeading')}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-surface-500">
                    {tVerify('legalNotice')}
                  </p>
                </div>

                <div className="text-start sm:text-end shrink-0">
                  <span className="text-xs font-medium text-surface-500 block">
                    {tVerify('verificationCodeLabel')}
                  </span>
                  <span
                    className={`text-base font-mono font-semibold tabular-nums ${
                      data.isValid ? 'text-primary-700' : 'text-danger-700'
                    }`}
                  >
                    {data.verificationCode}
                  </span>
                </div>
              </div>

              {!data.isValid && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-md bg-danger-50 border border-danger-200 text-danger-800 text-xs sm:text-sm"
                >
                  <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">{tVerify('failedHeading')}</p>
                    <p className="text-danger-700 mt-0.5 font-mono text-xs">{data.status}</p>
                  </div>
                </div>
              )}

              {/* Certificate Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-surface-50 p-4 rounded-md border border-surface-200">
                <div>
                  <span className="text-xs font-medium text-surface-500 block mb-0.5">
                    {tVerify('signerLabel')}
                  </span>
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-primary-600" aria-hidden="true" />
                    <span className="font-semibold text-surface-900">{data.signerFullName}</span>
                  </div>
                  <span className="text-xs text-surface-500 ps-6 block">
                    <span className="font-mono">{data.signerEmailMasked}</span> ({localizeEnumLabel(data.signerRole, tEnums, 'role')})
                  </span>
                </div>

                <div>
                  <span className="text-xs font-medium text-surface-500 block mb-0.5">
                    {tVerify('signedAtLabel')}
                  </span>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary-600" aria-hidden="true" />
                    <span className="font-semibold text-surface-900 tabular-nums">
                      {formatLocalizedDate(data.signedAt, locale, 'dateTime')}
                    </span>
                  </div>
                  <span className="text-xs text-surface-500 ps-6 block tabular-nums">
                    IP: <span className="font-mono">{data.ipAddressMasked}</span> ({data.geoCountry})
                  </span>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-surface-200/60">
                  <span className="text-xs font-medium text-surface-500 block mb-1">
                    {tVerify('consentTypeLabel')}
                  </span>
                  <span className="font-semibold text-primary-900 text-xs px-2.5 py-1 rounded bg-primary-50 border border-primary-200/60 inline-block">
                    {localizeEnumLabel(data.consentType, tEnums, 'label')}
                  </span>
                </div>
              </div>

              {/* Statement Body */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-surface-500 block">
                  {tVerify('legalStatementLabel')}
                </span>
                <div className="p-4 rounded-md bg-surface-50 border border-surface-200 text-xs sm:text-sm text-surface-700 leading-relaxed font-serif italic max-w-prose">
                  &ldquo;{data.statement}&rdquo;
                </div>
              </div>

              {/* Cryptographic SHA-256 Digest */}
              <div
                className={`space-y-1.5 p-3.5 text-surface-100 rounded-md text-xs ${
                  data.isValid ? 'bg-surface-900' : 'bg-danger-900 border border-danger-700'
                }`}
              >
                <div className="flex items-center justify-between text-surface-300">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <Hash
                      className={`w-3.5 h-3.5 ${data.isValid ? 'text-primary-300' : 'text-danger-300'}`}
                      aria-hidden="true"
                    />
                    <span>{tVerify('digestHeading')}</span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      data.isValid ? 'text-success-300' : 'text-danger-300'
                    }`}
                  >
                    {data.isValid ? tVerify('tamperEvident') : data.status}
                  </span>
                </div>
                <p
                  className={`font-mono text-xs break-all select-all pt-1 ${
                    data.isValid ? 'text-primary-200' : 'text-danger-200'
                  }`}
                >
                  {data.documentHash || '—'}
                </p>
              </div>

              {/* Issuer & Authority Footer */}
              <div className="pt-4 border-t border-surface-200 flex flex-col sm:flex-row items-center justify-between text-xs text-surface-500 gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-surface-500" aria-hidden="true" />
                  <span>{data.issuer.organization} · {data.issuer.jurisdiction}</span>
                </div>
                <div className="flex items-center gap-1 tabular-nums">
                  <Globe2 className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                  <span>
                    {tVerify('verifiedAtLabel')}{' '}
                    {formatLocalizedDate(data.verifiedAt, locale, 'dateTime')}
                  </span>
                </div>
              </div>
            </Card>

            {/* Actions */}
            <div className="flex items-center justify-between print:hidden">
              <Link
                href="/"
                className="inline-flex items-center justify-center min-h-11 px-4 rounded-md text-xs font-medium text-surface-700 hover:bg-surface-200/70 transition-colors"
              >
                {tVerify('backToPortal')}
              </Link>
              <Button onClick={handlePrint} variant="secondary" size="sm">
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>{tVerify('printCertificate')}</span>
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
