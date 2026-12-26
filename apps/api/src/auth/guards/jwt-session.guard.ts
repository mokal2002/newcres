import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { AuthService } from "../auth.service";
import { SESSION_COOKIE } from "../cookie.util";
import { AuthApiException, type AuthRequest } from "../auth.types";

@Injectable()
export class JwtSessionGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const token = req.cookies?.[SESSION_COOKIE];
    const sessionCtx = await this.authService.getSessionContextFromToken(token);
    if (!sessionCtx) {
      throw new AuthApiException("Unauthorized", 401);
    }
    req.auth = sessionCtx;
    return true;
  }
}
