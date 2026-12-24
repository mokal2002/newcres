import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";
import {
  expandHolidayDates,
  getExistingBookingWindow,
  validateSchedulingRules,
} from "@/lib/scheduling";
import type { Prisma } from "@prisma/client";

const intervalSchema = z.object({
  start: z.string().min(1),
  end: z.string().min(1),
});

const dayScheduleSchema = z.object({
  enabled: z.boolean().default(true),
  start: z.string().optional(),
  end: z.string().optional(),
  intervals: z.array(intervalSchema).max(4).optional(),
});

const holidayEntrySchema = z.object({
  id: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  description: z.string().max(160).optional(),
});

const availabilitySchema = z.object({
  workingHours: z.record(z.string(), dayScheduleSchema).nullable().optional(),
  holidayEntries: z.array(holidayEntrySchema).max(100).optional(),
  holidayDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(365).optional(),
  bookingBufferMinutes: z.coerce.number().int().min(0).max(240).default(0),
  minBookingNoticeMinutes: z.coerce.number().int().min(0).max(10080).default(60),
  maxAdvanceBookingDays: z.coerce.number().int().min(1).max(365).default(90),
  timezone: z.string().min(2).max(80).default("Asia/Kolkata"),
  confirmConflicts: z.boolean().optional(),
});

function extractHolidayEntries(workingHours: unknown, holidayDates: string[]) {
  if (workingHours && typeof workingHours === "object" && !Array.isArray(workingHours)) {
    const raw = (workingHours as Record<string, unknown>)._holidays;
    if (Array.isArray(raw)) {
      return raw;
    }
  }
  return holidayDates.map((d) => ({ id: d, startDate: d, endDate: d, description: "" }));
}

function stripMetaFromWorkingHours(workingHours: unknown) {
  if (!workingHours || typeof workingHours !== "object" || Array.isArray(workingHours)) {
    return null;
  }
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(workingHours as Record<string, unknown>)) {
    if (k !== "_holidays") clone[k] = v;
  }
  return clone;
}

export async function GET() {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const provider = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        workingHours: true,
        holidayDates: true,
        bookingBufferMinutes: true,
        minBookingNoticeMinutes: true,
        maxAdvanceBookingDays: true,
        timezone: true,
      },
    });

    return NextResponse.json({
      availability: {
        workingHours: stripMetaFromWorkingHours(provider.workingHours),
        holidayEntries: extractHolidayEntries(provider.workingHours, provider.holidayDates),
        holidayDates: provider.holidayDates,
        bookingBufferMinutes: provider.bookingBufferMinutes,
        minBookingNoticeMinutes: provider.minBookingNoticeMinutes,
        maxAdvanceBookingDays: provider.maxAdvanceBookingDays,
        timezone: provider.timezone,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load availability" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const parsed = availabilitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid availability settings" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const holidayEntries = data.holidayEntries ?? [];
    const computedHolidayDates =
      data.holidayEntries !== undefined
        ? expandHolidayDates(holidayEntries)
        : Array.from(new Set(data.holidayDates ?? [])).sort();

    const storedWorkingHours =
      data.workingHours !== undefined || data.holidayEntries !== undefined
        ? ({
            ...(data.workingHours ?? {}),
            ...(data.holidayEntries !== undefined ? { _holidays: holidayEntries } : {}),
          } as Prisma.InputJsonValue)
        : undefined;

    // Check upcoming active bookings for schedule conflicts before saving
    const upcoming = await prisma.booking.findMany({
      where: {
        providerId: user.id,
        startDate: { gte: new Date() },
        status: { notIn: ["COMPLETED", "CANCELLED", "EXPIRED"] },
      },
      select: {
        id: true,
        bookingNumber: true,
        startDate: true,
        endDate: true,
        timeSlot: true,
        service: { select: { id: true, title: true, durationMinutes: true, openingHours: true } },
        customer: { select: { name: true } },
      },
    });

    const conflicts: {
      bookingId: string;
      bookingNumber: string;
      serviceTitle: string;
      customerName: string;
      startDate: string;
      timeSlot: string | null;
      reason: string;
    }[] = [];

    for (const b of upcoming) {
      const win = getExistingBookingWindow(b, b.service.durationMinutes);
      const dateKey = `${win.startAt.getFullYear()}-${String(win.startAt.getMonth() + 1).padStart(2, "0")}-${String(win.startAt.getDate()).padStart(2, "0")}`;
      const check = validateSchedulingRules({
        startAt: win.startAt,
        endAt: win.endAt,
        dateKey,
        service: { id: b.service.id, openingHours: b.service.openingHours },
        provider: {
          workingHours: data.workingHours ?? undefined,
          holidayDates: computedHolidayDates,
          minBookingNoticeMinutes: 0, // Do not flag already-booked near-term appointments for notice window
          maxAdvanceBookingDays: 3650,
        },
      });
      if (!check.ok) {
        conflicts.push({
          bookingId: b.id,
          bookingNumber: b.bookingNumber,
          serviceTitle: b.service.title,
          customerName: b.customer.name,
          startDate: b.startDate.toISOString(),
          timeSlot: b.timeSlot,
          reason: check.error,
        });
      }
    }

    if (conflicts.length > 0 && !data.confirmConflicts) {
      return NextResponse.json(
        {
          error: `${conflicts.length} upcoming booking(s) fall outside your new schedule. Confirm to save without cancelling existing bookings.`,
          requiresConfirmation: true,
          conflicts,
        },
        { status: 409 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...(storedWorkingHours !== undefined ? { workingHours: storedWorkingHours } : {}),
        holidayDates: computedHolidayDates,
        bookingBufferMinutes: data.bookingBufferMinutes,
        minBookingNoticeMinutes: data.minBookingNoticeMinutes,
        maxAdvanceBookingDays: data.maxAdvanceBookingDays,
        timezone: data.timezone,
      },
      select: {
        workingHours: true,
        holidayDates: true,
        bookingBufferMinutes: true,
        minBookingNoticeMinutes: true,
        maxAdvanceBookingDays: true,
        timezone: true,
      },
    });

    return NextResponse.json({
      availability: {
        workingHours: stripMetaFromWorkingHours(updated.workingHours),
        holidayEntries: extractHolidayEntries(updated.workingHours, updated.holidayDates),
        holidayDates: updated.holidayDates,
        bookingBufferMinutes: updated.bookingBufferMinutes,
        minBookingNoticeMinutes: updated.minBookingNoticeMinutes,
        maxAdvanceBookingDays: updated.maxAdvanceBookingDays,
        timezone: updated.timezone,
      },
      conflictsPreserved: conflicts.length,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.provider.availability").error({ err }, "PUT /api/provider/availability error");
    return NextResponse.json({ error: "Failed to save availability" }, { status: 500 });
  }
}
