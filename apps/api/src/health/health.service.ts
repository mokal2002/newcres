import { Injectable } from "@nestjs/common";
import { prisma } from "@crescent/db";
import type { HealthResponse } from "@crescent/shared";

@Injectable()
export class HealthService {
  async check(): Promise<HealthResponse> {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        status: "ok",
        service: "crescent-api",
        database: "connected",
        timestamp: new Date().toISOString(),
      };
    } catch {
      return {
        status: "error",
        service: "crescent-api",
        database: "disconnected",
        timestamp: new Date().toISOString(),
      };
    }
  }
}
