import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { createApiLogger, resolveRequestId, sanitizeLogPath } from "./logger";

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const requestId = resolveRequestId(
      req.headers["x-request-id"] ?? req.headers["x-correlation-id"]
    );
    (req as Request & { requestId?: string }).requestId = requestId;
    res.setHeader("x-request-id", requestId);

    const start = Date.now();
    const log = createApiLogger("http", { requestId });
    const safePath = sanitizeLogPath(req.originalUrl || req.url);
    res.on("finish", () => {
      log.info(
        {
          event: "http_request",
          method: req.method,
          path: safePath,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        },
        "Request completed"
      );
    });

    next();
  }
}
