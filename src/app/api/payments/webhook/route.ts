import { NextResponse } from "next/server";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";
import type { PaymentGatewayName } from "@/lib/payments/types";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

function detectGateway(request: Request): PaymentGatewayName {
  if (request.headers.get("stripe-signature")) return "stripe";
  if (request.headers.get("x-razorpay-signature")) return "razorpay";
  const configured = (process.env.PAYMENT_GATEWAY || "stripe").toLowerCase();
  if (configured === "razorpay" || configured === "sandbox") return configured;
  return "stripe";
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.payments.webhook", { requestId });

  try {
    const gatewayName = detectGateway(request);
    const rawBody = await request.text();
    const result = await PaymentService.handleWebhook(gatewayName, rawBody, request.headers);
    log.info({ event: "payment_webhook_processed", gateway: gatewayName }, "Webhook processed");
    return attachRequestId(NextResponse.json(result), requestId);
  } catch (err) {
    if (err instanceof PaymentError) {
      log.warn({ event: "payment_failed", reason: err.message }, "Webhook rejected");
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    log.error({ err }, "Payment webhook error");
    void captureException(err, { component: "api.payments.webhook", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Webhook verification failed" }, { status: 400 }),
      requestId
    );
  }
}
