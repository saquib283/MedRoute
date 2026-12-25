/**
 * Bounded in-memory sliding-window rate limiter for single-node route guards.
 * Prunes expired entries and enforces a hard key cap to prevent unbounded memory growth.
 */

export interface SlidingWindowStore {
  check(key: string, maxRequests: number, windowMs: number, now?: number): number | null;
  reset(): void;
}

export function createSlidingWindowStore(options?: {
  pruneThreshold?: number;
  maxEntries?: number;
}): SlidingWindowStore {
  const pruneThreshold = options?.pruneThreshold ?? 1000;
  const maxEntries = options?.maxEntries ?? 5000;
  const entries = new Map<string, number[]>();

  function pruneExpired(cutoff: number): void {
    for (const [k, timestamps] of entries.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        entries.delete(k);
      } else {
        entries.set(k, fresh);
      }
    }
  }

  return {
    check(key: string, maxRequests: number, windowMs: number, now = Date.now()): number | null {
      const cutoff = now - windowMs;

      if (entries.size >= pruneThreshold) {
        pruneExpired(cutoff);
      }

      const existing = entries.get(key);
      const recent = existing ? existing.filter((t) => t > cutoff) : [];

      if (recent.length >= maxRequests) {
        entries.set(key, recent);
        const oldest = recent[0];
        return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      }

      if (!existing && entries.size >= maxEntries) {
        pruneExpired(cutoff);
        while (entries.size >= maxEntries) {
          const oldestKey = entries.keys().next().value;
          if (oldestKey === undefined) break;
          entries.delete(oldestKey);
        }
      }

      recent.push(now);
      // Re-insert so Map iteration order tracks most-recently-updated keys for bounded eviction
      if (existing) {
        entries.delete(key);
      }
      entries.set(key, recent);
      return null;
    },

    reset(): void {
      entries.clear();
    },
  };
}
