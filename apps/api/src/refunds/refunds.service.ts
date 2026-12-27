import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { refundRequestSchema } from "@crescent/shared";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";

@Injectable()
export class RefundsService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async requestRefund(user: SessionUser, body: unknown) {
    const parsed = refundRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid input",
        400
      );
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: parsed.data.bookingId },
    });

    if (!booking || booking.customerId !== user.id) {
      throw new AuthApiException("Booking not found", 404);
    }

    if (booking.paymentStatus !== "PAID") {
      throw new AuthApiException(
        "Only paid bookings are eligible for a refund request.",
        400
      );
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`refund:${booking.id}`}))`;

      const existing = await tx.refundRequest.findFirst({
        where: {
          bookingId: booking.id,
          status: { in: ["PENDING", "APPROVED", "PROCESSED"] },
        },
      });

      if (existing) {
        throw new AuthApiException(
          "A refund request already exists for this booking.",
          409
        );
      }

      return tx.refundRequest.create({
        data: {
          bookingId: booking.id,
          userId: user.id,
          amount: booking.totalPrice,
          reason: parsed.data.reason,
        },
      });
    });

    return { refund };
  }
}
