'use client';

import { Printer } from 'lucide-react';

interface PrintPolicyButtonProps {
  label?: string;
}

export function PrintPolicyButton({ label = 'Print policy' }: PrintPolicyButtonProps) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print inline-flex items-center gap-2 min-h-11 px-3.5 py-2 text-xs sm:text-sm font-medium text-surface-700 bg-white border border-surface-200 hover:border-surface-300 hover:bg-surface-50 hover:text-surface-900 rounded-md transition-colors shadow-xs cursor-pointer"
    >
      <Printer className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
