import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { loadApiEnv } from "../../config/env";
import { AuthApiException, type AuthRequest } from "../auth.types";

const MUTATION_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * Validates Origin / Referer on state-changing auth requests against the
 * configured trusted-origin allowlist (CORS_ORIGIN).
 *
 * Policy:
 * - Safe methods (GET, HEAD, OPTIONS) are not restricted.
 * - If Origin is present (including "null"), its exact parsed origin
 *   (scheme + hostname + port) must be in the trusted allowlist.
 * - If Origin is absent and Referer is present, Referer's parsed origin
 *   must be in the trusted allowlist.
 * - If both Origin and Referer are absent (non-browser API/CLI/test clients),
 *   the request is allowed; browsers send Origin on fetch/XHR mutations and
 *   SameSite=Lax blocks cross-site credentialed mutations.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    if (!MUTATION_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const allowedOrigins = new Set(loadApiEnv().corsOrigins);
    const rawOrigin = req.headers.origin;
    if (typeof rawOrigin === "string") {
      let parsedOrigin: string;
      try {
        parsedOrigin = new URL(rawOrigin).origin;
      } catch {
        throw new AuthApiException("Untrusted request origin.", 403);
      }
      if (!allowedOrigins.has(parsedOrigin)) {
        throw new AuthApiException("Untrusted request origin.", 403);
      }
      return true;
    }

    const rawReferer = req.headers.referer;
    if (typeof rawReferer === "string") {
      let parsedRefererOrigin: string;
      try {
        parsedRefererOrigin = new URL(rawReferer).origin;
      } catch {
        throw new AuthApiException("Untrusted request referer.", 403);
      }
      if (!allowedOrigins.has(parsedRefererOrigin)) {
        throw new AuthApiException("Untrusted request referer.", 403);
      }
      return true;
    }

    return true;
  }
}
