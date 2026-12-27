import { Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma, prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import {
  ServiceCreateSchema,
  ServiceUpdateSchema,
  isValidIndianPinCode,
  slugify,
} from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import {
  EntitlementError,
  assertProviderServiceEntitlement,
} from "../common/entitlements";
import {
  STANDARD_TIME_SLOTS,
  computeBookingWindow,
  getExistingBookingWindow,
  intervalsOverlap,
  validateSchedulingRules,
} from "../common/scheduling";

@Injectable()
export class ServicesService {
  private readonly prisma: PrismaClient;

  constructor(
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  async list(params: {
    query: Record<string, string | undefined>;
    viewer: SessionUser | null;
  }) {
    const q = params.query.q?.trim() || "";
    const category = params.query.category?.trim() || "";
    const location = params.query.location?.trim() || "";
    const pinCode = params.query.pinCode?.trim() || "";
    const scope = params.query.scope || "";
    const minPrice = params.query.minPrice;
    const maxPrice = params.query.maxPrice;
    const minRating = params.query.minRating;
    const sort = params.query.sort || "newest";
    const featured = params.query.featured;
    const providerId = params.query.providerId;
    const page = Math.max(1, Number(params.query.page || "1"));
    const limit = Math.min(50, Math.max(1, Number(params.query.limit || "12")));

    if (pinCode && !isValidIndianPinCode(pinCode)) {
      throw new AuthApiException(
        "Invalid Indian PIN code. Enter a 6-digit PIN starting with 1-9.",
        400
      );
    }

    const andConditions: Prisma.ServiceWhereInput[] = [];
    const where: Prisma.ServiceWhereInput = {};

    if (scope === "mine" || scope === "provider") {
      if (!params.viewer) {
        throw new AuthApiException("Unauthorized", 401);
      }
      if (
        params.viewer.role !== "ADMIN" &&
        params.viewer.role !== "SUPER_ADMIN"
      ) {
        where.providerId = params.viewer.id;
      }
    } else {
      where.status = "PUBLISHED";
      where.provider = { isActive: true, isVerifiedProvider: true };
      if (providerId) {
        where.providerId = providerId;
      }
    }

    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    if (category) {
      where.category = {
        OR: [{ slug: category }, { parent: { slug: category } }],
      };
    }

    if (location) {
      andConditions.push({
        OR: [
          { city: { contains: location, mode: "insensitive" } },
          { address: { contains: location, mode: "insensitive" } },
          { country: { contains: location, mode: "insensitive" } },
          ...(isValidIndianPinCode(location)
            ? [
                { servicePinCodes: { has: location } },
                {
                  inheritProviderPinCodes: true,
                  provider: { servicePinCodes: { has: location } },
                },
              ]
            : []),
        ],
      });
    }

    if (pinCode) {
      andConditions.push({
        OR: [
          { servicePinCodes: { has: pinCode } },
          {
            inheritProviderPinCodes: true,
            provider: { servicePinCodes: { has: pinCode } },
          },
          {
            AND: [
              { servicePinCodes: { isEmpty: true } },
              {
                OR: [
                  { inheritProviderPinCodes: false },
                  { provider: { servicePinCodes: { isEmpty: true } } },
                ],
              },
            ],
          },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price.gte = Number(minPrice);
      if (maxPrice) where.price.lte = Number(maxPrice);
    }

    if (minRating) {
      where.ratingAvg = { gte: Number(minRating) };
    }

    if (featured === "true") {
      where.featured = true;
    }

    let orderBy: Prisma.ServiceOrderByWithRelationInput = { createdAt: "desc" };
    if (sort === "price_asc") orderBy = { price: "asc" };
    else if (sort === "price_desc") orderBy = { price: "desc" };
    else if (sort === "rating") orderBy = { ratingAvg: "desc" };

    const [services, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          category: { select: { id: true, name: true, slug: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              avatarUrl: true,
              isVerifiedProvider: true,
              city: true,
              servicePinCodes: true,
            },
          },
        },
      }),
      this.prisma.service.count({ where }),
    ]);

    return {
      services,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async create(user: SessionUser, body: unknown) {
    const parsed = ServiceCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid service data",
        400
      );
    }

    const raw = (body && typeof body === "object" ? body : {}) as {
      isPublished?: unknown;
    };
    const data = parsed.data;
    const requestedDraft =
      data.status === "DRAFT" || raw.isPublished === false;
    const targetStatus = requestedDraft ? "DRAFT" : "PUBLISHED";

    const service = await this.prisma.$transaction(async (tx) => {
      if (user.role === "PROVIDER") {
        await assertProviderServiceEntitlement(tx, user.id, {
          isPublishing: targetStatus === "PUBLISHED",
          alreadyCounted: false,
        });
      }

      const providerProfile = await tx.user.findUnique({
        where: { id: user.id },
        select: { address: true, city: true, country: true, phone: true },
      });

      const baseSlug = slugify(data.title) || "service";
      const existingSlug = await tx.service.findUnique({
        where: { slug: baseSlug },
      });
      const slug = existingSlug
        ? `${baseSlug}-${Date.now().toString(36)}`
        : baseSlug;

      return tx.service.create({
        data: {
          title: data.title,
          slug,
          description: data.description,
          shortDescription: data.shortDescription || data.description.slice(0, 160),
          price: data.price,
          currency: (process.env.DEFAULT_CURRENCY || "INR").toUpperCase(),
          priceType: data.priceType,
          durationMinutes: data.durationMinutes,
          categoryId: data.categoryId,
          providerId: user.id,
          address: data.address || providerProfile?.address || null,
          city: data.city || providerProfile?.city || null,
          country: data.country || providerProfile?.country || null,
          phone: data.phone || providerProfile?.phone || null,
          email: data.email || user.email,
          instantBooking: data.instantBooking,
          gallery: data.gallery,
          includes: data.includes,
          servicePinCodes: data.servicePinCodes,
          inheritProviderPinCodes: data.inheritProviderPinCodes,
          status: targetStatus,
        },
        include: {
          category: true,
        },
      });
    });

    return { service };
  }

  async getByIdOrSlug(id: string, viewer: SessionUser | null) {
    const service = await this.prisma.service.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: {
        category: true,
        location: true,
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatarUrl: true,
            bio: true,
            city: true,
            country: true,
            isVerifiedProvider: true,
            servicePinCodes: true,
            createdAt: true,
            staffMembers: {
              where: { isActive: true },
              select: { id: true, name: true, role: true, avatarUrl: true },
            },
          },
        },
        reviews: {
          where: { status: "APPROVED" },
          orderBy: { createdAt: "desc" },
          include: {
            author: { select: { id: true, name: true, avatarUrl: true } },
          },
        },
      },
    });

    if (!service) {
      throw new AuthApiException("Service not found", 404);
    }

    if (service.status !== "PUBLISHED") {
      const canView =
        viewer &&
        (viewer.id === service.providerId ||
          viewer.role === "ADMIN" ||
          viewer.role === "SUPER_ADMIN");
      if (!canView) {
        throw new AuthApiException("Service not found", 404);
      }
    }

    return { service };
  }

  async update(user: SessionUser, id: string, body: unknown) {
    const existing = await this.prisma.service.findUnique({ where: { id } });
    if (!existing) {
      throw new AuthApiException("Service not found", 404);
    }

    if (
      existing.providerId !== user.id &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const parsed = ServiceUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid update payload",
        400
      );
    }

    const raw = (body && typeof body === "object" ? body : {}) as {
      status?: unknown;
      featured?: unknown;
    };
    const adminFields: Prisma.ServiceUncheckedUpdateInput =
      user.role === "ADMIN" || user.role === "SUPER_ADMIN"
        ? {
            ...(typeof raw.status === "string"
              ? { status: raw.status as "DRAFT" | "PENDING" | "PUBLISHED" | "ARCHIVED" }
              : {}),
            ...(typeof raw.featured === "boolean"
              ? { featured: raw.featured }
              : {}),
          }
        : typeof raw.status === "string" &&
            ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(raw.status)
          ? { status: raw.status as "DRAFT" | "PUBLISHED" | "ARCHIVED" }
          : {};

    const nextStatus =
      (adminFields.status as string | undefined) ?? existing.status;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (user.role === "PROVIDER") {
        const isRestoring =
          existing.status === "ARCHIVED" && nextStatus !== "ARCHIVED";
        const isPublishing =
          nextStatus === "PUBLISHED" && existing.status !== "PUBLISHED";
        if (isRestoring || isPublishing) {
          await assertProviderServiceEntitlement(tx, user.id, {
            isPublishing: nextStatus === "PUBLISHED",
            alreadyCounted: !isRestoring,
          });
        }
      }

      return tx.service.update({
        where: { id },
        data: {
          ...parsed.data,
          ...adminFields,
        },
      });
    });

    return { service: updated };
  }

  async remove(user: SessionUser, id: string) {
    const existing = await this.prisma.service.findUnique({ where: { id } });
    if (!existing) {
      throw new AuthApiException("Service not found", 404);
    }
    if (
      existing.providerId !== user.id &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const bookingCount = await this.prisma.booking.count({
      where: { serviceId: id },
    });
    if (bookingCount > 0) {
      const archived = await this.prisma.service.update({
        where: { id },
        data: { status: "ARCHIVED" },
      });
      return {
        ok: true,
        archived: true,
        service: archived,
        message:
          "Service has historical bookings and was archived to preserve records.",
      };
    }

    await this.prisma.service.delete({ where: { id } });
    return { ok: true, archived: false };
  }

  async getAvailability(
    id: string,
    query: { date?: string; staffId?: string; durationMinutes?: string }
  ) {
    const dateParam = query.date;
    const staffId = query.staffId || "";
    const durationOverride = Number(query.durationMinutes || "0");

    if (!dateParam || !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      throw new AuthApiException("Valid YYYY-MM-DD date is required", 400);
    }

    const service = await this.prisma.service.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      select: {
        id: true,
        durationMinutes: true,
        openingHours: true,
        providerId: true,
        status: true,
        provider: {
          select: {
            id: true,
            workingHours: true,
            holidayDates: true,
            bookingBufferMinutes: true,
            minBookingNoticeMinutes: true,
            maxAdvanceBookingDays: true,
            timezone: true,
            staffMembers: {
              where: { isActive: true },
              select: {
                id: true,
                name: true,
                role: true,
                workingHours: true,
                leaveDates: true,
                serviceIds: true,
              },
            },
          },
        },
      },
    });

    if (!service || service.status !== "PUBLISHED") {
      throw new AuthApiException("Service not found", 404);
    }

    const duration =
      durationOverride >= 15 ? durationOverride : service.durationMinutes;
    const bufferMinutes = service.provider.bookingBufferMinutes ?? 0;

    const firstWin = computeBookingWindow(
      dateParam,
      STANDARD_TIME_SLOTS[0],
      duration
    );
    const dayBookings = await this.prisma.booking.findMany({
      where: {
        providerId: service.providerId,
        startDate: { gte: firstWin.dayStart, lte: firstWin.dayEnd },
        status: { notIn: ["CANCELLED", "EXPIRED"] },
      },
      select: {
        id: true,
        serviceId: true,
        staffId: true,
        startDate: true,
        endDate: true,
        timeSlot: true,
        service: { select: { durationMinutes: true } },
      },
    });

    const qualifiedStaff = service.provider.staffMembers.filter(
      (s) => s.serviceIds.length === 0 || s.serviceIds.includes(service.id)
    );
    const selectedStaff = staffId
      ? service.provider.staffMembers.find((s) => s.id === staffId) || null
      : null;

    const slots = STANDARD_TIME_SLOTS.map((slot) => {
      const win = computeBookingWindow(dateParam, slot, duration);
      const ruleCheck = validateSchedulingRules({
        startAt: win.startAt,
        endAt: win.endAt,
        dateKey: win.dateKey,
        service: { id: service.id, openingHours: service.openingHours },
        provider: service.provider,
        staff: selectedStaff,
      });
      if (!ruleCheck.ok) {
        return { timeSlot: slot, available: false, reason: ruleCheck.error };
      }

      if (selectedStaff) {
        const staffBusy = dayBookings.some((b) => {
          if (b.staffId !== selectedStaff.id) return false;
          const w = getExistingBookingWindow(b, b.service.durationMinutes);
          return intervalsOverlap(
            win.startAt,
            win.endAt,
            w.startAt,
            w.endAt,
            bufferMinutes
          );
        });
        if (staffBusy) {
          return {
            timeSlot: slot,
            available: false,
            reason: "Selected staff is booked",
          };
        }
      } else {
        const serviceBusy = dayBookings.some((b) => {
          if (b.serviceId !== service.id) return false;
          if (b.timeSlot === slot) return true;
          const w = getExistingBookingWindow(b, b.service.durationMinutes);
          return intervalsOverlap(
            win.startAt,
            win.endAt,
            w.startAt,
            w.endAt,
            bufferMinutes
          );
        });
        if (serviceBusy) {
          return {
            timeSlot: slot,
            available: false,
            reason: "Already booked",
          };
        }
      }

      return { timeSlot: slot, available: true };
    });

    const eligibleStaff = qualifiedStaff.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      onLeave: s.leaveDates.includes(dateParam),
    }));

    return {
      date: dateParam,
      isHoliday: service.provider.holidayDates.includes(dateParam),
      slots,
      eligibleStaff,
      rules: {
        bookingBufferMinutes: service.provider.bookingBufferMinutes,
        minBookingNoticeMinutes: service.provider.minBookingNoticeMinutes,
        maxAdvanceBookingDays: service.provider.maxAdvanceBookingDays,
        timezone: service.provider.timezone,
      },
    };
  }
}

export { EntitlementError };
