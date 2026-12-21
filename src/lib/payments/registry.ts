import { StripeGateway } from "./gateways/stripe-gateway";
import { RazorpayGateway } from "./gateways/razorpay-gateway";
import { SandboxGateway } from "./gateways/sandbox-gateway";
import type { PaymentGateway, PaymentGatewayName } from "./types";

const gateways: Record<PaymentGatewayName, PaymentGateway> = {
  stripe: new StripeGateway(),
  razorpay: new RazorpayGateway(),
  sandbox: new SandboxGateway(),
};

export function getGatewayByName(name: string): PaymentGateway {
  const normalized = name.toLowerCase() as PaymentGatewayName;
  if (normalized in gateways) {
    return gateways[normalized];
  }
  throw new Error(`Unsupported payment gateway: ${name}`);
}

export function getConfiguredGateway(): PaymentGateway {
  const configured = (process.env.PAYMENT_GATEWAY || "stripe").toLowerCase();
  const primary = getGatewayByName(configured);

  if (primary.isConfigured()) {
    return primary;
  }

  // Fallback to sandbox ONLY outside production when no live gateway keys are set
  if (process.env.NODE_ENV !== "production") {
    return gateways.sandbox;
  }

  throw new Error(`Live payment gateway (${primary.name}) is not configured.`);
}
