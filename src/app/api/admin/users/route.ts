import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

export async function PATCH(request: Request) {
  try {
    await requireRole(["ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      userId: z.string().min(1),
      role: z.enum(["CUSTOMER", "PROVIDER", "ADMIN"]).optional(),
      isVerifiedProvider: z.boolean().optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid user update" }, { status: 400 });
    }

    const { userId, ...updates } = parsed.data;
    const updated = await prisma.user.update({
      where: { id: userId },
      data: updates,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isVerifiedProvider: true,
        isActive: true,
      },
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}
