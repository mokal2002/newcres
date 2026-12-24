import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  STANDARD_TIME_SLOTS,
  computeBookingWindow,
  getExistingBookingWindow,
  intervalsOverlap,
  validateSchedulingRules,
} from "@/lib/scheduling";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get("date");
    const staffId = searchParams.get("staffId") || "";
    const durationOverride = Number(searchParams.get("durationMinutes") || "0");

    if (!dateParam || !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return NextResponse.json({ error: "Valid YYYY-MM-DD date is required" }, { status: 400 });
    }

    const service = await prisma.service.findFirst({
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
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    const duration = durationOverride >= 15 ? durationOverride : service.durationMinutes;
    const bufferMinutes = service.provider.bookingBufferMinutes ?? 0;

    const firstWin = computeBookingWindow(dateParam, STANDARD_TIME_SLOTS[0], duration);
    const dayBookings = await prisma.booking.findMany({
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
          return intervalsOverlap(win.startAt, win.endAt, w.startAt, w.endAt, bufferMinutes);
        });
        if (staffBusy) {
          return { timeSlot: slot, available: false, reason: "Selected staff is booked" };
        }
      } else {
        const serviceBusy = dayBookings.some((b) => {
          if (b.serviceId !== service.id) return false;
          if (b.timeSlot === slot) return true;
          const w = getExistingBookingWindow(b, b.service.durationMinutes);
          return intervalsOverlap(win.startAt, win.endAt, w.startAt, w.endAt, bufferMinutes);
        });
        if (serviceBusy) {
          return { timeSlot: slot, available: false, reason: "Already booked" };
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

    return NextResponse.json({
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
    });
  } catch (err) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.services.availability").error({ err }, "GET /api/services/[id]/availability error");
    return NextResponse.json({ error: "Failed to check availability" }, { status: 500 });
  }
}
