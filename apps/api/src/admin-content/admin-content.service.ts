import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import { adminCategorySchema } from "@crescent/shared";
import { AuthApiException } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { logAdminAction, sanitizeHtmlContent } from "../common/admin";

@Injectable()
export class AdminContentService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  private async recomputeServiceRating(
    tx: Prisma.TransactionClient,
    serviceId: string
  ): Promise<void> {
    const agg = await tx.review.aggregate({
      where: { serviceId, status: "APPROVED" },
      _avg: { rating: true },
      _count: { rating: true },
    });
    await tx.service.update({
      where: { id: serviceId },
      data: {
        ratingAvg: Number((agg._avg.rating || 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });
  }

  // --- REVIEWS ---

  async listReviews(query: {
    kind?: string;
    page?: string;
    pageSize?: string;
  }) {
    const kind = query.kind || "reviews";
    if (kind === "types") {
      const types = await this.prisma.reviewType.findMany({
        orderBy: { sortOrder: "asc" },
      });
      return { types };
    }

    const rawPage = query.page;
    const rawPageSize = query.pageSize;
    const isPaginated = rawPage !== undefined || rawPageSize !== undefined;
    const page = isPaginated ? Math.max(1, Number(rawPage || "1")) : 1;
    const pageSize = isPaginated
      ? Math.min(100, Math.max(1, Number(rawPageSize || "20")))
      : 100;

    const [reviews, total] = isPaginated
      ? await Promise.all([
          this.prisma.review.findMany({
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
            include: {
              service: { select: { title: true, slug: true } },
              author: { select: { name: true, email: true } },
            },
          }),
          this.prisma.review.count(),
        ])
      : [
          await this.prisma.review.findMany({
            orderBy: { createdAt: "desc" },
            take: 100,
            include: {
              service: { select: { title: true, slug: true } },
              author: { select: { name: true, email: true } },
            },
          }),
          0,
        ];

    if (isPaginated) {
      return {
        reviews,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      };
    }

    return { reviews };
  }

  async createReviewType(
    adminId: string,
    body: { name?: string; sortOrder?: number } | undefined
  ) {
    const name = body?.name?.trim();
    if (!name) {
      throw new AuthApiException("Name is required", 400);
    }
    const type = await this.prisma.reviewType.create({
      data: { name, sortOrder: Number(body?.sortOrder || 0) },
    });
    await logAdminAction(this.prisma, {
      adminId,
      action: "CREATE_REVIEW_TYPE",
      entityType: "ReviewType",
      entityId: type.id,
    });
    return { type };
  }

  async updateReview(
    adminId: string,
    body: { kind?: string; id?: string; isActive?: boolean; status?: string } | undefined
  ) {
    if (body?.kind === "type") {
      if (!body.id) {
        throw new AuthApiException("ID required", 400);
      }
      const updated = await this.prisma.reviewType.update({
        where: { id: body.id },
        data: { isActive: body.isActive },
      });
      return { type: updated };
    }

    const id = body?.id;
    const status = body?.status;
    if (!id || !status || !["APPROVED", "PENDING", "REJECTED"].includes(status)) {
      throw new AuthApiException("Invalid review moderation status", 400);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const review = await tx.review.update({
        where: { id },
        data: { status: status as "APPROVED" | "PENDING" | "REJECTED" },
      });
      await this.recomputeServiceRating(tx, review.serviceId);
      return review;
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: `REVIEW_${status}`,
      entityType: "Review",
      entityId: id,
      newValues: { status },
    });

    return { review: updated };
  }

  async deleteReview(adminId: string, id?: string, kind?: string) {
    if (!id) {
      throw new AuthApiException("ID required", 400);
    }

    if (kind === "type") {
      await this.prisma.reviewType.delete({ where: { id } });
      return { deleted: true };
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({
        where: { id },
        select: { id: true, serviceId: true },
      });
      if (!existing) {
        throw new AuthApiException("Review not found", 404);
      }
      await tx.review.delete({ where: { id } });
      await this.recomputeServiceRating(tx, existing.serviceId);
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "DELETE_REVIEW",
      entityType: "Review",
      entityId: id,
    });
    return { deleted: true };
  }

  // --- CATEGORIES ---

  async listCategories() {
    const categories = await this.prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { services: true, children: true } },
      },
    });
    return { categories };
  }

  async createCategory(adminId: string, body: unknown) {
    const parsed = adminCategorySchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid category data",
        400
      );
    }

    const slug = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const existing = await this.prisma.category.findUnique({ where: { slug } });
    const finalSlug = existing ? `${slug}-${Date.now().toString(36)}` : slug;

    const category = await this.prisma.category.create({
      data: {
        ...parsed.data,
        parentId: parsed.data.parentId || null,
        slug: finalSlug,
      },
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "CREATE_CATEGORY",
      entityType: "Category",
      entityId: category.id,
      newValues: { name: category.name, parentId: category.parentId },
    });

    return { category };
  }

  async updateCategory(adminId: string, body: Record<string, unknown> | undefined) {
    const id = typeof body?.id === "string" ? body.id : undefined;
    if (!id) {
      throw new AuthApiException("Category id is required", 400);
    }

    const { id: _id, ...rest } = body ?? {};
    const parsed = adminCategorySchema.partial().safeParse(rest);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid update payload",
        400
      );
    }

    const updated = await this.prisma.category.update({
      where: { id },
      data: {
        ...parsed.data,
        parentId: parsed.data.parentId === "" ? null : parsed.data.parentId,
      },
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "UPDATE_CATEGORY",
      entityType: "Category",
      entityId: id,
      newValues: parsed.data,
    });

    return { category: updated };
  }

  async deleteCategory(adminId: string, id?: string) {
    if (!id) {
      throw new AuthApiException("Category id is required", 400);
    }

    const [svcCount, childCount] = await Promise.all([
      this.prisma.service.count({ where: { categoryId: id } }),
      this.prisma.category.count({ where: { parentId: id } }),
    ]);

    if (svcCount > 0 || childCount > 0) {
      throw new AuthApiException(
        `Cannot delete: ${svcCount} services and ${childCount} subcategories still reference this category. Deactivate it instead.`,
        409
      );
    }

    await this.prisma.category.delete({ where: { id } });
    await logAdminAction(this.prisma, {
      adminId,
      action: "DELETE_CATEGORY",
      entityType: "Category",
      entityId: id,
    });

    return { deleted: true };
  }

  // --- LOCATIONS ---

  async listLocations(kind = "countries") {
    if (kind === "countries") {
      return {
        countries: await this.prisma.country.findMany({
          orderBy: { name: "asc" },
          include: { _count: { select: { states: true } } },
        }),
      };
    }
    if (kind === "states") {
      const [states, countries] = await Promise.all([
        this.prisma.state.findMany({
          orderBy: { name: "asc" },
          include: {
            country: { select: { name: true } },
            _count: { select: { cities: true } },
          },
        }),
        this.prisma.country.findMany({ orderBy: { name: "asc" } }),
      ]);
      return { states, countries };
    }
    if (kind === "cities") {
      const [cities, states] = await Promise.all([
        this.prisma.city.findMany({
          orderBy: { name: "asc" },
          include: {
            state: {
              select: { name: true, country: { select: { name: true } } },
            },
          },
        }),
        this.prisma.state.findMany({
          orderBy: { name: "asc" },
          include: { country: { select: { name: true } } },
        }),
      ]);
      return { cities, states };
    }
    throw new AuthApiException("Unknown location kind", 400);
  }

  async createLocation(
    adminId: string,
    body: {
      kind?: string;
      name?: string;
      code?: string;
      dialCode?: string;
      countryId?: string;
      stateId?: string;
    } | undefined
  ) {
    if (body?.kind === "country") {
      if (!body.name || !body.code) {
        throw new AuthApiException("Country name and code are required", 400);
      }
      const country = await this.prisma.country.create({
        data: {
          name: body.name,
          code: String(body.code).toUpperCase(),
          dialCode: body.dialCode || null,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_COUNTRY",
        entityType: "Country",
        entityId: country.id,
      });
      return { country };
    }
    if (body?.kind === "state") {
      if (!body.name || !body.countryId) {
        throw new AuthApiException("State name and countryId are required", 400);
      }
      const state = await this.prisma.state.create({
        data: { name: body.name, countryId: body.countryId },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_STATE",
        entityType: "State",
        entityId: state.id,
      });
      return { state };
    }
    if (body?.kind === "city") {
      if (!body.name || !body.stateId) {
        throw new AuthApiException("City name and stateId are required", 400);
      }
      const city = await this.prisma.city.create({
        data: { name: body.name, stateId: body.stateId },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_CITY",
        entityType: "City",
        entityId: city.id,
      });
      return { city };
    }
    throw new AuthApiException("Invalid location kind", 400);
  }

  async updateLocation(
    body: { kind?: string; id?: string; isActive?: boolean } | undefined
  ) {
    const id = body?.id;
    if (!id) {
      throw new AuthApiException("Location id is required", 400);
    }
    if (body?.kind === "country") {
      return {
        country: await this.prisma.country.update({
          where: { id },
          data: { isActive: body.isActive },
        }),
      };
    }
    if (body?.kind === "state") {
      return {
        state: await this.prisma.state.update({
          where: { id },
          data: { isActive: body.isActive },
        }),
      };
    }
    if (body?.kind === "city") {
      return {
        city: await this.prisma.city.update({
          where: { id },
          data: { isActive: body.isActive },
        }),
      };
    }
    throw new AuthApiException("Invalid kind", 400);
  }

  // --- CMS ---

  async listCms(kind = "pages") {
    if (kind === "pages") {
      return {
        pages: await this.prisma.cmsPage.findMany({
          orderBy: { createdAt: "desc" },
        }),
      };
    }
    if (kind === "blogs") {
      const [posts, categories] = await Promise.all([
        this.prisma.blogPost.findMany({
          orderBy: { createdAt: "desc" },
          include: { category: { select: { name: true } } },
        }),
        this.prisma.blogCategory.findMany({ orderBy: { name: "asc" } }),
      ]);
      return { posts, categories };
    }
    if (kind === "blog-categories") {
      return {
        categories: await this.prisma.blogCategory.findMany({
          orderBy: { name: "asc" },
          include: { _count: { select: { posts: true } } },
        }),
      };
    }
    if (kind === "blog-comments") {
      return {
        comments: await this.prisma.blogComment.findMany({
          orderBy: { createdAt: "desc" },
          include: { post: { select: { title: true } } },
        }),
      };
    }
    if (kind === "testimonials") {
      return {
        testimonials: await this.prisma.testimonial.findMany({
          orderBy: { createdAt: "desc" },
        }),
      };
    }
    if (kind === "faqs") {
      return {
        faqs: await this.prisma.faqItem.findMany({
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        }),
      };
    }
    throw new AuthApiException("Unknown CMS kind", 400);
  }

  async createCms(adminId: string, body: Record<string, unknown> | undefined) {
    const slugify = (s: string) =>
      `${s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}-${Date.now().toString(36)}`;

    if (body?.kind === "page") {
      const title = String(body.title || "");
      const page = await this.prisma.cmsPage.create({
        data: {
          title,
          slug: (body.slug as string) || slugify(title),
          content: sanitizeHtmlContent(String(body.content || "")),
          seoTitle: (body.seoTitle as string) || null,
          seoDescription: (body.seoDescription as string) || null,
          isPublished: (body.isPublished as boolean) ?? true,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_CMS_PAGE",
        entityType: "CmsPage",
        entityId: page.id,
      });
      return { page };
    }

    if (body?.kind === "blog") {
      const title = String(body.title || "");
      const isPublished = (body.isPublished as boolean) ?? true;
      const post = await this.prisma.blogPost.create({
        data: {
          title,
          slug: slugify(title),
          excerpt: (body.excerpt as string) || null,
          content: sanitizeHtmlContent(String(body.content || "")),
          categoryId: (body.categoryId as string) || null,
          isPublished,
          publishedAt: body.isPublished !== false ? new Date() : null,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "CREATE_BLOG_POST",
        entityType: "BlogPost",
        entityId: post.id,
      });
      return { post };
    }

    if (body?.kind === "blog-category") {
      const name = String(body.name || "");
      const category = await this.prisma.blogCategory.create({
        data: { name, slug: slugify(name) },
      });
      return { category };
    }

    if (body?.kind === "testimonial") {
      const testimonial = await this.prisma.testimonial.create({
        data: {
          name: String(body.name || ""),
          role: (body.role as string) || null,
          quote: String(body.quote || ""),
          rating: Number(body.rating || 5),
        },
      });
      return { testimonial };
    }

    if (body?.kind === "faq") {
      const faq = await this.prisma.faqItem.create({
        data: {
          question: String(body.question || ""),
          answer: String(body.answer || ""),
          category: (body.category as string) || "General",
          sortOrder: Number(body.sortOrder || 0),
        },
      });
      return { faq };
    }

    throw new AuthApiException("Invalid CMS kind", 400);
  }

  async updateCms(adminId: string, body: Record<string, unknown> | undefined) {
    const id = typeof body?.id === "string" ? body.id : undefined;
    if (!id) {
      throw new AuthApiException("CMS id is required", 400);
    }

    if (body?.kind === "page") {
      const page = await this.prisma.cmsPage.update({
        where: { id },
        data: {
          isPublished: body.isPublished as boolean | undefined,
          title: body.title as string | undefined,
          content: body.content
            ? sanitizeHtmlContent(String(body.content))
            : undefined,
        },
      });
      await logAdminAction(this.prisma, {
        adminId,
        action: "UPDATE_CMS_PAGE",
        entityType: "CmsPage",
        entityId: id,
      });
      return { page };
    }
    if (body?.kind === "blog") {
      const post = await this.prisma.blogPost.update({
        where: { id },
        data: { isPublished: body.isPublished as boolean | undefined },
      });
      return { post };
    }
    if (body?.kind === "blog-comment") {
      const comment = await this.prisma.blogComment.update({
        where: { id },
        data: { status: body.status as string },
      });
      return { comment };
    }
    if (body?.kind === "testimonial") {
      const testimonial = await this.prisma.testimonial.update({
        where: { id },
        data: { isActive: body.isActive as boolean | undefined },
      });
      return { testimonial };
    }
    if (body?.kind === "faq") {
      const faq = await this.prisma.faqItem.update({
        where: { id },
        data: { isActive: body.isActive as boolean | undefined },
      });
      return { faq };
    }
    throw new AuthApiException("Invalid kind", 400);
  }

  async deleteCms(kind?: string, id?: string) {
    if (!kind || !id) {
      throw new AuthApiException("kind and id required", 400);
    }

    if (kind === "page") await this.prisma.cmsPage.delete({ where: { id } });
    else if (kind === "blog") await this.prisma.blogPost.delete({ where: { id } });
    else if (kind === "blog-category")
      await this.prisma.blogCategory.delete({ where: { id } });
    else if (kind === "blog-comment")
      await this.prisma.blogComment.delete({ where: { id } });
    else if (kind === "testimonial")
      await this.prisma.testimonial.delete({ where: { id } });
    else if (kind === "faq") await this.prisma.faqItem.delete({ where: { id } });
    else throw new AuthApiException("Unknown kind", 400);

    return { deleted: true };
  }

  // --- OFFERS ---

  async listOffers() {
    const offers = await this.prisma.serviceOffer.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { name: true, email: true } },
        category: { select: { name: true } },
        _count: { select: { quotes: true } },
      },
    });
    return { offers };
  }

  async updateOffer(
    adminId: string,
    body: { id?: string; status?: string } | undefined
  ) {
    const id = body?.id;
    const status = body?.status;
    if (!id || !status || !["OPEN", "BOOKED", "CLOSED"].includes(status)) {
      throw new AuthApiException("Invalid offer update", 400);
    }
    const updated = await this.prisma.serviceOffer.update({
      where: { id },
      data: { status: status as "OPEN" | "BOOKED" | "CLOSED" },
    });
    await logAdminAction(this.prisma, {
      adminId,
      action: "UPDATE_OFFER_STATUS",
      entityType: "ServiceOffer",
      entityId: id,
      newValues: { status },
    });
    return { offer: updated };
  }
}
