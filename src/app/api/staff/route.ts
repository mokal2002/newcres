import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

export async function GET() {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN"]);
    const staff = await prisma.staffMember.findMany({
      where: { providerId: user.id },
      orderBy: { createdAt: "desc" },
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
    const user = await requireRole(["PROVIDER", "ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      name: z.string().min(2).max(100),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().max(30).optional(),
      role: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid staff details" }, { status: 400 });
    }

    const member = await prisma.staffMember.create({
      data: {
        providerId: user.id,
        name: parsed.data.name,
        email: parsed.data.email || null,
        phone: parsed.data.phone || null,
        role: parsed.data.role || "Technician",
      },
    });
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to add staff member" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN"]);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Staff ID required" }, { status: 400 });
    }

    await prisma.staffMember.deleteMany({
      where: { id, providerId: user.id },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete staff" }, { status: 500 });
  }
}
