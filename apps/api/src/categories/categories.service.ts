import { Inject, Injectable, Optional } from "@nestjs/common";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import {
  CategoryCreateSchema,
  CategoryUpdateSchema,
  slugify,
} from "@crescent/shared";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException } from "../auth/auth.types";

@Injectable()
export class CategoriesService {
  private readonly prisma: PrismaClient;

  constructor(
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  async list() {
    const categories = await this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        _count: {
          select: { services: { where: { status: "PUBLISHED" } } },
        },
      },
    });
    return { categories };
  }

  async create(body: unknown) {
    const parsed = CategoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid category data", 400);
    }

    const slug = slugify(parsed.data.name);
    const category = await this.prisma.category.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description,
        icon: parsed.data.icon || "Sparkles",
        imageUrl: parsed.data.imageUrl,
      },
    });
    return { category };
  }

  async update(body: unknown) {
    const parsed = CategoryUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid category update", 400);
    }

    const { id, ...updates } = parsed.data;
    const category = await this.prisma.category.update({
      where: { id },
      data: updates,
    });
    return { category };
  }
}
