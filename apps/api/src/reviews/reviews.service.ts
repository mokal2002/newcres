import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { reviewCreateSchema, reviewUpdateSchema } from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";

function isBookingReviewDuplicateError(err: unknown): boolean {
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) ||
    err.code !== "P2002"
  ) {
    return false;
  }
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return target.includes("bookingId");
  }
  if (typeof target === "string") {
    return target.includes("bookingId");
  }
  return false;
}

@Injectable()
export class ReviewsService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async listReviews(query: {
    serviceId?: string;
    providerId?: string;
    scope?: string;
  }) {
    const where: Prisma.ReviewWhereInput = {};
    if (query.serviceId) where.serviceId = query.serviceId;
    if (query.providerId) where.service = { providerId: query.providerId };
    if (query.scope !== "all") where.status = "APPROVED";

    const reviews = await this.prisma.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        author: { select: { id: true, name: true, avatarUrl: true } },
        service: {
          select: { id: true, title: true, slug: true, providerId: true },
        },
      },
    });

    return { reviews };
  }

  async createReview(user: SessionUser, body: unknown) {
    const parsed = reviewCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid review",
        400
      );
    }

    const { serviceId, bookingId, rating, title, comment } = parsed.data;

    const service = await this.prisma.service.findUnique({
      where: { id: serviceId },
      select: { id: true, providerId: true },
    });
    if (!service) {
      throw new AuthApiException("Service not found", 404);
    }
    if (service.providerId === user.id) {
      throw new AuthApiException(
        "Providers cannot review their own service.",
        403
      );
    }

    let verifiedBookingId: string;
    if (bookingId) {
      const booking = await this.prisma.booking.findUnique({
        where: { id: bookingId },
        select: {
          id: true,
          customerId: true,
          serviceId: true,
          status: true,
          review: { select: { id: true } },
        },
      });
      if (
        !booking ||
        booking.customerId !== user.id ||
        booking.serviceId !== serviceId
      ) {
        throw new AuthApiException(
          "Booking not found for this service.",
          404
        );
      }
      if (booking.status !== "COMPLETED") {
        throw new AuthApiException(
          "Reviews can only be submitted after booking completion.",
          403
        );
      }
      if (booking.review) {
        throw new AuthApiException(
          "A review has already been submitted for this booking.",
          409
        );
      }
      verifiedBookingId = booking.id;
    } else {
      const completedBooking = await this.prisma.booking.findFirst({
        where: {
          customerId: user.id,
          serviceId,
          status: "COMPLETED",
          review: null,
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!completedBooking) {
        throw new AuthApiException(
          "You can only review services after completing a booking.",
          403
        );
      }
      verifiedBookingId = completedBooking.id;
    }

    try {
      const review = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service-rating:${serviceId}`}))`;

        const created = await tx.review.create({
          data: {
            serviceId,
            bookingId: verifiedBookingId,
            authorId: user.id,
            rating,
            title: title?.trim() || null,
            comment: comment.trim(),
            status: "APPROVED",
          },
          include: {
            author: { select: { id: true, name: true, avatarUrl: true } },
          },
        });

        const agg = await tx.review.aggregate({
          where: { serviceId, status: "APPROVED" },
          _avg: { rating: true },
          _count: { rating: true },
        });

        await tx.service.update({
          where: { id: serviceId },
          data: {
            ratingAvg: Number((agg._avg.rating || 0).toFixed(2)),
            ratingCount: agg._count.rating,
          },
        });

        return created;
      });

      return { review };
    } catch (err) {
      if (isBookingReviewDuplicateError(err)) {
        throw new AuthApiException(
          "A review has already been submitted for this booking.",
          409
        );
      }
      throw err;
    }
  }

  async updateReview(user: SessionUser, id: string, body: unknown) {
    const parsed = reviewUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid request", 400);
    }

    const review = await this.prisma.review.findUnique({
      where: { id },
      include: { service: { select: { id: true, providerId: true } } },
    });

    if (!review) {
      throw new AuthApiException("Review not found", 404);
    }

    const isOwner = review.service.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (!isOwner && !isAdmin) {
      throw new AuthApiException("Forbidden", 403);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (isAdmin && parsed.data.status) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service-rating:${review.serviceId}`}))`;
      }

      const nextReview = await tx.review.update({
        where: { id },
        data: {
          ...(parsed.data.reply
            ? { reply: parsed.data.reply, repliedAt: new Date() }
            : {}),
          ...(isAdmin && parsed.data.status
            ? { status: parsed.data.status }
            : {}),
        },
      });

      if (isAdmin && parsed.data.status) {
        const agg = await tx.review.aggregate({
          where: { serviceId: review.serviceId, status: "APPROVED" },
          _avg: { rating: true },
          _count: { rating: true },
        });
        await tx.service.update({
          where: { id: review.serviceId },
          data: {
            ratingAvg: Number((agg._avg.rating || 0).toFixed(2)),
            ratingCount: agg._count.rating,
          },
        });
      }

      return nextReview;
    });

    return { review: updated };
  }
}
