import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AuthRequest, SessionContext } from "../auth.types";

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionContext | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    return req.auth;
  }
);
