import { NextResponse } from "next/server";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";
import type { PaymentGatewayName } from "@/lib/payments/types";

function detectGateway(request: Request): PaymentGatewayName {
  if (request.headers.get("stripe-signature")) return "stripe";
  if (request.headers.get("x-razorpay-signature")) return "razorpay";
  const configured = (process.env.PAYMENT_GATEWAY || "stripe").toLowerCase();
  if (configured === "razorpay" || configured === "sandbox") return configured;
  return "stripe";
}

export async function POST(request: Request) {
  try {
    const gatewayName = detectGateway(request);
    const rawBody = await request.text();
    const result = await PaymentService.handleWebhook(gatewayName, rawBody, request.headers);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Payment webhook error:", err);
    return NextResponse.json({ error: "Webhook verification failed" }, { status: 400 });
  }
}
