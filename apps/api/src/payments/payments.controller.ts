import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  AuthApiException,
  type AuthRequest,
  type SessionContext,
} from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { createApiLogger } from "../common/logger";
import { PaymentsService } from "./payments.service";
import type { PaymentGatewayName } from "./types";

function toWebHeaders(
  expressHeaders: Record<string, string | string[] | undefined>
): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(expressHeaders)) {
    if (typeof value === "string") {
      headers.set(key, value);
    } else if (Array.isArray(value)) {
      for (const v of value) {
        headers.append(key, v);
      }
    }
  }
  return headers;
}

function detectGateway(headers: Headers): PaymentGatewayName {
  if (headers.get("stripe-signature")) return "stripe";
  if (headers.get("x-razorpay-signature")) return "razorpay";
  const configured = (process.env.PAYMENT_GATEWAY || "stripe").toLowerCase();
  if (configured === "razorpay" || configured === "sandbox") return configured;
  return "stripe";
}

function extractRawBody(req: RawBodyRequest<Request>): string {
  if (!req.rawBody || !Buffer.isBuffer(req.rawBody)) {
    throw new AuthApiException(
      "Raw webhook body is required for signature verification",
      400
    );
  }
  return req.rawBody.toString("utf8");
}

@ApiTags("payments")
@Controller("payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  private handleError(
    res: Response,
    err: unknown,
    fallback: string,
    requestId?: string
  ): void {
    if (err instanceof HttpException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger("api.payments", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Post("checkout")
  @UseGuards(OriginGuard, JwtSessionGuard)
  @ApiOperation({ summary: "Initiate payment checkout for a booking" })
  async initiateCheckout(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { bookingId?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const bookingId = body?.bookingId;
      if (!bookingId) {
        res.status(400).json({ error: "bookingId is required" });
        return;
      }

      const checkout = await this.paymentsService.initiateCheckout(
        bookingId,
        auth.user
      );
      createApiLogger("api.payments.checkout", {
        requestId: req.requestId,
      }).info(
        {
          event: "payment_checkout_initiated",
          bookingId,
          userId: auth.user.id,
          gateway: checkout.gateway,
          transactionId: checkout.internalTransactionId,
        },
        "Checkout initiated"
      );

      res.status(200).json({
        ok: true,
        checkoutUrl: checkout.checkoutUrl,
        clientPayload: checkout.clientPayload,
        transactionId: checkout.internalTransactionId,
        externalOrderId: checkout.externalOrderId,
        gateway: checkout.gateway,
        status: checkout.status,
        mode: checkout.mode,
      });
    } catch (err) {
      this.handleError(
        res,
        err,
        "Payment initialization failed",
        req.requestId
      );
    }
  }

  @Get("status")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Get status of a payment transaction" })
  async getStatus(
    @CurrentAuth() auth: SessionContext,
    @Query("transactionId") transactionId: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      if (!transactionId) {
        res.status(400).json({ error: "transactionId is required" });
        return;
      }
      const status = await this.paymentsService.getTransactionStatus(
        transactionId,
        auth.user.id
      );
      res.status(200).json(status);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to check payment status",
        req.requestId
      );
    }
  }

  @Post("verify")
  @UseGuards(OriginGuard, JwtSessionGuard)
  @ApiOperation({ summary: "Verify and confirm a payment transaction" })
  async verifyPayment(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body:
      | {
          transactionId?: string;
          externalPaymentId?: string;
          signature?: string;
        }
      | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const transactionId = body?.transactionId;
      if (!transactionId) {
        res.status(400).json({ error: "transactionId is required" });
        return;
      }

      const result = await this.paymentsService.verifyAndConfirmPayment({
        internalTransactionId: transactionId,
        externalPaymentId: body?.externalPaymentId,
        signature: body?.signature,
        userId: auth.user.id,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Payment verification failed",
        req.requestId
      );
    }
  }

  @Post("webhook")
  @ApiOperation({ summary: "Handle gateway-detected payment webhook" })
  async handleGenericWebhook(
    @Req() req: RawBodyRequest<AuthRequest>,
    @Res() res: Response
  ) {
    try {
      const headers = toWebHeaders(req.headers);
      const gatewayName = detectGateway(headers);
      const rawBody = extractRawBody(req);
      const result = await this.paymentsService.handleWebhook(
        gatewayName,
        rawBody,
        headers
      );
      createApiLogger("api.payments.webhook", {
        requestId: req.requestId,
      }).info(
        { event: "payment_webhook_processed", gateway: gatewayName },
        "Webhook processed"
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Webhook processing failed",
        req.requestId
      );
    }
  }

  @Post("webhook/:gateway")
  @ApiOperation({ summary: "Handle explicit gateway payment webhook" })
  async handleGatewayWebhook(
    @Param("gateway") gateway: string,
    @Req() req: RawBodyRequest<AuthRequest>,
    @Res() res: Response
  ) {
    try {
      const normalized = gateway.toLowerCase();
      if (
        normalized !== "stripe" &&
        normalized !== "razorpay" &&
        normalized !== "sandbox"
      ) {
        res.status(400).json({ error: "Unsupported payment gateway" });
        return;
      }
      const headers = toWebHeaders(req.headers);
      const rawBody = extractRawBody(req);
      const result = await this.paymentsService.handleWebhook(
        normalized as PaymentGatewayName,
        rawBody,
        headers
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Webhook processing failed",
        req.requestId
      );
    }
  }
}
