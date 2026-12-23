import {
  computeCarouselParkState,
  resolveAdjacentSlideIndex,
  resolveCarouselImages,
} from '@/components/accommodations/carousel-helpers';

describe('AccommodationGalleryCarousel helpers', () => {
  it('sanitizes and deduplicates image lists with optional fallback', () => {
    expect(
      resolveCarouselImages(
        [
          'https://images.unsplash.com/photo-1.jpg',
          'javascript:alert(1)',
          '/api/v1/accommodations/media/hotel_123e4567-e89b-12d3-a456-426614174000.webp',
          'https://images.unsplash.com/photo-1.jpg',
        ],
        'https://images.unsplash.com/fallback.jpg'
      )
    ).toEqual([
      'https://images.unsplash.com/photo-1.jpg',
      '/api/v1/accommodations/media/hotel_123e4567-e89b-12d3-a456-426614174000.webp',
    ]);

    expect(
      resolveCarouselImages(['javascript:alert(1)'], 'https://images.unsplash.com/fallback.jpg')
    ).toEqual(['https://images.unsplash.com/fallback.jpg']);

    expect(resolveCarouselImages([])).toEqual([]);
  });

  it('computes finite adjacent slide indexes for 1–2 slides and looping indexes for 3+ slides', () => {
    // Finite (2 slides)
    expect(resolveAdjacentSlideIndex(0, 2, -1)).toBe(0);
    expect(resolveAdjacentSlideIndex(0, 2, 1)).toBe(1);
    expect(resolveAdjacentSlideIndex(1, 2, 1)).toBe(1);
    expect(resolveAdjacentSlideIndex(1, 2, -1)).toBe(0);

    // Looping (3+ slides)
    expect(resolveAdjacentSlideIndex(0, 3, -1)).toBe(2);
    expect(resolveAdjacentSlideIndex(2, 3, 1)).toBe(0);
    expect(resolveAdjacentSlideIndex(1, 4, 1)).toBe(2);
    expect(resolveAdjacentSlideIndex(0, 4, -1)).toBe(3);
  });

  it('computes CSS order parking state accurately for looping carousels', () => {
    // Fewer than 3 slides: never parks
    expect(computeCarouselParkState(0, 2)).toEqual({ firstOrder: 0, lastOrder: 0 });

    // 3 slides: at index 0 -> last parked before first; at index 1 -> both ends parked; at index 2 -> first parked after last
    expect(computeCarouselParkState(0, 3)).toEqual({ firstOrder: 0, lastOrder: -1 });
    expect(computeCarouselParkState(1, 3)).toEqual({ firstOrder: 1, lastOrder: -1 });
    expect(computeCarouselParkState(2, 3)).toEqual({ firstOrder: 1, lastOrder: 0 });

    // 5 slides: middle index 2 leaves both ends unparked in natural DOM order
    expect(computeCarouselParkState(0, 5)).toEqual({ firstOrder: 0, lastOrder: -1 });
    expect(computeCarouselParkState(1, 5)).toEqual({ firstOrder: 0, lastOrder: -1 });
    expect(computeCarouselParkState(2, 5)).toEqual({ firstOrder: 0, lastOrder: 0 });
    expect(computeCarouselParkState(3, 5)).toEqual({ firstOrder: 1, lastOrder: 0 });
    expect(computeCarouselParkState(4, 5)).toEqual({ firstOrder: 1, lastOrder: 0 });
  });
});

