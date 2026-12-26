import {
  BadRequestException,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Response } from "express";

/**
 * Ensures malformed JSON payloads rejected by Express body-parser return
 * the agreed `{ error: string }` shape without exposing parser internals.
 */
@Catch(BadRequestException, SyntaxError)
export class JsonParseExceptionFilter implements ExceptionFilter {
  catch(exception: BadRequestException | SyntaxError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    const cause = (exception as { cause?: unknown }).cause;
    const type = (exception as { type?: unknown }).type;
    const isJsonParseError =
      exception instanceof SyntaxError ||
      cause instanceof SyntaxError ||
      type === "entity.parse.failed" ||
      (exception instanceof BadRequestException &&
        /JSON|Unexpected token|Expected property name|Unexpected end of JSON|Unterminated string/i.test(
          exception.message
        ));

    if (isJsonParseError) {
      res.status(400).json({ error: "Invalid JSON request body." });
      return;
    }

    if (exception instanceof BadRequestException) {
      res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }

    res.status(400).json({ error: "Bad request" });
  }
}
