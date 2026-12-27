import { HttpException, Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { AuthService, PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import {
  getExistingBookingWindow,
  validateSchedulingRules,
} from "../common/scheduling";

const createStaffSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().max(30).optional(),
  role: z.string().max(80).optional(),
  password: z.string().min(8).optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

const updateStaffSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  phone: z.string().max(30).nullable().optional(),
  role: z.string().max(80).nullable().optional(),
  isActive: z.boolean().optional(),
  workingHours: z.record(z.string(), z.any()).nullable().optional(),
  leaveDates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .max(365)
    .optional(),
  serviceIds: z.array(z.string()).max(100).optional(),
  confirmConflicts: z.boolean().optional(),
});

@Injectable()
export class StaffService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly authService: AuthService
  ) {}

  async listStaff(providerId: string, q?: string, active?: string) {
    const trimmedQ = q?.trim() || "";
    const where: Prisma.StaffMemberWhereInput = { providerId };
    if (active === "true") where.isActive = true;
    else if (active === "false") where.isActive = false;

    if (trimmedQ) {
      where.OR = [
        { name: { contains: trimmedQ, mode: "insensitive" } },
        { email: { contains: trimmedQ, mode: "insensitive" } },
        { role: { contains: trimmedQ, mode: "insensitive" } },
        { phone: { contains: trimmedQ, mode: "insensitive" } },
      ];
    }

    const members = await this.prisma.staffMember.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        bookings: {
          orderBy: { startDate: "desc" },
          take: 10,
          select: {
            id: true,
            bookingNumber: true,
            status: true,
            staffAssignmentStatus: true,
            startDate: true,
            timeSlot: true,
            servicePinCode: true,
            service: { select: { title: true } },
          },
        },
      },
    });

    const staff = members.map((m) => {
      const completedJobs = m.bookings.filter(
        (b) => b.status === "COMPLETED"
      ).length;
      const pendingJobs = m.bookings.filter(
        (b) => !["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status)
      ).length;
      return {
        id: m.id,
        name: m.name,
        email: m.email,
        phone: m.phone,
        role: m.role,
        avatarUrl: m.avatarUrl,
        userId: m.userId,
        isActive: m.isActive,
        workingHours: m.workingHours,
        leaveDates: m.leaveDates,
        serviceIds: m.serviceIds,
        providerId: m.providerId,
        createdAt: m.createdAt,
        completedJobs,
        pendingJobs,
        recentBookings: m.bookings,
      };
    });

    return { staff };
  }

  async createStaff(providerId: string, body: unknown) {
    const parsed = createStaffSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid staff details",
        400
      );
    }

    const normalizedEmail = parsed.data.email
      ? parsed.data.email.toLowerCase().trim()
      : null;
    if (normalizedEmail) {
      const existingStaffEmail = await this.prisma.staffMember.findFirst({
        where: { providerId, email: normalizedEmail },
      });
      if (existingStaffEmail) {
        throw new AuthApiException(
          "A staff member with this email already exists in your team.",
          409
        );
      }
    }

    let passwordHash: string | null = null;
    if (normalizedEmail && parsed.data.password) {
      const existingUser = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
      });
      if (existingUser) {
        throw new AuthApiException(
          "An account with this email already exists.",
          409
        );
      }
      passwordHash = await this.authService.hashPassword(parsed.data.password);
    }

    const member = await this.prisma.$transaction(async (tx) => {
      let linkedUserId: string | null = null;
      if (normalizedEmail && passwordHash) {
        const staffUser = await tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            name: parsed.data.name.trim(),
            phone: parsed.data.phone || null,
            role: "STAFF",
            employerId: providerId,
            isActive: parsed.data.isActive,
            emailVerified: new Date(),
          },
        });
        linkedUserId = staffUser.id;
      }

      return tx.staffMember.create({
        data: {
          providerId,
          userId: linkedUserId,
          name: parsed.data.name.trim(),
          email: normalizedEmail,
          phone: parsed.data.phone || null,
          role: parsed.data.role || "Technician",
          isActive: parsed.data.isActive,
        },
      });
    });

    return { member };
  }

  async updateStaff(user: SessionUser, body: unknown) {
    const parsed = updateStaffSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid staff update",
        400
      );
    }

    const existing = await this.prisma.staffMember.findUnique({
      where: { id: parsed.data.id },
    });
    if (!existing) {
      throw new AuthApiException("Staff member not found", 404);
    }
    if (
      existing.providerId !== user.id &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const {
      id,
      confirmConflicts,
      serviceIds,
      workingHours,
      leaveDates,
      ...basicUpdates
    } = parsed.data;

    if (serviceIds !== undefined && serviceIds.length > 0) {
      const ownedCount = await this.prisma.service.count({
        where: { id: { in: serviceIds }, providerId: existing.providerId },
      });
      if (ownedCount !== serviceIds.length) {
        throw new AuthApiException(
          "One or more selected services do not belong to this provider.",
          403
        );
      }
    }

    const scheduleTouched =
      workingHours !== undefined ||
      leaveDates !== undefined ||
      serviceIds !== undefined ||
      basicUpdates.isActive === false;

    if (scheduleTouched) {
      const upcoming = await this.prisma.booking.findMany({
        where: {
          staffId: id,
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
        },
      });

      const nextHours =
        workingHours !== undefined ? workingHours : existing.workingHours;
      const nextLeave =
        leaveDates !== undefined ? leaveDates : existing.leaveDates;
      const nextSkills =
        serviceIds !== undefined ? serviceIds : existing.serviceIds;

      const conflicts: {
        bookingId: string;
        bookingNumber: string;
        reason: string;
      }[] = [];
      for (const b of upcoming) {
        if (basicUpdates.isActive === false) {
          conflicts.push({
            bookingId: b.id,
            bookingNumber: b.bookingNumber,
            reason: "Staff member is assigned to this upcoming active booking.",
          });
          continue;
        }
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
            minBookingNoticeMinutes: 0,
            maxAdvanceBookingDays: 3650,
          },
          staff: {
            workingHours: nextHours,
            leaveDates: nextLeave,
            serviceIds: nextSkills,
          },
        });
        if (!check.ok) {
          conflicts.push({
            bookingId: b.id,
            bookingNumber: b.bookingNumber,
            reason: check.error,
          });
        }
      }

      if (conflicts.length > 0 && !confirmConflicts) {
        throw new HttpException(
          {
            error: `${conflicts.length} upcoming assigned booking(s) conflict with this schedule update.`,
            requiresConfirmation: true,
            conflicts,
          },
          409
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const m = await tx.staffMember.update({
        where: { id },
        data: {
          ...basicUpdates,
          ...(workingHours !== undefined
            ? {
                workingHours:
                  workingHours === null
                    ? Prisma.DbNull
                    : (workingHours as Prisma.InputJsonValue),
              }
            : {}),
          ...(leaveDates !== undefined ? { leaveDates } : {}),
          ...(serviceIds !== undefined ? { serviceIds } : {}),
        },
      });
      if (m.userId) {
        await tx.user.update({
          where: { id: m.userId },
          data: {
            ...(basicUpdates.name ? { name: basicUpdates.name } : {}),
            ...(basicUpdates.phone !== undefined
              ? { phone: basicUpdates.phone }
              : {}),
            ...(basicUpdates.isActive !== undefined
              ? { isActive: basicUpdates.isActive }
              : {}),
          },
        });
      }
      return m;
    });

    if (updated.userId && basicUpdates.isActive === false) {
      await this.authService.revokeAllUserSessions(
        updated.userId,
        "STAFF_DEACTIVATED"
      );
    }

    return { member: updated };
  }

  async deleteStaff(user: SessionUser, id?: string) {
    if (!id) {
      throw new AuthApiException("Staff ID required", 400);
    }

    const existing = await this.prisma.staffMember.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new AuthApiException("Staff member not found", 404);
    }
    if (
      existing.providerId !== user.id &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException("Forbidden", 403);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.booking.updateMany({
        where: { staffId: id, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        data: { staffId: null, staffAssignmentStatus: "NONE" },
      });

      if (existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { isActive: false, employerId: null },
        });
      }

      const historicalBookings = await tx.booking.count({
        where: { staffId: id, status: { in: ["COMPLETED", "CANCELLED"] } },
      });

      if (historicalBookings > 0) {
        await tx.staffMember.update({
          where: { id },
          data: { isActive: false },
        });
        return { archived: true };
      }

      await tx.staffMember.delete({ where: { id } });
      return { archived: false };
    });

    if (existing.userId) {
      await this.authService.revokeAllUserSessions(
        existing.userId,
        "STAFF_DELETED"
      );
    }

    return { ok: true, ...result };
  }
}
