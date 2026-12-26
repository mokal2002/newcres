import { z } from "zod";

export const UserRoleValues = [
  "CUSTOMER",
  "PROVIDER",
  "STAFF",
  "ADMIN",
  "SUPER_ADMIN",
] as const;

export const UserRoleSchema = z.enum(UserRoleValues);
export type SharedUserRole = z.infer<typeof UserRoleSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "error"]),
  service: z.string(),
  database: z.enum(["connected", "disconnected"]),
  timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
