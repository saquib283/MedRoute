'use client';

import { useEffect } from 'react';
import { captureFirstTouchAttribution } from '@/marketing/lib/attribution';

export function AttributionCapture() {
  useEffect(() => {
    captureFirstTouchAttribution();
  }, []);

  return null;
}
