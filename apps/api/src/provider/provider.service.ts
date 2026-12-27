import { HttpException, Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { getProviderEntitlementSummary } from "../common/entitlements";
import {
  expandHolidayDates,
  getExistingBookingWindow,
  validateSchedulingRules,
} from "../common/scheduling";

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
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("")),
  description: z.string().max(160).optional(),
});

const availabilitySchema = z.object({
  workingHours: z.record(z.string(), dayScheduleSchema).nullable().optional(),
  holidayEntries: z.array(holidayEntrySchema).max(100).optional(),
  holidayDates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .max(365)
    .optional(),
  bookingBufferMinutes: z.coerce.number().int().min(0).max(240).default(0),
  minBookingNoticeMinutes: z.coerce.number().int().min(0).max(10080).default(60),
  maxAdvanceBookingDays: z.coerce.number().int().min(1).max(365).default(90),
  timezone: z.string().min(2).max(80).default("Asia/Kolkata"),
  confirmConflicts: z.boolean().optional(),
});

const verificationSubmitSchema = z.object({
  documentType: z
    .enum(["ID_CARD", "PASSPORT", "BUSINESS_LICENSE", "INSURANCE"])
    .default("ID_CARD"),
  documentUrl: z.string().min(3, "Document file or URL is required").max(500),
  notes: z.string().max(1000).optional(),
});

function extractHolidayEntries(workingHours: unknown, holidayDates: string[]) {
  if (
    workingHours &&
    typeof workingHours === "object" &&
    !Array.isArray(workingHours)
  ) {
    const raw = (workingHours as Record<string, unknown>)._holidays;
    if (Array.isArray(raw)) {
      return raw;
    }
  }
  return holidayDates.map((d) => ({
    id: d,
    startDate: d,
    endDate: d,
    description: "",
  }));
}

function stripMetaFromWorkingHours(workingHours: unknown) {
  if (
    !workingHours ||
    typeof workingHours !== "object" ||
    Array.isArray(workingHours)
  ) {
    return null;
  }
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(
    workingHours as Record<string, unknown>
  )) {
    if (k !== "_holidays") clone[k] = v;
  }
  return clone;
}

@Injectable()
export class ProviderService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async getAvailability(userId: string) {
    const provider = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        workingHours: true,
        holidayDates: true,
        bookingBufferMinutes: true,
        minBookingNoticeMinutes: true,
        maxAdvanceBookingDays: true,
        timezone: true,
      },
    });

    return {
      availability: {
        workingHours: stripMetaFromWorkingHours(provider.workingHours),
        holidayEntries: extractHolidayEntries(
          provider.workingHours,
          provider.holidayDates
        ),
        holidayDates: provider.holidayDates,
        bookingBufferMinutes: provider.bookingBufferMinutes,
        minBookingNoticeMinutes: provider.minBookingNoticeMinutes,
        maxAdvanceBookingDays: provider.maxAdvanceBookingDays,
        timezone: provider.timezone,
      },
    };
  }

  async updateAvailability(userId: string, body: unknown) {
    const parsed = availabilitySchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid availability settings",
        400
      );
    }

    const data = parsed.data;
    const holidayEntries = data.holidayEntries ?? [];
    const computedHolidayDates =
      data.holidayEntries !== undefined
        ? expandHolidayDates(holidayEntries)
        : Array.from(new Set(data.holidayDates ?? [])).sort();

    const storedWorkingHours: Prisma.InputJsonValue | undefined =
      data.workingHours !== undefined || data.holidayEntries !== undefined
        ? ({
            ...(data.workingHours ?? {}),
            ...(data.holidayEntries !== undefined
              ? { _holidays: holidayEntries }
              : {}),
          } as Prisma.InputJsonValue)
        : undefined;

    const upcoming = await this.prisma.booking.findMany({
      where: {
        providerId: userId,
        startDate: { gte: new Date() },
        status: { notIn: ["COMPLETED", "CANCELLED", "EXPIRED"] },
      },
      select: {
        id: true,
        bookingNumber: true,
        startDate: true,
        endDate: true,
        timeSlot: true,
        service: {
          select: {
            id: true,
            title: true,
            durationMinutes: true,
            openingHours: true,
          },
        },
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
      const dateKey = `${win.startAt.getFullYear()}-${String(
        win.startAt.getMonth() + 1
      ).padStart(2, "0")}-${String(win.startAt.getDate()).padStart(2, "0")}`;
      const check = validateSchedulingRules({
        startAt: win.startAt,
        endAt: win.endAt,
        dateKey,
        service: { id: b.service.id, openingHours: b.service.openingHours },
        provider: {
          workingHours: data.workingHours ?? undefined,
          holidayDates: computedHolidayDates,
          minBookingNoticeMinutes: 0,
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
      throw new HttpException(
        {
          error: `${conflicts.length} upcoming booking(s) fall outside your new schedule. Confirm to save without cancelling existing bookings.`,
          requiresConfirmation: true,
          conflicts,
        },
        409
      );
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(storedWorkingHours !== undefined
          ? { workingHours: storedWorkingHours }
          : {}),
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

    return {
      availability: {
        workingHours: stripMetaFromWorkingHours(updated.workingHours),
        holidayEntries: extractHolidayEntries(
          updated.workingHours,
          updated.holidayDates
        ),
        holidayDates: updated.holidayDates,
        bookingBufferMinutes: updated.bookingBufferMinutes,
        minBookingNoticeMinutes: updated.minBookingNoticeMinutes,
        maxAdvanceBookingDays: updated.maxAdvanceBookingDays,
        timezone: updated.timezone,
      },
      conflictsPreserved: conflicts.length,
    };
  }

  async getEntitlements(userId: string) {
    const summary = await getProviderEntitlementSummary(this.prisma, userId);
    return { entitlements: summary };
  }

  async getVerification(user: SessionUser) {
    const requests = await this.prisma.verificationRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    return { isVerifiedProvider: user.isVerifiedProvider, requests };
  }

  async submitVerification(userId: string, body: unknown) {
    const parsed = verificationSubmitSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid verification submission",
        400
      );
    }

    const pending = await this.prisma.verificationRequest.findFirst({
      where: { userId, status: "PENDING" },
    });
    if (pending) {
      throw new AuthApiException(
        "A verification request is already pending admin review.",
        409
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const req = await tx.verificationRequest.create({
        data: {
          userId,
          documentType: parsed.data.documentType,
          documentUrl: parsed.data.documentUrl,
          notes: parsed.data.notes ?? null,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { verificationDocUrl: parsed.data.documentUrl },
      });
      return req;
    });

    return { request: created };
  }
}
