"use client";

export interface RazorpayClientPayload {
  orderId: string;
  amountSubunits: number;
  currency: string;
  keyId: string;
}

export interface RazorpayCheckoutResult {
  outcome: "verified" | "cancelled" | "failed" | "pending";
  message?: string;
}

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailedResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (res: RazorpayFailedResponse) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";
let scriptLoadPromise: Promise<void> | null = null;

export function loadRazorpayScript(timeoutMs = 10_000): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Razorpay Checkout requires a browser environment."));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SCRIPT_URL}"]`
    );
    if (existing && window.Razorpay) {
      resolve();
      return;
    }

    const script = existing || document.createElement("script");
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;

    const timer = window.setTimeout(() => {
      scriptLoadPromise = null;
      reject(new Error("Timed out loading payment checkout script. Please retry."));
    }, timeoutMs);

    script.onload = () => {
      window.clearTimeout(timer);
      if (window.Razorpay) {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new Error("Payment checkout script loaded without Razorpay constructor."));
      }
    };

    script.onerror = () => {
      window.clearTimeout(timer);
      scriptLoadPromise = null;
      reject(new Error("Failed to load Razorpay Checkout. Check your internet connection."));
    };

    if (!existing) {
      document.body.appendChild(script);
    }
  });

  return scriptLoadPromise;
}

async function pollTransactionStatus(transactionId: string): Promise<RazorpayCheckoutResult> {
  try {
    const res = await fetch(`/api/payments/status?transactionId=${encodeURIComponent(transactionId)}`);
    if (!res.ok) {
      return {
        outcome: "pending",
        message: "Payment verification timed out. Status will reconcile automatically via webhook.",
      };
    }
    const data = (await res.json()) as { status?: string };
    if (data.status === "PAID") {
      return { outcome: "verified", message: "Payment confirmed." };
    }
    if (data.status === "FAILED") {
      return { outcome: "failed", message: "Payment failed. Please retry." };
    }
    return {
      outcome: "pending",
      message: "Payment is still processing. Refresh in a moment to see updated status.",
    };
  } catch {
    return {
      outcome: "pending",
      message: "Network interrupted during verification. Webhook will reconcile your payment.",
    };
  }
}

export async function openRazorpayCheckout(params: {
  transactionId: string;
  clientPayload: RazorpayClientPayload;
  serviceTitle: string;
  bookingNumber: string;
  customerName?: string;
  customerEmail?: string;
}): Promise<RazorpayCheckoutResult> {
  await loadRazorpayScript();

  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error("Razorpay Checkout is unavailable.");
  }

  return new Promise<RazorpayCheckoutResult>((resolve) => {
    let settled = false;
    const finish = (res: RazorpayCheckoutResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    const rzp = new RazorpayCtor({
      key: params.clientPayload.keyId,
      amount: params.clientPayload.amountSubunits,
      currency: params.clientPayload.currency,
      name: "Crescent",
      description: `${params.serviceTitle} (${params.bookingNumber})`,
      order_id: params.clientPayload.orderId,
      prefill: {
        name: params.customerName || undefined,
        email: params.customerEmail || undefined,
      },
      theme: { color: "#4F46E5" },
      modal: {
        ondismiss: () => {
          finish({
            outcome: "cancelled",
            message: "Payment cancelled. You can retry anytime from your bookings.",
          });
        },
      },
      handler: async (response: RazorpayHandlerResponse) => {
        try {
          const verifyRes = await fetch("/api/payments/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              transactionId: params.transactionId,
              externalPaymentId: response.razorpay_payment_id,
              signature: response.razorpay_signature,
            }),
          });
          const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
            verified?: boolean;
            status?: string;
            error?: string;
          };

          if (verifyRes.ok && verifyJson.verified && verifyJson.status === "PAID") {
            finish({ outcome: "verified", message: "Payment verified! Booking confirmed." });
            return;
          }

          finish({
            outcome: "failed",
            message: verifyJson.error || "Payment signature verification failed.",
          });
        } catch {
          const polled = await pollTransactionStatus(params.transactionId);
          finish(polled);
        }
      },
    });

    rzp.on("payment.failed", (resp: RazorpayFailedResponse) => {
      finish({
        outcome: "failed",
        message: resp.error?.description || "Payment failed. Please try another method.",
      });
    });

    rzp.open();
  });
}
