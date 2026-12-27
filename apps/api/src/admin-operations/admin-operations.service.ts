import { Inject, Injectable } from "@nestjs/common";
import type {
  BookingStatus,
  PaymentStatus,
  Prisma,
  PrismaClient,
  ServiceStatus,
  UserRole,
} from "@prisma/client";
import {
  adminCreateServiceSchema,
  adminUpdateServiceSchema,
} from "@crescent/shared";
import { AuthApiException } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import {
  buildPaginationMeta,
  logAdminAction,
  parsePaginationParams,
  toCsv,
} from "../common/admin";
import { processOutboxBatch } from "../common/outbox";
import { MailService } from "../mail/mail.service";

@Injectable()
export class AdminOperationsService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly mailService: MailService
  ) {}

  // --- SERVICES ---

  async listServices(query: {
    q?: string;
    status?: string;
    categoryId?: string;
    featured?: string;
    page?: string;
    pageSize?: string;
  }) {
    const q = query.q?.trim() || "";
    const status = query.status?.trim() || "";
    const categoryId = query.categoryId?.trim() || "";
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    const where: Prisma.ServiceWhereInput = {};
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { city: { contains: q, mode: "insensitive" } },
      ];
    }
    if (status) where.status = status as ServiceStatus;
    if (categoryId) where.categoryId = categoryId;
    if (query.featured === "true") where.featured = true;

    const [services, total, providers, categories] = await Promise.all([
      this.prisma.service.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          category: { select: { id: true, name: true, slug: true } },
          provider: {
            select: { id: true, name: true, businessName: true, email: true },
          },
          _count: { select: { bookings: true, reviews: true } },
        },
      }),
      this.prisma.service.count({ where }),
      this.prisma.user.findMany({
        where: { role: "PROVIDER", isActive: true },
        select: { id: true, name: true, businessName: true },
        orderBy: { name: "asc" },
        take: 200,
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, parentId: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        take: 200,
      }),
    ]);

    return {
      services,
      ...buildPaginationMeta(page, pageSize, total),
      providers,
      categories,
    };
  }

  async createService(adminId: string, body: unknown) {
    const parsed = adminCreateServiceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid service payload",
        400
      );
    }

    const baseSlug = parsed.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = `${baseSlug}-${Date.now().toString(36)}`;

    const service = await this.prisma.service.create({
      data: {
        ...parsed.data,
        slug,
      },
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "CREATE_SERVICE",
      entityType: "Service",
      entityId: service.id,
      newValues: {
        title: service.title,
        status: service.status,
        price: Number(service.price),
      },
    });

    return { service };
  }

  async getService(id: string) {
    const service = await this.prisma.service.findUnique({
      where: { id },
      include: {
        category: true,
        provider: {
          select: {
            id: true,
            name: true,
            email: true,
            businessName: true,
            isVerifiedProvider: true,
          },
        },
        _count: { select: { bookings: true, reviews: true } },
      },
    });
    if (!service) {
      throw new AuthApiException("Service not found", 404);
    }
    return { service };
  }

  async updateService(adminId: string, id: string, body: unknown) {
    const existing = await this.prisma.service.findUnique({ where: { id } });
    if (!existing) {
      throw new AuthApiException("Service not found", 404);
    }

    const parsed = adminUpdateServiceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid update payload",
        400
      );
    }

    const { reason, ...updateData } = parsed.data;
    const updated = await this.prisma.service.update({
      where: { id },
      data: updateData,
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "UPDATE_SERVICE",
      entityType: "Service",
      entityId: id,
      previousValues: {
        status: existing.status,
        featured: existing.featured,
        price: Number(existing.price),
      },
      newValues: updateData,
      reason: reason ?? null,
    });

    return { service: updated };
  }

  async deleteService(adminId: string, id: string) {
    const existing = await this.prisma.service.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new AuthApiException("Service not found", 404);
    }

    const bookingCount = await this.prisma.booking.count({
      where: { serviceId: id },
    });

    if (bookingCount > 0) {
      const archived = await this.prisma.service.update({
        where: { id },
        data: { status: "ARCHIVED" },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "ARCHIVE_SERVICE",
        entityType: "Service",
        entityId: id,
        reason: `Archived instead of deleting because ${bookingCount} bookings reference it.`,
      });
      return { archived: true, service: archived };
    }

    await this.prisma.service.delete({ where: { id } });
    await logAdminAction(this.prisma, {
      adminId,
      action: "DELETE_SERVICE",
      entityType: "Service",
      entityId: id,
    });
    return { deleted: true };
  }

  // --- BOOKINGS ---

  async listBookings(query: {
    q?: string;
    status?: string;
    paymentStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    exportType?: string;
    page?: string;
    pageSize?: string;
  }): Promise<
    | { kind: "csv"; csv: string; filename: string }
    | { kind: "json"; body: Record<string, unknown> }
  > {
    const q = query.q?.trim() || "";
    const status = query.status?.trim() || "";
    const paymentStatus = query.paymentStatus?.trim() || "";
    const dateFrom = query.dateFrom || "";
    const dateTo = query.dateTo || "";
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    const where: Prisma.BookingWhereInput = {};
    if (q) {
      where.OR = [
        { bookingNumber: { contains: q, mode: "insensitive" } },
        { service: { title: { contains: q, mode: "insensitive" } } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { provider: { name: { contains: q, mode: "insensitive" } } },
      ];
    }
    if (status) where.status = status as BookingStatus;
    if (paymentStatus) where.paymentStatus = paymentStatus as PaymentStatus;
    if (dateFrom || dateTo) {
      where.startDate = {};
      if (dateFrom) where.startDate.gte = new Date(dateFrom);
      if (dateTo) where.startDate.lte = new Date(`${dateTo}T23:59:59.999Z`);
    }

    if (query.exportType === "csv") {
      const all = await this.prisma.booking.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 500,
        include: {
          service: { select: { title: true } },
          customer: { select: { name: true, email: true } },
          provider: { select: { name: true, businessName: true } },
        },
      });
      const csv = toCsv(
        [
          "Booking #",
          "Service",
          "Customer",
          "Provider",
          "Date",
          "Amount",
          "Platform Fee",
          "Status",
          "Payment Status",
        ],
        all.map((b) => [
          b.bookingNumber,
          b.service.title,
          b.customer.name,
          b.provider.businessName || b.provider.name,
          b.startDate.toISOString().slice(0, 10),
          Number(b.totalPrice).toFixed(2),
          Number(b.platformFee).toFixed(2),
          b.status,
          b.paymentStatus,
        ])
      );
      return { kind: "csv", csv, filename: "crescent-bookings.csv" };
    }

    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          service: { select: { id: true, title: true, slug: true } },
          customer: { select: { id: true, name: true, email: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              staffMembers: { select: { id: true, name: true, role: true } },
            },
          },
          staff: { select: { id: true, name: true, role: true } },
          payments: {
            select: { id: true, method: true, status: true, amount: true },
          },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);

    return {
      kind: "json",
      body: {
        bookings,
        ...buildPaginationMeta(page, pageSize, total),
      },
    };
  }

  async updateBooking(
    adminId: string,
    body:
      | {
          bookingId?: string;
          status?: string;
          cancellationReason?: string;
          staffId?: string | null;
        }
      | undefined
  ) {
    const bookingId = body?.bookingId;
    const status = body?.status;
    const staffId = body?.staffId;
    if (!bookingId || (!status && staffId === undefined)) {
      throw new AuthApiException(
        "bookingId and an update field are required",
        400
      );
    }

    const existing = await this.prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!existing) {
      throw new AuthApiException("Booking not found", 404);
    }

    if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
      throw new AuthApiException(
        "Completed or cancelled bookings cannot be modified.",
        409
      );
    }

    if (
      status &&
      ["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(status) &&
      existing.paymentStatus !== "PAID"
    ) {
      throw new AuthApiException(
        "Cannot move unpaid booking to confirmed/completed without payment verification.",
        409
      );
    }

    let validStaffId: string | null | undefined = undefined;
    if (staffId !== undefined) {
      if (staffId === null || staffId === "") {
        validStaffId = null;
      } else {
        const staff = await this.prisma.staffMember.findUnique({
          where: { id: staffId },
        });
        if (!staff || staff.providerId !== existing.providerId) {
          throw new AuthApiException(
            "Selected staff member does not belong to this booking's provider.",
            400
          );
        }
        validStaffId = staff.id;
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: existing.status,
          ...(status && ["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(status)
            ? { paymentStatus: "PAID" }
            : {}),
        },
        data: {
          ...(status ? { status: status as BookingStatus } : {}),
          ...(validStaffId !== undefined ? { staffId: validStaffId } : {}),
          cancellationReason:
            status === "CANCELLED"
              ? body?.cancellationReason || "Cancelled by Admin"
              : existing.cancellationReason,
        },
      });
      if (claimed.count === 0) {
        throw new AuthApiException(
          "Booking state changed concurrently. Please retry.",
          409
        );
      }
      return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: status ? "UPDATE_BOOKING_STATUS" : "ASSIGN_BOOKING_STAFF",
      entityType: "Booking",
      entityId: bookingId,
      previousValues: { status: existing.status, staffId: existing.staffId },
      newValues: { status: updated.status, staffId: updated.staffId },
      reason: body?.cancellationReason ?? null,
    });

    return { booking: updated };
  }

  // --- VERIFICATIONS ---

  async listVerifications(query: { page?: string; pageSize?: string }) {
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );
    const [requests, total] = await Promise.all([
      this.prisma.verificationRequest.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              businessName: true,
              isVerifiedProvider: true,
              verificationDocUrl: true,
            },
          },
        },
      }),
      this.prisma.verificationRequest.count(),
    ]);
    return { requests, ...buildPaginationMeta(page, pageSize, total) };
  }

  async updateVerification(
    adminId: string,
    body: { id?: string; status?: string; reviewNotes?: string } | undefined
  ) {
    const id = body?.id;
    const status = body?.status;
    const reviewNotes = body?.reviewNotes;
    if (
      !id ||
      !status ||
      !["APPROVED", "REJECTED", "RESUBMISSION_REQUIRED"].includes(status)
    ) {
      throw new AuthApiException("Invalid verification decision", 400);
    }
    if (
      (status === "REJECTED" || status === "RESUBMISSION_REQUIRED") &&
      !String(reviewNotes || "").trim()
    ) {
      throw new AuthApiException(
        "Please provide review notes / reason for rejection or resubmission.",
        400
      );
    }

    const existing = await this.prisma.verificationRequest.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new AuthApiException("Verification request not found", 404);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const req = await tx.verificationRequest.update({
        where: { id },
        data: {
          status: status as "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED",
          reviewNotes: reviewNotes ?? null,
          reviewedBy: adminId,
          reviewedAt: new Date(),
        },
      });
      await tx.user.update({
        where: { id: existing.userId },
        data: { isVerifiedProvider: status === "APPROVED" },
      });
      return req;
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: `VERIFICATION_${status}`,
      entityType: "VerificationRequest",
      entityId: id,
      newValues: { status, userId: existing.userId },
      reason: reviewNotes ?? null,
    });

    return { request: updated };
  }

  // --- MEMBERSHIPS ---

  async listMemberships(kind = "plans") {
    if (kind === "plans") {
      const [plans, providers] = await Promise.all([
        this.prisma.membershipPlan.findMany({
          orderBy: { price: "asc" },
          include: { _count: { select: { subscriptions: true } } },
        }),
        this.prisma.user.findMany({
          where: { role: "PROVIDER", isActive: true },
          select: { id: true, name: true, businessName: true },
        }),
      ]);
      return { plans, providers };
    }

    if (kind === "addons") {
      const addons = await this.prisma.membershipAddon.findMany({
        orderBy: { price: "asc" },
      });
      return { addons };
    }

    if (kind === "transactions") {
      const [transactions, subscriptions] = await Promise.all([
        this.prisma.membershipTransaction.findMany({
          orderBy: { createdAt: "desc" },
          include: {
            subscription: {
              include: {
                plan: { select: { name: true } },
                provider: { select: { name: true, businessName: true } },
              },
            },
          },
        }),
        this.prisma.providerSubscription.findMany({
          orderBy: { createdAt: "desc" },
          include: {
            plan: { select: { name: true } },
            provider: {
              select: { name: true, businessName: true, email: true },
            },
          },
        }),
      ]);
      return { transactions, subscriptions };
    }

    throw new AuthApiException("Invalid membership kind", 400);
  }

  async createMembership(
    adminId: string,
    body: Record<string, unknown> | undefined
  ) {
    if (body?.kind === "plan") {
      const slug = String(body.name || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const plan = await this.prisma.membershipPlan.create({
        data: {
          name: String(body.name || ""),
          slug: `${slug}-${Date.now().toString(36)}`,
          price: Number(body.price),
          durationDays: Number(body.durationDays || 30),
          maxServices: Number(body.maxServices || 10),
          features: Array.isArray(body.features)
            ? (body.features as string[])
            : [],
          isActive: (body.isActive as boolean) ?? true,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_MEMBERSHIP_PLAN",
        entityType: "MembershipPlan",
        entityId: plan.id,
      });
      return { plan };
    }

    if (body?.kind === "addon") {
      const addon = await this.prisma.membershipAddon.create({
        data: {
          name: String(body.name || ""),
          description: (body.description as string) || null,
          price: Number(body.price),
          durationDays: Number(body.durationDays || 30),
          isActive: (body.isActive as boolean) ?? true,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_MEMBERSHIP_ADDON",
        entityType: "MembershipAddon",
        entityId: addon.id,
      });
      return { addon };
    }

    if (body?.kind === "assign") {
      const planId = String(body.planId || "");
      const providerId = String(body.providerId || "");
      const plan = await this.prisma.membershipPlan.findUnique({
        where: { id: planId },
      });
      if (!plan) {
        throw new AuthApiException("Plan not found", 404);
      }
      const endsAt = new Date(Date.now() + plan.durationDays * 86_400_000);
      const sub = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`subscription:${providerId}`}))`;
        const s = await tx.providerSubscription.create({
          data: {
            providerId,
            planId: plan.id,
            status: "ACTIVE",
            endsAt,
          },
        });
        await tx.membershipTransaction.create({
          data: {
            subscriptionId: s.id,
            providerId,
            amount: plan.price,
            status: "PAID",
            method: "MANUAL_ASSIGNMENT",
            reference: `SUB-${Date.now().toString(36).toUpperCase()}`,
          },
        });
        return s;
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "ASSIGN_MEMBERSHIP",
        entityType: "ProviderSubscription",
        entityId: sub.id,
        newValues: { providerId, planId: plan.id },
      });
      return { subscription: sub };
    }

    throw new AuthApiException("Invalid kind", 400);
  }

  async updateMembership(
    adminId: string,
    body: { kind?: string; id?: string; isActive?: boolean } | undefined
  ) {
    const id = body?.id;
    if (!id) {
      throw new AuthApiException("ID is required", 400);
    }
    if (body?.kind === "plan") {
      const plan = await this.prisma.membershipPlan.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "TOGGLE_MEMBERSHIP_PLAN",
        entityType: "MembershipPlan",
        entityId: id,
        newValues: { isActive: body.isActive },
      });
      return { plan };
    }
    if (body?.kind === "addon") {
      const addon = await this.prisma.membershipAddon.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "TOGGLE_MEMBERSHIP_ADDON",
        entityType: "MembershipAddon",
        entityId: id,
        newValues: { isActive: body.isActive },
      });
      return { addon };
    }
    throw new AuthApiException("Invalid kind", 400);
  }

  // --- MARKETING ---

  async listMarketing(kind = "coupons") {
    if (kind === "coupons") {
      return {
        coupons: await this.prisma.coupon.findMany({
          orderBy: { createdAt: "desc" },
        }),
      };
    }
    if (kind === "newsletter") {
      const row = await this.prisma.platformSetting.findUnique({
        where: { key: "newsletter_subscribers" },
      });
      const emails = Array.isArray(
        (row?.value as { emails?: string[] } | null)?.emails
      )
        ? (row?.value as { emails: string[] }).emails
        : [];
      return { emails };
    }
    if (kind === "announcements") {
      return {
        announcements: await this.prisma.announcement.findMany({
          orderBy: { createdAt: "desc" },
        }),
      };
    }
    throw new AuthApiException("Unknown marketing kind", 400);
  }

  async createMarketing(
    adminId: string,
    body: Record<string, unknown> | undefined
  ) {
    if (body?.kind === "coupon") {
      const coupon = await this.prisma.coupon.create({
        data: {
          code: String(body.code || "").toUpperCase().trim(),
          discountType: body.discountType === "FIXED" ? "FIXED" : "PERCENT",
          discountValue: Number(body.discountValue),
          minBookingAmount: Number(body.minBookingAmount || 0),
          usageLimit: Number(body.usageLimit || 100),
          perUserLimit: Number(body.perUserLimit || 1),
          endsAt: body.endsAt ? new Date(String(body.endsAt)) : null,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_COUPON",
        entityType: "Coupon",
        entityId: coupon.id,
      });
      return { coupon };
    }

    if (body?.kind === "announcement") {
      const title = String(body.title || "");
      const msgBody = String(body.body || "");
      const targetRole = String(body.targetRole || "ALL");

      const { announcement, notifiedCount } = await this.prisma.$transaction(
        async (tx) => {
          const created = await tx.announcement.create({
            data: {
              title,
              body: msgBody,
              targetRole,
              createdBy: adminId,
            },
          });
          const users = await tx.user.findMany({
            where:
              targetRole && targetRole !== "ALL"
                ? { role: targetRole as UserRole, isActive: true }
                : { isActive: true },
            select: { id: true },
            take: 200,
          });
          if (users.length > 0) {
            await tx.notification.createMany({
              data: users.map((u) => ({
                userId: u.id,
                title,
                body: msgBody,
                type: "ANNOUNCEMENT",
              })),
            });
          }
          return { announcement: created, notifiedCount: users.length };
        }
      );

      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_ANNOUNCEMENT",
        entityType: "Announcement",
        entityId: announcement.id,
      });
      return { announcement, notifiedCount };
    }

    if (body?.kind === "campaign") {
      const row = await this.prisma.platformSetting.findUnique({
        where: { key: "newsletter_subscribers" },
      });
      const emails = Array.isArray(
        (row?.value as { emails?: string[] } | null)?.emails
      )
        ? (row?.value as { emails: string[] }).emails
        : [];
      const subject = String(body.subject || "");
      const html = `<p>${String(body.content || "").replace(/\n/g, "<br/>")}</p>`;
      let sent = 0;
      for (const email of emails.slice(0, 50)) {
        await this.mailService
          .sendEmail({
            to: email,
            subject,
            title: subject,
            bodyHtml: html,
          })
          .catch(() => {});
        sent += 1;
      }
      await logAdminAction(this.prisma, {
        adminId,
        action: "SEND_NEWSLETTER_CAMPAIGN",
        entityType: "Newsletter",
        newValues: { subject, sent },
      });
      return { ok: true, sent };
    }

    throw new AuthApiException("Invalid marketing kind", 400);
  }

  async updateMarketing(
    adminId: string,
    body: { kind?: string; id?: string; isActive?: boolean } | undefined
  ) {
    const id = body?.id;
    if (!id) {
      throw new AuthApiException("ID is required", 400);
    }
    if (body?.kind === "coupon") {
      const coupon = await this.prisma.coupon.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "TOGGLE_COUPON",
        entityType: "Coupon",
        entityId: id,
        newValues: { isActive: body.isActive },
      });
      return { coupon };
    }
    if (body?.kind === "announcement") {
      const announcement = await this.prisma.announcement.update({
        where: { id },
        data: { isActive: body.isActive },
      });
      return { announcement };
    }
    throw new AuthApiException("Invalid kind", 400);
  }

  // --- COMMUNICATION ---

  async listCommunication(kind = "messages") {
    if (kind === "messages") {
      const conversations = await this.prisma.conversation.findMany({
        orderBy: { lastMessageAt: "desc" },
        take: 50,
        include: {
          customer: { select: { name: true, email: true } },
          provider: { select: { name: true, businessName: true, email: true } },
          service: { select: { title: true } },
          _count: { select: { messages: true } },
        },
      });
      return { conversations };
    }
    if (kind === "notifications") {
      const notifications = await this.prisma.notification.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { user: { select: { name: true, email: true, role: true } } },
      });
      return { notifications };
    }
    if (kind === "contact-messages") {
      const [dbMessages, legacySettings] = await Promise.all([
        this.prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } }),
        this.prisma.platformSetting.findMany({
          where: { key: { startsWith: "contact_inquiry_" } },
          orderBy: { updatedAt: "desc" },
        }),
      ]);
      const legacy = legacySettings.map((s) => {
        const val = s.value as {
          name?: string;
          email?: string;
          message?: string;
          createdAt?: string;
        };
        return {
          id: s.key,
          name: val.name || "Visitor",
          email: val.email || "—",
          message: val.message || "",
          status: "UNREAD",
          reply: null,
          createdAt: val.createdAt || s.updatedAt.toISOString(),
          isLegacy: true,
        };
      });
      return { messages: [...dbMessages, ...legacy] };
    }
    if (kind === "email-templates") {
      return {
        templates: await this.prisma.emailTemplate.findMany({
          orderBy: { key: "asc" },
        }),
      };
    }
    if (kind === "sms-templates") {
      return {
        templates: await this.prisma.smsTemplate.findMany({
          orderBy: { key: "asc" },
        }),
      };
    }
    throw new AuthApiException("Unknown communication kind", 400);
  }

  async createCommunication(
    adminId: string,
    body: Record<string, unknown> | undefined
  ) {
    if (body?.kind === "email-template") {
      const key = String(body.key || "");
      const tpl = await this.prisma.emailTemplate.upsert({
        where: { key },
        create: {
          key,
          name: String(body.name || ""),
          subject: String(body.subject || ""),
          body: String(body.body || ""),
          variables: Array.isArray(body.variables)
            ? (body.variables as string[])
            : [],
        },
        update: {
          name: String(body.name || ""),
          subject: String(body.subject || ""),
          body: String(body.body || ""),
          isActive: (body.isActive as boolean) ?? true,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "SAVE_EMAIL_TEMPLATE",
        entityType: "EmailTemplate",
        entityId: tpl.id,
      });
      return { template: tpl };
    }

    if (body?.kind === "sms-template") {
      const key = String(body.key || "");
      const tpl = await this.prisma.smsTemplate.upsert({
        where: { key },
        create: {
          key,
          name: String(body.name || ""),
          body: String(body.body || ""),
          variables: Array.isArray(body.variables)
            ? (body.variables as string[])
            : [],
        },
        update: {
          name: String(body.name || ""),
          body: String(body.body || ""),
          isActive: (body.isActive as boolean) ?? true,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "SAVE_SMS_TEMPLATE",
        entityType: "SmsTemplate",
        entityId: tpl.id,
      });
      return { template: tpl };
    }

    if (body?.kind === "reply-contact") {
      const id = String(body.id || "");
      const reply = String(body.reply || "");
      const to = String(body.email || "");

      if (!id.startsWith("contact_inquiry_")) {
        await this.prisma.contactMessage.update({
          where: { id },
          data: {
            status: "REPLIED",
            reply,
            repliedBy: adminId,
            repliedAt: new Date(),
          },
        });
      }

      await this.mailService
        .sendEmail({
          to,
          subject: "Re: Your Crescent Support Inquiry",
          title: "Crescent Support Reply",
          bodyHtml: `<p>${reply.replace(/\n/g, "<br/>")}</p>`,
        })
        .catch(() => {});

      await logAdminAction(this.prisma, {
        adminId,
        action: "REPLY_CONTACT_MESSAGE",
        entityType: "ContactMessage",
        entityId: id,
      });
      return { ok: true };
    }

    throw new AuthApiException("Invalid kind", 400);
  }

  // --- OUTBOX ---

  async listOutbox(status = "") {
    const [grouped, items] = await Promise.all([
      this.prisma.notificationOutbox.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.prisma.notificationOutbox.findMany({
        where: status
          ? {
              status: status as
                | "PENDING"
                | "PROCESSING"
                | "SENT"
                | "RETRY"
                | "DEAD",
            }
          : {},
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          idempotencyKey: true,
          eventType: true,
          recipientId: true,
          notificationType: true,
          status: true,
          attemptCount: true,
          maxAttempts: true,
          nextRetryAt: true,
          lockedAt: true,
          processedAt: true,
          lastError: true,
          createdAt: true,
        },
      }),
    ]);

    const counts: Record<string, number> = {
      PENDING: 0,
      PROCESSING: 0,
      SENT: 0,
      RETRY: 0,
      DEAD: 0,
    };
    for (const g of grouped) {
      counts[g.status] = g._count._all;
    }

    return { counts, items };
  }

  async actOutbox(
    adminId: string,
    body: { action?: string; id?: string } | undefined
  ) {
    if (body?.action === "retry" && body.id) {
      const updated = await this.prisma.notificationOutbox.update({
        where: { id: body.id },
        data: {
          status: "PENDING",
          nextRetryAt: new Date(),
          lockedAt: null,
          lastError: null,
        },
        select: { id: true, status: true, eventType: true },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "OUTBOX_MANUAL_RETRY",
        entityType: "NotificationOutbox",
        entityId: body.id,
      });
      return { item: updated };
    }

    if (body?.action === "process") {
      const result = await processOutboxBatch(this.prisma, { batchSize: 25 });
      await logAdminAction(this.prisma, {
        adminId,
        action: "OUTBOX_PROCESS_BATCH",
        entityType: "NotificationOutbox",
        newValues: result,
      });
      return { result };
    }

    throw new AuthApiException("Invalid outbox action", 400);
  }
}
