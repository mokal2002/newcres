import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createLogger } from "@/lib/logger";
import type { Prisma } from "@prisma/client";

const adminLog = createLogger("admin");

export function isAdminRole(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

export async function requireAdmin() {
  return requireRole(["ADMIN", "SUPER_ADMIN"]);
}

export async function requireSuperAdmin() {
  return requireRole(["SUPER_ADMIN"]);
}

export async function logAdminAction(params: {
  adminId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  previousValues?: unknown;
  newValues?: unknown;
  reason?: string | null;
  status?: "SUCCESS" | "FAILED";
}) {
  try {
    await prisma.auditLog.create({
      data: {
        adminId: params.adminId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        previousValues:
          params.previousValues !== undefined
            ? (params.previousValues as Prisma.InputJsonValue)
            : undefined,
        newValues:
          params.newValues !== undefined
            ? (params.newValues as Prisma.InputJsonValue)
            : undefined,
        reason: params.reason ?? null,
        status: params.status ?? "SUCCESS",
      },
    });
  } catch (err) {
    adminLog.error({ err }, "Failed to write AuditLog");
  }
}

export function sanitizeHtmlContent(input: string): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/\son\w+='[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}

export function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const escape = (val: string | number | boolean | null | undefined) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
}
