import { CACHE_TTL_MINUTOS } from '../constants';

// ─── Types ────────────────────────────────────────────────────────────────────

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

// ─── CacheService ─────────────────────────────────────────────────────────────

class CacheService {
  private store = new Map<string, CacheEntry<unknown>>();
  private readonly defaultTtlMs: number;

  constructor(ttlMinutos: number = CACHE_TTL_MINUTOS) {
    this.defaultTtlMs = ttlMinutos * 60 * 1000;
  }

  /** Store a value. ttlMs overrides the default TTL for this entry. */
  set<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.store.set(key, { value, expiresAt });
  }

  /** Retrieve a value, or undefined if missing / expired. */
  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  /** Remove a single key. */
  invalidate(key: string): void {
    this.store.delete(key);
  }

  /** Remove all keys. */
  invalidateAll(): void {
    this.store.clear();
  }

  /**
   * Remove all keys whose name starts with the given prefix.
   * E.g. invalidatePattern('lotes') removes 'lotes', 'lotes:123', etc.
   */
  invalidatePattern(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key === prefix || key.startsWith(`${prefix}:`)) {
        this.store.delete(key);
      }
    }
  }

  /** How many live (non-expired) entries are currently stored. */
  get size(): number {
    const now = Date.now();
    let count = 0;
    for (const entry of this.store.values()) {
      if (now <= entry.expiresAt) count++;
    }
    return count;
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

export const cache = new CacheService();
export { CacheService };
