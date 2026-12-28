import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import {
  bookingCreateSchema,
  bookingStatusSchema,
  buildAddressSnapshot,
  formatCustomerAddress,
  isServiceAvailableInPinCode,
} from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { RateLimitService } from "../auth/rate-limit.service";
import { createApiLogger } from "../common/logger";
import {
  dispatchOutboxBestEffort,
  enqueueOutboxEvents,
  type OutboxEventInput,
} from "../common/outbox";
import {
  calculateBookingPricing,
  computeBookingWindow,
  getExistingBookingWindow,
  intervalsOverlap,
  validateSchedulingRules,
} from "../common/scheduling";
import { loadApiEnv } from "../config/env";
import { MailService } from "../mail/mail.service";

@Injectable()
export class BookingsService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly rateLimitService: RateLimitService,
    private readonly mailService: MailService
  ) {}

  async listBookings(
    user: SessionUser,
    query: {
      scope?: string;
      status?: string;
      page?: string;
      pageSize?: string;
    }
  ) {
    const scope =
      query.scope ||
      (user.role === "ADMIN" || user.role === "SUPER_ADMIN" ? "all" : "mine");
    const status = query.status;
    const isPaginated =
      query.page !== undefined || query.pageSize !== undefined;

    let page = 1;
    let pageSize = 20;
    if (isPaginated) {
      if (query.page !== undefined) {
        page = Number(query.page);
        if (!Number.isInteger(page) || page < 1) {
          throw new AuthApiException(
            "Invalid page number; must be a positive integer.",
            400
          );
        }
      }
      if (query.pageSize !== undefined) {
        pageSize = Number(query.pageSize);
        if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
          throw new AuthApiException(
            "Invalid pageSize; must be an integer between 1 and 100.",
            400
          );
        }
      }
    }

    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") {
      where.status = status;
    }

    let staffRecord: { id: string; providerId: string; isActive: boolean } | null =
      null;
    if (
      (user.role === "ADMIN" || user.role === "SUPER_ADMIN") &&
      scope === "all"
    ) {
      // Admin sees all platform bookings
    } else if (user.role === "STAFF") {
      staffRecord = await this.prisma.staffMember.findFirst({
        where: { userId: user.id },
        select: { id: true, providerId: true, isActive: true },
      });
      if (!staffRecord || !staffRecord.isActive) {
        where.id = "__none__";
      } else {
        where.OR = [
          { staffId: staffRecord.id },
          {
            providerId: staffRecord.providerId,
            staffId: null,
            staffAssignmentStatus: "OFFERED",
            status: { notIn: ["COMPLETED", "CANCELLED", "EXPIRED"] },
          },
        ];
      }
    } else if (user.role === "PROVIDER" || scope === "provider") {
      where.providerId = user.id;
    } else {
      where.customerId = user.id;
    }

    const bookingQuery = {
      where: where as Prisma.BookingWhereInput,
      orderBy: { createdAt: "desc" as const },
      ...(isPaginated ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
      include: {
        service: {
          select: {
            id: true,
            title: true,
            slug: true,
            price: true,
            gallery: true,
            city: true,
          },
        },
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            avatarUrl: true,
          },
        },
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            email: true,
            phone: true,
            avatarUrl: true,
          },
        },
        staff: {
          select: { id: true, name: true, role: true, phone: true, email: true },
        },
        review: {
          select: { id: true, rating: true },
        },
      },
    };

    const [bookings, total] = isPaginated
      ? await Promise.all([
          this.prisma.booking.findMany(bookingQuery),
          this.prisma.booking.count({
            where: where as Prisma.BookingWhereInput,
          }),
        ])
      : [await this.prisma.booking.findMany(bookingQuery), 0];

    const sanitizedBookings =
      user.role === "STAFF" && staffRecord
        ? bookings.map((b) => {
            const isAssignedToMe = b.staffId === staffRecord!.id;
            if (!isAssignedToMe) {
              return {
                ...b,
                serviceAddress: null,
                customer: {
                  id: b.customer.id,
                  name: "Customer",
                  email: "",
                  phone: null,
                  avatarUrl: null,
                },
              };
            }
            return {
              ...b,
              customer: {
                id: b.customer.id,
                name: b.customer.name,
                email: "",
                phone: b.customer.phone,
                avatarUrl: b.customer.avatarUrl,
              },
            };
          })
        : bookings;

    if (isPaginated) {
      return {
        bookings: sanitizedBookings,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      };
    }

    return { bookings: sanitizedBookings };
  }

  async createBooking(user: SessionUser, body: unknown, requestId?: string) {
    const log = createApiLogger("api.bookings", { requestId });
    const rl = this.rateLimitService.checkRateLimit(
      `booking:${user.id}`,
      10,
      60_000
    );
    if (!rl.allowed) {
      throw new AuthApiException("Too many booking requests", 429);
    }

    const parsed = bookingCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid booking details",
        400
      );
    }

    const {
      serviceId,
      startDate,
      timeSlot,
      bookedHours,
      staffId,
      savedAddressId,
      serviceAddress,
      servicePinCode,
      notes,
    } = parsed.data;

    let effectiveAddress = serviceAddress?.trim() || null;
    let effectivePinCode = servicePinCode?.trim() || null;
    let addressSnapshot: Record<string, unknown> | undefined = effectiveAddress
      ? { formatted: effectiveAddress, pinCode: effectivePinCode }
      : undefined;

    if (savedAddressId) {
      const savedAddr = await this.prisma.customerAddress.findUnique({
        where: { id: savedAddressId },
      });
      if (!savedAddr || savedAddr.userId !== user.id) {
        throw new AuthApiException("Saved address not found", 404);
      }
      effectiveAddress = formatCustomerAddress(savedAddr);
      effectivePinCode = savedAddr.pinCode;
      addressSnapshot = buildAddressSnapshot(savedAddr);
    }

    const service = await this.prisma.service.findUnique({
      where: { id: serviceId },
      include: {
        provider: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            isVerifiedProvider: true,
            servicePinCodes: true,
            workingHours: true,
            holidayDates: true,
            bookingBufferMinutes: true,
            minBookingNoticeMinutes: true,
            maxAdvanceBookingDays: true,
          },
        },
      },
    });

    if (!service || service.status !== "PUBLISHED") {
      throw new AuthApiException("Service is not available", 404);
    }

    if (service.providerId === user.id) {
      throw new AuthApiException("You cannot book your own service.", 400);
    }

    if (!service.provider.isActive || !service.provider.isVerifiedProvider) {
      throw new AuthApiException(
        "This provider is not currently eligible to accept new bookings (verification pending or account suspended).",
        403
      );
    }

    const pinCheck = isServiceAvailableInPinCode(
      effectivePinCode || "",
      service,
      service.provider
    );
    if (!pinCheck.available) {
      throw new AuthApiException(
        pinCheck.effectivePinCodes.length > 0
          ? `Service is not available in PIN code "${effectivePinCode || "missing"}". Supported PIN codes: ${pinCheck.effectivePinCodes.join(", ")}`
          : "Invalid Indian PIN code.",
        400
      );
    }

    let assignedStaffUserId: string | null = null;
    let selectedStaff: {
      id: string;
      userId: string | null;
      workingHours: unknown;
      leaveDates: string[];
      serviceIds: string[];
    } | null = null;
    if (staffId) {
      const staffMember = await this.prisma.staffMember.findUnique({
        where: { id: staffId },
        select: {
          id: true,
          providerId: true,
          isActive: true,
          userId: true,
          workingHours: true,
          leaveDates: true,
          serviceIds: true,
        },
      });
      if (
        !staffMember ||
        staffMember.providerId !== service.providerId ||
        !staffMember.isActive
      ) {
        throw new AuthApiException(
          "Selected staff member is not active or does not belong to this provider.",
          400
        );
      }
      assignedStaffUserId = staffMember.userId;
      selectedStaff = staffMember;
    }

    const parsedDate = new Date(startDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new AuthApiException("Invalid booking date", 400);
    }

    const commissionSetting = await this.prisma.platformSetting.findUnique({
      where: { key: "commissionRate" },
    });
    const commissionRate = Number(
      (commissionSetting?.value as { rate?: number } | null)?.rate ?? 10
    );

    const pricing = calculateBookingPricing({
      unitPrice: Number(service.price),
      priceType: service.priceType,
      durationMinutes: service.durationMinutes,
      bookedHours,
      commissionRate,
    });

    const { startAt, endAt, dayStart, dayEnd, dateKey } = computeBookingWindow(
      parsedDate,
      timeSlot,
      pricing.effectiveDurationMinutes
    );

    const scheduleCheck = validateSchedulingRules({
      startAt,
      endAt,
      dateKey,
      service: { id: service.id, openingHours: service.openingHours },
      provider: service.provider,
      staff: selectedStaff,
    });
    if (!scheduleCheck.ok) {
      throw new AuthApiException(scheduleCheck.error, scheduleCheck.status);
    }

    const bufferMinutes = service.provider.bookingBufferMinutes ?? 0;
    const initialStatus =
      service.priceType === "STARTING_FROM"
        ? "PENDING"
        : service.instantBooking
          ? "PAY_TO_CONFIRM"
          : "PENDING";
    const bookingNumber = `TS-${Date.now().toString().slice(-6)}-${Math.random()
      .toString(36)
      .substring(2, 5)
      .toUpperCase()}`;

    const { booking, outboxKeys } = await this.prisma.$transaction(
      async (tx) => {
        if (!staffId) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`provider:${service.providerId}:${dateKey}`}))`;
        }
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service:${serviceId}:${dateKey}`}))`;
        if (staffId) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`staff:${staffId}:${dateKey}`}))`;
        }

        if (!staffId) {
          await this.assertSoloProviderCapacityInTx(tx, {
            providerId: service.providerId,
            dateKey,
            dayStart,
            dayEnd,
            startAt,
            endAt,
            bufferMinutes,
          });
        }

        if (staffId) {
          const staffDayBookings = await tx.booking.findMany({
            where: {
              staffId,
              startDate: { gte: dayStart, lte: dayEnd },
              status: { notIn: ["CANCELLED", "EXPIRED"] },
            },
            select: {
              id: true,
              startDate: true,
              endDate: true,
              timeSlot: true,
              service: { select: { durationMinutes: true } },
            },
          });

          const hasStaffConflict = staffDayBookings.some((b) => {
            const w = getExistingBookingWindow(b, b.service.durationMinutes);
            return intervalsOverlap(
              startAt,
              endAt,
              w.startAt,
              w.endAt,
              bufferMinutes
            );
          });
          if (hasStaffConflict) {
            throw new AuthApiException(
              "Selected staff member is already booked for an overlapping time.",
              409
            );
          }
        }

        const serviceDayBookings = await tx.booking.findMany({
          where: {
            serviceId,
            startDate: { gte: dayStart, lte: dayEnd },
            status: { notIn: ["CANCELLED", "EXPIRED"] },
          },
          select: {
            id: true,
            staffId: true,
            startDate: true,
            endDate: true,
            timeSlot: true,
            service: { select: { durationMinutes: true } },
          },
        });

        const hasServiceOverlap = serviceDayBookings.some((b) => {
          if (staffId && b.staffId && b.staffId !== staffId) {
            return false;
          }
          if (b.timeSlot === timeSlot && !staffId) return true;
          const w = getExistingBookingWindow(b, b.service.durationMinutes);
          return intervalsOverlap(
            startAt,
            endAt,
            w.startAt,
            w.endAt,
            bufferMinutes
          );
        });

        if (hasServiceOverlap) {
          throw new AuthApiException(
            "This time slot is already booked. Please choose another time.",
            409
          );
        }

        const createdBooking = await tx.booking.create({
          data: {
            bookingNumber,
            serviceId: service.id,
            customerId: user.id,
            providerId: service.providerId,
            staffId: staffId || null,
            staffAssignmentStatus: staffId ? "PENDING" : "NONE",
            serviceAddress: effectiveAddress,
            servicePinCode: effectivePinCode,
            savedAddressId: savedAddressId || null,
            ...(addressSnapshot
              ? { addressSnapshot: addressSnapshot as Prisma.InputJsonValue }
              : {}),
            status: initialStatus,
            paymentStatus: "UNPAID",
            startDate: startAt,
            endDate: endAt,
            timeSlot,
            currency: (
              service.currency ||
              process.env.DEFAULT_CURRENCY ||
              "INR"
            ).toUpperCase(),
            unitPrice: Number(service.price),
            totalPrice: pricing.totalPrice,
            platformFee: pricing.platformFee,
            providerEarnings: pricing.providerEarnings,
            notes: notes?.trim() || null,
            statusHistory: [
              {
                status: initialStatus,
                actorId: user.id,
                actorRole: user.role,
                note:
                  service.priceType === "STARTING_FROM"
                    ? "Estimate requested (Starting-From pricing subject to provider confirmation)"
                    : "Booking created",
                at: new Date().toISOString(),
              },
            ],
          },
          include: {
            service: { select: { id: true, title: true, slug: true } },
          },
        });

        const events: OutboxEventInput[] = [
          {
            idempotencyKey: `booking:created:${createdBooking.id}:provider:${service.providerId}`,
            eventType: "BOOKING_CREATED",
            recipientId: service.providerId,
            title: "New Booking Request",
            body: `${user.name} requested ${service.title} on ${parsedDate.toDateString()} at ${timeSlot}.`,
            notificationType: "BOOKING",
            link: "/dashboard?tab=bookings",
            metadata: { bookingId: createdBooking.id, bookingNumber },
          },
        ];

        if (assignedStaffUserId) {
          events.push({
            idempotencyKey: `booking:created:${createdBooking.id}:staff:${assignedStaffUserId}`,
            eventType: "STAFF_ASSIGNED",
            recipientId: assignedStaffUserId,
            title: "New Job Assigned",
            body: `You were assigned booking ${bookingNumber} (${service.title}) on ${parsedDate.toDateString()} at ${timeSlot}.`,
            notificationType: "BOOKING",
            link: "/dashboard?tab=bookings",
            metadata: { bookingId: createdBooking.id, bookingNumber },
          });
        }

        await enqueueOutboxEvents(tx, events);
        return {
          booking: createdBooking,
          outboxKeys: events.map((e) => e.idempotencyKey),
        };
      }
    );

    await dispatchOutboxBestEffort(this.prisma, outboxKeys);

    const env = loadApiEnv();
    void this.mailService
      .sendEmail({
        to: user.email,
        subject: `Booking Request Received — ${bookingNumber}`,
        title: "Booking Confirmation",
        bodyHtml: `<p>Your booking for <strong>${service.title}</strong> on ${parsedDate.toDateString()} at ${timeSlot} has been created (${initialStatus}).</p>`,
        cta: {
          label: "View Booking",
          url: `${env.appUrl}/dashboard?tab=bookings`,
        },
      })
      .catch(() => {});

    void this.mailService
      .sendEmail({
        to: service.provider.email,
        subject: `New Booking Request — ${bookingNumber}`,
        title: "New Booking Received",
        bodyHtml: `<p>${user.name} booked <strong>${service.title}</strong> for ${parsedDate.toDateString()} at ${timeSlot}.</p>`,
        cta: {
          label: "Manage Bookings",
          url: `${env.appUrl}/dashboard?tab=bookings`,
        },
      })
      .catch(() => {});

    log.info(
      {
        event: "booking_created",
        bookingId: booking.id,
        serviceId: service.id,
        customerId: user.id,
        providerId: service.providerId,
      },
      "Booking created"
    );

    return { booking };
  }

  async getBookingById(user: SessionUser, id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        service: {
          select: {
            id: true,
            title: true,
            slug: true,
            price: true,
            priceType: true,
            durationMinutes: true,
            city: true,
          },
        },
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            avatarUrl: true,
          },
        },
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            email: true,
            phone: true,
            avatarUrl: true,
          },
        },
        staff: {
          select: { id: true, name: true, role: true, phone: true, email: true },
        },
        review: {
          select: { id: true, rating: true, comment: true, reply: true },
        },
      },
    });

    if (!booking) {
      throw new AuthApiException("Booking not found", 404);
    }

    const isCustomer = booking.customerId === user.id;
    const isProvider = booking.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    const myStaff =
      user.role === "STAFF"
        ? await this.prisma.staffMember.findFirst({
            where: {
              userId: user.id,
              providerId: booking.providerId,
              isActive: true,
            },
            select: { id: true, providerId: true },
          })
        : null;
    const isAssignedStaff = Boolean(
      myStaff && booking.staffId && booking.staffId === myStaff.id
    );
    const isEligibleOfferStaff = Boolean(
      myStaff &&
        booking.staffId === null &&
        booking.staffAssignmentStatus === "OFFERED" &&
        !["COMPLETED", "CANCELLED", "EXPIRED"].includes(booking.status)
    );

    if (
      !isCustomer &&
      !isProvider &&
      !isAdmin &&
      !isAssignedStaff &&
      !isEligibleOfferStaff
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const maskCustomerForOffer =
      isEligibleOfferStaff &&
      !isAssignedStaff &&
      !isCustomer &&
      !isProvider &&
      !isAdmin;

    const notifications = await this.prisma.notification.findMany({
      where: {
        userId: user.id,
        OR: [
          { body: { contains: booking.bookingNumber } },
          { title: { contains: booking.bookingNumber } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        title: true,
        body: true,
        type: true,
        isRead: true,
        createdAt: true,
      },
    });

    const responseBooking = maskCustomerForOffer
      ? {
          ...booking,
          serviceAddress: null,
          addressSnapshot: booking.servicePinCode
            ? { pinCode: booking.servicePinCode }
            : null,
          customer: {
            id: booking.customer.id,
            name: booking.customer.name,
            email: null,
            phone: null,
            avatarUrl: null,
          },
        }
      : booking;

    return {
      booking: responseBooking,
      notifications,
      accessContext: {
        isCustomer,
        isProvider,
        isAdmin,
        isAssignedStaff,
        isEligibleOfferStaff,
        customerContactMasked: maskCustomerForOffer,
      },
    };
  }

  async updateBooking(user: SessionUser, id: string, body: unknown) {
    const parsed = bookingStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid status update",
        400
      );
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        service: {
          select: {
            id: true,
            title: true,
            durationMinutes: true,
            openingHours: true,
            servicePinCodes: true,
            inheritProviderPinCodes: true,
          },
        },
        provider: {
          select: {
            id: true,
            name: true,
            servicePinCodes: true,
            workingHours: true,
            holidayDates: true,
            bookingBufferMinutes: true,
            minBookingNoticeMinutes: true,
            maxAdvanceBookingDays: true,
          },
        },
        customer: { select: { email: true, name: true } },
      },
    });

    if (!booking) {
      throw new AuthApiException("Booking not found", 404);
    }

    const isCustomer = booking.customerId === user.id;
    const isProvider = booking.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    const myStaff =
      user.role === "STAFF"
        ? await this.prisma.staffMember.findFirst({
            where: {
              userId: user.id,
              providerId: booking.providerId,
              isActive: true,
            },
            select: {
              id: true,
              providerId: true,
              name: true,
              workingHours: true,
              leaveDates: true,
              serviceIds: true,
            },
          })
        : null;
    const isAssignedStaff = Boolean(
      myStaff && booking.staffId && booking.staffId === myStaff.id
    );
    const isEligibleOfferStaff = Boolean(
      myStaff &&
        booking.staffId === null &&
        booking.staffAssignmentStatus === "OFFERED" &&
        parsed.data.staffAction
    );

    if (
      myStaff &&
      !isAssignedStaff &&
      parsed.data.staffAction === "ACCEPT" &&
      booking.staffAssignmentStatus === "ACCEPTED"
    ) {
      throw new AuthApiException(
        "This job has already been accepted by another staff member.",
        409
      );
    }

    if (
      !isCustomer &&
      !isProvider &&
      !isAdmin &&
      !isAssignedStaff &&
      !isEligibleOfferStaff
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const rawNextStatus = parsed.data.status;
    const staffAction = parsed.data.staffAction;
    const staffOfferAction = parsed.data.staffOfferAction;
    const isReschedule = Boolean(parsed.data.startDate && parsed.data.timeSlot);
    const isStaffAssign = parsed.data.staffId !== undefined;

    if (staffOfferAction && !isProvider && !isAdmin) {
      throw new AuthApiException(
        "Only the owning provider or admin can offer bookings to staff.",
        403
      );
    }

    if (staffAction && !isAssignedStaff && !isEligibleOfferStaff) {
      throw new AuthApiException(
        "Only eligible assigned or offered staff can accept or reject this job.",
        403
      );
    }

    if (
      (staffAction || staffOfferAction) &&
      ["COMPLETED", "CANCELLED", "EXPIRED"].includes(booking.status)
    ) {
      throw new AuthApiException(
        "Cannot change staff assignments on a completed or cancelled booking.",
        409
      );
    }

    const nextStatus = rawNextStatus
      ? rawNextStatus === "APPROVED" && booking.paymentStatus !== "PAID"
        ? "PAY_TO_CONFIRM"
        : rawNextStatus
      : booking.status;

    if (
      (isAssignedStaff || isEligibleOfferStaff) &&
      !isProvider &&
      !isAdmin &&
      rawNextStatus &&
      !["IN_PROGRESS", "COMPLETED"].includes(nextStatus)
    ) {
      throw new AuthApiException(
        "Staff can only update assigned bookings to IN_PROGRESS or COMPLETED.",
        403
      );
    }

    if (isCustomer && !isProvider && !isAdmin) {
      if (isStaffAssign || staffAction || staffOfferAction) {
        throw new AuthApiException(
          "Customers cannot assign or respond as staff.",
          403
        );
      }
      if (rawNextStatus && rawNextStatus !== "CANCELLED") {
        throw new AuthApiException(
          "Customers can only cancel or reschedule their bookings.",
          403
        );
      }
    }

    if (isReschedule && ["COMPLETED", "CANCELLED"].includes(booking.status)) {
      throw new AuthApiException(
        "Completed or cancelled bookings cannot be rescheduled.",
        400
      );
    }

    if (
      rawNextStatus &&
      ["COMPLETED", "CANCELLED"].includes(booking.status) &&
      rawNextStatus !== booking.status
    ) {
      throw new AuthApiException(
        `Cannot transition a ${booking.status} booking to ${rawNextStatus}.`,
        409
      );
    }

    if (
      rawNextStatus &&
      ["PAID", "CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(nextStatus) &&
      booking.paymentStatus !== "PAID"
    ) {
      throw new AuthApiException(
        "Unpaid bookings cannot be marked paid, in progress, or completed without payment verification.",
        409
      );
    }

    if (
      parsed.data.servicePinCode !== undefined &&
      parsed.data.servicePinCode !== ""
    ) {
      const pinCheck = isServiceAvailableInPinCode(
        parsed.data.servicePinCode,
        booking.service,
        booking.provider
      );
      if (!pinCheck.available) {
        throw new AuthApiException(
          `Service is not available in PIN code "${parsed.data.servicePinCode}". Supported PIN codes: ${pinCheck.effectivePinCodes.join(", ")}`,
          400
        );
      }
    }

    let validatedStaff: {
      id: string;
      userId: string | null;
      name: string;
      workingHours: unknown;
      leaveDates: string[];
      serviceIds: string[];
    } | null = null;
    if (isStaffAssign) {
      if (!isProvider && !isAdmin) {
        throw new AuthApiException(
          "Only the owning provider or admin can assign staff.",
          403
        );
      }
      if (parsed.data.staffId) {
        const s = await this.prisma.staffMember.findUnique({
          where: { id: parsed.data.staffId },
          select: {
            id: true,
            providerId: true,
            isActive: true,
            userId: true,
            name: true,
            workingHours: true,
            leaveDates: true,
            serviceIds: true,
          },
        });
        if (!s || s.providerId !== booking.providerId) {
          throw new AuthApiException(
            "Selected staff member does not belong to this booking's provider.",
            403
          );
        }
        if (!s.isActive) {
          throw new AuthApiException(
            "Inactive staff members cannot be assigned to bookings.",
            400
          );
        }
        validatedStaff = s;
      }
    }

    let nextStartDate = booking.startDate;
    let nextEndDate = booking.endDate;
    let nextTimeSlot = booking.timeSlot;
    if (isReschedule) {
      const d = new Date(parsed.data.startDate!);
      if (Number.isNaN(d.getTime())) {
        throw new AuthApiException("Invalid reschedule date", 400);
      }
      const duration =
        booking.endDate &&
        booking.endDate.getTime() > booking.startDate.getTime()
          ? Math.round(
              (booking.endDate.getTime() - booking.startDate.getTime()) / 60_000
            )
          : booking.service.durationMinutes || 60;
      const win = computeBookingWindow(d, parsed.data.timeSlot!, duration);
      const scheduleCheck = validateSchedulingRules({
        startAt: win.startAt,
        endAt: win.endAt,
        dateKey: win.dateKey,
        service: {
          id: booking.service.id,
          openingHours: booking.service.openingHours,
        },
        provider: booking.provider,
        staff: validatedStaff,
      });
      if (!scheduleCheck.ok) {
        throw new AuthApiException(scheduleCheck.error, scheduleCheck.status);
      }
      nextStartDate = win.startAt;
      nextEndDate = win.endAt;
      nextTimeSlot = parsed.data.timeSlot!;
    }

    if (staffAction === "ACCEPT" && myStaff) {
      const acceptWin = getExistingBookingWindow(
        {
          startDate: nextStartDate,
          endDate: nextEndDate,
          timeSlot: nextTimeSlot,
        },
        booking.service.durationMinutes || 60
      );
      const acceptDateKey = `${acceptWin.startAt.getFullYear()}-${String(
        acceptWin.startAt.getMonth() + 1
      ).padStart(2, "0")}-${String(acceptWin.startAt.getDate()).padStart(
        2,
        "0"
      )}`;
      if ((myStaff.leaveDates ?? []).includes(acceptDateKey)) {
        throw new AuthApiException(
          "You are marked on leave on this booking date.",
          409
        );
      }
      if (
        (myStaff.serviceIds ?? []).length > 0 &&
        !myStaff.serviceIds.includes(booking.service.id)
      ) {
        throw new AuthApiException(
          "You are not assigned to perform this service.",
          403
        );
      }
    }

    if (validatedStaff && !isReschedule) {
      const assignWin = getExistingBookingWindow(
        {
          startDate: nextStartDate,
          endDate: nextEndDate,
          timeSlot: nextTimeSlot,
        },
        booking.service.durationMinutes || 60
      );
      const assignDateKey = assignWin.startAt.toISOString().slice(0, 10);
      if ((validatedStaff.leaveDates ?? []).includes(assignDateKey)) {
        throw new AuthApiException(
          "Selected staff member is on leave on this date.",
          409
        );
      }
      if (
        (validatedStaff.serviceIds ?? []).length > 0 &&
        !validatedStaff.serviceIds.includes(booking.service.id)
      ) {
        throw new AuthApiException(
          "Selected staff member is not assigned to perform this service.",
          400
        );
      }
    }

    const existingHistory = Array.isArray(booking.statusHistory)
      ? (booking.statusHistory as Record<string, unknown>[])
      : [];
    const historyNote = staffOfferAction
      ? staffOfferAction === "OFFER"
        ? "Offered booking to eligible provider staff"
        : "Job offer cancelled by provider"
      : staffAction
        ? staffAction === "ACCEPT"
          ? `Staff ${myStaff?.name || ""} accepted ${
              booking.staffAssignmentStatus === "OFFERED"
                ? "offered job"
                : "assignment"
            }`
          : `Staff ${myStaff?.name || ""} declined ${
              booking.staffAssignmentStatus === "OFFERED"
                ? "offer"
                : "assignment"
            }${
              parsed.data.staffRejectionReason
                ? `: ${parsed.data.staffRejectionReason}`
                : ""
            }`
        : isStaffAssign
          ? validatedStaff
            ? `Assigned staff ${validatedStaff.name}`
            : "Staff unassigned"
          : isReschedule
            ? `Rescheduled to ${nextStartDate
                .toISOString()
                .slice(0, 10)} ${nextTimeSlot}`
            : `Status changed to ${nextStatus}`;

    const nextAssignmentStatus = staffOfferAction
      ? staffOfferAction === "OFFER"
        ? "OFFERED"
        : "NONE"
      : staffAction
        ? staffAction === "ACCEPT"
          ? "ACCEPTED"
          : booking.staffAssignmentStatus === "OFFERED"
            ? "OFFERED"
            : "REJECTED"
        : isStaffAssign
          ? validatedStaff
            ? "PENDING"
            : "NONE"
          : booking.staffAssignmentStatus;

    const nextHistory = [
      ...existingHistory,
      {
        status: nextStatus,
        staffAssignmentStatus: nextAssignmentStatus,
        actorId: user.id,
        actorRole: user.role,
        note: historyNote,
        at: new Date().toISOString(),
      },
    ] as Prisma.InputJsonValue;

    const bufferMinutes = booking.provider.bookingBufferMinutes ?? 0;
    const eventTs = Date.now();
    const { updated, outboxKeys } = await this.prisma.$transaction(
      async (tx) => {
        const targetWin = getExistingBookingWindow(
          {
            startDate: nextStartDate,
            endDate: nextEndDate,
            timeSlot: nextTimeSlot,
          },
          booking.service.durationMinutes || 60
        );
        const dayStart = new Date(targetWin.startAt);
        dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(targetWin.startAt);
        dayEnd.setHours(23, 59, 59, 999);
        const dateKey = dayStart.toISOString().slice(0, 10);

        if (isReschedule && nextTimeSlot) {
          const effectiveStaffId = validatedStaff
            ? validatedStaff.id
            : booking.staffId;
          if (!effectiveStaffId) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`provider:${booking.providerId}:${dateKey}`}))`;
          }
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service:${booking.serviceId}:${dateKey}`}))`;

          if (!effectiveStaffId) {
            await this.assertSoloProviderCapacityInTx(tx, {
              providerId: booking.providerId,
              dateKey,
              dayStart,
              dayEnd,
              startAt: targetWin.startAt,
              endAt: targetWin.endAt,
              bufferMinutes,
              excludeBookingId: booking.id,
            });
          }

          const dayBookings = await tx.booking.findMany({
            where: {
              id: { not: booking.id },
              serviceId: booking.serviceId,
              startDate: { gte: dayStart, lte: dayEnd },
              status: { notIn: ["CANCELLED", "EXPIRED"] },
            },
            select: {
              id: true,
              staffId: true,
              startDate: true,
              endDate: true,
              timeSlot: true,
              service: { select: { durationMinutes: true } },
            },
          });
          const hasConflict = dayBookings.some((b) => {
            if (
              effectiveStaffId &&
              b.staffId &&
              b.staffId !== effectiveStaffId
            ) {
              return false;
            }
            if (b.timeSlot === nextTimeSlot && !effectiveStaffId) return true;
            const w = getExistingBookingWindow(b, b.service.durationMinutes);
            return intervalsOverlap(
              targetWin.startAt,
              targetWin.endAt,
              w.startAt,
              w.endAt,
              bufferMinutes
            );
          });
          if (hasConflict) {
            throw new AuthApiException(
              "Selected time slot is already booked. Please choose another.",
              409
            );
          }
        }

        const staffToCheck =
          staffAction === "ACCEPT" && myStaff
            ? myStaff.id
            : isStaffAssign && validatedStaff
              ? validatedStaff.id
              : isReschedule && booking.staffId
                ? booking.staffId
                : null;

        if (staffToCheck) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`staff:${staffToCheck}:${dateKey}`}))`;
          const staffBookings = await tx.booking.findMany({
            where: {
              id: { not: booking.id },
              staffId: staffToCheck,
              startDate: { gte: dayStart, lte: dayEnd },
              status: { notIn: ["CANCELLED", "EXPIRED"] },
            },
            select: {
              id: true,
              startDate: true,
              endDate: true,
              timeSlot: true,
              service: { select: { durationMinutes: true } },
            },
          });
          const staffBusy = staffBookings.some((b) => {
            const w = getExistingBookingWindow(b, b.service.durationMinutes);
            return intervalsOverlap(
              targetWin.startAt,
              targetWin.endAt,
              w.startAt,
              w.endAt,
              bufferMinutes
            );
          });
          if (staffBusy) {
            throw new AuthApiException(
              "This staff member already has an overlapping booking at that time.",
              409
            );
          }
        }

        let txBooking;
        if (staffAction && isEligibleOfferStaff) {
          const offerLock = `offer:${id}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${offerLock}))`;
          if (staffAction === "ACCEPT") {
            const guard = await tx.booking.updateMany({
              where: {
                id,
                providerId: myStaff!.providerId,
                staffId: null,
                staffAssignmentStatus: "OFFERED",
              },
              data: {
                staffId: myStaff!.id,
                staffAssignmentStatus: "ACCEPTED",
                staffRejectionReason: null,
                statusHistory: nextHistory,
              },
            });
            if (guard.count === 0) {
              throw new AuthApiException(
                "This job offer or assignment is no longer available.",
                409
              );
            }
            txBooking = await tx.booking.findUniqueOrThrow({ where: { id } });
          } else {
            txBooking = await tx.booking.update({
              where: { id },
              data: {
                staffRejectionReason:
                  parsed.data.staffRejectionReason?.trim() ||
                  "Declined by staff",
                statusHistory: nextHistory,
              },
            });
          }
        } else if (staffAction && isAssignedStaff) {
          const guard = await tx.booking.updateMany({
            where: {
              id,
              staffId: myStaff!.id,
              ...(staffAction === "ACCEPT"
                ? { staffAssignmentStatus: { in: ["PENDING", "NONE"] } }
                : {}),
            },
            data: {
              ...(staffAction === "ACCEPT"
                ? { staffAssignmentStatus: "ACCEPTED", staffRejectionReason: null }
                : {
                    staffId: null,
                    staffAssignmentStatus: "REJECTED",
                    staffRejectionReason:
                      parsed.data.staffRejectionReason?.trim() ||
                      "Declined by staff",
                  }),
              statusHistory: nextHistory,
            },
          });
          if (guard.count === 0) {
            throw new AuthApiException(
              "This job offer or assignment is no longer available.",
              409
            );
          }
          txBooking = await tx.booking.findUniqueOrThrow({ where: { id } });
        } else {
          txBooking = await tx.booking.update({
            where: { id },
            data: {
              status: nextStatus,
              startDate: nextStartDate,
              endDate: nextEndDate,
              timeSlot: nextTimeSlot,
              cancellationReason:
                parsed.data.cancellationReason ?? booking.cancellationReason,
              ...(parsed.data.serviceAddress !== undefined
                ? { serviceAddress: parsed.data.serviceAddress.trim() || null }
                : {}),
              ...(parsed.data.servicePinCode !== undefined
                ? { servicePinCode: parsed.data.servicePinCode.trim() || null }
                : {}),
              ...(staffOfferAction
                ? {
                    staffId: null,
                    staffAssignmentStatus:
                      staffOfferAction === "OFFER" ? "OFFERED" : "NONE",
                    staffRejectionReason: null,
                  }
                : isStaffAssign
                  ? {
                      staffId: validatedStaff ? validatedStaff.id : null,
                      staffAssignmentStatus: validatedStaff ? "PENDING" : "NONE",
                      staffRejectionReason: null,
                    }
                  : {}),
              statusHistory: nextHistory,
            },
          });
        }

        if (nextStatus === "PAID" || nextStatus === "COMPLETED") {
          const gross = Number(booking.totalPrice);
          const fee = Number(booking.platformFee);
          const net = Number(booking.providerEarnings);
          const rate = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 10;

          await tx.commission.upsert({
            where: { bookingId: booking.id },
            create: {
              bookingId: booking.id,
              providerId: booking.providerId,
              currency: booking.currency || "INR",
              grossAmount: gross,
              rate,
              feeAmount: fee,
              netAmount: net,
              status: "UNPAID",
            },
            update: {},
          });
        }

        const outboxEvents: OutboxEventInput[] = [];
        if (staffOfferAction === "OFFER") {
          const activeTeam = await tx.staffMember.findMany({
            where: {
              providerId: booking.providerId,
              isActive: true,
              userId: { not: null },
            },
            select: { userId: true },
          });
          for (const m of activeTeam) {
            outboxEvents.push({
              idempotencyKey: `booking:${booking.id}:offer:${m.userId}:${eventTs}`,
              eventType: "JOB_OFFERED",
              recipientId: m.userId!,
              title: `Available Job Offer: ${booking.bookingNumber}`,
              body: `${booking.service.title} on ${nextStartDate.toDateString()} at ${nextTimeSlot || "TBD"} is open to claim.`,
              notificationType: "BOOKING",
              link: "/dashboard?tab=bookings",
            });
          }
        } else if (staffAction) {
          outboxEvents.push({
            idempotencyKey: `booking:${booking.id}:staffAction:${staffAction}:${user.id}:${eventTs}`,
            eventType:
              staffAction === "ACCEPT" ? "STAFF_ACCEPTED" : "STAFF_REJECTED",
            recipientId: booking.providerId,
            title:
              staffAction === "ACCEPT"
                ? `Staff Accepted Booking ${booking.bookingNumber}`
                : `Staff Declined Booking ${booking.bookingNumber}`,
            body:
              staffAction === "ACCEPT"
                ? `${myStaff?.name || "Staff"} accepted ${booking.service.title}.`
                : `${myStaff?.name || "Staff"} declined ${booking.service.title}${parsed.data.staffRejectionReason ? `: ${parsed.data.staffRejectionReason}` : ""}.`,
            notificationType: "BOOKING",
            link: "/dashboard?tab=bookings",
          });
          if (staffAction === "ACCEPT") {
            outboxEvents.push({
              idempotencyKey: `booking:${booking.id}:staffConfirmedCustomer:${eventTs}`,
              eventType: "STAFF_CONFIRMED_CUSTOMER",
              recipientId: booking.customerId,
              title: `Staff Confirmed for ${booking.bookingNumber}`,
              body: `${myStaff?.name || "A technician"} has confirmed your ${booking.service.title} appointment.`,
              notificationType: "BOOKING",
              link: "/dashboard?tab=bookings",
            });
          }
        } else if (isStaffAssign && validatedStaff) {
          if (validatedStaff.userId) {
            outboxEvents.push({
              idempotencyKey: `booking:${booking.id}:assign:${validatedStaff.id}:${eventTs}`,
              eventType: "STAFF_ASSIGNED",
              recipientId: validatedStaff.userId,
              title: `New Job Assignment: ${booking.bookingNumber}`,
              body: `You were assigned to ${booking.service.title} on ${nextStartDate.toDateString()} at ${nextTimeSlot || "TBD"}.`,
              notificationType: "BOOKING",
              link: "/dashboard?tab=bookings",
            });
          }
          outboxEvents.push({
            idempotencyKey: `booking:${booking.id}:assignCustomer:${validatedStaff.id}:${eventTs}`,
            eventType: "STAFF_ASSIGNED_CUSTOMER",
            recipientId: booking.customerId,
            title: `Staff Assigned to ${booking.bookingNumber}`,
            body: `${validatedStaff.name} has been assigned to your ${booking.service.title} booking.`,
            notificationType: "BOOKING",
            link: "/dashboard?tab=bookings",
          });
        } else {
          const notifyUserId = isCustomer
            ? booking.providerId
            : booking.customerId;
          outboxEvents.push({
            idempotencyKey: `booking:${booking.id}:status:${nextStatus}:${notifyUserId}:${eventTs}`,
            eventType: isReschedule
              ? "BOOKING_RESCHEDULED"
              : `BOOKING_${nextStatus}`,
            recipientId: notifyUserId,
            title: `Booking ${nextStatus.replaceAll("_", " ")}`,
            body: `Booking ${booking.bookingNumber} (${booking.service.title}) is now ${nextStatus}.`,
            notificationType: "BOOKING",
            link: "/dashboard?tab=bookings",
          });
        }

        await enqueueOutboxEvents(tx, outboxEvents);
        return {
          updated: txBooking,
          outboxKeys: outboxEvents.map((e) => e.idempotencyKey),
        };
      }
    );

    await dispatchOutboxBestEffort(this.prisma, outboxKeys);

    if (
      !staffOfferAction &&
      !staffAction &&
      !(isStaffAssign && validatedStaff)
    ) {
      const env = loadApiEnv();
      void this.mailService
        .sendEmail({
          to: booking.customer.email,
          subject: `Booking Update (${nextStatus}) — ${booking.bookingNumber}`,
          title: "Booking Status Updated",
          bodyHtml: `<p>Hi ${booking.customer.name}, your booking <strong>${booking.bookingNumber}</strong> (${booking.service.title}) is now <strong>${nextStatus.replaceAll("_", " ")}</strong>.</p>`,
          cta: {
            label: "View Booking",
            url: `${env.appUrl}/dashboard?tab=bookings`,
          },
        })
        .catch(() => {});
    }

    return { booking: updated };
  }

  private async assertSoloProviderCapacityInTx(
    tx: Prisma.TransactionClient,
    params: {
      providerId: string;
      dateKey: string;
      dayStart: Date;
      dayEnd: Date;
      startAt: Date;
      endAt: Date;
      bufferMinutes: number;
      excludeBookingId?: string;
    }
  ): Promise<void> {
    const activeStaffCount = await tx.staffMember.count({
      where: { providerId: params.providerId, isActive: true },
    });
    if (activeStaffCount > 0) {
      return;
    }

    const providerDayBookings = await tx.booking.findMany({
      where: {
        providerId: params.providerId,
        ...(params.excludeBookingId
          ? { id: { not: params.excludeBookingId } }
          : {}),
        startDate: { gte: params.dayStart, lte: params.dayEnd },
        status: { notIn: ["CANCELLED", "EXPIRED"] },
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        timeSlot: true,
        service: { select: { durationMinutes: true } },
      },
    });

    const hasProviderOverlap = providerDayBookings.some((b) => {
      const w = getExistingBookingWindow(b, b.service.durationMinutes);
      return intervalsOverlap(
        params.startAt,
        params.endAt,
        w.startAt,
        w.endAt,
        params.bufferMinutes
      );
    });

    if (hasProviderOverlap) {
      throw new AuthApiException(
        "This provider already has another booking during the selected time.",
        409
      );
    }
  }
}
