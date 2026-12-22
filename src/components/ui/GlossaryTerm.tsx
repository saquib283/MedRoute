'use client';

/**
 * Afzal Healthcare — Inline Plain-Language Glossary Helper
 * Explains unfamiliar cross-border clinical or Indian regulatory acronyms inline.
 */

import React, { useState, useId, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { HelpCircle } from 'lucide-react';
import { MEDICAL_GLOSSARY } from '@/lib/labels';

interface GlossaryTermProps {
  glossaryKey: keyof typeof MEDICAL_GLOSSARY;
  label?: string;
  className?: string;
}

export function GlossaryTerm({ glossaryKey, label, className = '' }: GlossaryTermProps) {
  const tGlossary = useTranslations('patient.glossary');
  const tCommon = useTranslations('common');
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const entry = MEDICAL_GLOSSARY[glossaryKey];

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  if (!entry) {
    return <span>{label || String(glossaryKey)}</span>;
  }

  const keyStr = String(glossaryKey);
  const translatedTerm = tGlossary.has(`${keyStr}.term`) ? tGlossary(`${keyStr}.term`) : entry.term;
  const translatedPlain = tGlossary.has(`${keyStr}.plain`)
    ? tGlossary(`${keyStr}.plain`)
    : entry.plainEnglish;

  const displayLabel = label || translatedTerm;

  return (
    <span className={`inline-flex items-center gap-1 relative ${className}`}>
      <span>{displayLabel}</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        aria-label={tCommon('glossaryMeaningAria', { term: displayLabel })}
        title={translatedPlain}
        className="relative inline-flex items-center justify-center w-5 h-5 rounded-full text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-primary-600 after:content-[''] after:absolute after:-inset-3"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={tipId}
          role="note"
          className="absolute bottom-full start-0 mb-1.5 z-40 w-72 max-w-[85vw] p-3 rounded-lg bg-surface-900 text-white text-xs font-normal leading-relaxed shadow-md"
        >
          <span className="font-semibold block text-primary-200 mb-0.5">{translatedTerm}</span>
          <span>{translatedPlain}</span>
        </span>
      )}
    </span>
  );
}
