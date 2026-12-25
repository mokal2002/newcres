import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { bookingCreateSchema } from "@/lib/validations";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { isServiceAvailableInPinCode } from "@/lib/pincode";
import { buildAddressSnapshot, formatCustomerAddress } from "@/lib/address";
import {
  calculateBookingPricing,
  computeBookingWindow,
  getExistingBookingWindow,
  intervalsOverlap,
  validateSchedulingRules,
} from "@/lib/scheduling";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "@/lib/notifications-outbox";

import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.bookings", { requestId });
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") || (user.role === "ADMIN" || user.role === "SUPER_ADMIN" ? "all" : "mine");
    const status = searchParams.get("status");
    const rawPage = searchParams.get("page");
    const rawPageSize = searchParams.get("pageSize");
    const isPaginated = rawPage !== null || rawPageSize !== null;

    let page = 1;
    let pageSize = 20;
    if (isPaginated) {
      if (rawPage !== null) {
        page = Number(rawPage);
        if (!Number.isInteger(page) || page < 1) {
          return NextResponse.json({ error: "Invalid page number; must be a positive integer." }, { status: 400 });
        }
      }
      if (rawPageSize !== null) {
        pageSize = Number(rawPageSize);
        if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
          return NextResponse.json({ error: "Invalid pageSize; must be an integer between 1 and 100." }, { status: 400 });
        }
      }
    }

    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") {
      where.status = status;
    }

    let staffRecord: { id: string; providerId: string; isActive: boolean } | null = null;
    if ((user.role === "ADMIN" || user.role === "SUPER_ADMIN") && scope === "all") {
      // Admin sees all platform bookings
    } else if (user.role === "STAFF") {
      staffRecord = await prisma.staffMember.findFirst({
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
      where,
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
          select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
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
          prisma.booking.findMany(bookingQuery),
          prisma.booking.count({ where }),
        ])
      : [await prisma.booking.findMany(bookingQuery), 0];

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
      return NextResponse.json({
        bookings: sanitizedBookings,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    }

    return NextResponse.json({ bookings: sanitizedBookings });
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(NextResponse.json({ error: err.message }, { status: err.status }), requestId);
    }
    log.error({ err }, "GET /api/bookings error");
    void captureException(err, { component: "api.bookings", requestId });
    return attachRequestId(NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 }), requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.bookings", { requestId });
  try {
    const user = await requireAuth();
    const rl = checkRateLimit(`booking:${user.id}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many booking requests" }, { status: 429 });
    }

    const body = await request.json();
    const parsed = bookingCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid booking details" },
        { status: 400 }
      );
    }

    const { serviceId, startDate, timeSlot, bookedHours, staffId, savedAddressId, serviceAddress, servicePinCode, notes } = parsed.data;

    let effectiveAddress = serviceAddress?.trim() || null;
    let effectivePinCode = servicePinCode?.trim() || null;
    let addressSnapshot: Record<string, unknown> | undefined = effectiveAddress
      ? { formatted: effectiveAddress, pinCode: effectivePinCode }
      : undefined;

    if (savedAddressId) {
      const savedAddr = await prisma.customerAddress.findUnique({
        where: { id: savedAddressId },
      });
      if (!savedAddr || savedAddr.userId !== user.id) {
        return NextResponse.json({ error: "Saved address not found" }, { status: 404 });
      }
      effectiveAddress = formatCustomerAddress(savedAddr);
      effectivePinCode = savedAddr.pinCode;
      addressSnapshot = buildAddressSnapshot(savedAddr);
    }

    const service = await prisma.service.findUnique({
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
      return NextResponse.json({ error: "Service is not available" }, { status: 404 });
    }

    if (service.providerId === user.id) {
      return NextResponse.json(
        { error: "You cannot book your own service." },
        { status: 400 }
      );
    }

    if (!service.provider.isActive || !service.provider.isVerifiedProvider) {
      return NextResponse.json(
        { error: "This provider is not currently eligible to accept new bookings (verification pending or account suspended)." },
        { status: 403 }
      );
    }

    const pinCheck = isServiceAvailableInPinCode(effectivePinCode || "", service, service.provider);
    if (!pinCheck.available) {
      return NextResponse.json(
        {
          error:
            pinCheck.effectivePinCodes.length > 0
              ? `Service is not available in PIN code "${effectivePinCode || "missing"}". Supported PIN codes: ${pinCheck.effectivePinCodes.join(", ")}`
              : "Invalid Indian PIN code.",
        },
        { status: 400 }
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
      const staffMember = await prisma.staffMember.findUnique({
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
      if (!staffMember || staffMember.providerId !== service.providerId || !staffMember.isActive) {
        return NextResponse.json(
          { error: "Selected staff member is not active or does not belong to this provider." },
          { status: 400 }
        );
      }
      assignedStaffUserId = staffMember.userId;
      selectedStaff = staffMember;
    }

    const parsedDate = new Date(startDate);
    if (Number.isNaN(parsedDate.getTime())) {
      return NextResponse.json({ error: "Invalid booking date" }, { status: 400 });
    }

    // Fetch platform commission rate
    const commissionSetting = await prisma.platformSetting.findUnique({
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
      return NextResponse.json({ error: scheduleCheck.error }, { status: scheduleCheck.status });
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

    const { booking, outboxKeys } = await prisma.$transaction(async (tx) => {
      // Serialize concurrent booking attempts for this service/date and optional staff/date
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service:${serviceId}:${dateKey}`}))`;
      if (staffId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`staff:${staffId}:${dateKey}`}))`;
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
          return intervalsOverlap(startAt, endAt, w.startAt, w.endAt, bufferMinutes);
        });
        if (hasStaffConflict) {
          throw new Error("STAFF_CONFLICT");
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
        // Two different explicitly selected staff members can work simultaneously
        if (staffId && b.staffId && b.staffId !== staffId) {
          return false;
        }
        if (b.timeSlot === timeSlot && !staffId) return true;
        const w = getExistingBookingWindow(b, b.service.durationMinutes);
        return intervalsOverlap(startAt, endAt, w.startAt, w.endAt, bufferMinutes);
      });

      if (hasServiceOverlap) {
        throw new Error("SLOT_CONFLICT");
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
        ...(addressSnapshot ? { addressSnapshot: addressSnapshot as Prisma.InputJsonValue } : {}),
        status: initialStatus,
        paymentStatus: "UNPAID",
        startDate: startAt,
        endDate: endAt,
        timeSlot,
        currency: (service.currency || process.env.DEFAULT_CURRENCY || "INR").toUpperCase(),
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

      const events = [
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
      return { booking: createdBooking, outboxKeys: events.map((e) => e.idempotencyKey) };
    });

    await dispatchOutboxBestEffort(outboxKeys);

    void sendEmail({
      to: user.email,
      subject: `Booking Request Received — ${bookingNumber}`,
      title: "Booking Confirmation",
      bodyHtml: `<p>Your booking for <strong>${service.title}</strong> on ${parsedDate.toDateString()} at ${timeSlot} has been created (${initialStatus}).</p>`,
      cta: { label: "View Booking", url: `${env.APP_URL}/dashboard?tab=bookings` },
    }).catch(() => {});

    void sendEmail({
      to: service.provider.email,
      subject: `New Booking Request — ${bookingNumber}`,
      title: "New Booking Received",
      bodyHtml: `<p>${user.name} booked <strong>${service.title}</strong> for ${parsedDate.toDateString()} at ${timeSlot}.</p>`,
      cta: { label: "Manage Bookings", url: `${env.APP_URL}/dashboard?tab=bookings` },
    }).catch(() => {});

    log.info(
      { event: "booking_created", bookingId: booking.id, serviceId: service.id, customerId: user.id, providerId: service.providerId },
      "Booking created"
    );
    return attachRequestId(NextResponse.json({ booking }, { status: 201 }), requestId);
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(NextResponse.json({ error: err.message }, { status: err.status }), requestId);
    }
    if (err instanceof Error && err.message === "STAFF_CONFLICT") {
      return attachRequestId(
        NextResponse.json(
          { error: "Selected staff member is already booked for an overlapping time." },
          { status: 409 }
        ),
        requestId
      );
    }
    if (err instanceof Error && err.message === "SLOT_CONFLICT") {
      return attachRequestId(
        NextResponse.json(
          { error: "This time slot is already booked. Please choose another time." },
          { status: 409 }
        ),
        requestId
      );
    }
    log.error({ err }, "POST /api/bookings error");
    void captureException(err, { component: "api.bookings", requestId });
    return attachRequestId(NextResponse.json({ error: "Failed to create booking" }, { status: 500 }), requestId);
  }
}
