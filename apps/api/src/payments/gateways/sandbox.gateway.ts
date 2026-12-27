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

export class SandboxGateway implements PaymentGateway {
  readonly name = "sandbox" as const;

  isConfigured(): boolean {
    return process.env.NODE_ENV !== "production";
  }

  getSupportedPaymentMethods(): string[] {
    return ["SANDBOX_CARD"];
  }

  getSupportedCurrencies(): string[] {
    return ["GBP", "INR", "USD", "EUR"];
  }

  async createCheckout(input: CheckoutRequest): Promise<CheckoutResponse> {
    if (!this.isConfigured()) {
      throw new Error("Sandbox payments are disabled in production mode.");
    }
    const externalOrderId = `sandbox_${Date.now()}_${input.internalTransactionId.slice(0, 6)}`;
    return {
      gateway: this.name,
      internalTransactionId: input.internalTransactionId,
      externalOrderId,
      status: "PAID",
    };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    if (!this.isConfigured()) {
      return { verified: false, status: "FAILED" };
    }
    return {
      verified: true,
      status: "PAID",
      externalPaymentId: input.externalOrderId,
    };
  }

  async verifyWebhook(input: WebhookVerifyInput): Promise<WebhookEvent> {
    if (!this.isConfigured()) {
      throw new Error("Sandbox webhooks are disabled in production.");
    }
    const parsed = JSON.parse(input.rawBody) as {
      eventId?: string;
      eventType?: WebhookEvent["eventType"];
      bookingId?: string;
      internalTransactionId?: string;
      externalOrderId?: string;
    };
    return {
      eventId: parsed.eventId || `sandbox_evt_${Date.now()}`,
      eventType: parsed.eventType || "ignored",
      bookingId: parsed.bookingId,
      internalTransactionId: parsed.internalTransactionId,
      externalOrderId: parsed.externalOrderId,
    };
  }

  async getPaymentStatus(externalOrderId: string): Promise<PaymentStatusResult> {
    return { externalOrderId, status: "PAID" };
  }

  async refundPayment(_input: RefundRequestInput): Promise<RefundResult> {
    return {
      refunded: true,
      externalRefundId: `sandbox_refund_${Date.now()}`,
      status: "REFUNDED",
    };
  }
}
