import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  crescentDbClient?: PrismaClient;
};

/**
 * Shared Prisma client backed by the single authoritative root prisma/schema.prisma.
 * Does not create a separate schema or independent generated client.
 */
export const prisma =
  globalForPrisma.crescentDbClient ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.crescentDbClient = prisma;
}

export * from "@prisma/client";
