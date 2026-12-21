import { NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { PaymentService, PaymentError } from "@/lib/payments/payment-service";

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const { transactionId, externalPaymentId, signature } = (await request.json()) as {
      transactionId?: string;
      externalPaymentId?: string;
      signature?: string;
    };

    if (!transactionId) {
      return NextResponse.json({ error: "transactionId is required" }, { status: 400 });
    }

    const result = await PaymentService.verifyAndConfirmPayment({
      internalTransactionId: transactionId,
      externalPaymentId,
      signature,
      userId: user.id,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Payment verification failed" }, { status: 500 });
  }
}
