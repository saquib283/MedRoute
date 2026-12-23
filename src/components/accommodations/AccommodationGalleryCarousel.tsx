'use client';

/**
 * Afzal Healthcare — Accessible Native Scroll-Snap Accommodation Gallery Carousel
 *
 * Built on native horizontal scrolling + CSS scroll-snap (`x mandatory`),
 * axis-specific `overscroll-behavior-x: contain`, HTML Prev/Next & marker controls,
 * CSS `order`-based continuous looping (for 3+ slides), `scrollend` with debounced
 * fallback, and polite live status announcements.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  computeCarouselParkState,
  resolveAdjacentSlideIndex,
  resolveCarouselImages,
} from '@/components/accommodations/carousel-helpers';

export interface AccommodationGalleryCarouselLabels {
  carouselLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
  slidesGroupLabel?: string;
  chooseSlideLabel?: string;
  slideOf?: (current: number, total: number) => string;
  goToSlide?: (index: number) => string;
  emptyLabel?: string;
}

export interface AccommodationGalleryCarouselProps {
  images: ReadonlyArray<string | null | undefined>;
  altPrefix: string;
  variant?: 'card' | 'hero';
  aspectClassName?: string;
  className?: string;
  fallbackImageUrl?: string;
  showCounter?: boolean;
  showThumbnails?: boolean;
  priorityFirstImage?: boolean;
  overlays?: React.ReactNode;
  onActiveIndexChange?: (index: number) => void;
  labels?: AccommodationGalleryCarouselLabels;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AccommodationGalleryCarousel({
  images,
  altPrefix,
  variant = 'card',
  aspectClassName,
  className = '',
  fallbackImageUrl,
  showCounter = false,
  showThumbnails = false,
  priorityFirstImage = false,
  overlays,
  onActiveIndexChange,
  labels,
}: AccommodationGalleryCarouselProps) {
  const t = useTranslations('clinical.accommodations.carousel');

  const slides = useMemo(
    () => resolveCarouselImages(images, fallbackImageUrl),
    [images, fallbackImageUrl]
  );
  const slideCount = slides.length;
  const isLooping = slideCount >= 3;
  const hasMultiple = slideCount > 1;

  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const prevBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  // Imperative scroll state refs (avoid stale closures & prevent Safari stutter)
  const settledIndexRef = useRef(0);
  const activeIndexRef = useRef(0);
  const pendingTargetRef = useRef<number | null>(null);
  const pendingStartScrollLeftRef = useRef<number | null>(null);
  const queuedDirectionRef = useRef<-1 | 1 | null>(null);
  const isMarkerTripRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const unlockFramesRef = useRef<[number | null, number | null]>([null, null]);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const parkStateRef = useRef<{ firstOrder: number; lastOrder: number }>({
    firstOrder: 0,
    lastOrder: 0,
  });

  const resolvedLabels = useMemo(
    () => ({
      carouselLabel: labels?.carouselLabel || t('carouselAria', { name: altPrefix }),
      previousLabel: labels?.previousLabel || t('previousSlide'),
      nextLabel: labels?.nextLabel || t('nextSlide'),
      slidesGroupLabel: labels?.slidesGroupLabel || t('slidesGroupAria'),
      chooseSlideLabel: labels?.chooseSlideLabel || t('chooseSlideAria'),
      slideOf:
        labels?.slideOf ||
        ((current: number, total: number) => t('slideOf', { current, total })),
      goToSlide:
        labels?.goToSlide ||
        ((index: number) => t('goToSlide', { index })),
      emptyLabel: labels?.emptyLabel || t('emptyGallery'),
    }),
    [labels, t, altPrefix]
  );

  const updateActiveIndex = useCallback(
    (nextIdx: number) => {
      if (activeIndexRef.current === nextIdx) return;
      activeIndexRef.current = nextIdx;
      setActiveIndex(nextIdx);
      onActiveIndexChange?.(nextIdx);
    },
    [onActiveIndexChange]
  );

  const findNearestSlideIndex = useCallback((): number => {
    const track = trackRef.current;
    if (!track || slideCount === 0) return 0;
    const trackRect = track.getBoundingClientRect();
    const trackCenter = trackRect.left + trackRect.width / 2;

    let nearestIdx = 0;
    let smallestDist = Infinity;

    for (let i = 0; i < slideCount; i++) {
      const el = slideRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const dist = Math.abs(center - trackCenter);
      if (dist < smallestDist) {
        smallestDist = dist;
        nearestIdx = i;
      }
    }
    return nearestIdx;
  }, [slideCount]);

  const scrollToSlide = useCallback(
    (targetIdx: number, instant = false) => {
      const track = trackRef.current;
      const slideEl = slideRefs.current[targetIdx];
      if (!track || !slideEl) return;

      const trackRect = track.getBoundingClientRect();
      const slideRect = slideEl.getBoundingClientRect();
      const delta = slideRect.left + slideRect.width / 2 - (trackRect.left + trackRect.width / 2);

      if (Math.abs(delta) < 1) {
        return;
      }

      const behavior: ScrollBehavior =
        instant || prefersReducedMotion() ? 'instant' : 'smooth';
      track.scrollBy({ left: delta, behavior });
    },
    []
  );

  const applyCurrentCssVarCompensated = useCallback(
    (
      nextCurrent: number | 'initial',
      anchorSlideIdx: number,
      lockOverflow: boolean
    ) => {
      const track = trackRef.current;
      const anchorEl = slideRefs.current[anchorSlideIdx];
      if (!track || !anchorEl) return;

      // Cancel any pending overflow-unlock RAFs before starting a new compensation step
      if (unlockFramesRef.current[0] !== null) {
        cancelAnimationFrame(unlockFramesRef.current[0]);
        unlockFramesRef.current[0] = null;
      }
      if (unlockFramesRef.current[1] !== null) {
        cancelAnimationFrame(unlockFramesRef.current[1]);
        unlockFramesRef.current[1] = null;
      }

      const beforeLeft = anchorEl.getBoundingClientRect().left;
      track.style.scrollSnapType = 'none';
      if (lockOverflow) {
        track.style.overflowX = 'hidden';
      }

      if (nextCurrent === 'initial') {
        track.style.removeProperty('--current');
        parkStateRef.current = { firstOrder: 0, lastOrder: 0 };
      } else {
        track.style.setProperty('--current', String(nextCurrent));
        parkStateRef.current = computeCarouselParkState(nextCurrent, slideCount);
      }

      const afterLeft = anchorEl.getBoundingClientRect().left;
      const diff = afterLeft - beforeLeft;
      if (Math.abs(diff) >= 0.5) {
        track.scrollLeft += diff;
      }

      track.style.scrollSnapType = '';

      if (lockOverflow) {
        unlockFramesRef.current[0] = requestAnimationFrame(() => {
          unlockFramesRef.current[0] = null;
          unlockFramesRef.current[1] = requestAnimationFrame(() => {
            unlockFramesRef.current[1] = null;
            if (trackRef.current) {
              trackRef.current.style.overflowX = '';
            }
          });
        });
      }
    },
    [slideCount]
  );

  const navigateStep = useCallback(
    (direction: -1 | 1, fromReplay = false) => {
      if (!hasMultiple) return;
      const track = trackRef.current;
      if (!track) return;

      hasUserInteractedRef.current = true;

      // If looping slides are currently unparked for a marker trip, queue step until settle
      if (isLooping && isMarkerTripRef.current && !fromReplay) {
        queuedDirectionRef.current = direction;
        return;
      }

      const baseIndex =
        pendingTargetRef.current !== null
          ? pendingTargetRef.current
          : findNearestSlideIndex();

      const nextIdx = resolveAdjacentSlideIndex(baseIndex, slideCount, direction);
      if (nextIdx === baseIndex && !isLooping) return;

      pendingTargetRef.current = nextIdx;
      pendingStartScrollLeftRef.current = track.scrollLeft;
      updateActiveIndex(nextIdx);
      scrollToSlide(nextIdx, false);
    },
    [hasMultiple, isLooping, findNearestSlideIndex, slideCount, updateActiveIndex, scrollToSlide]
  );

  const navigateToMarker = useCallback(
    (targetIdx: number) => {
      if (!hasMultiple || targetIdx < 0 || targetIdx >= slideCount) return;
      const track = trackRef.current;
      if (!track) return;

      const currentIdx = findNearestSlideIndex();
      if (targetIdx === currentIdx && pendingTargetRef.current === null) return;

      hasUserInteractedRef.current = true;

      // Return parked end slides to DOM order so marker jumps travel in sequence order
      if (isLooping) {
        isMarkerTripRef.current = true;
        applyCurrentCssVarCompensated('initial', currentIdx, false);
      }

      pendingTargetRef.current = targetIdx;
      pendingStartScrollLeftRef.current = track.scrollLeft;
      updateActiveIndex(targetIdx);
      scrollToSlide(targetIdx, false);
    },
    [
      hasMultiple,
      slideCount,
      findNearestSlideIndex,
      isLooping,
      applyCurrentCssVarCompensated,
      updateActiveIndex,
      scrollToSlide,
    ]
  );

  const handleSettledScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track || slideCount === 0) return;

    // Ignore stale settle firing at the exact start position of a freshly requested scroll
    if (
      pendingTargetRef.current !== null &&
      pendingStartScrollLeftRef.current !== null &&
      Math.abs(track.scrollLeft - pendingStartScrollLeftRef.current) < 1
    ) {
      const currentAtStart = findNearestSlideIndex();
      if (currentAtStart !== pendingTargetRef.current) {
        return;
      }
    }

    const settledIdx = findNearestSlideIndex();

    // Ignore settle if a newer scripted scroll target is still actively moving elsewhere
    if (pendingTargetRef.current !== null && settledIdx !== pendingTargetRef.current) {
      // Allow manual user scroll override if user flicked somewhere else and motion has stopped
      pendingTargetRef.current = null;
      pendingStartScrollLeftRef.current = null;
    } else {
      pendingTargetRef.current = null;
      pendingStartScrollLeftRef.current = null;
    }

    const wasMarkerTrip = isMarkerTripRef.current;
    isMarkerTripRef.current = false;

    const queuedDir = queuedDirectionRef.current;
    queuedDirectionRef.current = null;

    if (isLooping) {
      const desiredPark = computeCarouselParkState(settledIdx, slideCount);
      const parkChanged =
        wasMarkerTrip ||
        desiredPark.firstOrder !== parkStateRef.current.firstOrder ||
        desiredPark.lastOrder !== parkStateRef.current.lastOrder;
      if (parkChanged) {
        applyCurrentCssVarCompensated(settledIdx, settledIdx, !queuedDir);
      } else {
        track.style.setProperty('--current', String(settledIdx));
      }
    }

    updateActiveIndex(settledIdx);

    // Transfer focus cleanly in 2-slide finite mode if focused arrow became disabled
    if (!isLooping && hasMultiple) {
      if (settledIdx === 0 && document.activeElement === prevBtnRef.current) {
        nextBtnRef.current?.focus();
      } else if (
        settledIdx === slideCount - 1 &&
        document.activeElement === nextBtnRef.current
      ) {
        prevBtnRef.current?.focus();
      }
    }

    if (hasUserInteractedRef.current && settledIdx !== settledIndexRef.current) {
      setStatusAnnouncement(resolvedLabels.slideOf(settledIdx + 1, slideCount));
    }
    settledIndexRef.current = settledIdx;

    if (queuedDir) {
      navigateStep(queuedDir, true);
    }
  }, [
    slideCount,
    findNearestSlideIndex,
    isLooping,
    hasMultiple,
    applyCurrentCssVarCompensated,
    updateActiveIndex,
    resolvedLabels,
    navigateStep,
  ]);

  // Initialize CSS custom properties (`--children-count` fallback + initial `--current`) and reset on image list change
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const supportsSiblingCount =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('order: sibling-count()');

    if (!supportsSiblingCount) {
      track.style.setProperty('--children-count', String(slideCount));
    } else {
      track.style.removeProperty('--children-count');
    }

    // Clamp active index if slides were removed (e.g. inside photo uploader preview)
    const clampedIdx = Math.min(activeIndexRef.current, Math.max(0, slideCount - 1));
    settledIndexRef.current = clampedIdx;
    pendingTargetRef.current = null;
    pendingStartScrollLeftRef.current = null;
    isMarkerTripRef.current = false;

    if (isLooping) {
      applyCurrentCssVarCompensated(clampedIdx, clampedIdx, false);
    } else {
      track.style.removeProperty('--current');
      parkStateRef.current = { firstOrder: 0, lastOrder: 0 };
      scrollToSlide(clampedIdx, true);
    }

    if (clampedIdx !== activeIndexRef.current) {
      activeIndexRef.current = clampedIdx;
      queueMicrotask(() => setActiveIndex(clampedIdx));
    }
  }, [slideCount, isLooping, applyCurrentCssVarCompensated, scrollToSlide]);

  // Attach native scroll + scrollend (with debounced fallback only when scrollend is unsupported)
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !hasMultiple) return;

    const supportsScrollEnd = 'onscrollend' in window;

    const onScroll = () => {
      hasUserInteractedRef.current = true;

      // Skip rAF marker recalculation while a scripted scroll has a pending target (avoids Safari stutter)
      if (pendingTargetRef.current === null && scrollRafRef.current === null) {
        scrollRafRef.current = requestAnimationFrame(() => {
          scrollRafRef.current = null;
          if (pendingTargetRef.current !== null) return;
          const nearest = findNearestSlideIndex();
          updateActiveIndex(nearest);
        });
      }

      if (!supportsScrollEnd) {
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          handleSettledScroll();
        }, 120);
      }
    };

    const onScrollEnd = () => {
      handleSettledScroll();
    };

    track.addEventListener('scroll', onScroll, { passive: true });
    if (supportsScrollEnd) {
      track.addEventListener('scrollend', onScrollEnd);
    }

    const currentUnlockFrames = unlockFramesRef.current;
    return () => {
      track.removeEventListener('scroll', onScroll);
      if (supportsScrollEnd) {
        track.removeEventListener('scrollend', onScrollEnd);
      }
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (currentUnlockFrames[0] !== null) cancelAnimationFrame(currentUnlockFrames[0]);
      if (currentUnlockFrames[1] !== null) cancelAnimationFrame(currentUnlockFrames[1]);
    };
  }, [hasMultiple, findNearestSlideIndex, updateActiveIndex, handleSettledScroll]);

  const heightClass =
    aspectClassName || (variant === 'hero' ? 'h-[300px] sm:h-[380px]' : 'h-44');

  const prevDisabled = !isLooping && activeIndex <= 0;
  const nextDisabled = !isLooping && activeIndex >= slideCount - 1;

  if (slideCount === 0) {
    return (
      <div
        className={`relative w-full ${heightClass} bg-surface-100 border-b border-surface-200 flex flex-col items-center justify-center gap-2 text-surface-500 overflow-hidden ${className}`}
      >
        <Building2 className={variant === 'hero' ? 'w-12 h-12' : 'w-8 h-8'} aria-hidden="true" />
        <span className="text-xs font-medium">{resolvedLabels.emptyLabel}</span>
        {overlays}
      </div>
    );
  }

  return (
    <div className={variant === 'hero' ? `space-y-3 ${className}` : className}>
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={resolvedLabels.carouselLabel}
        className={`relative w-full ${heightClass} bg-surface-100 overflow-hidden select-none group`}
      >
        {/* Previous / Next HTML Controls — before track in DOM order */}
        {hasMultiple && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-between px-2.5">
            <button
              ref={prevBtnRef}
              type="button"
              disabled={prevDisabled}
              aria-label={resolvedLabels.previousLabel}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                navigateStep(-1);
              }}
              className={`pointer-events-auto inline-flex items-center justify-center rounded-md bg-surface-900/75 hover:bg-surface-900/90 text-white border border-white/20 shadow-xs transition-opacity disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white touch-manipulation ${
                variant === 'hero'
                  ? 'min-h-[44px] min-w-[44px] w-11 h-11'
                  : 'min-h-[32px] min-w-[32px] w-8 h-8 opacity-90 sm:opacity-80 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
              }`}
            >
              <ChevronLeft className={variant === 'hero' ? 'w-5 h-5 rtl-flip' : 'w-4 h-4 rtl-flip'} aria-hidden="true" />
            </button>

            <button
              ref={nextBtnRef}
              type="button"
              disabled={nextDisabled}
              aria-label={resolvedLabels.nextLabel}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                navigateStep(1);
              }}
              className={`pointer-events-auto inline-flex items-center justify-center rounded-md bg-surface-900/75 hover:bg-surface-900/90 text-white border border-white/20 shadow-xs transition-opacity disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white touch-manipulation ${
                variant === 'hero'
                  ? 'min-h-[44px] min-w-[44px] w-11 h-11'
                  : 'min-h-[32px] min-w-[32px] w-8 h-8 opacity-90 sm:opacity-80 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
              }`}
            >
              <ChevronRight className={variant === 'hero' ? 'w-5 h-5 rtl-flip' : 'w-4 h-4 rtl-flip'} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Native Scroll-Snap Track */}
        <div
          ref={trackRef}
          tabIndex={hasMultiple ? 0 : undefined}
          role="group"
          aria-label={resolvedLabels.slidesGroupLabel}
          data-looping={isLooping ? 'true' : 'false'}
          className="accommodation-carousel-track w-full h-full"
        >
          {slides.map((src, idx) => {
            const isBroken = Boolean(failedUrls[src]);
            return (
              <div
                key={`${src}-${idx}`}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                role="group"
                aria-roledescription="slide"
                aria-label={resolvedLabels.slideOf(idx + 1, slideCount)}
                className="accommodation-carousel-slide relative w-full h-full flex items-center justify-center bg-surface-100"
              >
                {!isBroken ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={src}
                    alt={`${altPrefix} — ${idx + 1} / ${slideCount}`}
                    loading={priorityFirstImage && idx === 0 ? 'eager' : 'lazy'}
                    fetchPriority={priorityFirstImage && idx === 0 ? 'high' : undefined}
                    decoding="async"
                    draggable={false}
                    onError={() =>
                      setFailedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-surface-500">
                    <Building2 className="w-8 h-8" aria-hidden="true" />
                    <span className="text-xs font-medium">{altPrefix}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Caller Overlay Badges (star rating, fee, distance, accredited, etc.) */}
        {overlays}

        {/* Slide Counter Pill */}
        {hasMultiple && showCounter && (
          <div className="pointer-events-none absolute top-3 end-3 z-20 px-2.5 py-1 rounded-md bg-surface-950/80 text-white text-xs font-medium tabular-nums border border-white/15">
            {activeIndex + 1} / {slideCount}
          </div>
        )}

        {/* Visually Hidden Polite Live Region (silent on mount; announces after settled scroll) */}
        <p className="sr-only" role="status" aria-live="polite">
          {statusAnnouncement}
        </p>

        {/* Marker Dots Navigation (WCAG 2.5.8 >=24px hit area + WCAG 1.4.1 non-color active width/ring) */}
        {hasMultiple && (
          <nav
            aria-label={resolvedLabels.chooseSlideLabel}
            className="absolute bottom-2 inset-x-0 z-20 flex items-center justify-center pointer-events-none"
          >
            <div className="pointer-events-auto inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-surface-950/55 backdrop-blur-[2px] max-w-[85%] overflow-x-auto no-scrollbar">
              {slides.map((src, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`marker-${src}-${idx}`}
                    type="button"
                    aria-label={resolvedLabels.goToSlide(idx + 1)}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      navigateToMarker(idx);
                    }}
                    className="accommodation-carousel-marker min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={`block rounded-full transition-all ${
                        isActive
                          ? 'w-5 h-2 bg-white ring-1 ring-surface-950/60'
                          : 'w-2 h-2 bg-white/65 hover:bg-white/90'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      {/* Optional Synchronized Thumbnail Strip (Hero Mode) */}
      {variant === 'hero' && showThumbnails && hasMultiple && (
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
          aria-label={resolvedLabels.chooseSlideLabel}
        >
          {slides.map((src, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`thumb-${src}-${idx}`}
                type="button"
                aria-label={resolvedLabels.goToSlide(idx + 1)}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => navigateToMarker(idx)}
                className={`relative shrink-0 w-20 h-14 min-h-[44px] rounded-md overflow-hidden border-2 transition-all cursor-pointer ${
                  isActive
                    ? 'border-primary-600 ring-2 ring-primary-200 opacity-100'
                    : 'border-surface-200 opacity-75 hover:opacity-100 hover:border-surface-400'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt={`${altPrefix} thumbnail ${idx + 1}`}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

