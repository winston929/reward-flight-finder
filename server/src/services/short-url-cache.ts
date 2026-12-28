import type { ShortUrlDbRow } from "../models/short-url-model";

type CacheEntry = {
  row: ShortUrlDbRow;
  hits: number;
  cachedAt: number;
  lastAccessedAt: number;
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_SIZE = 5000;

class ShortUrlCache {
  private readonly cache = new Map<string, CacheEntry>();

  get(slug: string): ShortUrlDbRow | null {
    const entry = this.cache.get(slug);

    if (!entry) {
      return null;
    }

    const now = Date.now();
    const expired = now - entry.cachedAt > CACHE_TTL_MS;
    if (expired) {
      this.cache.delete(slug);
      return null;
    }

    entry.hits += 1;
    entry.lastAccessedAt = now;
    return entry.row;
  }

  set(slug: string, row: ShortUrlDbRow) {
    const now = Date.now();

    this.cache.set(slug, {
      row,
      hits: 1,
      cachedAt: now,
      lastAccessedAt: now,
    });

    if (this.cache.size > MAX_CACHE_SIZE) {
      this.evictOne();
    }
  }

  private evictOne() {
    let keyToEvict: string | null = null;
    let score = Number.POSITIVE_INFINITY;

    for (const [key, entry] of this.cache.entries()) {
      const currentScore = entry.hits * 1_000_000 + entry.lastAccessedAt;
      if (currentScore < score) {
        score = currentScore;
        keyToEvict = key;
      }
    }

    if (keyToEvict) {
      this.cache.delete(keyToEvict);
    }
  }
}

export const shortUrlCache = new ShortUrlCache();
