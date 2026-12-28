export type PaymentGatewayName = "stripe" | "razorpay" | "sandbox";

export interface CheckoutRequest {
  internalTransactionId: string;
  bookingId: string;
  bookingNumber: string;
  amount: number;
  currency: string;
  customerEmail: string;
  customerName: string;
  serviceTitle: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata?: Record<string, string>;
}

export interface CheckoutResponse {
  gateway: PaymentGatewayName;
  internalTransactionId: string;
  externalOrderId: string;
  checkoutUrl?: string;
  clientPayload?: Record<string, string | number>;
  status: "PENDING" | "PAID";
  rawMetadata?: Record<string, unknown>;
}

export interface VerifyPaymentInput {
  internalTransactionId: string;
  externalOrderId: string;
  externalPaymentId?: string;
  signature?: string;
  rawPayload?: Record<string, unknown>;
}

export interface VerifyPaymentResult {
  verified: boolean;
  status: "PAID" | "PENDING" | "FAILED";
  externalPaymentId?: string;
  amount?: number;
  currency?: string;
  rawMetadata?: Record<string, unknown>;
}

export interface WebhookVerifyInput {
  rawBody: string;
  headers: Headers;
}

export interface WebhookEvent {
  eventId: string;
  eventType:
    | "payment.succeeded"
    | "payment.failed"
    | "payment.refunded"
    | "ignored";
  bookingId?: string;
  internalTransactionId?: string;
  externalOrderId?: string;
  externalPaymentId?: string;
  amount?: number;
  currency?: string;
  rawType?: string;
}

export interface PaymentStatusResult {
  externalOrderId: string;
  status: "PAID" | "PENDING" | "FAILED" | "REFUNDED";
  externalPaymentId?: string;
}

export interface RefundRequestInput {
  externalPaymentId: string;
  externalOrderId?: string;
  amount: number;
  currency: string;
  reason?: string;
  idempotencyKey?: string;
}

export interface RefundResult {
  refunded: boolean;
  externalRefundId?: string;
  status: "REFUNDED" | "PENDING" | "FAILED";
}

export interface PaymentGateway {
  readonly name: PaymentGatewayName;
  isConfigured(): boolean;
  createCheckout(input: CheckoutRequest): Promise<CheckoutResponse>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult>;
  verifyWebhook(input: WebhookVerifyInput): Promise<WebhookEvent>;
  getPaymentStatus(externalOrderId: string): Promise<PaymentStatusResult>;
  refundPayment(input: RefundRequestInput): Promise<RefundResult>;
  getSupportedPaymentMethods(): string[];
  getSupportedCurrencies(): string[];
}
