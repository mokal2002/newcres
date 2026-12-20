import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/email";

export async function POST(request: Request) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Stripe webhook not configured" }, { status: 400 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  try {
    const stripe = new Stripe(env.STRIPE_SECRET_KEY);
    const rawBody = await request.text();
    const event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId = session.metadata?.bookingId;
      if (bookingId) {
        // Idempotency check: prevent duplicate payment/commission processing
        const existingPayment = await prisma.payment.findFirst({
          where: { externalId: session.id },
        });
        if (existingPayment) {
          return NextResponse.json({ received: true, duplicate: true });
        }

        const booking = await prisma.booking.findUnique({
          where: { id: bookingId },
          include: {
            customer: { select: { email: true, name: true } },
            service: { select: { title: true } },
          },
        });

        if (booking && booking.paymentStatus !== "PAID") {
          const gross = Number(booking.totalPrice);
          const fee = Number(booking.platformFee);
          const net = Number(booking.providerEarnings);
          const rate = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 10;

          await prisma.$transaction([
            prisma.booking.update({
              where: { id: booking.id },
              data: {
                status: "PAID",
                paymentStatus: "PAID",
                stripePaymentIntentId:
                  typeof session.payment_intent === "string" ? session.payment_intent : null,
              },
            }),
            prisma.payment.create({
              data: {
                bookingId: booking.id,
                userId: booking.customerId,
                amount: gross,
                currency: "GBP",
                status: "PAID",
                method: "STRIPE",
                externalId: session.id,
              },
            }),
            prisma.commission.upsert({
              where: { bookingId: booking.id },
              create: {
                bookingId: booking.id,
                providerId: booking.providerId,
                grossAmount: gross,
                rate,
                feeAmount: fee,
                netAmount: net,
                status: "UNPAID",
              },
              update: {},
            }),
          ]);

          void sendEmail({
            to: booking.customer.email,
            subject: `Payment Confirmed — ${booking.bookingNumber}`,
            title: "Payment Received",
            bodyHtml: `<p>Hi ${booking.customer.name}, your payment for <strong>${booking.service.title}</strong> (${booking.bookingNumber}) has been confirmed.</p>`,
            cta: { label: "View Booking", url: `${env.APP_URL}/dashboard?tab=bookings` },
          }).catch(() => {});
        }
      }
    } else if (event.type === "payment_intent.payment_failed") {
      const intent = event.data.object as Stripe.PaymentIntent;
      const booking = await prisma.booking.findFirst({
        where: { stripePaymentIntentId: intent.id },
      });
      if (booking) {
        await prisma.booking.update({
          where: { id: booking.id },
          data: { paymentStatus: "FAILED" },
        });
      }
    } else if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
      if (intentId) {
        const booking = await prisma.booking.findFirst({
          where: { stripePaymentIntentId: intentId },
        });
        if (booking) {
          await prisma.$transaction([
            prisma.booking.update({
              where: { id: booking.id },
              data: { paymentStatus: "REFUNDED", status: "CANCELLED" },
            }),
            prisma.payment.updateMany({
              where: { bookingId: booking.id },
              data: { status: "REFUNDED" },
            }),
          ]);
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Stripe webhook error:", err);
    return NextResponse.json({ error: "Webhook verification failed" }, { status: 400 });
  }
}
