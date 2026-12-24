import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  requireAuth,
  verifyPassword,
  hashPassword,
  revokeAllUserSessions,
  clearSessionCookie,
  AuthError,
} from "@/lib/auth";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

const schema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.change-password", { requestId });

  try {
    const sessionUser = await requireAuth();
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return attachRequestId(
        NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid password input" },
          { status: 400 }
        ),
        requestId
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, passwordHash: true },
    });
    if (!user) {
      return attachRequestId(
        NextResponse.json({ error: "User not found" }, { status: 404 }),
        requestId
      );
    }

    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      log.warn({ event: "password_change_failed", userId: user.id }, "Incorrect current password");
      return attachRequestId(
        NextResponse.json({ error: "Current password is incorrect" }, { status: 400 }),
        requestId
      );
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    const revoked = await revokeAllUserSessions(user.id, "PASSWORD_CHANGED");
    await clearSessionCookie();
    log.info(
      { event: "password_changed", userId: user.id, revokedSessions: revoked },
      "Password changed and all sessions revoked"
    );

    return attachRequestId(NextResponse.json({ ok: true }), requestId);
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    log.error({ err }, "Failed to change password");
    void captureException(err, { component: "api.auth.change-password", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Failed to change password" }, { status: 500 }),
      requestId
    );
  }
}
