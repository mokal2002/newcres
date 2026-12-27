import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { messageCreateSchema } from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { RateLimitService } from "../auth/rate-limit.service";
import {
  dispatchOutboxBestEffort,
  enqueueOutboxEvents,
} from "../common/outbox";

function isConversationUniqueRace(err: unknown): boolean {
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) ||
    err.code !== "P2002"
  ) {
    return false;
  }
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return (
      target.includes("customerId") &&
      target.includes("providerId") &&
      target.includes("serviceId")
    );
  }
  if (typeof target === "string") {
    return (
      target.includes("customerId") &&
      target.includes("providerId") &&
      target.includes("serviceId")
    );
  }
  return false;
}

@Injectable()
export class MessagingService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly rateLimitService: RateLimitService
  ) {}

  async listOrGetMessages(userId: string, conversationId?: string) {
    if (conversationId) {
      const conversation = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        include: {
          customer: { select: { id: true, name: true, avatarUrl: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              avatarUrl: true,
            },
          },
          service: { select: { id: true, title: true, slug: true } },
          messages: {
            orderBy: { createdAt: "asc" },
            include: {
              sender: { select: { id: true, name: true, avatarUrl: true } },
            },
          },
        },
      });

      if (
        !conversation ||
        (conversation.customerId !== userId &&
          conversation.providerId !== userId)
      ) {
        throw new AuthApiException("Conversation not found", 404);
      }

      await this.prisma.message.updateMany({
        where: { conversationId, senderId: { not: userId }, isRead: false },
        data: { isRead: true },
      });

      return { conversation };
    }

    const conversations = await this.prisma.conversation.findMany({
      where: {
        OR: [{ customerId: userId }, { providerId: userId }],
      },
      orderBy: { lastMessageAt: "desc" },
      include: {
        customer: { select: { id: true, name: true, avatarUrl: true } },
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatarUrl: true,
          },
        },
        service: { select: { id: true, title: true, slug: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        _count: {
          select: {
            messages: { where: { isRead: false, senderId: { not: userId } } },
          },
        },
      },
    });

    return { conversations };
  }

  private async findOrCreateConversation(params: {
    userId: string;
    customerId: string;
    providerId: string;
    recipientId: string;
    serviceId: string | null;
  }): Promise<string> {
    const existing = await this.prisma.conversation.findFirst({
      where: {
        OR: [
          {
            customerId: params.userId,
            providerId: params.recipientId,
            serviceId: params.serviceId,
          },
          {
            customerId: params.recipientId,
            providerId: params.userId,
            serviceId: params.serviceId,
          },
        ],
      },
      select: { id: true },
    });
    if (existing) return existing.id;

    try {
      const created = await this.prisma.conversation.create({
        data: {
          customerId: params.customerId,
          providerId: params.providerId,
          serviceId: params.serviceId,
        },
        select: { id: true },
      });
      return created.id;
    } catch (err) {
      if (isConversationUniqueRace(err)) {
        const winner = await this.prisma.conversation.findFirst({
          where: {
            customerId: params.customerId,
            providerId: params.providerId,
            serviceId: params.serviceId,
          },
          select: { id: true },
        });
        if (winner) return winner.id;
      }
      throw err;
    }
  }

  async sendMessage(user: SessionUser, body: unknown) {
    const rl = this.rateLimitService.checkRateLimit(
      `message:${user.id}`,
      30,
      60_000
    );
    if (!rl.allowed) {
      throw new AuthApiException(
        "Too many messages. Please wait a moment before sending again.",
        429
      );
    }

    const parsed = messageCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid message",
        400
      );
    }

    const { conversationId, recipientId, serviceId, content } = parsed.data;
    let convoId = conversationId;
    let targetUserId = recipientId;

    if (!convoId) {
      if (!recipientId) {
        throw new AuthApiException(
          "conversationId or recipientId is required",
          400
        );
      }

      if (recipientId === user.id) {
        throw new AuthApiException("You cannot message yourself.", 400);
      }

      const recipient = await this.prisma.user.findUnique({
        where: { id: recipientId },
        select: { id: true, role: true, isActive: true },
      });
      if (!recipient || !recipient.isActive) {
        throw new AuthApiException("Recipient not found", 404);
      }

      if (user.role !== "PROVIDER" && recipient.role !== "PROVIDER") {
        throw new AuthApiException(
          "Recipient must be a service provider.",
          400
        );
      }

      const customerId = user.role === "PROVIDER" ? recipientId : user.id;
      const providerId = user.role === "PROVIDER" ? user.id : recipientId;

      if (serviceId) {
        const service = await this.prisma.service.findUnique({
          where: { id: serviceId },
          select: { id: true, providerId: true },
        });
        if (!service) {
          throw new AuthApiException("Service not found", 404);
        }
        if (service.providerId !== providerId) {
          throw new AuthApiException(
            "Service does not belong to the selected provider.",
            400
          );
        }
      }

      convoId = await this.findOrCreateConversation({
        userId: user.id,
        customerId,
        providerId,
        recipientId,
        serviceId: serviceId || null,
      });
    } else {
      const convo = await this.prisma.conversation.findUnique({
        where: { id: convoId },
      });
      if (
        !convo ||
        (convo.customerId !== user.id && convo.providerId !== user.id)
      ) {
        throw new AuthApiException("Forbidden", 403);
      }
      targetUserId =
        convo.customerId === user.id ? convo.providerId : convo.customerId;
    }

    const trimmedContent = content.trim();
    const { message, outboxKeys } = await this.prisma.$transaction(
      async (tx) => {
        const msg = await tx.message.create({
          data: {
            conversationId: convoId!,
            senderId: user.id,
            content: trimmedContent,
          },
          include: {
            sender: { select: { id: true, name: true, avatarUrl: true } },
          },
        });

        await tx.conversation.update({
          where: { id: convoId! },
          data: { lastMessageAt: new Date() },
        });

        const keys: string[] = [];
        if (targetUserId) {
          const key = `message:${msg.id}:recipient:${targetUserId}`;
          await enqueueOutboxEvents(tx, [
            {
              idempotencyKey: key,
              eventType: "MESSAGE_RECEIVED",
              recipientId: targetUserId,
              title: `New message from ${user.name}`,
              body: trimmedContent.slice(0, 120),
              notificationType: "MESSAGE",
              link: "/dashboard?tab=messages",
              metadata: { conversationId: convoId, messageId: msg.id },
            },
          ]);
          keys.push(key);
        }

        return { message: msg, outboxKeys: keys };
      }
    );

    await dispatchOutboxBestEffort(this.prisma, outboxKeys);

    return { message, conversationId: convoId };
  }
}
