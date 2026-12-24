import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, requireAuth, AuthError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizePinCodes } from "@/lib/pincode";

const profileUpdateSchema = z.object({
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
  phone: z.string().max(30).optional(),
  bio: z.string().max(2000).optional(),
  address: z.string().max(250).optional(),
  city: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  businessName: z.string().max(120).optional(),
  avatarUrl: z.string().max(500).optional(),
  payoutMethod: z.string().max(50).optional(),
  servicePinCodes: z.array(z.string()).optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid profile data" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let validatedPinCodes: string[] | undefined = undefined;
    if (data.servicePinCodes !== undefined) {
      const { valid, invalid } = normalizePinCodes(data.servicePinCodes);
      if (invalid.length > 0) {
        return NextResponse.json(
          { error: `Invalid Indian PIN code(s): ${invalid.join(", ")}. Must be 6 digits starting with 1-9.` },
          { status: 400 }
        );
      }
      validatedPinCodes = valid;
    }

    const firstName = data.firstName ?? user.firstName ?? "";
    const lastName = data.lastName ?? user.lastName ?? "";
    const name = `${firstName} ${lastName}`.trim() || user.name;

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...data,
        ...(validatedPinCodes !== undefined ? { servicePinCodes: validatedPinCodes } : {}),
        name,
      },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        role: true,
        bio: true,
        address: true,
        city: true,
        country: true,
        businessName: true,
        isVerifiedProvider: true,
        payoutMethod: true,
        servicePinCodes: true,
      },
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.auth.me").error({ err }, "Profile update error");
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
