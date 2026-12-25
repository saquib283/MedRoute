'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[GlobalErrorBoundary]', error.digest ?? error.name);
  }, [error]);

  return (
    <html lang="en">
      <head>
        <title>Unable to load application — Afzal Healthcare</title>
      </head>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '48px 16px',
          backgroundColor: '#f8fafc',
          color: '#0f172a',
          fontFamily: '"Plus Jakarta Sans", "Noto Sans", ui-sans-serif, system-ui, sans-serif',
        }}
      >
        <main
          style={{
            width: '100%',
            maxWidth: '448px',
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '8px',
            padding: '32px 24px',
            textAlign: 'center',
            boxShadow: '0 1px 1px rgba(15, 23, 42, 0.03)',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '6px',
              backgroundColor: '#fef2f2',
              border: '1px solid #dc2626',
              color: '#991b1b',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '20px',
            }}
          >
            <AlertTriangle size={24} />
          </div>

          <h1
            style={{
              margin: '0 0 8px',
              fontSize: '24px',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: '#0f172a',
            }}
          >
            Afzal Healthcare
          </h1>
          <p
            style={{
              margin: '0 0 20px',
              fontSize: '14px',
              lineHeight: 1.5,
              color: '#334155',
            }}
          >
            An unexpected error interrupted this page. Your clinical data remains protected. Please try again.
          </p>

          {error.digest && (
            <p
              style={{
                margin: '0 0 20px',
                fontSize: '12px',
                fontFamily: 'ui-monospace, monospace',
                color: '#526075',
              }}
            >
              Reference ID: {error.digest}
            </p>
          )}

          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              minHeight: '44px',
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid #115750',
              backgroundColor: '#146c62',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>Try again</span>
          </button>
        </main>
      </body>
    </html>
  );
}
