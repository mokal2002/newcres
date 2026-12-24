import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AuthError,
  clearSessionCookie,
  getSessionContext,
  revokeAllUserSessions,
  revokeSessionById,
} from "@/lib/auth";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.sessions", { requestId });

  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      throw new AuthError("Unauthorized", 401);
    }

    const sessions = await prisma.session.findMany({
      where: {
        userId: ctx.user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastSeenAt: "desc" },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
      },
    });

    return attachRequestId(
      NextResponse.json({
        currentSessionId: ctx.sessionId,
        sessions: sessions.map((s) => ({
          ...s,
          isCurrent: s.id === ctx.sessionId,
        })),
      }),
      requestId
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    log.error({ err }, "Failed to list user sessions");
    void captureException(err, { component: "api.auth.sessions", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Failed to load sessions" }, { status: 500 }),
      requestId
    );
  }
}

export async function DELETE(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.sessions", { requestId });

  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      throw new AuthError("Unauthorized", 401);
    }

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("id");
    const scope = searchParams.get("scope");

    if (scope === "others") {
      const revokedCount = await revokeAllUserSessions(
        ctx.user.id,
        "USER_REVOKED_OTHER_SESSIONS",
        ctx.sessionId
      );
      log.info(
        { event: "session_revoked", userId: ctx.user.id, scope: "others", revokedCount },
        "Other user sessions revoked"
      );
      return attachRequestId(
        NextResponse.json({ ok: true, revokedCount }),
        requestId
      );
    }

    if (scope === "all") {
      const revokedCount = await revokeAllUserSessions(
        ctx.user.id,
        "USER_REVOKED_ALL_SESSIONS"
      );
      await clearSessionCookie();
      log.info(
        { event: "session_revoked", userId: ctx.user.id, scope: "all", revokedCount },
        "All user sessions revoked"
      );
      return attachRequestId(
        NextResponse.json({ ok: true, revokedCount }),
        requestId
      );
    }

    if (!sessionId) {
      return attachRequestId(
        NextResponse.json({ error: "Session id or scope is required" }, { status: 400 }),
        requestId
      );
    }

    const target = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, revokedAt: true },
    });

    if (!target || target.userId !== ctx.user.id) {
      return attachRequestId(
        NextResponse.json({ error: "Session not found" }, { status: 404 }),
        requestId
      );
    }

    await revokeSessionById(target.id, "USER_REVOKED_SESSION");
    if (target.id === ctx.sessionId) {
      await clearSessionCookie();
    }

    log.info(
      { event: "session_revoked", userId: ctx.user.id, sessionId: target.id },
      "Individual session revoked"
    );

    return attachRequestId(NextResponse.json({ ok: true }), requestId);
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    log.error({ err }, "Failed to revoke session");
    void captureException(err, { component: "api.auth.sessions", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Failed to revoke session" }, { status: 500 }),
      requestId
    );
  }
}
