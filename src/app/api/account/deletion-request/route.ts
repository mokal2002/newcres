import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";

const createSchema = z.object({
  reason: z.string().min(5, "Please provide a brief reason").max(1000),
});

export async function GET() {
  try {
    const user = await requireAuth();
    const requests = await prisma.accountDeletionRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ requests });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load deletion requests" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Admins cannot submit self-deletion requests." },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid reason" },
        { status: 400 }
      );
    }

    const existing = await prisma.accountDeletionRequest.findFirst({
      where: { userId: user.id, status: "PENDING" },
    });
    if (existing) {
      return NextResponse.json(
        { error: "You already have a pending deletion request." },
        { status: 409 }
      );
    }

    const req = await prisma.accountDeletionRequest.create({
      data: { userId: user.id, reason: parsed.data.reason },
    });

    return NextResponse.json({ request: req }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to submit deletion request" }, { status: 500 });
  }
}
