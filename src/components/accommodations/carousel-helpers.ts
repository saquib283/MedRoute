/**
 * Afzal Healthcare — Pure Helpers for Native Scroll-Snap Accommodation Carousel
 */

import { sanitizeHotelImageUrl } from '@/lib/validation/hotel-form';

/**
 * Filter unsafe URLs, deduplicate preserving sequence order, and apply optional fallback.
 */
export function resolveCarouselImages(
  images: ReadonlyArray<string | null | undefined>,
  fallbackImageUrl?: string
): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const raw of images) {
    if (typeof raw !== 'string') continue;
    const safe = sanitizeHotelImageUrl(raw);
    if (!safe || seen.has(safe)) continue;
    seen.add(safe);
    valid.push(safe);
  }

  if (valid.length === 0 && fallbackImageUrl) {
    const safeFallback = sanitizeHotelImageUrl(fallbackImageUrl);
    if (safeFallback) {
      return [safeFallback];
    }
  }

  return valid;
}

/**
 * Resolve next/previous logical slide index:
 * - Finite clamping when total < 3
 * - Continuous wrap-around when total >= 3
 */
export function resolveAdjacentSlideIndex(
  currentIndex: number,
  totalSlides: number,
  direction: -1 | 1
): number {
  if (totalSlides <= 1) return 0;
  if (totalSlides < 3) {
    return Math.min(totalSlides - 1, Math.max(0, currentIndex + direction));
  }
  return (currentIndex + direction + totalSlides) % totalSlides;
}

/**
 * Compute CSS `order` values for `:first-child` and `:last-child` slide parking
 * matching the CSS clamp() formulas in globals.css.
 */
export function computeCarouselParkState(
  currentIndex: number,
  totalSlides: number
): { firstOrder: 0 | 1; lastOrder: -1 | 0 } {
  if (totalSlides < 3) {
    return { firstOrder: 0, lastOrder: 0 };
  }
  const firstOrder = Math.max(0, Math.min(1, currentIndex - (totalSlides - 3))) as 0 | 1;
  const clampedLast = Math.max(0, Math.min(1, 2 - currentIndex));
  const lastOrder: -1 | 0 = clampedLast === 0 ? 0 : -1;
  return { firstOrder, lastOrder };
}
