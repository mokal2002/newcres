import { Injectable } from "@nestjs/common";
import crypto from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { createApiLogger } from "../common/logger";

export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface LoginBucketEntry {
  failures: number;
  pending: number;
  resetAt: number;
}

export interface LoginAttemptReservation {
  allowed: boolean;
  retryAfterSeconds: number;
  delayMs: number;
  recordFailure: () => void;
  commitSuccess: () => void;
  release: () => void;
}

export const LOGIN_ACCOUNT_LIMIT = 5;
export const LOGIN_IP_LIMIT = 25;
export const TOTP_ACCOUNT_LIMIT = 5;
export const TOTP_IP_LIMIT = 15;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_MAX_DELAY_MS = 2_000;

const MAX_ENTRIES = 10_000;
const PRUNE_INTERVAL_MS = 60_000;

@Injectable()
export class RateLimitService {
  private readonly log = createApiLogger("rate-limit");
  private readonly store = new Map<string, RateLimitEntry>();
  private readonly loginStore = new Map<string, LoginBucketEntry>();
  private readonly hmacKey = crypto.randomBytes(32);
  private lastPruneAt = Date.now();

  hashIdentifier(value: string): string {
    const normalized = value.toLowerCase().trim();
    return crypto
      .createHmac("sha256", this.hmacKey)
      .update(normalized)
      .digest("hex")
      .slice(0, 32);
  }

  private pruneMap<T extends { resetAt: number }>(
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

  prune(now = Date.now()): number {
    const removed =
      this.pruneMap(this.store, now) + this.pruneMap(this.loginStore, now);
    this.lastPruneAt = now;
    return removed;
  }

  getStoreSize(): number {
    return this.store.size + this.loginStore.size;
  }

  clear(): void {
    this.store.clear();
    this.loginStore.clear();
  }

  getLoginBucket(
    email: string,
    ip: string | null
  ): { acct?: LoginBucketEntry; ip?: LoginBucketEntry } {
    const emailHmac = this.hashIdentifier(email);
    const acctKey = ip
      ? `login:acct-ip:${emailHmac}:${ip}`
      : `login:acct:${emailHmac}`;
    const ipKey = ip ? `login:ip:${ip}` : null;
    const acct = this.loginStore.get(acctKey);
    const ipEntry = ipKey ? this.loginStore.get(ipKey) : undefined;
    return {
      acct: acct ? { ...acct } : undefined,
      ip: ipEntry ? { ...ipEntry } : undefined,
    };
  }

  checkRateLimit(
    key: string,
    limit = 20,
    windowMs = 60_000,
    now = Date.now()
  ): { allowed: boolean; remaining: number; resetAt: number } {
    if (
      now - this.lastPruneAt >= PRUNE_INTERVAL_MS ||
      this.store.size >= MAX_ENTRIES
    ) {
      this.prune(now);
    }

    const entry = this.store.get(key);

    if (!entry || entry.resetAt <= now) {
      const resetAt = now + windowMs;
      this.store.set(key, { count: 1, resetAt });
      return { allowed: true, remaining: limit - 1, resetAt };
    }

    if (entry.count >= limit) {
      this.log.warn(
        { event: "rate_limit_exceeded", bucket: key.split(":")[0], limit },
        "Rate limit exceeded"
      );
      return { allowed: false, remaining: 0, resetAt: entry.resetAt };
    }

    entry.count += 1;
    return {
      allowed: true,
      remaining: limit - entry.count,
      resetAt: entry.resetAt,
    };
  }

  private computeLoginDelayMs(attemptCount: number): number {
    if (attemptCount <= 2) return 0;
    if (attemptCount === 3) return 500;
    if (attemptCount === 4) return 1_000;
    return LOGIN_MAX_DELAY_MS;
  }

  private getActiveBucket(
    key: string,
    now: number
  ): LoginBucketEntry | null {
    const existing = this.loginStore.get(key);
    return existing && existing.resetAt > now ? existing : null;
  }

  reserveLoginAttempt(params: {
    email: string;
    ip: string | null;
    now?: number;
  }): LoginAttemptReservation {
    const emailHmac = this.hashIdentifier(params.email);
    const acctKey = params.ip
      ? `login:acct-ip:${emailHmac}:${params.ip}`
      : `login:acct:${emailHmac}`;
    const ipKey = params.ip ? `login:ip:${params.ip}` : null;
    return this.reserveDualBucketAttempt({
      acctKey,
      ipKey,
      acctLimit: LOGIN_ACCOUNT_LIMIT,
      ipLimit: LOGIN_IP_LIMIT,
      acctBucketName: "login_acct",
      ipBucketName: "login_ip",
      now: params.now,
    });
  }

  reserveTotpAttempt(params: {
    userId: string;
    ip: string | null;
    now?: number;
  }): LoginAttemptReservation {
    const acctKey = `totp:acct:${params.userId}`;
    const ipKey = params.ip ? `totp:ip:${params.ip}` : null;
    return this.reserveDualBucketAttempt({
      acctKey,
      ipKey,
      acctLimit: TOTP_ACCOUNT_LIMIT,
      ipLimit: TOTP_IP_LIMIT,
      acctBucketName: "totp_acct",
      ipBucketName: "totp_ip",
      now: params.now,
    });
  }

  private reserveDualBucketAttempt(params: {
    acctKey: string;
    ipKey: string | null;
    acctLimit: number;
    ipLimit: number;
    acctBucketName: string;
    ipBucketName: string;
    now?: number;
  }): LoginAttemptReservation {
    const now = params.now ?? Date.now();
    if (
      now - this.lastPruneAt >= PRUNE_INTERVAL_MS ||
      this.loginStore.size >= MAX_ENTRIES
    ) {
      this.prune(now);
    }

    const { acctKey, ipKey } = params;

    const existingAcct = this.getActiveBucket(acctKey, now);
    if (
      existingAcct &&
      existingAcct.failures + existingAcct.pending >= params.acctLimit
    ) {
      this.log.warn(
        {
          event: "rate_limit_exceeded",
          bucket: params.acctBucketName,
          limit: params.acctLimit,
        },
        "Account rate limit exceeded"
      );
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existingAcct.resetAt - now) / 1000)
        ),
        delayMs: 0,
        recordFailure: () => {},
        commitSuccess: () => {},
        release: () => {},
      };
    }

    const existingIp = ipKey ? this.getActiveBucket(ipKey, now) : null;
    if (
      existingIp &&
      existingIp.failures + existingIp.pending >= params.ipLimit
    ) {
      this.log.warn(
        {
          event: "rate_limit_exceeded",
          bucket: params.ipBucketName,
          limit: params.ipLimit,
        },
        "IP rate limit exceeded"
      );
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existingIp.resetAt - now) / 1000)
        ),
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
      this.loginStore.set(acctKey, acctEntry);
    }

    let ipEntry: LoginBucketEntry | null = null;
    if (ipKey) {
      ipEntry = existingIp ?? {
        failures: 0,
        pending: 0,
        resetAt: now + LOGIN_WINDOW_MS,
      };
      if (!existingIp) {
        this.loginStore.set(ipKey, ipEntry);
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
      delayMs: this.computeLoginDelayMs(acctEntry.failures + acctEntry.pending),
      recordFailure: () => {
        if (settled) return;
        settled = true;
        if (acctEntry.pending > 0) acctEntry.pending -= 1;
        if (this.loginStore.get(acctKey) === acctEntry) {
          acctEntry.failures += 1;
        }
        if (ipEntry && ipKey) {
          if (ipEntry.pending > 0) ipEntry.pending -= 1;
          if (this.loginStore.get(ipKey) === ipEntry) {
            ipEntry.failures += 1;
          }
        }
      },
      commitSuccess: () => {
        if (settled) return;
        settled = true;
        if (acctEntry.pending > 0) acctEntry.pending -= 1;
        if (this.loginStore.get(acctKey) === acctEntry) {
          acctEntry.failures = 0;
          if (acctEntry.pending === 0) {
            this.loginStore.delete(acctKey);
          }
        }
        if (ipEntry && ipKey) {
          if (ipEntry.pending > 0) ipEntry.pending -= 1;
          if (
            this.loginStore.get(ipKey) === ipEntry &&
            ipEntry.failures === 0 &&
            ipEntry.pending === 0
          ) {
            this.loginStore.delete(ipKey);
          }
        }
      },
      release: () => {
        if (settled) return;
        settled = true;
        if (acctEntry.pending > 0) acctEntry.pending -= 1;
        if (
          this.loginStore.get(acctKey) === acctEntry &&
          acctEntry.failures === 0 &&
          acctEntry.pending === 0
        ) {
          this.loginStore.delete(acctKey);
        }
        if (ipEntry && ipKey) {
          if (ipEntry.pending > 0) ipEntry.pending -= 1;
          if (
            this.loginStore.get(ipKey) === ipEntry &&
            ipEntry.failures === 0 &&
            ipEntry.pending === 0
          ) {
            this.loginStore.delete(ipKey);
          }
        }
      },
    };
  }

  getClientIpFromHeaders(headers: IncomingHttpHeaders): string | null {
    if (process.env.TRUST_PROXY_HEADERS !== "true") {
      return null;
    }

    const rawRealIp = headers["x-real-ip"];
    const realIp = (Array.isArray(rawRealIp) ? rawRealIp[0] : rawRealIp)?.trim();
    if (realIp) {
      return realIp;
    }

    const rawForwarded = headers["x-forwarded-for"];
    const forwarded = Array.isArray(rawForwarded)
      ? rawForwarded.join(",")
      : rawForwarded;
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
}
