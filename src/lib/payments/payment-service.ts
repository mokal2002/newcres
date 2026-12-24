import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { getConfiguredGateway, getGatewayByName } from "./registry";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "@/lib/notifications-outbox";
import type {
  CheckoutResponse,
  PaymentGatewayName,
  RefundResult,
  VerifyPaymentResult,
} from "./types";

export class PaymentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class PaymentService {
  static async initiateCheckout(
    bookingId: string,
    user: { id: string; email: string; name: string }
  ): Promise<CheckoutResponse & { mode: string }> {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { service: { select: { title: true, slug: true } } },
    });

    if (!booking || booking.customerId !== user.id) {
      throw new PaymentError("Booking not found", 404);
    }

    if (booking.paymentStatus === "PAID") {
      throw new PaymentError("Booking is already paid", 400);
    }

    let gateway;
    try {
      gateway = getConfiguredGateway();
    } catch (err) {
      throw new PaymentError(
        err instanceof Error ? err.message : "Live payment gateway is not configured.",
        503
      );
    }

    const gross = Number(booking.totalPrice);
    const currency = (booking.currency || process.env.DEFAULT_CURRENCY || "INR").toUpperCase();
    if (!gateway.getSupportedCurrencies().includes(currency)) {
      throw new PaymentError(
        `Currency ${currency} is not supported by ${gateway.name} gateway. Supported: ${gateway.getSupportedCurrencies().join(", ")}`,
        400
      );
    }

    // Serialize concurrent checkout attempts for the same bookingId
    const txSetup = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`checkout:${bookingId}`}))`;

      const freshBooking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!freshBooking || freshBooking.paymentStatus === "PAID") {
        throw new PaymentError("Booking is already paid", 400);
      }

      const existingPending = await tx.payment.findFirst({
        where: {
          bookingId: booking.id,
          status: "PENDING",
          gateway: gateway.name,
        },
        orderBy: { createdAt: "desc" },
      });

      if (existingPending) {
        if (existingPending.gatewayOrderId && existingPending.metadata) {
          const meta = existingPending.metadata as Record<string, unknown>;
          return {
            reused: {
              gateway: existingPending.gateway as PaymentGatewayName,
              internalTransactionId: existingPending.id,
              externalOrderId: existingPending.gatewayOrderId,
              checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : undefined,
              clientPayload:
                meta.clientPayload && typeof meta.clientPayload === "object"
                  ? (meta.clientPayload as Record<string, string | number>)
                  : undefined,
              status: "PENDING" as const,
              mode: existingPending.gateway,
            },
            payment: null,
          };
        }
        throw new PaymentError("A payment checkout is already in progress for this booking", 409);
      }

      const created = await tx.payment.create({
        data: {
          bookingId: booking.id,
          userId: user.id,
          gateway: gateway.name,
          amount: gross,
          currency,
          status: "PENDING",
          refundStatus: "NONE",
          method: gateway.name.toUpperCase(),
        },
      });
      return { reused: null, payment: created };
    });

    if (txSetup.reused) {
      return txSetup.reused;
    }

    const payment = txSetup.payment!;

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const checkout = await gateway.createCheckout({
      internalTransactionId: payment.id,
      bookingId: booking.id,
      bookingNumber: booking.bookingNumber,
      amount: gross,
      currency,
      customerEmail: user.email,
      customerName: user.name,
      serviceTitle: booking.service.title,
      description: `Booking ${booking.bookingNumber} on ${booking.startDate.toDateString()}`,
      successUrl: `${appUrl}/dashboard?tab=bookings&paid=true&tx=${payment.id}`,
      cancelUrl: `${appUrl}/dashboard?tab=bookings&cancelled=true&tx=${payment.id}`,
    });

    if (checkout.status === "PAID") {
      await this.markPaymentSucceeded({
        internalTransactionId: payment.id,
        bookingId: booking.id,
        externalOrderId: checkout.externalOrderId,
        externalPaymentId: checkout.externalOrderId,
      });
    } else {
      await prisma.$transaction([
        prisma.payment.update({
          where: { id: payment.id },
          data: {
            externalId: checkout.externalOrderId,
            gatewayOrderId: checkout.externalOrderId,
            metadata: {
              ...(checkout.rawMetadata || {}),
              checkoutUrl: checkout.checkoutUrl ?? null,
              clientPayload: checkout.clientPayload ?? null,
            },
          },
        }),
        prisma.booking.update({
          where: { id: booking.id },
          data: {
            ...(gateway.name === "stripe" ? { stripeSessionId: checkout.externalOrderId } : {}),
          },
        }),
      ]);
    }

    return {
      ...checkout,
      mode: gateway.name,
    };
  }

  static async verifyAndConfirmPayment(params: {
    internalTransactionId: string;
    externalPaymentId?: string;
    signature?: string;
    userId: string;
  }): Promise<VerifyPaymentResult> {
    const payment = await prisma.payment.findUnique({
      where: { id: params.internalTransactionId },
      include: { booking: true },
    });

    if (!payment || payment.userId !== params.userId) {
      throw new PaymentError("Transaction not found", 404);
    }

    if (payment.status === "PAID") {
      return {
        verified: true,
        status: "PAID",
        externalPaymentId: payment.gatewayPaymentId || payment.externalId || undefined,
      };
    }

    // Always use the transaction's original gateway, never the global env switch
    const gateway = getGatewayByName(payment.gateway);
    const result = await gateway.verifyPayment({
      internalTransactionId: payment.id,
      externalOrderId: payment.gatewayOrderId || payment.externalId || "",
      externalPaymentId: params.externalPaymentId,
      signature: params.signature,
    });

    if (result.verified && result.status === "PAID") {
      if (result.currency && result.currency.toUpperCase() !== payment.currency.toUpperCase()) {
        throw new PaymentError(
          `Payment currency mismatch: expected ${payment.currency}, got ${result.currency}`,
          409
        );
      }
      if (result.amount !== undefined && Math.abs(result.amount - Number(payment.amount)) > 0.01) {
        throw new PaymentError(
          `Payment amount mismatch: expected ${Number(payment.amount)}, got ${result.amount}`,
          409
        );
      }
      await this.markPaymentSucceeded({
        internalTransactionId: payment.id,
        bookingId: payment.bookingId,
        externalOrderId: payment.gatewayOrderId || payment.externalId || undefined,
        externalPaymentId: result.externalPaymentId,
        currency: payment.currency,
      });
    } else if (result.status === "FAILED") {
      await prisma.$transaction([
        prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } }),
        prisma.booking.update({ where: { id: payment.bookingId }, data: { paymentStatus: "FAILED" } }),
      ]);
    }

    return result;
  }

  static async getTransactionStatus(internalTransactionId: string, userId: string) {
    const payment = await prisma.payment.findUnique({
      where: { id: internalTransactionId },
    });
    if (!payment || payment.userId !== userId) {
      throw new PaymentError("Transaction not found", 404);
    }
    if (payment.status === "PAID" || payment.status === "REFUNDED") {
      return {
        transactionId: payment.id,
        gateway: payment.gateway,
        status: payment.status,
        refundStatus: payment.refundStatus,
      };
    }
    const gateway = getGatewayByName(payment.gateway);
    if (gateway.isConfigured() && (payment.gatewayOrderId || payment.externalId)) {
      const live = await gateway.getPaymentStatus(payment.gatewayOrderId || payment.externalId || "");
      return {
        transactionId: payment.id,
        gateway: payment.gateway,
        status: live.status,
        refundStatus: payment.refundStatus,
      };
    }
    return {
      transactionId: payment.id,
      gateway: payment.gateway,
      status: payment.status,
      refundStatus: payment.refundStatus,
    };
  }

  static async handleWebhook(
    gatewayName: PaymentGatewayName,
    rawBody: string,
    headers: Headers
  ): Promise<{ received: boolean; duplicate?: boolean }> {
    const gateway = getGatewayByName(gatewayName);
    if (!gateway.isConfigured()) {
      throw new PaymentError(`${gatewayName} webhook is not configured`, 400);
    }

    const event = await gateway.verifyWebhook({ rawBody, headers });

    // Idempotency guard: check if this webhookEventId was already processed
    if (event.eventId) {
      const seen = await prisma.payment.findFirst({
        where: { webhookEventId: event.eventId },
        select: { id: true },
      });
      if (seen) {
        return { received: true, duplicate: true };
      }
    }

    if (event.eventType === "payment.succeeded") {
      let txId = event.internalTransactionId;
      let bookingId = event.bookingId;

      if (!txId && event.externalOrderId) {
        const existing = await prisma.payment.findFirst({
          where: {
            OR: [{ gatewayOrderId: event.externalOrderId }, { externalId: event.externalOrderId }],
          },
        });
        if (existing) {
          txId = existing.id;
          bookingId = existing.bookingId;
        }
      }

      if (bookingId) {
        await this.markPaymentSucceeded({
          internalTransactionId: txId,
          bookingId,
          externalOrderId: event.externalOrderId,
          externalPaymentId: event.externalPaymentId,
          webhookEventId: event.eventId,
          gatewayName,
        });
      }
    } else if (event.eventType === "payment.failed") {
      const existing = await prisma.payment.findFirst({
        where: {
          OR: [
            ...(event.externalOrderId ? [{ gatewayOrderId: event.externalOrderId }] : []),
            ...(event.externalPaymentId ? [{ gatewayPaymentId: event.externalPaymentId }] : []),
          ],
        },
      });
      if (existing) {
        await prisma.$transaction([
          prisma.payment.update({
            where: { id: existing.id },
            data: { status: "FAILED", webhookEventId: event.eventId },
          }),
          prisma.booking.update({
            where: { id: existing.bookingId },
            data: { paymentStatus: "FAILED" },
          }),
        ]);
      }
    } else if (event.eventType === "payment.refunded") {
      const existing = await prisma.payment.findFirst({
        where: {
          OR: [
            ...(event.externalPaymentId ? [{ gatewayPaymentId: event.externalPaymentId }] : []),
            ...(event.externalOrderId ? [{ gatewayOrderId: event.externalOrderId }] : []),
          ],
        },
      });
      if (existing) {
        await prisma.$transaction([
          prisma.payment.update({
            where: { id: existing.id },
            data: {
              status: "REFUNDED",
              refundStatus: "REFUNDED",
              refundedAmount: existing.amount,
              webhookEventId: event.eventId,
            },
          }),
          prisma.booking.update({
            where: { id: existing.bookingId },
            data: { paymentStatus: "REFUNDED", status: "CANCELLED" },
          }),
        ]);
      }
    }

    return { received: true };
  }

  static async refundBookingPayment(params: {
    bookingId: string;
    amount: number;
    reason?: string;
  }): Promise<RefundResult> {
    const payment = await prisma.payment.findFirst({
      where: { bookingId: params.bookingId, status: "PAID" },
      orderBy: { createdAt: "desc" },
    });

    if (!payment) {
      return { refunded: true, status: "REFUNDED" };
    }

    // Always refund through the payment's original gateway
    const gateway = getGatewayByName(payment.gateway);
    let result: RefundResult = { refunded: true, status: "REFUNDED" };
    const extPayId = payment.gatewayPaymentId || payment.externalId;

    if (gateway.name !== "sandbox" && gateway.isConfigured() && extPayId) {
      result = await gateway.refundPayment({
        externalPaymentId: extPayId,
        externalOrderId: payment.gatewayOrderId || undefined,
        amount: params.amount,
        currency: payment.currency,
        reason: params.reason,
      });
    }

    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: result.refunded ? "REFUNDED" : payment.status,
        refundStatus: result.status,
        refundedAmount: result.refunded ? params.amount : payment.refundedAmount,
      },
    });

    return result;
  }

  private static async markPaymentSucceeded(params: {
    internalTransactionId?: string;
    bookingId: string;
    externalOrderId?: string;
    externalPaymentId?: string;
    webhookEventId?: string;
    gatewayName?: PaymentGatewayName;
    currency?: string;
  }) {
    const booking = await prisma.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        customer: { select: { email: true, name: true } },
        service: { select: { title: true } },
      },
    });
    if (!booking || booking.paymentStatus === "PAID") return;

    const gross = Number(booking.totalPrice);
    const fee = Number(booking.platformFee);
    const net = Number(booking.providerEarnings);
    const rate = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 10;

    await prisma.$transaction(async (tx) => {
      const claimedBooking = await tx.booking.updateMany({
        where: { id: booking.id, paymentStatus: { not: "PAID" } },
        data: {
          status: "PAID",
          paymentStatus: "PAID",
          ...(params.externalPaymentId && (params.gatewayName === "stripe" || !params.gatewayName)
            ? { stripePaymentIntentId: params.externalPaymentId }
            : {}),
        },
      });
      if (claimedBooking.count === 0) return;

      if (params.internalTransactionId) {
        await tx.payment.updateMany({
          where: { id: params.internalTransactionId, status: { not: "PAID" } },
          data: {
            status: "PAID",
            externalId: params.externalOrderId ?? undefined,
            gatewayOrderId: params.externalOrderId ?? undefined,
            gatewayPaymentId: params.externalPaymentId ?? undefined,
            webhookEventId: params.webhookEventId ?? undefined,
          },
        });
      } else {
        await tx.payment.create({
          data: {
            bookingId: booking.id,
            userId: booking.customerId,
            gateway: params.gatewayName || "stripe",
            amount: gross,
            currency: (params.currency || process.env.DEFAULT_CURRENCY || "INR").toUpperCase(),
            status: "PAID",
            method: (params.gatewayName || "stripe").toUpperCase(),
            externalId: params.externalOrderId,
            gatewayOrderId: params.externalOrderId,
            gatewayPaymentId: params.externalPaymentId,
            webhookEventId: params.webhookEventId,
          },
        });
      }

      await tx.commission.upsert({
        where: { bookingId: booking.id },
        create: {
          bookingId: booking.id,
          providerId: booking.providerId,
          currency: booking.currency || "INR",
          grossAmount: gross,
          rate,
          feeAmount: fee,
          netAmount: net,
          status: "UNPAID",
        },
        update: {},
      });

      await enqueueOutboxEvents(tx, [
        {
          idempotencyKey: `payment:succeeded:${booking.id}`,
          eventType: "PAYMENT_SUCCEEDED",
          recipientId: booking.customerId,
          title: `Payment Confirmed — ${booking.bookingNumber}`,
          body: `Your payment of ₹${gross.toFixed(2)} for ${booking.service.title} has been confirmed.`,
          notificationType: "PAYMENT",
          link: "/dashboard?tab=bookings",
          metadata: { bookingId: booking.id },
        },
      ]);
    });

    await dispatchOutboxBestEffort([`payment:succeeded:${booking.id}`]);

    void sendEmail({
      to: booking.customer.email,
      subject: `Payment Confirmed — ${booking.bookingNumber}`,
      title: "Payment Received",
      bodyHtml: `<p>Hi ${booking.customer.name}, your payment for <strong>${booking.service.title}</strong> (${booking.bookingNumber}) has been confirmed.</p>`,
      cta: { label: "View Booking", url: `${env.APP_URL}/dashboard?tab=bookings` },
    }).catch(() => {});
  }
}
