import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

const submitSchema = z.object({
  documentType: z.enum(["ID_CARD", "PASSPORT", "BUSINESS_LICENSE", "INSURANCE"]).default("ID_CARD"),
  documentUrl: z.string().min(3, "Document file or URL is required").max(500),
  notes: z.string().max(1000).optional(),
});

export async function GET() {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const requests = await prisma.verificationRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ isVerifiedProvider: user.isVerifiedProvider, requests });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load verification status" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid verification submission" },
        { status: 400 }
      );
    }

    const pending = await prisma.verificationRequest.findFirst({
      where: { userId: user.id, status: "PENDING" },
    });
    if (pending) {
      return NextResponse.json(
        { error: "A verification request is already pending admin review." },
        { status: 409 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const req = await tx.verificationRequest.create({
        data: {
          userId: user.id,
          documentType: parsed.data.documentType,
          documentUrl: parsed.data.documentUrl,
          notes: parsed.data.notes ?? null,
        },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { verificationDocUrl: parsed.data.documentUrl },
      });
      return req;
    });

    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to submit verification" }, { status: 500 });
  }
}
