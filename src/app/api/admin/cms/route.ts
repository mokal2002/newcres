import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction, sanitizeHtmlContent } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const kind = new URL(request.url).searchParams.get("kind") || "pages";

    if (kind === "pages") {
      return NextResponse.json({ pages: await prisma.cmsPage.findMany({ orderBy: { createdAt: "desc" } }) });
    }
    if (kind === "blogs") {
      const [posts, categories] = await Promise.all([
        prisma.blogPost.findMany({ orderBy: { createdAt: "desc" }, include: { category: { select: { name: true } } } }),
        prisma.blogCategory.findMany({ orderBy: { name: "asc" } }),
      ]);
      return NextResponse.json({ posts, categories });
    }
    if (kind === "blog-categories") {
      return NextResponse.json({ categories: await prisma.blogCategory.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { posts: true } } } }) });
    }
    if (kind === "blog-comments") {
      return NextResponse.json({ comments: await prisma.blogComment.findMany({ orderBy: { createdAt: "desc" }, include: { post: { select: { title: true } } } }) });
    }
    if (kind === "testimonials") {
      return NextResponse.json({ testimonials: await prisma.testimonial.findMany({ orderBy: { createdAt: "desc" } }) });
    }
    if (kind === "faqs") {
      return NextResponse.json({ faqs: await prisma.faqItem.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] }) });
    }
    return NextResponse.json({ error: "Unknown CMS kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to load CMS data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const slugify = (s: string) =>
      `${s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString(36)}`;

    if (body.kind === "page") {
      const page = await prisma.cmsPage.create({
        data: {
          title: body.title,
          slug: body.slug || slugify(body.title),
          content: sanitizeHtmlContent(String(body.content || "")),
          seoTitle: body.seoTitle || null,
          seoDescription: body.seoDescription || null,
          isPublished: body.isPublished ?? true,
        },
      });
      await logAdminAction({ adminId: admin.id, action: "CREATE_CMS_PAGE", entityType: "CmsPage", entityId: page.id });
      return NextResponse.json({ page }, { status: 201 });
    }

    if (body.kind === "blog") {
      const post = await prisma.blogPost.create({
        data: {
          title: body.title,
          slug: slugify(body.title),
          excerpt: body.excerpt || null,
          content: sanitizeHtmlContent(String(body.content || "")),
          categoryId: body.categoryId || null,
          isPublished: body.isPublished ?? true,
          publishedAt: body.isPublished !== false ? new Date() : null,
        },
      });
      await logAdminAction({ adminId: admin.id, action: "CREATE_BLOG_POST", entityType: "BlogPost", entityId: post.id });
      return NextResponse.json({ post }, { status: 201 });
    }

    if (body.kind === "blog-category") {
      const category = await prisma.blogCategory.create({
        data: { name: body.name, slug: slugify(body.name) },
      });
      return NextResponse.json({ category }, { status: 201 });
    }

    if (body.kind === "testimonial") {
      const testimonial = await prisma.testimonial.create({
        data: {
          name: body.name,
          role: body.role || null,
          quote: body.quote,
          rating: Number(body.rating || 5),
        },
      });
      return NextResponse.json({ testimonial }, { status: 201 });
    }

    if (body.kind === "faq") {
      const faq = await prisma.faqItem.create({
        data: {
          question: body.question,
          answer: body.answer,
          category: body.category || "General",
          sortOrder: Number(body.sortOrder || 0),
        },
      });
      return NextResponse.json({ faq }, { status: 201 });
    }

    return NextResponse.json({ error: "Invalid CMS kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "CMS create failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    if (body.kind === "page") {
      const page = await prisma.cmsPage.update({
        where: { id: body.id },
        data: { isPublished: body.isPublished, title: body.title, content: body.content ? sanitizeHtmlContent(body.content) : undefined },
      });
      await logAdminAction({ adminId: admin.id, action: "UPDATE_CMS_PAGE", entityType: "CmsPage", entityId: body.id });
      return NextResponse.json({ page });
    }
    if (body.kind === "blog") {
      const post = await prisma.blogPost.update({ where: { id: body.id }, data: { isPublished: body.isPublished } });
      return NextResponse.json({ post });
    }
    if (body.kind === "blog-comment") {
      const comment = await prisma.blogComment.update({ where: { id: body.id }, data: { status: body.status } });
      return NextResponse.json({ comment });
    }
    if (body.kind === "testimonial") {
      const testimonial = await prisma.testimonial.update({ where: { id: body.id }, data: { isActive: body.isActive } });
      return NextResponse.json({ testimonial });
    }
    if (body.kind === "faq") {
      const faq = await prisma.faqItem.update({ where: { id: body.id }, data: { isActive: body.isActive } });
      return NextResponse.json({ faq });
    }
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "CMS update failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind");
    const id = searchParams.get("id");
    if (!kind || !id) return NextResponse.json({ error: "kind and id required" }, { status: 400 });

    if (kind === "page") await prisma.cmsPage.delete({ where: { id } });
    else if (kind === "blog") await prisma.blogPost.delete({ where: { id } });
    else if (kind === "blog-category") await prisma.blogCategory.delete({ where: { id } });
    else if (kind === "blog-comment") await prisma.blogComment.delete({ where: { id } });
    else if (kind === "testimonial") await prisma.testimonial.delete({ where: { id } });
    else if (kind === "faq") await prisma.faqItem.delete({ where: { id } });
    else return NextResponse.json({ error: "Unknown kind" }, { status: 400 });

    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "CMS delete failed" }, { status: 500 });
  }
}
