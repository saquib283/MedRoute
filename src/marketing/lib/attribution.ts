'use client';

const STORAGE_KEY = 'afzal_first_touch_attribution';

export interface AttributionData {
  referralCode?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export function captureFirstTouchAttribution(): AttributionData {
  if (typeof window === 'undefined') return {};

  let existing: AttributionData = {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) existing = JSON.parse(raw) as AttributionData;
  } catch {
    existing = {};
  }

  const params = new URLSearchParams(window.location.search);
  const incoming: AttributionData = {
    referralCode: params.get('ref')?.trim() || undefined,
    utmSource: params.get('utm_source')?.trim() || undefined,
    utmMedium: params.get('utm_medium')?.trim() || undefined,
    utmCampaign: params.get('utm_campaign')?.trim() || undefined,
  };

  const merged: AttributionData = {
    referralCode: existing.referralCode || incoming.referralCode,
    utmSource: existing.utmSource || incoming.utmSource,
    utmMedium: existing.utmMedium || incoming.utmMedium,
    utmCampaign: existing.utmCampaign || incoming.utmCampaign,
  };

  if (
    merged.referralCode ||
    merged.utmSource ||
    merged.utmMedium ||
    merged.utmCampaign
  ) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage restrictions
    }
  }

  return merged;
}

export function readStoredAttribution(): AttributionData {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as AttributionData;
  } catch {
    return {};
  }
}
