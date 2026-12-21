import { NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const { bookingId } = (await request.json()) as { bookingId?: string };

    if (!bookingId) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const checkout = await PaymentService.initiateCheckout(bookingId, user);
    return NextResponse.json({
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
    if (err instanceof AuthError || err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/payments/checkout error:", err);
    return NextResponse.json({ error: "Payment initialization failed" }, { status: 500 });
  }
}
