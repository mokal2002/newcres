import { Prisma, type PrismaClient } from "@prisma/client";
import { AuthApiException } from "../auth/auth.types";
import { createApiLogger } from "./logger";

const adminLog = createApiLogger("admin");

export async function logAdminAction(
  prisma: PrismaClient,
  params: {
    adminId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    previousValues?: unknown;
    newValues?: unknown;
    reason?: string | null;
    status?: "SUCCESS" | "FAILED";
  }
): Promise<void> {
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

export function toCsv(
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
): string {
  const escape = (val: string | number | boolean | null | undefined) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [
    headers.map(escape).join(","),
    ...rows.map((r) => r.map(escape).join(",")),
  ].join("\n");
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export function parsePaginationParams(
  rawPage: string | undefined,
  rawPageSize: string | undefined,
  options: { defaultPageSize?: number; maxPageSize?: number } = {}
): PaginationParams {
  const defaultPageSize = options.defaultPageSize ?? 20;
  const maxPageSize = options.maxPageSize ?? 100;

  let page = 1;
  if (rawPage !== undefined && rawPage !== "") {
    if (!/^\d+$/.test(rawPage)) {
      throw new AuthApiException(
        "Invalid page parameter: must be a positive integer",
        400
      );
    }
    page = Number(rawPage);
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new AuthApiException("Invalid page parameter: must be >= 1", 400);
    }
  }

  let pageSize = defaultPageSize;
  if (rawPageSize !== undefined && rawPageSize !== "") {
    if (!/^\d+$/.test(rawPageSize)) {
      throw new AuthApiException(
        "Invalid pageSize parameter: must be a positive integer",
        400
      );
    }
    pageSize = Number(rawPageSize);
    if (
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > maxPageSize
    ) {
      throw new AuthApiException(
        `Invalid pageSize parameter: must be between 1 and ${maxPageSize}`,
        400
      );
    }
  }

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
  };
}

export function buildPaginationMeta(
  page: number,
  pageSize: number,
  total: number
) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
