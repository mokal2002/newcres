import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { bookingStatusSchema } from "@/lib/validations";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { isServiceAvailableInPinCode } from "@/lib/pincode";
import {
  computeBookingWindow,
  getExistingBookingWindow,
  intervalsOverlap,
  validateSchedulingRules,
} from "@/lib/scheduling";
import {
  dispatchOutboxBestEffort,
  enqueueOutboxEvents,
  type OutboxEventInput,
} from "@/lib/notifications-outbox";
import type { Prisma } from "@prisma/client";

import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const requestId = getRequestId(request);
  try {
    const user = await requireAuth();
    const { id } = await params;

    const booking = await prisma.booking.findUnique({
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
          select: { id: true, rating: true, comment: true, reply: true },
        },
      },
    });

    if (!booking) {
      return attachRequestId(
        NextResponse.json({ error: "Booking not found" }, { status: 404 }),
        requestId
      );
    }

    const isCustomer = booking.customerId === user.id;
    const isProvider = booking.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    const myStaff =
      user.role === "STAFF"
        ? await prisma.staffMember.findFirst({
            where: { userId: user.id, providerId: booking.providerId, isActive: true },
            select: { id: true, providerId: true },
          })
        : null;
    const isAssignedStaff = Boolean(myStaff && booking.staffId && booking.staffId === myStaff.id);
    const isEligibleOfferStaff = Boolean(
      myStaff &&
        booking.staffId === null &&
        booking.staffAssignmentStatus === "OFFERED" &&
        !["COMPLETED", "CANCELLED", "EXPIRED"].includes(booking.status)
    );

    if (!isCustomer && !isProvider && !isAdmin && !isAssignedStaff && !isEligibleOfferStaff) {
      return attachRequestId(
        NextResponse.json({ error: "Forbidden" }, { status: 403 }),
        requestId
      );
    }

    const maskCustomerForOffer =
      isEligibleOfferStaff && !isAssignedStaff && !isCustomer && !isProvider && !isAdmin;

    const notifications = await prisma.notification.findMany({
      where: {
        userId: user.id,
        OR: [
          { body: { contains: booking.bookingNumber } },
          { title: { contains: booking.bookingNumber } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, title: true, body: true, type: true, isRead: true, createdAt: true },
    });

    const responseBooking = maskCustomerForOffer
      ? {
          ...booking,
          serviceAddress: null,
          addressSnapshot: booking.servicePinCode ? { pinCode: booking.servicePinCode } : null,
          customer: {
            id: booking.customer.id,
            name: booking.customer.name,
            email: null,
            phone: null,
            avatarUrl: null,
          },
        }
      : booking;

    return attachRequestId(
      NextResponse.json({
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
      }),
      requestId
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return attachRequestId(
        NextResponse.json({ error: err.message }, { status: err.status }),
        requestId
      );
    }
    createLogger("api.bookings.detail", { requestId }).error({ err }, "GET /api/bookings/[id] error");
    void captureException(err, { component: "api.bookings.detail", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Failed to load booking details" }, { status: 500 }),
      requestId
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;
    const body = await request.json();
    const parsed = bookingStatusSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid status update" },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        service: { select: { id: true, title: true, durationMinutes: true, openingHours: true, servicePinCodes: true, inheritProviderPinCodes: true } },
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
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const isCustomer = booking.customerId === user.id;
    const isProvider = booking.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    const myStaff =
      user.role === "STAFF"
        ? await prisma.staffMember.findFirst({
            where: { userId: user.id, providerId: booking.providerId, isActive: true },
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
    const isAssignedStaff = Boolean(myStaff && booking.staffId && booking.staffId === myStaff.id);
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
      return NextResponse.json(
        { error: "This job has already been accepted by another staff member." },
        { status: 409 }
      );
    }

    if (!isCustomer && !isProvider && !isAdmin && !isAssignedStaff && !isEligibleOfferStaff) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rawNextStatus = parsed.data.status;
    const staffAction = parsed.data.staffAction;
    const staffOfferAction = parsed.data.staffOfferAction;
    const isReschedule = Boolean(parsed.data.startDate && parsed.data.timeSlot);
    const isStaffAssign = parsed.data.staffId !== undefined;

    if (staffOfferAction && !isProvider && !isAdmin) {
      return NextResponse.json(
        { error: "Only the owning provider or admin can offer bookings to staff." },
        { status: 403 }
      );
    }

    if (staffAction && !isAssignedStaff && !isEligibleOfferStaff) {
      return NextResponse.json(
        { error: "Only eligible assigned or offered staff can accept or reject this job." },
        { status: 403 }
      );
    }

    if ((staffAction || staffOfferAction) && ["COMPLETED", "CANCELLED", "EXPIRED"].includes(booking.status)) {
      return NextResponse.json(
        { error: "Cannot change staff assignments on a completed or cancelled booking." },
        { status: 409 }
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
      return NextResponse.json(
        { error: "Staff can only update assigned bookings to IN_PROGRESS or COMPLETED." },
        { status: 403 }
      );
    }

    if (isCustomer && !isProvider && !isAdmin) {
      if (isStaffAssign || staffAction || staffOfferAction) {
        return NextResponse.json({ error: "Customers cannot assign or respond as staff." }, { status: 403 });
      }
      if (rawNextStatus && rawNextStatus !== "CANCELLED") {
        return NextResponse.json(
          { error: "Customers can only cancel or reschedule their bookings." },
          { status: 403 }
        );
      }
    }

    if (isReschedule && ["COMPLETED", "CANCELLED"].includes(booking.status)) {
      return NextResponse.json(
        { error: "Completed or cancelled bookings cannot be rescheduled." },
        { status: 400 }
      );
    }

    if (rawNextStatus && ["COMPLETED", "CANCELLED"].includes(booking.status) && rawNextStatus !== booking.status) {
      return NextResponse.json(
        { error: `Cannot transition a ${booking.status} booking to ${rawNextStatus}.` },
        { status: 409 }
      );
    }

    if (
      rawNextStatus &&
      ["PAID", "CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(nextStatus) &&
      booking.paymentStatus !== "PAID"
    ) {
      return NextResponse.json(
        { error: "Unpaid bookings cannot be marked paid, in progress, or completed without payment verification." },
        { status: 409 }
      );
    }

    if (parsed.data.servicePinCode !== undefined && parsed.data.servicePinCode !== "") {
      const pinCheck = isServiceAvailableInPinCode(
        parsed.data.servicePinCode,
        booking.service,
        booking.provider
      );
      if (!pinCheck.available) {
        return NextResponse.json(
          {
            error: `Service is not available in PIN code "${parsed.data.servicePinCode}". Supported PIN codes: ${pinCheck.effectivePinCodes.join(", ")}`,
          },
          { status: 400 }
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
        return NextResponse.json({ error: "Only the owning provider or admin can assign staff." }, { status: 403 });
      }
      if (parsed.data.staffId) {
        const s = await prisma.staffMember.findUnique({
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
          return NextResponse.json(
            { error: "Selected staff member does not belong to this booking's provider." },
            { status: 403 }
          );
        }
        if (!s.isActive) {
          return NextResponse.json(
            { error: "Inactive staff members cannot be assigned to bookings." },
            { status: 400 }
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
        return NextResponse.json({ error: "Invalid reschedule date" }, { status: 400 });
      }
      const duration =
        booking.endDate && booking.endDate.getTime() > booking.startDate.getTime()
          ? Math.round((booking.endDate.getTime() - booking.startDate.getTime()) / 60_000)
          : booking.service.durationMinutes || 60;
      const win = computeBookingWindow(d, parsed.data.timeSlot!, duration);
      const scheduleCheck = validateSchedulingRules({
        startAt: win.startAt,
        endAt: win.endAt,
        dateKey: win.dateKey,
        service: { id: booking.service.id, openingHours: booking.service.openingHours },
        provider: booking.provider,
        staff: validatedStaff,
      });
      if (!scheduleCheck.ok) {
        return NextResponse.json({ error: scheduleCheck.error }, { status: scheduleCheck.status });
      }
      nextStartDate = win.startAt;
      nextEndDate = win.endAt;
      nextTimeSlot = parsed.data.timeSlot!;
    }

    if (staffAction === "ACCEPT" && myStaff) {
      const acceptWin = getExistingBookingWindow(
        { startDate: nextStartDate, endDate: nextEndDate, timeSlot: nextTimeSlot },
        booking.service.durationMinutes || 60
      );
      const acceptDateKey = `${acceptWin.startAt.getFullYear()}-${String(acceptWin.startAt.getMonth() + 1).padStart(2, "0")}-${String(acceptWin.startAt.getDate()).padStart(2, "0")}`;
      if ((myStaff.leaveDates ?? []).includes(acceptDateKey)) {
        return NextResponse.json(
          { error: "You are marked on leave on this booking date." },
          { status: 409 }
        );
      }
      if (
        (myStaff.serviceIds ?? []).length > 0 &&
        !myStaff.serviceIds.includes(booking.service.id)
      ) {
        return NextResponse.json(
          { error: "You are not assigned to perform this service." },
          { status: 403 }
        );
      }
    }

    if (validatedStaff && !isReschedule) {
      const assignWin = getExistingBookingWindow(
        { startDate: nextStartDate, endDate: nextEndDate, timeSlot: nextTimeSlot },
        booking.service.durationMinutes || 60
      );
      const assignDateKey = assignWin.startAt.toISOString().slice(0, 10);
      if ((validatedStaff.leaveDates ?? []).includes(assignDateKey)) {
        return NextResponse.json(
          { error: "Selected staff member is on leave on this date." },
          { status: 409 }
        );
      }
      if (
        (validatedStaff.serviceIds ?? []).length > 0 &&
        !validatedStaff.serviceIds.includes(booking.service.id)
      ) {
        return NextResponse.json(
          { error: "Selected staff member is not assigned to perform this service." },
          { status: 400 }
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
          ? `Staff ${myStaff?.name || ""} accepted ${booking.staffAssignmentStatus === "OFFERED" ? "offered job" : "assignment"}`
          : `Staff ${myStaff?.name || ""} declined ${booking.staffAssignmentStatus === "OFFERED" ? "offer" : "assignment"}${parsed.data.staffRejectionReason ? `: ${parsed.data.staffRejectionReason}` : ""}`
        : isStaffAssign
          ? validatedStaff
            ? `Assigned staff ${validatedStaff.name}`
            : "Staff unassigned"
          : isReschedule
            ? `Rescheduled to ${nextStartDate.toISOString().slice(0, 10)} ${nextTimeSlot}`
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

    const eventTs = Date.now();
    const { updated, outboxKeys } = await prisma.$transaction(async (tx) => {
      const targetWin = getExistingBookingWindow(
        { startDate: nextStartDate, endDate: nextEndDate, timeSlot: nextTimeSlot },
        booking.service.durationMinutes || 60
      );
      const dayStart = new Date(targetWin.startAt);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(targetWin.startAt);
      dayEnd.setHours(23, 59, 59, 999);
      const dateKey = dayStart.toISOString().slice(0, 10);

      if (isReschedule && nextTimeSlot) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`service:${booking.serviceId}:${dateKey}`}))`;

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
        const effectiveStaffId = validatedStaff ? validatedStaff.id : booking.staffId;
        const hasConflict = dayBookings.some((b) => {
          if (effectiveStaffId && b.staffId && b.staffId !== effectiveStaffId) {
            return false;
          }
          if (b.timeSlot === nextTimeSlot && !effectiveStaffId) return true;
          const w = getExistingBookingWindow(b, b.service.durationMinutes);
          return intervalsOverlap(targetWin.startAt, targetWin.endAt, w.startAt, w.endAt);
        });
        if (hasConflict) {
          throw new Error("SLOT_CONFLICT");
        }
      }

      // Check staff double-booking when assigning, accepting, or rescheduling an assigned booking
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
          return intervalsOverlap(targetWin.startAt, targetWin.endAt, w.startAt, w.endAt);
        });
        if (staffBusy) {
          throw new Error("STAFF_CONFLICT");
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
            throw new Error("ASSIGNMENT_CONFLICT");
          }
          txBooking = await tx.booking.findUniqueOrThrow({ where: { id } });
        } else {
          // Staff declines an open offer: keep offer open for other team members, log history
          txBooking = await tx.booking.update({
            where: { id },
            data: {
              staffRejectionReason: parsed.data.staffRejectionReason?.trim() || "Declined by staff",
              statusHistory: nextHistory,
            },
          });
        }
      } else if (staffAction && isAssignedStaff) {
        const guard = await tx.booking.updateMany({
          where: {
            id,
            staffId: myStaff!.id,
            ...(staffAction === "ACCEPT" ? { staffAssignmentStatus: { in: ["PENDING", "NONE"] } } : {}),
          },
          data: {
            ...(staffAction === "ACCEPT"
              ? { staffAssignmentStatus: "ACCEPTED", staffRejectionReason: null }
              : {
                  staffId: null,
                  staffAssignmentStatus: "REJECTED",
                  staffRejectionReason: parsed.data.staffRejectionReason?.trim() || "Declined by staff",
                }),
            statusHistory: nextHistory,
          },
        });
        if (guard.count === 0) {
          throw new Error("ASSIGNMENT_CONFLICT");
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
            cancellationReason: parsed.data.cancellationReason ?? booking.cancellationReason,
            ...(parsed.data.serviceAddress !== undefined
              ? { serviceAddress: parsed.data.serviceAddress.trim() || null }
              : {}),
            ...(parsed.data.servicePinCode !== undefined
              ? { servicePinCode: parsed.data.servicePinCode.trim() || null }
              : {}),
            ...(staffOfferAction
              ? {
                  staffId: null,
                  staffAssignmentStatus: staffOfferAction === "OFFER" ? "OFFERED" : "NONE",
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
          where: { providerId: booking.providerId, isActive: true, userId: { not: null } },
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
          eventType: staffAction === "ACCEPT" ? "STAFF_ACCEPTED" : "STAFF_REJECTED",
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
        const notifyUserId = isCustomer ? booking.providerId : booking.customerId;
        outboxEvents.push({
          idempotencyKey: `booking:${booking.id}:status:${nextStatus}:${notifyUserId}:${eventTs}`,
          eventType: isReschedule ? "BOOKING_RESCHEDULED" : `BOOKING_${nextStatus}`,
          recipientId: notifyUserId,
          title: `Booking ${nextStatus.replaceAll("_", " ")}`,
          body: `Booking ${booking.bookingNumber} (${booking.service.title}) is now ${nextStatus}.`,
          notificationType: "BOOKING",
          link: "/dashboard?tab=bookings",
        });
      }

      await enqueueOutboxEvents(tx, outboxEvents);
      return { updated: txBooking, outboxKeys: outboxEvents.map((e) => e.idempotencyKey) };
    });

    await dispatchOutboxBestEffort(outboxKeys);

    if (!staffOfferAction && !staffAction && !(isStaffAssign && validatedStaff)) {
      void sendEmail({
        to: booking.customer.email,
        subject: `Booking Update (${nextStatus}) — ${booking.bookingNumber}`,
        title: "Booking Status Updated",
        bodyHtml: `<p>Hi ${booking.customer.name}, your booking <strong>${booking.bookingNumber}</strong> (${booking.service.title}) is now <strong>${nextStatus.replaceAll("_", " ")}</strong>.</p>`,
        cta: { label: "View Booking", url: `${env.APP_URL}/dashboard?tab=bookings` },
      }).catch(() => {});
    }

    return NextResponse.json({ booking: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "SLOT_CONFLICT") {
      return NextResponse.json(
        { error: "Selected time slot is already booked. Please choose another." },
        { status: 409 }
      );
    }
    if (err instanceof Error && err.message === "STAFF_CONFLICT") {
      return NextResponse.json(
        { error: "This staff member already has an overlapping booking at that time." },
        { status: 409 }
      );
    }
    if (err instanceof Error && err.message === "ASSIGNMENT_CONFLICT") {
      return NextResponse.json(
        { error: "This job offer or assignment is no longer available." },
        { status: 409 }
      );
    }
    const requestId = getRequestId(request);
    const log = createLogger("api.bookings.detail", { requestId });
    log.error({ err }, "PATCH /api/bookings/[id] error");
    void captureException(err, { component: "api.bookings.detail", requestId });
    return attachRequestId(NextResponse.json({ error: "Failed to update booking" }, { status: 500 }), requestId);
  }
}
