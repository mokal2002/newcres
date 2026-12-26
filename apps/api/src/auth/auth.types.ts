import { HttpException } from "@nestjs/common";
import type { Request } from "express";

export type UserRoleType =
  | "CUSTOMER"
  | "PROVIDER"
  | "STAFF"
  | "ADMIN"
  | "SUPER_ADMIN";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  role: UserRoleType;
  avatarUrl: string | null;
  isVerifiedProvider: boolean;
  isActive: boolean;
  employerId: string | null;
}

export interface SessionContext {
  user: SessionUser;
  sessionId: string;
}

export interface AuthRequest extends Request {
  auth?: SessionContext;
  requestId?: string;
  cookies: Record<string, string | undefined>;
}

export class AuthApiException extends HttpException {
  constructor(message: string, status: number) {
    super({ error: message }, status);
  }
}
