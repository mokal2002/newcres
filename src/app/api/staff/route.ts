import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, hashPassword, AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const active = searchParams.get("active");

    const where: Record<string, unknown> = { providerId: user.id };
    if (active === "true") where.isActive = true;
    else if (active === "false") where.isActive = false;

    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { role: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }

    const members = await prisma.staffMember.findMany({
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
      const completedJobs = m.bookings.filter((b) => b.status === "COMPLETED").length;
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
        providerId: m.providerId,
        createdAt: m.createdAt,
        completedJobs,
        pendingJobs,
        recentBookings: m.bookings,
      };
    });

    return NextResponse.json({ staff });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch staff" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      name: z.string().min(2).max(100),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().max(30).optional(),
      role: z.string().max(80).optional(),
      password: z.string().min(8).optional().or(z.literal("")),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid staff details" },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email ? parsed.data.email.toLowerCase().trim() : null;
    if (normalizedEmail) {
      const existingStaffEmail = await prisma.staffMember.findFirst({
        where: { providerId: user.id, email: normalizedEmail },
      });
      if (existingStaffEmail) {
        return NextResponse.json(
          { error: "A staff member with this email already exists in your team." },
          { status: 409 }
        );
      }
    }

    let passwordHash: string | null = null;
    if (normalizedEmail && parsed.data.password) {
      const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existingUser) {
        return NextResponse.json(
          { error: "An account with this email already exists." },
          { status: 409 }
        );
      }
      passwordHash = await hashPassword(parsed.data.password);
    }

    const member = await prisma.$transaction(async (tx) => {
      let linkedUserId: string | null = null;
      if (normalizedEmail && passwordHash) {
        const staffUser = await tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            name: parsed.data.name.trim(),
            phone: parsed.data.phone || null,
            role: "STAFF",
            employerId: user.id,
            isActive: parsed.data.isActive,
            emailVerified: new Date(),
          },
        });
        linkedUserId = staffUser.id;
      }

      return tx.staffMember.create({
        data: {
          providerId: user.id,
          userId: linkedUserId,
          name: parsed.data.name.trim(),
          email: normalizedEmail,
          phone: parsed.data.phone || null,
          role: parsed.data.role || "Technician",
          isActive: parsed.data.isActive,
        },
      });
    });

    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to add staff member" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      id: z.string().min(1),
      name: z.string().min(2).max(100).optional(),
      phone: z.string().max(30).nullable().optional(),
      role: z.string().max(80).nullable().optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid staff update" },
        { status: 400 }
      );
    }

    const existing = await prisma.staffMember.findUnique({ where: { id: parsed.data.id } });
    if (!existing) {
      return NextResponse.json({ error: "Staff member not found" }, { status: 404 });
    }
    if (existing.providerId !== user.id && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id, ...updates } = parsed.data;
    const updated = await prisma.$transaction(async (tx) => {
      const m = await tx.staffMember.update({
        where: { id },
        data: updates,
      });
      if (m.userId) {
        await tx.user.update({
          where: { id: m.userId },
          data: {
            ...(updates.name ? { name: updates.name } : {}),
            ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
            ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
          },
        });
      }
      return m;
    });

    return NextResponse.json({ member: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update staff member" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Staff ID required" }, { status: 400 });
    }

    const existing = await prisma.staffMember.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Staff member not found" }, { status: 404 });
    }
    if (existing.providerId !== user.id && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const result = await prisma.$transaction(async (tx) => {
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

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete staff" }, { status: 500 });
  }
}
