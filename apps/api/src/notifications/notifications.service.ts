import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { notificationPatchSchema } from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException } from "../auth/auth.types";

@Injectable()
export class NotificationsService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async listNotifications(userId: string) {
    const notifications = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    return { notifications, unreadCount };
  }

  async markRead(userId: string, body: unknown) {
    const normalizedBody =
      body === undefined ||
      body === null ||
      (typeof body === "string" && body.trim() === "")
        ? undefined
        : body;

    const parsed = notificationPatchSchema.safeParse(normalizedBody);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid notification update",
        400
      );
    }

    const id = parsed.data?.id;
    if (id) {
      await this.prisma.notification.updateMany({
        where: { id, userId },
        data: { isRead: true },
      });
    } else {
      await this.prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
      });
    }

    return { ok: true };
  }
}
