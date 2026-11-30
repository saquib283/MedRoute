'use client';

import { useEffect } from 'react';

export interface UnsavedChangesTarget {
  addEventListener: (
    type: 'beforeunload',
    listener: (event: BeforeUnloadEvent) => void
  ) => void;
  removeEventListener: (
    type: 'beforeunload',
    listener: (event: BeforeUnloadEvent) => void
  ) => void;
}

/**
 * Pure beforeunload attachment helper so unsaved-changes guard logic can be
 * shared and unit-tested deterministically outside React DOM.
 */
export function attachUnsavedChangesGuard(
  target: UnsavedChangesTarget | null | undefined,
  isDirty: boolean,
  message?: string
): () => void {
  if (!target || !isDirty) {
    return () => {};
  }

  const handler = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = message || '';
  };

  target.addEventListener('beforeunload', handler);
  return () => {
    target.removeEventListener('beforeunload', handler);
  };
}

/**
 * Prompts before browser navigation/reload when a form has unsaved edits.
 */
export function useUnsavedChangesGuard(isDirty: boolean, message?: string): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    return attachUnsavedChangesGuard(window, isDirty, message);
  }, [isDirty, message]);
}
