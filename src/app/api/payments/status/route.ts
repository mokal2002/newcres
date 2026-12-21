import { NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const transactionId = new URL(request.url).searchParams.get("transactionId");
    if (!transactionId) {
      return NextResponse.json({ error: "transactionId is required" }, { status: 400 });
    }
    const status = await PaymentService.getTransactionStatus(transactionId, user.id);
    return NextResponse.json(status);
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to check payment status" }, { status: 500 });
  }
}
