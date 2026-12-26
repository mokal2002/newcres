import crypto from "node:crypto";
import { createLogger } from "./logger";

const rlLog = createLogger("rate-limit");

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface LoginBucketEntry {
  failures: number;
  pending: number;
  resetAt: number;
}

interface RateLimitGlobalState {
  store: Map<string, RateLimitEntry>;
  loginStore: Map<string, LoginBucketEntry>;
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
      loginStore: new Map<string, LoginBucketEntry>(),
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

function pruneMap<T extends { resetAt: number }>(
  map: Map<string, T>,
  now: number
): number {
  let removed = 0;
  for (const [key, entry] of map.entries()) {
    if (entry.resetAt <= now) {
      map.delete(key);
      removed += 1;
    }
  }
  if (map.size > MAX_ENTRIES) {
    const overflow = map.size - MAX_ENTRIES;
    let i = 0;
    for (const key of map.keys()) {
      map.delete(key);
      removed += 1;
      i += 1;
      if (i >= overflow) break;
    }
  }
  return removed;
}

export function pruneRateLimitStore(now = Date.now()): number {
  const state = getState();
  const removed =
    pruneMap(state.store, now) + pruneMap(state.loginStore, now);
  state.lastPruneAt = now;
  return removed;
}

export function getRateLimitStoreSize(): number {
  const state = getState();
  return state.store.size + state.loginStore.size;
}

export function clearRateLimitStore(): void {
  const state = getState();
  state.store.clear();
  state.loginStore.clear();
}

export function getRateLimitKeysForTesting(): string[] {
  const state = getState();
  return [...state.store.keys(), ...state.loginStore.keys()];
}

export function getLoginBucketForTesting(
  email: string,
  ip: string | null
): { acct?: LoginBucketEntry; ip?: LoginBucketEntry } {
  const { loginStore } = getState();
  const emailHmac = hashRateLimitIdentifier(email);
  const acctKey = ip
    ? `login:acct-ip:${emailHmac}:${ip}`
    : `login:acct:${emailHmac}`;
  const ipKey = ip ? `login:ip:${ip}` : null;
  const acct = loginStore.get(acctKey);
  const ipEntry = ipKey ? loginStore.get(ipKey) : undefined;
  return {
    acct: acct ? { ...acct } : undefined,
    ip: ipEntry ? { ...ipEntry } : undefined,
  };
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

export interface LoginAttemptReservation {
  allowed: boolean;
  retryAfterSeconds: number;
  delayMs: number;
  recordFailure: () => void;
  commitSuccess: () => void;
  release: () => void;
}

function computeLoginDelayMs(attemptCount: number): number {
  if (attemptCount <= 2) return 0;
  if (attemptCount === 3) return 500;
  if (attemptCount === 4) return 1_000;
  return LOGIN_MAX_DELAY_MS;
}

function getActiveBucket(
  loginStore: Map<string, LoginBucketEntry>,
  key: string,
  now: number
): LoginBucketEntry | null {
  const existing = loginStore.get(key);
  return existing && existing.resetAt > now ? existing : null;
}

/**
 * Atomically checks and reserves a pending login slot before async password verification.
 * Keeps committed `failures` and in-flight `pending` attempts separately and checks limits
 * against `failures + pending`.
 * - Reads existing account & IP buckets and checks both limits BEFORE creating either bucket,
 *   so blocked requests never add new entries.
 * - Per-account-and-IP (or per-account in dev/test when IP is unknown): 5 failures allowed, 6th returns 429.
 * - Per-IP (when IP is known): 25 failures allowed, 26th returns 429.
 * - On failure: moves this attempt's pending slot to `failures` if still in the same window.
 * - On success: releases this attempt's pending slot and clears `acct.failures` (leaving other pending attempts),
 *   and releases only this attempt's IP pending slot without resetting IP `failures`.
 * - On server error: releases both pending slots without adding `failures`.
 * - An expired window's settled request cannot mutate a newer window's entry.
 */
export function reserveLoginAttempt(params: {
  email: string;
  ip: string | null;
  now?: number;
}): LoginAttemptReservation {
  const now = params.now ?? Date.now();
  const state = getState();
  const { loginStore } = state;
  if (
    now - state.lastPruneAt >= PRUNE_INTERVAL_MS ||
    loginStore.size >= MAX_ENTRIES
  ) {
    pruneRateLimitStore(now);
  }

  const emailHmac = hashRateLimitIdentifier(params.email);
  const acctKey = params.ip
    ? `login:acct-ip:${emailHmac}:${params.ip}`
    : `login:acct:${emailHmac}`;
  const ipKey = params.ip ? `login:ip:${params.ip}` : null;

  const existingAcct = getActiveBucket(loginStore, acctKey, now);
  if (
    existingAcct &&
    existingAcct.failures + existingAcct.pending >= LOGIN_ACCOUNT_LIMIT
  ) {
    rlLog.warn(
      { event: "rate_limit_exceeded", bucket: "login_acct", limit: LOGIN_ACCOUNT_LIMIT },
      "Login account rate limit exceeded"
    );
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existingAcct.resetAt - now) / 1000)),
      delayMs: 0,
      recordFailure: () => {},
      commitSuccess: () => {},
      release: () => {},
    };
  }

  const existingIp = ipKey ? getActiveBucket(loginStore, ipKey, now) : null;
  if (
    existingIp &&
    existingIp.failures + existingIp.pending >= LOGIN_IP_LIMIT
  ) {
    rlLog.warn(
      { event: "rate_limit_exceeded", bucket: "login_ip", limit: LOGIN_IP_LIMIT },
      "Login IP rate limit exceeded"
    );
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existingIp.resetAt - now) / 1000)),
      delayMs: 0,
      recordFailure: () => {},
      commitSuccess: () => {},
      release: () => {},
    };
  }

  const acctEntry: LoginBucketEntry = existingAcct ?? {
    failures: 0,
    pending: 0,
    resetAt: now + LOGIN_WINDOW_MS,
  };
  if (!existingAcct) {
    loginStore.set(acctKey, acctEntry);
  }

  let ipEntry: LoginBucketEntry | null = null;
  if (ipKey) {
    ipEntry = existingIp ?? {
      failures: 0,
      pending: 0,
      resetAt: now + LOGIN_WINDOW_MS,
    };
    if (!existingIp) {
      loginStore.set(ipKey, ipEntry);
    }
  }

  acctEntry.pending += 1;
  if (ipEntry) {
    ipEntry.pending += 1;
  }

  let settled = false;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    delayMs: computeLoginDelayMs(acctEntry.failures + acctEntry.pending),
    recordFailure: () => {
      if (settled) return;
      settled = true;
      if (acctEntry.pending > 0) acctEntry.pending -= 1;
      if (loginStore.get(acctKey) === acctEntry) {
        acctEntry.failures += 1;
      }
      if (ipEntry && ipKey) {
        if (ipEntry.pending > 0) ipEntry.pending -= 1;
        if (loginStore.get(ipKey) === ipEntry) {
          ipEntry.failures += 1;
        }
      }
    },
    commitSuccess: () => {
      if (settled) return;
      settled = true;
      if (acctEntry.pending > 0) acctEntry.pending -= 1;
      if (loginStore.get(acctKey) === acctEntry) {
        acctEntry.failures = 0;
        if (acctEntry.pending === 0) {
          loginStore.delete(acctKey);
        }
      }
      if (ipEntry && ipKey) {
        if (ipEntry.pending > 0) ipEntry.pending -= 1;
        if (
          loginStore.get(ipKey) === ipEntry &&
          ipEntry.failures === 0 &&
          ipEntry.pending === 0
        ) {
          loginStore.delete(ipKey);
        }
      }
    },
    release: () => {
      if (settled) return;
      settled = true;
      if (acctEntry.pending > 0) acctEntry.pending -= 1;
      if (
        loginStore.get(acctKey) === acctEntry &&
        acctEntry.failures === 0 &&
        acctEntry.pending === 0
      ) {
        loginStore.delete(acctKey);
      }
      if (ipEntry && ipKey) {
        if (ipEntry.pending > 0) ipEntry.pending -= 1;
        if (
          loginStore.get(ipKey) === ipEntry &&
          ipEntry.failures === 0 &&
          ipEntry.pending === 0
        ) {
          loginStore.delete(ipKey);
        }
      }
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
