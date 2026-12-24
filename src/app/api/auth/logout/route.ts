import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getSessionContext,
  revokeSessionById,
} from "@/lib/auth";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.logout", { requestId });

  const ctx = await getSessionContext();
  if (ctx) {
    await revokeSessionById(ctx.sessionId, "USER_LOGOUT");
    log.info(
      { event: "logout", userId: ctx.user.id, sessionId: ctx.sessionId },
      "Session revoked on logout"
    );
  }

  await clearSessionCookie();
  return attachRequestId(NextResponse.json({ ok: true }), requestId);
}
