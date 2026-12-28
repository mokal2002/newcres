import { Inject, Injectable, Optional } from "@nestjs/common";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException } from "../auth/auth.types";

@Injectable()
export class PublicService {
  private readonly prisma: PrismaClient;

  constructor(@Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  async getHomeData() {
    const [categories, services, heroSettings] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true, parentId: null },
        orderBy: { sortOrder: "asc" },
        take: 8,
        include: {
          _count: {
            select: { services: { where: { status: "PUBLISHED" } } },
          },
        },
      }),
      this.prisma.service.findMany({
        where: { status: "PUBLISHED" },
        orderBy: [{ featured: "desc" }, { ratingAvg: "desc" }, { createdAt: "desc" }],
        take: 8,
        include: {
          category: { select: { name: true, slug: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              avatarUrl: true,
              isVerifiedProvider: true,
            },
          },
        },
      }),
      this.prisma.platformSetting.findMany({
        where: { key: { in: ["heroTitle", "heroSubtitle"] } },
      }),
    ]);

    const heroTitleRaw = heroSettings.find((s) => s.key === "heroTitle")?.value as
      | { text?: string }
      | string
      | undefined;
    const heroSubtitleRaw = heroSettings.find((s) => s.key === "heroSubtitle")?.value as
      | { text?: string }
      | string
      | undefined;
    const heroTitle =
      (typeof heroTitleRaw === "string" ? heroTitleRaw : heroTitleRaw?.text) ||
      "Book trusted local pros, effortlessly";
    const heroSubtitle =
      (typeof heroSubtitleRaw === "string" ? heroSubtitleRaw : heroSubtitleRaw?.text) ||
      "Upfront pricing, verified specialists, and instant booking in one clean place.";

    return {
      categories,
      services: services.map((s) => ({ ...s, price: Number(s.price) })),
      heroTitle,
      heroSubtitle,
    };
  }

  async getCategoryBySlug(slug: string) {
    const category = await this.prisma.category.findFirst({
      where: { slug, isActive: true },
      include: {
        services: {
          where: { status: "PUBLISHED" },
          include: {
            category: { select: { name: true, slug: true } },
            provider: {
              select: {
                id: true,
                name: true,
                businessName: true,
                avatarUrl: true,
                isVerifiedProvider: true,
              },
            },
          },
        },
      },
    });
    if (!category) {
      throw new AuthApiException("Category not found", 404);
    }
    return {
      category: {
        ...category,
        services: category.services.map((s) => ({ ...s, price: Number(s.price) })),
      },
    };
  }

  async listProviders() {
    const providers = await this.prisma.user.findMany({
      where: { role: "PROVIDER", isActive: true },
      orderBy: [{ isVerifiedProvider: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        businessName: true,
        bio: true,
        avatarUrl: true,
        city: true,
        country: true,
        isVerifiedProvider: true,
        _count: { select: { services: { where: { status: "PUBLISHED" } } } },
      },
    });
    return { providers };
  }

  async getProviderById(id: string) {
    const provider = await this.prisma.user.findFirst({
      where: { id, role: "PROVIDER", isActive: true },
      select: {
        id: true,
        name: true,
        businessName: true,
        bio: true,
        avatarUrl: true,
        city: true,
        country: true,
        isVerifiedProvider: true,
        createdAt: true,
        services: {
          where: { status: "PUBLISHED" },
          include: {
            category: { select: { name: true, slug: true } },
            provider: {
              select: {
                id: true,
                name: true,
                businessName: true,
                avatarUrl: true,
                isVerifiedProvider: true,
              },
            },
          },
        },
      },
    });
    if (!provider) {
      throw new AuthApiException("Provider not found", 404);
    }
    return {
      provider: {
        ...provider,
        services: provider.services.map((s) => ({ ...s, price: Number(s.price) })),
      },
    };
  }

  async listBlogPosts() {
    const posts = await this.prisma.blogPost.findMany({
      where: { isPublished: true },
      orderBy: { createdAt: "desc" },
      include: { category: { select: { name: true } } },
    });
    return { posts };
  }

  async getBlogPostBySlug(slug: string) {
    const post = await this.prisma.blogPost.findFirst({
      where: { slug, isPublished: true },
      include: { category: { select: { name: true } } },
    });
    if (!post) {
      throw new AuthApiException("Article not found", 404);
    }
    return { post };
  }

  async listFaqs() {
    const faqs = await this.prisma.faqItem.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    });
    return { faqs };
  }

  async getCmsPageBySlug(slug: string) {
    const page = await this.prisma.cmsPage.findFirst({
      where: { slug, isPublished: true },
    });
    if (!page) {
      throw new AuthApiException("Page not found", 404);
    }
    return { page };
  }
}
