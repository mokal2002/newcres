import { createLogger } from "./logger";

const rlLog = createLogger("rate-limit");

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();
const MAX_ENTRIES = 10_000;
const PRUNE_INTERVAL_MS = 60_000;
let lastPruneAt = Date.now();

export function pruneRateLimitStore(now = Date.now()): number {
  let removed = 0;
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
      removed += 1;
    }
  }
  // If still above MAX_ENTRIES after removing expired entries, evict oldest entries
  if (store.size > MAX_ENTRIES) {
    const overflow = store.size - MAX_ENTRIES;
    let i = 0;
    for (const key of store.keys()) {
      store.delete(key);
      removed += 1;
      i += 1;
      if (i >= overflow) break;
    }
  }
  lastPruneAt = now;
  return removed;
}

export function getRateLimitStoreSize(): number {
  return store.size;
}

export function checkRateLimit(
  key: string,
  limit = 20,
  windowMs = 60_000
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  if (now - lastPruneAt >= PRUNE_INTERVAL_MS || store.size >= MAX_ENTRIES) {
    pruneRateLimitStore(now);
  }

  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    const resetAt = now + windowMs;
    store.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: limit - 1, resetAt };
  }

  if (entry.count >= limit) {
    rlLog.warn({ event: "rate_limit_exceeded", bucket: key.split(":")[0], limit }, "Rate limit exceeded");
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }

  entry.count += 1;
  return { allowed: true, remaining: limit - entry.count, resetAt: entry.resetAt };
}

/**
 * Extracts client IP safely.
 * Forwarded headers (x-forwarded-for / x-real-ip) are ONLY trusted when
 * TRUST_PROXY_HEADERS="true" (meaning a reverse proxy strips/overwrites client-supplied headers).
 * When trusted, uses the rightmost untrusted hop (or x-real-ip) rather than spoofable leftmost entries.
 */
export function getClientIp(request: Request): string {
  const trustProxy = process.env.TRUST_PROXY_HEADERS === "true";
  if (!trustProxy) {
    return "direct-client";
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return "direct-client";
}
