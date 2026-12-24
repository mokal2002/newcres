import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { env } from "./env";
import { createLogger, maskIpAddress } from "./logger";
import type { UserRole } from "@prisma/client";

const SESSION_COOKIE = "truelysell_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const LAST_SEEN_THROTTLE_MS = 60_000;
const log = createLogger("auth");

function getJwtSecret(): Uint8Array {
  return new TextEncoder().encode(env.AUTH_SECRET);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export interface SessionPayload {
  sub: string;
  sid: string;
  email: string;
  role: UserRole;
  name: string;
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    sid: payload.sid,
    email: payload.email,
    role: payload.role,
    name: payload.name,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setJti(payload.sid)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const sid = typeof payload.sid === "string" ? payload.sid : payload.jti;
    if (!payload.sub || !sid || !payload.role || !payload.email) return null;
    return {
      sub: payload.sub,
      sid,
      email: String(payload.email),
      role: payload.role as UserRole,
      name: String(payload.name ?? ""),
    };
  } catch {
    return null;
  }
}

export interface SessionMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

function extractClientMetadata(meta?: SessionMetadata): {
  userAgent: string | null;
  ipAddress: string | null;
} {
  const ua = meta?.userAgent ? meta.userAgent.slice(0, 255) : null;
  const ip = maskIpAddress(meta?.ipAddress);
  return { userAgent: ua, ipAddress: ip };
}

export async function createServerSession(
  user: { id: string; email: string; role: UserRole; name: string },
  meta?: SessionMetadata
): Promise<{ sessionId: string; expiresAt: Date; token: string }> {
  let ua = meta?.userAgent ?? null;
  let ip = meta?.ipAddress ?? null;

  if (!ua || !ip) {
    try {
      const hdrs = await headers();
      if (!ua) ua = hdrs.get("user-agent");
      if (!ip) {
        ip =
          hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          hdrs.get("x-real-ip") ||
          null;
      }
    } catch {
      // headers() may be unavailable outside a request context
    }
  }

  const cleaned = extractClientMetadata({ userAgent: ua, ipAddress: ip });
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      expiresAt,
      userAgent: cleaned.userAgent,
      ipAddress: cleaned.ipAddress,
    },
    select: { id: true },
  });

  const token = await createSessionToken({
    sub: user.id,
    sid: session.id,
    email: user.email,
    role: user.role,
    name: user.name,
  });

  return { sessionId: session.id, expiresAt, token };
}

export async function setSessionCookie(
  payload: { sub: string; email: string; role: UserRole; name: string },
  meta?: SessionMetadata
): Promise<string> {
  const { sessionId, token } = await createServerSession(
    {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    },
    meta
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return sessionId;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function revokeSessionById(
  sessionId: string,
  reason = "REVOKED"
): Promise<boolean> {
  const res = await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  return res.count > 0;
}

export async function revokeAllUserSessions(
  userId: string,
  reason = "REVOKED_ALL",
  exceptSessionId?: string
): Promise<number> {
  const res = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  if (res.count > 0) {
    log.info({ userId, revokedCount: res.count, reason }, "User sessions revoked");
  }
  return res.count;
}

export async function cleanupExpiredSessions(limit = 500): Promise<{ deleted: number }> {
  const now = new Date();
  const revokedCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const candidates = await prisma.session.findMany({
    where: {
      OR: [
        { expiresAt: { lt: now } },
        { revokedAt: { lt: revokedCutoff } },
      ],
    },
    select: { id: true },
    take: Math.min(Math.max(limit, 1), 1000),
  });
  if (candidates.length === 0) return { deleted: 0 };

  const res = await prisma.session.deleteMany({
    where: { id: { in: candidates.map((c) => c.id) } },
  });
  return { deleted: res.count };
}

const USER_SESSION_SELECT = {
  id: true,
  email: true,
  name: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatarUrl: true,
  role: true,
  bio: true,
  address: true,
  city: true,
  country: true,
  businessName: true,
  isVerifiedProvider: true,
  isActive: true,
  emailVerified: true,
  payoutMethod: true,
  servicePinCodes: true,
  createdAt: true,
} as const;

export async function getSessionContext() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token);
  if (!payload) return null;

  try {
    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        lastSeenAt: true,
        user: { select: USER_SESSION_SELECT },
      },
    });

    if (!session) return null;
    if (session.userId !== payload.sub) return null;
    if (session.revokedAt !== null) return null;
    if (session.expiresAt <= new Date()) return null;
    if (!session.user || !session.user.isActive) return null;

    if (Date.now() - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
      void prisma.session
        .update({
          where: { id: session.id },
          data: { lastSeenAt: new Date() },
        })
        .catch(() => {});
    }

    return { user: session.user, sessionId: session.id };
  } catch (err) {
    log.error({ err }, "Failed to validate server session");
    return null;
  }
}

export async function getSessionUser() {
  const ctx = await getSessionContext();
  return ctx?.user ?? null;
}

export async function requireAuth() {
  const user = await getSessionUser();
  if (!user) {
    throw new AuthError("Unauthorized", 401);
  }
  return user;
}

export async function requireRole(allowedRoles: UserRole[]) {
  const user = await requireAuth();
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError("Forbidden: insufficient permissions", 403);
  }
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}
