import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ROLES_KEY } from "../decorators/roles.decorator";
import {
  AuthApiException,
  type AuthRequest,
  type UserRoleType,
} from "../auth.types";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRoleType[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()]
    );
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthRequest>();
    const user = req.auth?.user;
    if (!user) {
      throw new AuthApiException("Unauthorized", 401);
    }
    if (!requiredRoles.includes(user.role)) {
      throw new AuthApiException("Forbidden", 403);
    }
    return true;
  }
}
