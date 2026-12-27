import { Inject, Injectable, Optional } from "@nestjs/common";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import { OfferCreateSchema, QuoteCreateSchema } from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";

@Injectable()
export class OffersService {
  private readonly prisma: PrismaClient;

  constructor(
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  async list() {
    const offers = await this.prisma.serviceOffer.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: {
          select: { id: true, name: true, avatarUrl: true, city: true },
        },
        category: { select: { id: true, name: true, slug: true } },
        quotes: {
          include: {
            provider: {
              select: {
                id: true,
                name: true,
                businessName: true,
                isVerifiedProvider: true,
              },
            },
          },
        },
      },
    });
    return { offers };
  }

  async createOfferOrQuote(user: SessionUser, body: unknown) {
    const raw = (body && typeof body === "object" ? body : {}) as {
      offerId?: unknown;
    };

    if (raw.offerId) {
      if (
        user.role !== "PROVIDER" &&
        user.role !== "ADMIN" &&
        user.role !== "SUPER_ADMIN"
      ) {
        throw new AuthApiException("Forbidden", 403);
      }

      const parsed = QuoteCreateSchema.safeParse(body);
      if (!parsed.success) {
        throw new AuthApiException("Invalid quote", 400);
      }

      const targetOffer = await this.prisma.serviceOffer.findUnique({
        where: { id: parsed.data.offerId },
        select: { id: true, status: true },
      });
      if (!targetOffer) {
        throw new AuthApiException("Offer not found", 404);
      }
      if (targetOffer.status !== "OPEN") {
        throw new AuthApiException("Offer is no longer open for quotes", 409);
      }

      const quote = await this.prisma.offerQuote.create({
        data: {
          offerId: parsed.data.offerId,
          providerId: user.id,
          quotedPrice: parsed.data.quotedPrice,
          message: parsed.data.message,
        },
      });
      return { kind: "quote" as const, quote };
    }

    const parsed = OfferCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid offer request", 400);
    }

    if (parsed.data.categoryId) {
      const cat = await this.prisma.category.findUnique({
        where: { id: parsed.data.categoryId },
        select: { id: true },
      });
      if (!cat) {
        throw new AuthApiException("Invalid category", 400);
      }
    }

    const offer = await this.prisma.serviceOffer.create({
      data: {
        customerId: user.id,
        title: parsed.data.title,
        description: parsed.data.description,
        budget: parsed.data.budget ?? null,
        location: parsed.data.location ?? null,
        categoryId: parsed.data.categoryId ?? null,
      },
    });
    return { kind: "offer" as const, offer };
  }
}
