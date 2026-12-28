import crypto from "node:crypto";
import type {
  CheckoutRequest,
  CheckoutResponse,
  PaymentGateway,
  PaymentStatusResult,
  RefundRequestInput,
  RefundResult,
  VerifyPaymentInput,
  VerifyPaymentResult,
  WebhookEvent,
  WebhookVerifyInput,
} from "../types";

export class RazorpayGateway implements PaymentGateway {
  readonly name = "razorpay" as const;

  private getKeyId(): string {
    return process.env.RAZORPAY_KEY_ID || "";
  }

  private getKeySecret(): string {
    return process.env.RAZORPAY_KEY_SECRET || "";
  }

  private getWebhookSecret(): string {
    return process.env.RAZORPAY_WEBHOOK_SECRET || "";
  }

  isConfigured(): boolean {
    return Boolean(this.getKeyId() && this.getKeySecret());
  }

  getSupportedPaymentMethods(): string[] {
    return ["UPI", "CARD", "NETBANKING", "WALLET"];
  }

  getSupportedCurrencies(): string[] {
    const extra = (process.env.RAZORPAY_SUPPORTED_CURRENCIES || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return Array.from(new Set(["INR", ...extra]));
  }

  private getAuthHeader(): string {
    if (!this.isConfigured()) {
      throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured.");
    }
    const token = Buffer.from(`${this.getKeyId()}:${this.getKeySecret()}`).toString("base64");
    return `Basic ${token}`;
  }

  private timingSafeHexEqual(expected: string, actual: string): boolean {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(actual, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  async createCheckout(input: CheckoutRequest): Promise<CheckoutResponse> {
    const amountSubunits = Math.round(input.amount * 100);
    const currency = input.currency.toUpperCase();

    const res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: this.getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountSubunits,
        currency,
        receipt: input.internalTransactionId.slice(0, 40),
        notes: {
          bookingId: input.bookingId,
          bookingNumber: input.bookingNumber,
          internalTransactionId: input.internalTransactionId,
        },
      }),
    });

    const data = (await res.json()) as { id?: string; receipt?: string; error?: { description?: string } };
    if (!res.ok || !data.id) {
      throw new Error(data?.error?.description || "Razorpay order creation failed.");
    }

    return {
      gateway: this.name,
      internalTransactionId: input.internalTransactionId,
      externalOrderId: data.id,
      status: "PENDING",
      clientPayload: {
        orderId: data.id,
        amountSubunits,
        currency,
        keyId: this.getKeyId(),
      },
      rawMetadata: { orderId: data.id, receipt: data.receipt },
    };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    if (!this.isConfigured()) {
      throw new Error("Razorpay is not configured.");
    }
    if (!input.externalPaymentId || !input.signature) {
      return { verified: false, status: "FAILED" };
    }

    const expectedSig = crypto
      .createHmac("sha256", this.getKeySecret())
      .update(`${input.externalOrderId}|${input.externalPaymentId}`)
      .digest("hex");

    if (!this.timingSafeHexEqual(expectedSig, input.signature)) {
      return { verified: false, status: "FAILED" };
    }

    const res = await fetch(`https://api.razorpay.com/v1/payments/${input.externalPaymentId}`, {
      headers: { Authorization: this.getAuthHeader() },
    });
    if (!res.ok) {
      return { verified: false, status: "PENDING" };
    }
    const payment = (await res.json()) as {
      id?: string;
      status?: string;
      amount?: number;
      currency?: string;
    };

    return {
      verified: payment.status === "captured",
      status: payment.status === "captured" ? "PAID" : payment.status === "failed" ? "FAILED" : "PENDING",
      externalPaymentId: payment.id,
      amount: typeof payment.amount === "number" ? payment.amount / 100 : undefined,
      currency: typeof payment.currency === "string" ? payment.currency.toUpperCase() : undefined,
    };
  }

  async verifyWebhook(input: WebhookVerifyInput): Promise<WebhookEvent> {
    const secret = this.getWebhookSecret();
    if (!secret) {
      throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured.");
    }
    const signature = input.headers.get("x-razorpay-signature");
    if (!signature) {
      throw new Error("Missing x-razorpay-signature header.");
    }

    const expected = crypto.createHmac("sha256", secret).update(input.rawBody).digest("hex");
    if (!this.timingSafeHexEqual(expected, signature)) {
      throw new Error("Invalid Razorpay webhook signature.");
    }

    const payload = JSON.parse(input.rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            notes?: Record<string, string>;
          };
        };
        refund?: { entity?: { id?: string; payment_id?: string } };
      };
    };

    const eventName = payload.event || "unknown";
    const paymentEntity = payload.payload?.payment?.entity;
    const eventId =
      input.headers.get("x-razorpay-event-id") ||
      `rzp_${eventName}_${paymentEntity?.id || Date.now()}`;

    if (eventName === "payment.captured" || eventName === "order.paid") {
      return {
        eventId,
        eventType: "payment.succeeded",
        bookingId: paymentEntity?.notes?.bookingId,
        internalTransactionId: paymentEntity?.notes?.internalTransactionId,
        externalOrderId: paymentEntity?.order_id,
        externalPaymentId: paymentEntity?.id,
        amount: typeof paymentEntity?.amount === "number" ? paymentEntity.amount / 100 : undefined,
        currency: paymentEntity?.currency?.toUpperCase(),
        rawType: eventName,
      };
    }

    if (eventName === "payment.failed") {
      return {
        eventId,
        eventType: "payment.failed",
        bookingId: paymentEntity?.notes?.bookingId,
        externalOrderId: paymentEntity?.order_id,
        externalPaymentId: paymentEntity?.id,
        rawType: eventName,
      };
    }

    if (eventName === "refund.processed") {
      const refundEntity = payload.payload?.refund?.entity;
      return {
        eventId,
        eventType: "payment.refunded",
        externalPaymentId: refundEntity?.payment_id,
        rawType: eventName,
      };
    }

    return { eventId, eventType: "ignored", rawType: eventName };
  }

  async getPaymentStatus(externalOrderId: string): Promise<PaymentStatusResult> {
    const res = await fetch(`https://api.razorpay.com/v1/orders/${externalOrderId}`, {
      headers: { Authorization: this.getAuthHeader() },
    });
    if (!res.ok) {
      return { externalOrderId, status: "PENDING" };
    }
    const order = (await res.json()) as { status?: string };
    return {
      externalOrderId,
      status: order.status === "paid" ? "PAID" : "PENDING",
    };
  }

  async refundPayment(input: RefundRequestInput): Promise<RefundResult> {
    const res = await fetch(`https://api.razorpay.com/v1/payments/${input.externalPaymentId}/refund`, {
      method: "POST",
      headers: {
        Authorization: this.getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: Math.round(input.amount * 100),
        notes: input.reason ? { reason: input.reason } : undefined,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json()) as {
      id?: string;
      status?: string;
      error?: { description?: string };
    };
    if (!res.ok) {
      throw new Error(data?.error?.description || `Razorpay refund failed (${res.status})`);
    }
    return {
      refunded: true,
      externalRefundId: data?.id,
      status: data.status === "processed" ? "REFUNDED" : "PENDING",
    };
  }
}
