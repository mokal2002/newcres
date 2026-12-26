import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword, setSessionCookie } from "@/lib/auth";
import { loginSchema } from "@/lib/validations";
import {
  checkRateLimit,
  getClientIp,
  reserveLoginAttempt,
  type LoginAttemptReservation,
} from "@/lib/rate-limit";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.login", { requestId });
  let reservation: LoginAttemptReservation | null = null;

  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      log.warn(
        { event: "login_rejected", reason: "missing_client_ip" },
        "Login rejected: client IP unavailable in production"
      );
      return attachRequestId(
        NextResponse.json(
          { error: "Client IP could not be verified." },
          { status: 403 }
        ),
        requestId
      );
    }

    if (ip) {
      const reqIpLimit = checkRateLimit(`login:req-ip:${ip}`, 100, 60_000);
      if (!reqIpLimit.allowed) {
        log.warn(
          { event: "login_failed", reason: "ip_request_rate_limited" },
          "Login IP request rate limit exceeded"
        );
        return attachRequestId(
          NextResponse.json(
            { error: "Too many login attempts. Please wait a minute." },
            {
              status: 429,
              headers: {
                "Retry-After": String(
                  Math.max(1, Math.ceil((reqIpLimit.resetAt - Date.now()) / 1000))
                ),
              },
            }
          ),
          requestId
        );
      }
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      log.warn({ event: "login_failed", reason: "invalid_payload" }, "Invalid login payload");
      return attachRequestId(
        NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid credentials" },
          { status: 400 }
        ),
        requestId
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    reservation = reserveLoginAttempt({ email, ip });
    if (!reservation.allowed) {
      log.warn({ event: "login_failed", reason: "rate_limited" }, "Login rate limit exceeded");
      return attachRequestId(
        NextResponse.json(
          { error: "Too many login attempts. Please wait before trying again." },
          {
            status: 429,
            headers: { "Retry-After": String(reservation.retryAfterSeconds) },
          }
        ),
        requestId
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        passwordHash: true,
        isActive: true,
      },
    });

    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      reservation.recordFailure();
      if (reservation.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, reservation!.delayMs));
      }
      log.warn({ event: "login_failed", reason: "invalid_credentials" }, "Authentication failed");
      return attachRequestId(
        NextResponse.json(
          { error: "Invalid email or password." },
          { status: 401 }
        ),
        requestId
      );
    }

    if (!user.isActive) {
      reservation.recordFailure();
      log.warn(
        { event: "login_failed", reason: "account_suspended", userId: user.id },
        "Suspended account login attempt"
      );
      return attachRequestId(
        NextResponse.json(
          { error: "Your account has been suspended. Please contact support." },
          { status: 403 }
        ),
        requestId
      );
    }

    const sessionId = await setSessionCookie(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      {
        userAgent: request.headers.get("user-agent"),
        ipAddress: ip,
      }
    );

    reservation.commitSuccess();

    log.info(
      { event: "login_success", userId: user.id, role: user.role, sessionId },
      "User authenticated"
    );

    return attachRequestId(
      NextResponse.json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      }),
      requestId
    );
  } catch (error) {
    reservation?.release();
    log.error({ err: error }, "Login error");
    void captureException(error, { component: "api.auth.login", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Login failed" }, { status: 500 }),
      requestId
    );
  }
}
