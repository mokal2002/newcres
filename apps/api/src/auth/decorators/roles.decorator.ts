import { SetMetadata } from "@nestjs/common";
import type { UserRoleType } from "../auth.types";

export const ROLES_KEY = "crescent_roles";
export const Roles = (...roles: UserRoleType[]) => SetMetadata(ROLES_KEY, roles);
