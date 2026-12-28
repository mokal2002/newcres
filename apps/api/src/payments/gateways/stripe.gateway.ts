import Stripe from "stripe";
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

export class StripeGateway implements PaymentGateway {
  readonly name = "stripe" as const;

  private getSecretKey(): string {
    return process.env.STRIPE_SECRET_KEY || "";
  }

  private getWebhookSecret(): string {
    return process.env.STRIPE_WEBHOOK_SECRET || "";
  }

  private getClient(): Stripe {
    const key = this.getSecretKey();
    if (!key) {
      throw new Error("STRIPE_SECRET_KEY is not configured.");
    }
    return new Stripe(key);
  }

  isConfigured(): boolean {
    return Boolean(this.getSecretKey());
  }

  getSupportedPaymentMethods(): string[] {
    return ["CARD", "APPLE_PAY", "GOOGLE_PAY"];
  }

  getSupportedCurrencies(): string[] {
    return ["GBP", "USD", "EUR", "INR"];
  }

  async createCheckout(input: CheckoutRequest): Promise<CheckoutResponse> {
    const stripe = this.getClient();
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: input.customerEmail,
      line_items: [
        {
          price_data: {
            currency: input.currency.toLowerCase(),
            product_data: {
              name: input.serviceTitle,
              description: input.description,
            },
            unit_amount: Math.round(input.amount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId: input.bookingId,
        internalTransactionId: input.internalTransactionId,
        ...(input.metadata || {}),
      },
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });

    return {
      gateway: this.name,
      internalTransactionId: input.internalTransactionId,
      externalOrderId: session.id,
      checkoutUrl: session.url ?? undefined,
      status: "PENDING",
      rawMetadata: { sessionId: session.id },
    };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const stripe = this.getClient();
    const session = await stripe.checkout.sessions.retrieve(input.externalOrderId);
    const paymentIntentId =
      typeof session.payment_intent === "string" ? session.payment_intent : undefined;

    if (session.payment_status === "paid") {
      return {
        verified: true,
        status: "PAID",
        externalPaymentId: paymentIntentId,
        amount: session.amount_total ? session.amount_total / 100 : undefined,
        currency: session.currency?.toUpperCase(),
      };
    }

    return {
      verified: false,
      status: session.status === "expired" ? "FAILED" : "PENDING",
      externalPaymentId: paymentIntentId,
    };
  }

  async verifyWebhook(input: WebhookVerifyInput): Promise<WebhookEvent> {
    const webhookSecret = this.getWebhookSecret();
    if (!webhookSecret) {
      throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
    }
    const signature = input.headers.get("stripe-signature");
    if (!signature) {
      throw new Error("Missing stripe-signature header.");
    }

    const stripe = this.getClient();
    const event = stripe.webhooks.constructEvent(input.rawBody, signature, webhookSecret);

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      return {
        eventId: event.id,
        eventType: "payment.succeeded",
        bookingId: session.metadata?.bookingId,
        internalTransactionId: session.metadata?.internalTransactionId,
        externalOrderId: session.id,
        externalPaymentId:
          typeof session.payment_intent === "string" ? session.payment_intent : undefined,
        amount: session.amount_total ? session.amount_total / 100 : undefined,
        currency: session.currency?.toUpperCase(),
        rawType: event.type,
      };
    }

    if (event.type === "payment_intent.payment_failed") {
      const intent = event.data.object as Stripe.PaymentIntent;
      return {
        eventId: event.id,
        eventType: "payment.failed",
        externalPaymentId: intent.id,
        rawType: event.type,
      };
    }

    if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      return {
        eventId: event.id,
        eventType: "payment.refunded",
        externalPaymentId:
          typeof charge.payment_intent === "string" ? charge.payment_intent : undefined,
        rawType: event.type,
      };
    }

    return {
      eventId: event.id,
      eventType: "ignored",
      rawType: event.type,
    };
  }

  async getPaymentStatus(externalOrderId: string): Promise<PaymentStatusResult> {
    const stripe = this.getClient();
    const session = await stripe.checkout.sessions.retrieve(externalOrderId);
    const externalPaymentId =
      typeof session.payment_intent === "string" ? session.payment_intent : undefined;

    if (session.payment_status === "paid") {
      return { externalOrderId, status: "PAID", externalPaymentId };
    }
    if (session.status === "expired") {
      return { externalOrderId, status: "FAILED", externalPaymentId };
    }
    return { externalOrderId, status: "PENDING", externalPaymentId };
  }

  async refundPayment(input: RefundRequestInput): Promise<RefundResult> {
    const stripe = this.getClient();
    const refund = await stripe.refunds.create(
      {
        payment_intent: input.externalPaymentId,
        amount: Math.round(input.amount * 100),
        reason: "requested_by_customer",
        metadata: input.reason ? { reason: input.reason } : undefined,
      },
      input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined
    );

    return {
      refunded: refund.status === "succeeded" || refund.status === "pending",
      externalRefundId: refund.id,
      status: refund.status === "succeeded" ? "REFUNDED" : "PENDING",
    };
  }
}
