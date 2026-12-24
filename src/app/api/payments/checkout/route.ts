import { NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.payments.checkout", { requestId });

  try {
    const user = await requireAuth();
    const { bookingId } = (await request.json()) as { bookingId?: string };

    if (!bookingId) {
      return attachRequestId(
        NextResponse.json({ error: "bookingId is required" }, { status: 400 }),
        requestId
      );
    }

    const checkout = await PaymentService.initiateCheckout(bookingId, user);
    log.info(
      {
        event: "payment_checkout_initiated",
        bookingId,
        userId: user.id,
        gateway: checkout.gateway,
        transactionId: checkout.internalTransactionId,
      },
      "Checkout initiated"
    );

    return attachRequestId(
      NextResponse.json({
        ok: true,
        checkoutUrl: checkout.checkoutUrl,
        clientPayload: checkout.clientPayload,
        transactionId: checkout.internalTransactionId,
        externalOrderId: checkout.externalOrderId,
        gateway: checkout.gateway,
        status: checkout.status,
        mode: checkout.mode,
      }),
      requestId
    );
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaymentError) {
      log.warn({ event: "payment_failed", status: err.status, reason: err.message }, "Checkout rejected");
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    log.error({ err }, "POST /api/payments/checkout error");
    void captureException(err, { component: "api.payments.checkout", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Payment initialization failed" }, { status: 500 }),
      requestId
    );
  }
}
