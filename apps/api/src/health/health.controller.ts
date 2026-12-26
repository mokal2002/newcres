import { Controller, Get, HttpStatus, Inject, Res } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { HealthService } from "./health.service";

@ApiTags("Health")
@Controller("health")
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: "Check API liveness and PostgreSQL readiness" })
  @ApiOkResponse({
    description: "API and database are healthy",
    schema: {
      example: {
        status: "ok",
        service: "crescent-api",
        database: "connected",
        timestamp: "2026-12-27T00:00:00.000Z",
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: "Database connection failed",
  })
  async getHealth(@Res() res: Response) {
    const result = await this.healthService.check();
    const status =
      result.status === "ok" ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
    return res.status(status).json(result);
  }
}
