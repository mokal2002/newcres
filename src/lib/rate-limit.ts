import crypto from "node:crypto";
import { createLogger } from "./logger";

const rlLog = createLogger("rate-limit");

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

interface RateLimitGlobalState {
  store: Map<string, RateLimitEntry>;
  hmacKey: Buffer;
  lastPruneAt: number;
}

const GLOBAL_STATE_KEY = Symbol.for("crescent.rateLimitState");
const MAX_ENTRIES = 10_000;
const PRUNE_INTERVAL_MS = 60_000;

export const LOGIN_ACCOUNT_LIMIT = 5;
export const LOGIN_IP_LIMIT = 25;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_MAX_DELAY_MS = 2_000;

function getState(): RateLimitGlobalState {
  const g = globalThis as typeof globalThis & {
    [GLOBAL_STATE_KEY]?: RateLimitGlobalState;
  };
  if (!g[GLOBAL_STATE_KEY]) {
    g[GLOBAL_STATE_KEY] = {
      store: new Map<string, RateLimitEntry>(),
      hmacKey: crypto.randomBytes(32),
      lastPruneAt: Date.now(),
    };
  }
  return g[GLOBAL_STATE_KEY];
}

export function hashRateLimitIdentifier(value: string): string {
  const normalized = value.toLowerCase().trim();
  return crypto
    .createHmac("sha256", getState().hmacKey)
    .update(normalized)
    .digest("hex")
    .slice(0, 32);
}

export function pruneRateLimitStore(now = Date.now()): number {
  const state = getState();
  const { store } = state;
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
  state.lastPruneAt = now;
  return removed;
}

export function getRateLimitStoreSize(): number {
  return getState().store.size;
}

export function clearRateLimitStore(): void {
  getState().store.clear();
}

export function getRateLimitKeysForTesting(): string[] {
  return Array.from(getState().store.keys());
}

export function checkRateLimit(
  key: string,
  limit = 20,
  windowMs = 60_000,
  now = Date.now()
): { allowed: boolean; remaining: number; resetAt: number } {
  const state = getState();
  const { store } = state;
  if (now - state.lastPruneAt >= PRUNE_INTERVAL_MS || store.size >= MAX_ENTRIES) {
    pruneRateLimitStore(now);
  }

  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    const resetAt = now + windowMs;
    store.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: limit - 1, resetAt };
  }

  if (entry.count >= limit) {
    rlLog.warn(
      { event: "rate_limit_exceeded", bucket: key.split(":")[0], limit },
      "Rate limit exceeded"
    );
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }

  entry.count += 1;
  return { allowed: true, remaining: limit - entry.count, resetAt: entry.resetAt };
}

function decrementSlot(key: string | null): void {
  if (!key) return;
  const { store } = getState();
  const entry = store.get(key);
  if (!entry) return;
  if (entry.count <= 1) {
    store.delete(key);
  } else {
    entry.count -= 1;
  }
}

export interface LoginAttemptReservation {
  allowed: boolean;
  retryAfterSeconds: number;
  delayMs: number;
  commitSuccess: () => void;
  release: () => void;
}

function computeLoginDelayMs(attemptCount: number): number {
  if (attemptCount <= 2) return 0;
  if (attemptCount === 3) return 500;
  if (attemptCount === 4) return 1_000;
  return LOGIN_MAX_DELAY_MS;
}

/**
 * Atomically checks and reserves a login attempt slot before async password verification.
 * - Per-account-and-IP (or per-account in dev/test when IP is unknown): 5 failures allowed, 6th returns 429.
 * - Per-IP (when IP is known): 25 failures allowed, 26th returns 429.
 * - On success: clears the account bucket and releases only this attempt's IP slot.
 * - On server error: releases both reserved slots.
 */
export function reserveLoginAttempt(params: {
  email: string;
  ip: string | null;
  now?: number;
}): LoginAttemptReservation {
  const now = params.now ?? Date.now();
  const state = getState();
  const { store } = state;
  if (now - state.lastPruneAt >= PRUNE_INTERVAL_MS || store.size >= MAX_ENTRIES) {
    pruneRateLimitStore(now);
  }

  const emailHmac = hashRateLimitIdentifier(params.email);
  const acctKey = params.ip
    ? `login:acct-ip:${emailHmac}:${params.ip}`
    : `login:acct:${emailHmac}`;
  const ipKey = params.ip ? `login:ip:${params.ip}` : null;

  const acctEntry = store.get(acctKey);
  const acctActive = acctEntry && acctEntry.resetAt > now ? acctEntry : null;
  if (acctActive && acctActive.count >= LOGIN_ACCOUNT_LIMIT) {
    rlLog.warn(
      { event: "rate_limit_exceeded", bucket: "login_acct", limit: LOGIN_ACCOUNT_LIMIT },
      "Login account rate limit exceeded"
    );
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((acctActive.resetAt - now) / 1000)),
      delayMs: 0,
      commitSuccess: () => {},
      release: () => {},
    };
  }

  const ipEntry = ipKey ? store.get(ipKey) : undefined;
  const ipActive = ipEntry && ipEntry.resetAt > now ? ipEntry : null;
  if (ipActive && ipActive.count >= LOGIN_IP_LIMIT) {
    rlLog.warn(
      { event: "rate_limit_exceeded", bucket: "login_ip", limit: LOGIN_IP_LIMIT },
      "Login IP rate limit exceeded"
    );
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((ipActive.resetAt - now) / 1000)),
      delayMs: 0,
      commitSuccess: () => {},
      release: () => {},
    };
  }

  const nextAcctCount = acctActive ? acctActive.count + 1 : 1;
  store.set(acctKey, {
    count: nextAcctCount,
    resetAt: acctActive ? acctActive.resetAt : now + LOGIN_WINDOW_MS,
  });

  if (ipKey) {
    const nextIpCount = ipActive ? ipActive.count + 1 : 1;
    store.set(ipKey, {
      count: nextIpCount,
      resetAt: ipActive ? ipActive.resetAt : now + LOGIN_WINDOW_MS,
    });
  }

  let settled = false;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    delayMs: computeLoginDelayMs(nextAcctCount),
    commitSuccess: () => {
      if (settled) return;
      settled = true;
      store.delete(acctKey);
      decrementSlot(ipKey);
    },
    release: () => {
      if (settled) return;
      settled = true;
      decrementSlot(acctKey);
      decrementSlot(ipKey);
    },
  };
}

/**
 * Extracts client IP safely from request headers.
 * Forwarded headers (x-real-ip / x-forwarded-for) are ONLY trusted when
 * TRUST_PROXY_HEADERS="true" (meaning a reverse proxy overwrites client-supplied headers).
 * Returns null when untrusted or absent.
 */
export function getClientIpFromHeaders(hdrs: Headers): string | null {
  if (process.env.TRUST_PROXY_HEADERS !== "true") {
    return null;
  }

  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwarded = hdrs.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return null;
}

export function getClientIp(request: Request): string | null {
  return getClientIpFromHeaders(request.headers);
}
