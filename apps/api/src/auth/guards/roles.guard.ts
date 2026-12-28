import {
  HttpException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { loadApiEnv } from "../../config/env";
import { REQUIRE_RECENT_2FA_KEY } from "../decorators/require-recent-2fa.decorator";
import { ROLES_KEY } from "../decorators/roles.decorator";
import {
  AuthApiException,
  type AuthRequest,
  type UserRoleType,
} from "../auth.types";

const RECENT_2FA_WINDOW_MS = 30 * 60 * 1000;

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRoleType[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()]
    );
    const requireRecent2fa = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_RECENT_2FA_KEY,
      [context.getHandler(), context.getClass()]
    );

    if ((!requiredRoles || requiredRoles.length === 0) && !requireRecent2fa) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthRequest>();
    const user = req.auth?.user;
    if (!user) {
      throw new AuthApiException("Unauthorized", 401);
    }

    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(user.role)) {
      throw new AuthApiException("Forbidden", 403);
    }

    const isPrivileged = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (isPrivileged) {
      const env = loadApiEnv();
      if (env.totpEnforcementMode === "required" && !user.totpEnabled) {
        throw new HttpException(
          {
            error:
              "Two-factor authentication enrollment is required for administrative access.",
            code: "TOTP_ENROLLMENT_REQUIRED",
          },
          403
        );
      }

      if (requireRecent2fa && user.totpEnabled) {
        const verifiedAt = req.auth?.twoFactorVerifiedAt;
        if (
          !verifiedAt ||
          Date.now() - verifiedAt.getTime() > RECENT_2FA_WINDOW_MS
        ) {
          throw new HttpException(
            {
              error:
                "Recent two-factor authentication verification is required for this sensitive operation.",
              code: "TOTP_STEP_UP_REQUIRED",
            },
            403
          );
        }
      }
    }

    return true;
  }
}
