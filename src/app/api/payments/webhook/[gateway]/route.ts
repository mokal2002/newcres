import { NextResponse } from "next/server";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";
import type { PaymentGatewayName } from "@/lib/payments/types";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ gateway: string }> }
) {
  try {
    const { gateway } = await params;
    const normalized = gateway.toLowerCase();
    if (normalized !== "stripe" && normalized !== "razorpay" && normalized !== "sandbox") {
      return NextResponse.json({ error: "Unsupported payment gateway" }, { status: 400 });
    }
    const rawBody = await request.text();
    const result = await PaymentService.handleWebhook(
      normalized as PaymentGatewayName,
      rawBody,
      request.headers
    );
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Webhook verification failed" }, { status: 400 });
  }
}
