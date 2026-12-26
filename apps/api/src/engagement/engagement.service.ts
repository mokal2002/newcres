import { Inject, Injectable, Optional } from "@nestjs/common";
import crypto from "node:crypto";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import {
  ContactCreateSchema,
  DeletionRequestCreateSchema,
  FavoriteToggleSchema,
  NewsletterSubscribeSchema,
} from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { RateLimitService } from "../auth/rate-limit.service";
import { createApiLogger } from "../common/logger";
import { loadApiEnv } from "../config/env";
import { MailService } from "../mail/mail.service";

@Injectable()
export class EngagementService {
  private readonly prisma: PrismaClient;

  constructor(
    private readonly rateLimit: RateLimitService,
    private readonly mail: MailService,
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  private assertProdClientIp(ip: string | null): void {
    if (process.env.NODE_ENV === "production" && !ip) {
      throw new AuthApiException("Client IP could not be verified.", 403);
    }
  }

  async listDeletionRequests(userId: string) {
    const requests = await this.prisma.accountDeletionRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    return { requests };
  }

  async createDeletionRequest(user: SessionUser, body: unknown) {
    if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
      throw new AuthApiException(
        "Admins cannot submit self-deletion requests.",
        409
      );
    }

    const parsed = DeletionRequestCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid reason",
        400
      );
    }

    const existing = await this.prisma.accountDeletionRequest.findFirst({
      where: { userId: user.id, status: "PENDING" },
    });
    if (existing) {
      throw new AuthApiException(
        "You already have a pending deletion request.",
        409
      );
    }

    const requestRecord = await this.prisma.accountDeletionRequest.create({
      data: { userId: user.id, reason: parsed.data.reason },
    });

    return { request: requestRecord };
  }

  async listFavorites(userId: string) {
    const favorites = await this.prisma.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        service: {
          include: {
            category: { select: { name: true, slug: true } },
            provider: {
              select: {
                id: true,
                name: true,
                businessName: true,
                avatarUrl: true,
              },
            },
          },
        },
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatarUrl: true,
            city: true,
            isVerifiedProvider: true,
          },
        },
      },
    });
    return { favorites };
  }

  async toggleFavorite(userId: string, body: unknown) {
    const parsed = FavoriteToggleSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message ||
          "Provide exactly one of serviceId or providerId",
        400
      );
    }

    const { serviceId, providerId } = parsed.data;

    if (serviceId) {
      const existing = await this.prisma.favorite.findUnique({
        where: { userId_serviceId: { userId, serviceId } },
      });
      if (existing) {
        await this.prisma.favorite.delete({ where: { id: existing.id } });
        return { favorited: false };
      }
      try {
        await this.prisma.favorite.create({ data: { userId, serviceId } });
        return { favorited: true };
      } catch (err) {
        if ((err as { code?: string }).code === "P2002") {
          return { favorited: true };
        }
        throw err;
      }
    }

    if (providerId) {
      const existing = await this.prisma.favorite.findUnique({
        where: { userId_providerId: { userId, providerId } },
      });
      if (existing) {
        await this.prisma.favorite.delete({ where: { id: existing.id } });
        return { favorited: false };
      }
      try {
        await this.prisma.favorite.create({ data: { userId, providerId } });
        return { favorited: true };
      } catch (err) {
        if ((err as { code?: string }).code === "P2002") {
          return { favorited: true };
        }
        throw err;
      }
    }

    return { favorited: false };
  }

  async submitContact(params: {
    body: unknown;
    ip: string | null;
    requestId?: string;
  }) {
    const log = createApiLogger("api.contact", { requestId: params.requestId });
    this.assertProdClientIp(params.ip);

    if (params.ip) {
      const rl = this.rateLimit.checkRateLimit(
        `contact:ip:${params.ip}`,
        5,
        60_000
      );
      if (!rl.allowed) {
        throw new AuthApiException(
          "Too many submissions. Please wait.",
          429
        );
      }
    }

    const parsed = ContactCreateSchema.safeParse(params.body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid contact form data",
        400
      );
    }

    if (!params.ip) {
      const emailRl = this.rateLimit.checkRateLimit(
        `contact:email:${this.rateLimit.hashIdentifier(parsed.data.email)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        throw new AuthApiException(
          "Too many submissions. Please wait.",
          429
        );
      }
    }

    const key = `contact_inquiry_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    await this.prisma.platformSetting.create({
      data: {
        key,
        value: {
          ...parsed.data,
          createdAt: new Date().toISOString(),
        },
      },
    });

    void this.mail
      .sendEmail({
        to: parsed.data.email,
        subject: "We received your Crescent inquiry",
        title: "Support Request Received",
        bodyHtml: `<p>Hi ${parsed.data.name}, thank you for contacting Crescent Support. We will reply shortly.</p>`,
      })
      .catch((err) => {
        log.warn({ err }, "Failed to send contact confirmation email");
      });

    return { ok: true };
  }

  async subscribeNewsletter(params: {
    body: unknown;
    ip: string | null;
    requestId?: string;
  }) {
    const log = createApiLogger("api.newsletter", {
      requestId: params.requestId,
    });
    this.assertProdClientIp(params.ip);

    if (params.ip) {
      const rl = this.rateLimit.checkRateLimit(
        `newsletter:ip:${params.ip}`,
        10,
        60_000
      );
      if (!rl.allowed) {
        throw new AuthApiException("Too many requests", 429);
      }
    }

    const parsed = NewsletterSubscribeSchema.safeParse(params.body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid email",
        400
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    if (!params.ip) {
      const emailRl = this.rateLimit.checkRateLimit(
        `newsletter:email:${this.rateLimit.hashIdentifier(email)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        throw new AuthApiException("Too many requests", 429);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('newsletter_subscribers'))`;
      const existing = await tx.platformSetting.findUnique({
        where: { key: "newsletter_subscribers" },
      });
      const list = Array.isArray(
        (existing?.value as { emails?: string[] } | null)?.emails
      )
        ? [...((existing?.value as { emails: string[] }).emails)]
        : [];

      if (!list.includes(email)) {
        list.push(email);
        await tx.platformSetting.upsert({
          where: { key: "newsletter_subscribers" },
          create: { key: "newsletter_subscribers", value: { emails: list } },
          update: { value: { emails: list } },
        });
      }
    });

    const env = loadApiEnv();
    void this.mail
      .sendEmail({
        to: email,
        subject: "Welcome to Crescent Updates",
        title: "Subscription Confirmed",
        bodyHtml: `<p>Thank you for subscribing to Crescent Marketplace updates.</p><p style="font-size:12px;color:#6b7280;">To unsubscribe at any time, <a href="${env.appUrl}/api/newsletter?unsubscribe=${encodeURIComponent(email)}">click here</a>.</p>`,
      })
      .catch((err) => {
        log.warn({ err }, "Failed to send newsletter confirmation email");
      });

    return { ok: true, subscribed: true };
  }

  async unsubscribeNewsletter(rawEmail: string | undefined) {
    const unsubscribeEmail = rawEmail?.toLowerCase().trim();
    if (!unsubscribeEmail) {
      throw new AuthApiException("Missing unsubscribe email", 400);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('newsletter_subscribers'))`;
      const existing = await tx.platformSetting.findUnique({
        where: { key: "newsletter_subscribers" },
      });
      const list = Array.isArray(
        (existing?.value as { emails?: string[] } | null)?.emails
      )
        ? ((existing?.value as { emails: string[] }).emails)
        : [];
      const filtered = list.filter((e) => e !== unsubscribeEmail);

      await tx.platformSetting.upsert({
        where: { key: "newsletter_subscribers" },
        create: { key: "newsletter_subscribers", value: { emails: filtered } },
        update: { value: { emails: filtered } },
      });
    });

    return { ok: true, unsubscribed: unsubscribeEmail };
  }
}
