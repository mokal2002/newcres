import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { messageCreateSchema } from "@/lib/validations";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "@/lib/notifications-outbox";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");

    if (conversationId) {
      const conversation = await prisma.conversation.findUnique({
        where: { id: conversationId },
        include: {
          customer: { select: { id: true, name: true, avatarUrl: true } },
          provider: { select: { id: true, name: true, businessName: true, avatarUrl: true } },
          service: { select: { id: true, title: true, slug: true } },
          messages: {
            orderBy: { createdAt: "asc" },
            include: { sender: { select: { id: true, name: true, avatarUrl: true } } },
          },
        },
      });

      if (
        !conversation ||
        (conversation.customerId !== user.id && conversation.providerId !== user.id)
      ) {
        return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
      }

      await prisma.message.updateMany({
        where: { conversationId, senderId: { not: user.id }, isRead: false },
        data: { isRead: true },
      });

      return NextResponse.json({ conversation });
    }

    const conversations = await prisma.conversation.findMany({
      where: {
        OR: [{ customerId: user.id }, { providerId: user.id }],
      },
      orderBy: { lastMessageAt: "desc" },
      include: {
        customer: { select: { id: true, name: true, avatarUrl: true } },
        provider: { select: { id: true, name: true, businessName: true, avatarUrl: true } },
        service: { select: { id: true, title: true, slug: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        _count: {
          select: {
            messages: { where: { isRead: false, senderId: { not: user.id } } },
          },
        },
      },
    });

    return NextResponse.json({ conversations });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = messageCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid message" },
        { status: 400 }
      );
    }

    const { conversationId, recipientId, serviceId, content } = parsed.data;
    let convoId = conversationId;
    let targetUserId = recipientId;

    if (!convoId) {
      if (!recipientId) {
        return NextResponse.json(
          { error: "conversationId or recipientId is required" },
          { status: 400 }
        );
      }

      const existing = await prisma.conversation.findFirst({
        where: {
          OR: [
            { customerId: user.id, providerId: recipientId, serviceId: serviceId || null },
            { customerId: recipientId, providerId: user.id, serviceId: serviceId || null },
          ],
        },
      });

      if (existing) {
        convoId = existing.id;
      } else {
        const created = await prisma.conversation.create({
          data: {
            customerId: user.role === "PROVIDER" ? recipientId : user.id,
            providerId: user.role === "PROVIDER" ? user.id : recipientId,
            serviceId: serviceId || null,
          },
        });
        convoId = created.id;
      }
    } else {
      const convo = await prisma.conversation.findUnique({ where: { id: convoId } });
      if (!convo || (convo.customerId !== user.id && convo.providerId !== user.id)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      targetUserId = convo.customerId === user.id ? convo.providerId : convo.customerId;
    }

    const { message, outboxKeys } = await prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          conversationId: convoId!,
          senderId: user.id,
          content: content.trim(),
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
            body: content.trim().slice(0, 120),
            notificationType: "MESSAGE",
            link: "/dashboard?tab=messages",
            metadata: { conversationId: convoId, messageId: msg.id },
          },
        ]);
        keys.push(key);
      }

      return { message: msg, outboxKeys: keys };
    });

    await dispatchOutboxBestEffort(outboxKeys);

    return NextResponse.json({ message, conversationId: convoId }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.messages").error({ err }, "POST /api/messages error");
    return NextResponse.json({ error: "Failed to send message" }, { status: 500 });
  }
}
