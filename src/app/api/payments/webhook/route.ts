import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripeKey || !webhookSecret) {
    return NextResponse.json({ error: "Stripe webhook not configured" }, { status: 400 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  try {
    const stripe = new Stripe(stripeKey);
    const rawBody = await request.text();
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId = session.metadata?.bookingId;
      if (bookingId) {
        const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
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
                  typeof session.payment_intent === "string"
                    ? session.payment_intent
                    : null,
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
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Stripe webhook error:", err);
    return NextResponse.json({ error: "Webhook verification failed" }, { status: 400 });
  }
}
