import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "../common/outbox";
import { loadApiEnv } from "../config/env";
import { MailService } from "../mail/mail.service";
import { getConfiguredGateway, getGatewayByName } from "./registry";
import type {
  CheckoutResponse,
  PaymentGateway,
  PaymentGatewayName,
  RefundResult,
  VerifyPaymentResult,
  WebhookEvent,
} from "./types";

interface PostCommitNotification {
  bookingId: string;
  bookingNumber: string;
  customerEmail: string;
  customerName: string;
  serviceTitle: string;
  outboxKey: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly mailService: MailService
  ) {}

  async initiateCheckout(
    bookingId: string,
    user: SessionUser
  ): Promise<CheckoutResponse & { mode: string }> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { service: { select: { title: true, slug: true } } },
    });

    if (!booking || booking.customerId !== user.id) {
      throw new AuthApiException("Booking not found", 404);
    }

    if (booking.paymentStatus === "PAID") {
      throw new AuthApiException("Booking is already paid", 400);
    }

    let gateway: PaymentGateway;
    try {
      gateway = getConfiguredGateway();
    } catch (err) {
      throw new AuthApiException(
        err instanceof Error
          ? err.message
          : "Live payment gateway is not configured.",
        503
      );
    }

    const gross = Number(booking.totalPrice);
    const currency = (
      booking.currency ||
      process.env.DEFAULT_CURRENCY ||
      "INR"
    ).toUpperCase();
    if (!gateway.getSupportedCurrencies().includes(currency)) {
      throw new AuthApiException(
        `Currency ${currency} is not supported by ${gateway.name} gateway. Supported: ${gateway.getSupportedCurrencies().join(", ")}`,
        400
      );
    }

    const txSetup = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`checkout:${bookingId}`}))`;

      const freshBooking = await tx.booking.findUnique({
        where: { id: bookingId },
      });
      if (!freshBooking || freshBooking.paymentStatus === "PAID") {
        throw new AuthApiException("Booking is already paid", 400);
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
              checkoutUrl:
                typeof meta.checkoutUrl === "string"
                  ? meta.checkoutUrl
                  : undefined,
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
        throw new AuthApiException(
          "A payment checkout is already in progress for this booking",
          409
        );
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
    const env = loadApiEnv();
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || env.appUrl || "http://localhost:3000";

    let checkout: CheckoutResponse;
    try {
      checkout = await gateway.createCheckout({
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
    } catch (err) {
      await this.prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: "FAILED" },
        })
        .catch(() => {});
      throw err;
    }

    if (checkout.status === "PAID") {
      const notify = await this.prisma.$transaction((tx) =>
        this.markPaymentSucceededInTx(tx, {
          internalTransactionId: payment.id,
          bookingId: booking.id,
          externalOrderId: checkout.externalOrderId,
          externalPaymentId: checkout.externalOrderId,
        })
      );
      if (notify) {
        await this.dispatchPostCommit(notify);
      }
    } else {
      await this.prisma.$transaction([
        this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            externalId: checkout.externalOrderId,
            gatewayOrderId: checkout.externalOrderId,
            metadata: {
              ...(checkout.rawMetadata || {}),
              checkoutUrl: checkout.checkoutUrl ?? null,
              clientPayload: checkout.clientPayload ?? null,
            } as Prisma.InputJsonValue,
          },
        }),
        this.prisma.booking.update({
          where: { id: booking.id },
          data: {
            ...(gateway.name === "stripe"
              ? { stripeSessionId: checkout.externalOrderId }
              : {}),
          },
        }),
      ]);
    }

    return {
      ...checkout,
      mode: gateway.name,
    };
  }

  async getTransactionStatus(internalTransactionId: string, userId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: internalTransactionId },
    });
    if (!payment || payment.userId !== userId) {
      throw new AuthApiException("Transaction not found", 404);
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
    if (
      gateway.isConfigured() &&
      (payment.gatewayOrderId || payment.externalId)
    ) {
      const live = await gateway.getPaymentStatus(
        payment.gatewayOrderId || payment.externalId || ""
      );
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

  async verifyAndConfirmPayment(params: {
    internalTransactionId: string;
    externalPaymentId?: string;
    signature?: string;
    userId: string;
  }): Promise<VerifyPaymentResult> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: params.internalTransactionId },
      include: { booking: true },
    });

    if (!payment || payment.userId !== params.userId) {
      throw new AuthApiException("Transaction not found", 404);
    }

    if (payment.status === "PAID") {
      return {
        verified: true,
        status: "PAID",
        externalPaymentId:
          payment.gatewayPaymentId || payment.externalId || undefined,
      };
    }

    const gateway = getGatewayByName(payment.gateway);
    const result = await gateway.verifyPayment({
      internalTransactionId: payment.id,
      externalOrderId: payment.gatewayOrderId || payment.externalId || "",
      externalPaymentId: params.externalPaymentId,
      signature: params.signature,
    });

    if (result.verified && result.status === "PAID") {
      if (
        result.currency &&
        result.currency.toUpperCase() !== payment.currency.toUpperCase()
      ) {
        throw new AuthApiException(
          `Payment currency mismatch: expected ${payment.currency}, got ${result.currency}`,
          409
        );
      }
      if (
        result.amount !== undefined &&
        Math.abs(result.amount - Number(payment.amount)) > 0.01
      ) {
        throw new AuthApiException(
          `Payment amount mismatch: expected ${Number(payment.amount)}, got ${result.amount}`,
          409
        );
      }
      const notify = await this.prisma.$transaction((tx) =>
        this.markPaymentSucceededInTx(tx, {
          internalTransactionId: payment.id,
          bookingId: payment.bookingId,
          externalOrderId:
            payment.gatewayOrderId || payment.externalId || undefined,
          externalPaymentId: result.externalPaymentId,
          currency: payment.currency,
        })
      );
      if (notify) {
        await this.dispatchPostCommit(notify);
      }
    } else if (result.status === "FAILED") {
      await this.prisma.$transaction([
        this.prisma.payment.updateMany({
          where: { id: payment.id, status: { notIn: ["PAID", "REFUNDED"] } },
          data: { status: "FAILED" },
        }),
        this.prisma.booking.updateMany({
          where: {
            id: payment.bookingId,
            paymentStatus: { notIn: ["PAID", "REFUNDED"] },
          },
          data: { paymentStatus: "FAILED" },
        }),
      ]);
    }

    return result;
  }

  async handleWebhook(
    gatewayName: PaymentGatewayName,
    rawBody: string,
    headers: Headers
  ): Promise<{ received: boolean; duplicate?: boolean }> {
    const gateway = getGatewayByName(gatewayName);
    if (!gateway.isConfigured()) {
      throw new AuthApiException(`${gatewayName} webhook is not configured`, 400);
    }

    let event: WebhookEvent;
    try {
      event = await gateway.verifyWebhook({ rawBody, headers });
    } catch (err) {
      if (err instanceof AuthApiException) {
        throw err;
      }
      throw new AuthApiException(
        err instanceof Error ? err.message : "Webhook verification failed",
        400
      );
    }

    const outcome = await this.prisma.$transaction(async (tx) => {
      if (event.eventId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`webhook:${gatewayName}:${event.eventId}`}))`;
        const seen = await tx.payment.findFirst({
          where: { webhookEventId: event.eventId },
          select: { id: true },
        });
        if (seen) {
          return { received: true, duplicate: true, notify: null };
        }
      }

      if (event.eventType === "payment.succeeded") {
        let txId = event.internalTransactionId;
        let bookingId = event.bookingId;

        if (!txId && event.externalOrderId) {
          const existing = await tx.payment.findFirst({
            where: {
              OR: [
                { gatewayOrderId: event.externalOrderId },
                { externalId: event.externalOrderId },
              ],
            },
          });
          if (existing) {
            txId = existing.id;
            bookingId = existing.bookingId;
          }
        }

        if (bookingId) {
          const notify = await this.markPaymentSucceededInTx(tx, {
            internalTransactionId: txId,
            bookingId,
            externalOrderId: event.externalOrderId,
            externalPaymentId: event.externalPaymentId,
            webhookEventId: event.eventId,
            gatewayName,
          });
          return { received: true, duplicate: false, notify };
        }
      } else if (event.eventType === "payment.failed") {
        const orClauses = [
          ...(event.externalOrderId
            ? [{ gatewayOrderId: event.externalOrderId }]
            : []),
          ...(event.externalPaymentId
            ? [{ gatewayPaymentId: event.externalPaymentId }]
            : []),
        ];
        if (orClauses.length > 0) {
          const existing = await tx.payment.findFirst({
            where: { OR: orClauses },
          });
          if (existing) {
            const claimed = await tx.payment.updateMany({
              where: {
                id: existing.id,
                status: { notIn: ["PAID", "REFUNDED"] },
              },
              data: { status: "FAILED", webhookEventId: event.eventId },
            });
            if (claimed.count > 0) {
              await tx.booking.updateMany({
                where: {
                  id: existing.bookingId,
                  paymentStatus: { notIn: ["PAID", "REFUNDED"] },
                },
                data: { paymentStatus: "FAILED" },
              });
            }
          }
        }
      } else if (event.eventType === "payment.refunded") {
        const orClauses = [
          ...(event.externalPaymentId
            ? [{ gatewayPaymentId: event.externalPaymentId }]
            : []),
          ...(event.externalOrderId
            ? [{ gatewayOrderId: event.externalOrderId }]
            : []),
        ];
        if (orClauses.length > 0) {
          const existing = await tx.payment.findFirst({
            where: { OR: orClauses },
          });
          if (existing) {
            const claimed = await tx.payment.updateMany({
              where: { id: existing.id, status: "PAID" },
              data: {
                status: "REFUNDED",
                refundStatus: "REFUNDED",
                refundedAmount: existing.amount,
                webhookEventId: event.eventId,
              },
            });
            if (claimed.count > 0) {
              await tx.booking.update({
                where: { id: existing.bookingId },
                data: { paymentStatus: "REFUNDED", status: "CANCELLED" },
              });
            }
          }
        }
      }

      return { received: true, duplicate: false, notify: null };
    });

    if (outcome.notify) {
      await this.dispatchPostCommit(outcome.notify);
    }

    return outcome.duplicate
      ? { received: true, duplicate: true }
      : { received: true };
  }

  private async markPaymentSucceededInTx(
    tx: Prisma.TransactionClient,
    params: {
      internalTransactionId?: string;
      bookingId: string;
      externalOrderId?: string;
      externalPaymentId?: string;
      webhookEventId?: string;
      gatewayName?: PaymentGatewayName;
      currency?: string;
    }
  ): Promise<PostCommitNotification | null> {
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        customer: { select: { email: true, name: true } },
        service: { select: { title: true } },
      },
    });
    if (!booking) return null;

    if (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED") {
      if (params.webhookEventId && params.internalTransactionId) {
        await tx.payment.updateMany({
          where: { id: params.internalTransactionId, webhookEventId: null },
          data: { webhookEventId: params.webhookEventId },
        });
      }
      return null;
    }

    const gross = Number(booking.totalPrice);
    const fee = Number(booking.platformFee);
    const net = Number(booking.providerEarnings);
    const rate = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 10;

    const claimedBooking = await tx.booking.updateMany({
      where: {
        id: booking.id,
        paymentStatus: { notIn: ["PAID", "REFUNDED"] },
      },
      data: {
        status: "PAID",
        paymentStatus: "PAID",
        ...(params.externalPaymentId &&
        (params.gatewayName === "stripe" || !params.gatewayName)
          ? { stripePaymentIntentId: params.externalPaymentId }
          : {}),
      },
    });
    if (claimedBooking.count === 0) return null;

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
          currency: (
            params.currency ||
            process.env.DEFAULT_CURRENCY ||
            "INR"
          ).toUpperCase(),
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

    const outboxKey = `payment:succeeded:${booking.id}`;
    await enqueueOutboxEvents(tx, [
      {
        idempotencyKey: outboxKey,
        eventType: "PAYMENT_SUCCEEDED",
        recipientId: booking.customerId,
        title: `Payment Confirmed — ${booking.bookingNumber}`,
        body: `Your payment of ₹${gross.toFixed(2)} for ${booking.service.title} has been confirmed.`,
        notificationType: "PAYMENT",
        link: "/dashboard?tab=bookings",
        metadata: { bookingId: booking.id },
      },
    ]);

    return {
      bookingId: booking.id,
      bookingNumber: booking.bookingNumber,
      customerEmail: booking.customer.email,
      customerName: booking.customer.name,
      serviceTitle: booking.service.title,
      outboxKey,
    };
  }

  private async dispatchPostCommit(notify: PostCommitNotification): Promise<void> {
    await dispatchOutboxBestEffort(this.prisma, [notify.outboxKey]);
    const env = loadApiEnv();
    void this.mailService
      .sendEmail({
        to: notify.customerEmail,
        subject: `Payment Confirmed — ${notify.bookingNumber}`,
        title: "Payment Received",
        bodyHtml: `<p>Hi ${notify.customerName}, your payment for <strong>${notify.serviceTitle}</strong> (${notify.bookingNumber}) has been confirmed.</p>`,
        cta: {
          label: "View Booking",
          url: `${env.appUrl}/dashboard?tab=bookings`,
        },
      })
      .catch(() => {});
  }

  async verifyPaymentManuallyByAdmin(
    paymentId: string,
    status: "PAID" | "FAILED"
  ) {
    const { payment, notify } = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!existing) {
        throw new AuthApiException("Payment not found", 404);
      }

      if (existing.status === "REFUNDED") {
        throw new AuthApiException("Cannot modify a refunded payment", 409);
      }

      if (status === "FAILED") {
        if (existing.status === "PAID") {
          throw new AuthApiException(
            "Cannot mark an already paid payment as failed",
            409
          );
        }
        const updated = await tx.payment.update({
          where: { id: paymentId },
          data: { status: "FAILED" },
        });
        await tx.booking.updateMany({
          where: {
            id: existing.bookingId,
            paymentStatus: { notIn: ["PAID", "REFUNDED"] },
          },
          data: { paymentStatus: "FAILED" },
        });
        return { payment: updated, notify: null };
      }

      if (existing.status === "PAID") {
        return { payment: existing, notify: null };
      }

      const postCommit = await this.markPaymentSucceededInTx(tx, {
        internalTransactionId: existing.id,
        bookingId: existing.bookingId,
        externalOrderId:
          existing.gatewayOrderId || existing.externalId || undefined,
        externalPaymentId: existing.gatewayPaymentId || undefined,
        gatewayName: existing.gateway as PaymentGatewayName,
        currency: existing.currency,
      });

      const updated = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      return { payment: updated, notify: postCommit };
    });

    if (notify) {
      await this.dispatchPostCommit(notify);
    }

    return payment;
  }

  async refundBookingPayment(params: {
    bookingId: string;
    amount: number;
    reason?: string;
    idempotencyKey?: string;
  }): Promise<RefundResult> {
    const payment = await this.prisma.payment.findFirst({
      where: { bookingId: params.bookingId, status: "PAID" },
      orderBy: { createdAt: "desc" },
    });

    if (!payment) {
      return { refunded: true, status: "REFUNDED" };
    }

    const gateway = getGatewayByName(payment.gateway);
    const extPayId = payment.gatewayPaymentId || payment.externalId;

    if (gateway.name !== "sandbox" && gateway.isConfigured() && extPayId) {
      try {
        const result = await gateway.refundPayment({
          externalPaymentId: extPayId,
          externalOrderId: payment.gatewayOrderId || undefined,
          amount: params.amount,
          currency: payment.currency,
          reason: params.reason,
          idempotencyKey: params.idempotencyKey,
        });

        if (!result.refunded || result.status === "FAILED") {
          await this.prisma.payment.update({
            where: { id: payment.id },
            data: { refundStatus: "FAILED" },
          });
          throw new AuthApiException(
            "External gateway refund failed. Please retry or reconcile.",
            502
          );
        }

        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            refundStatus: result.status,
            refundedAmount: params.amount,
          },
        });
        return result;
      } catch (err) {
        if (err instanceof AuthApiException) throw err;
        await this.prisma.payment
          .update({
            where: { id: payment.id },
            data: { refundStatus: "FAILED" },
          })
          .catch(() => {});
        throw new AuthApiException(
          err instanceof Error
            ? `Gateway refund error: ${err.message}`
            : "External gateway refund failed.",
          502
        );
      }
    }

    return { refunded: true, status: "REFUNDED" };
  }
}
