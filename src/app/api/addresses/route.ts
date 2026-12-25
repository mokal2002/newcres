import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { customerAddressSchema } from "@/lib/validations";

export async function GET() {
  try {
    const user = await requireAuth();
    const addresses = await prisma.customerAddress.findMany({
      where: { userId: user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    return NextResponse.json({ addresses });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch saved addresses" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = customerAddressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid address details" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const address = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.customerAddress.count({
        where: { userId: user.id },
      });
      const shouldBeDefault = data.isDefault || existingCount === 0;

      if (shouldBeDefault) {
        await tx.customerAddress.updateMany({
          where: { userId: user.id, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.customerAddress.create({
        data: {
          userId: user.id,
          label: data.label,
          recipientName: data.recipientName || null,
          phone: data.phone || null,
          houseNumber: data.houseNumber,
          building: data.building || null,
          street: data.street,
          landmark: data.landmark || null,
          city: data.city,
          state: data.state,
          country: data.country || "India",
          pinCode: data.pinCode,
          instructions: data.instructions || null,
          isDefault: shouldBeDefault,
        },
      });
    });

    return NextResponse.json({ address }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save address" }, { status: 500 });
  }
}
