import { Inject, Injectable, Optional } from "@nestjs/common";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import {
  CustomerAddressPatchSchema,
  CustomerAddressSchema,
} from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException } from "../auth/auth.types";

@Injectable()
export class AddressesService {
  private readonly prisma: PrismaClient;

  constructor(
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  async list(userId: string) {
    const addresses = await this.prisma.customerAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    return { addresses };
  }

  async create(userId: string, body: unknown) {
    const parsed = CustomerAddressSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid address details",
        400
      );
    }

    const data = parsed.data;
    const address = await this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.customerAddress.count({
        where: { userId },
      });
      const shouldBeDefault = data.isDefault || existingCount === 0;

      if (shouldBeDefault) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.customerAddress.create({
        data: {
          userId,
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

    return { address };
  }

  async update(userId: string, id: string, body: unknown) {
    const existing = await this.prisma.customerAddress.findUnique({
      where: { id },
    });
    if (!existing || existing.userId !== userId) {
      throw new AuthApiException("Address not found", 404);
    }

    const parsed = CustomerAddressPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid address update",
        400
      );
    }

    const data = parsed.data;
    const address = await this.prisma.$transaction(async (tx) => {
      if (data.isDefault === true) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }

      return tx.customerAddress.update({
        where: { id },
        data: {
          ...(data.label !== undefined ? { label: data.label } : {}),
          ...(data.recipientName !== undefined
            ? { recipientName: data.recipientName || null }
            : {}),
          ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
          ...(data.houseNumber !== undefined
            ? { houseNumber: data.houseNumber }
            : {}),
          ...(data.building !== undefined
            ? { building: data.building || null }
            : {}),
          ...(data.street !== undefined ? { street: data.street } : {}),
          ...(data.landmark !== undefined
            ? { landmark: data.landmark || null }
            : {}),
          ...(data.city !== undefined ? { city: data.city } : {}),
          ...(data.state !== undefined ? { state: data.state } : {}),
          ...(data.country !== undefined ? { country: data.country } : {}),
          ...(data.pinCode !== undefined ? { pinCode: data.pinCode } : {}),
          ...(data.instructions !== undefined
            ? { instructions: data.instructions || null }
            : {}),
          ...(data.isDefault !== undefined
            ? { isDefault: data.isDefault }
            : {}),
        },
      });
    });

    return { address };
  }

  async remove(userId: string, id: string): Promise<{ ok: true }> {
    const existing = await this.prisma.customerAddress.findUnique({
      where: { id },
    });
    if (!existing || existing.userId !== userId) {
      throw new AuthApiException("Address not found", 404);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.customerAddress.delete({ where: { id } });
      if (existing.isDefault) {
        const nextAddr = await tx.customerAddress.findFirst({
          where: { userId },
          orderBy: { createdAt: "desc" },
        });
        if (nextAddr) {
          await tx.customerAddress.update({
            where: { id: nextAddr.id },
            data: { isDefault: true },
          });
        }
      }
    });

    return { ok: true };
  }
}
