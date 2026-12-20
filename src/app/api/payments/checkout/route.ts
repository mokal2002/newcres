import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const { bookingId } = (await request.json()) as { bookingId?: string };

    if (!bookingId) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { service: { select: { title: true, slug: true } } },
    });

    if (!booking || booking.customerId !== user.id) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (booking.paymentStatus === "PAID") {
      return NextResponse.json({ error: "Booking is already paid" }, { status: 400 });
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

    if (!stripeKey && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Live payment gateway is not configured." },
        { status: 503 }
      );
    }

    if (stripeKey) {
      const stripe = new Stripe(stripeKey);
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: user.email,
        line_items: [
          {
            price_data: {
              currency: "gbp",
              product_data: {
                name: booking.service.title,
                description: `Booking ${booking.bookingNumber} on ${booking.startDate.toDateString()}`,
              },
              unit_amount: Math.round(Number(booking.totalPrice) * 100),
            },
            quantity: 1,
          },
        ],
        metadata: {
          bookingId: booking.id,
          customerId: user.id,
        },
        success_url: `${appUrl}/dashboard?tab=bookings&paid=true`,
        cancel_url: `${appUrl}/dashboard?tab=bookings&cancelled=true`,
      });

      await prisma.booking.update({
        where: { id: booking.id },
        data: { stripeSessionId: session.id },
      });

      return NextResponse.json({ checkoutUrl: session.url, mode: "stripe" });
    }

    // Sandbox / Local Payment Mode when STRIPE_SECRET_KEY is not configured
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
        },
      }),
      prisma.payment.create({
        data: {
          bookingId: booking.id,
          userId: user.id,
          amount: gross,
          currency: "GBP",
          status: "PAID",
          method: "SANDBOX_CARD",
          externalId: `sandbox_${Date.now()}`,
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
      prisma.notification.create({
        data: {
          userId: booking.providerId,
          title: "Booking Paid",
          body: `Payment received for booking ${booking.bookingNumber} (${booking.service.title}).`,
          type: "PAYMENT",
          link: "/dashboard?tab=bookings",
        },
      }),
    ]);

    return NextResponse.json({ ok: true, mode: "sandbox" });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/payments/checkout error:", err);
    return NextResponse.json({ error: "Payment initialization failed" }, { status: 500 });
  }
}
