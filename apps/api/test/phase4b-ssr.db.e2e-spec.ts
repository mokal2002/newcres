import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { MailService } from "../src/mail/mail.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 4B Public & SSR Decoupling Endpoints — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerCookie = "";
  let providerCookie = "";
  let adminCookie = "";
  let providerId = "";
  let inactiveProviderId = "";
  let categorySlug = "";
  let publishedServiceId = "";
  let draftServiceId = "";

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .overrideProvider(MailService)
      .useValue({
        sendMail: jest.fn().mockResolvedValue(undefined),
        sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
        sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    const ts = Date.now();
    const pass = "Phase4bTestPass!2026";
    const bcrypt = await import("bcryptjs");
    const passwordHash = await bcrypt.hash(pass, 10);

    const cust = await prisma.user.create({
      data: {
        name: "P4B Customer",
        email: `p4b-cust-${ts}@test.local`,
        passwordHash,
        role: "CUSTOMER",
        isActive: true,
      },
    });
    const prov = await prisma.user.create({
      data: {
        name: "P4B Provider",
        email: `p4b-prov-${ts}@test.local`,
        passwordHash,
        role: "PROVIDER",
        businessName: "P4B Pros",
        isActive: true,
        isVerifiedProvider: true,
      },
    });
    providerId = prov.id;

    const inactiveProv = await prisma.user.create({
      data: {
        name: "P4B Inactive Provider",
        email: `p4b-inact-${ts}@test.local`,
        passwordHash,
        role: "PROVIDER",
        isActive: false,
      },
    });
    inactiveProviderId = inactiveProv.id;

    const adm = await prisma.user.create({
      data: {
        name: "P4B Admin",
        email: `p4b-admin-${ts}@test.local`,
        passwordHash,
        role: "ADMIN",
        isActive: true,
      },
    });

    const cat = await prisma.category.create({
      data: {
        name: `P4B Cat ${ts}`,
        slug: `p4b-cat-${ts}`,
        isActive: true,
      },
    });
    categorySlug = cat.slug;

    const pubSvc = await prisma.service.create({
      data: {
        title: "P4B Published Service",
        slug: `p4b-pub-${ts}`,
        description: "Published description",
        price: 1500,
        status: "PUBLISHED",
        featured: true,
        providerId: prov.id,
        categoryId: cat.id,
      },
    });
    publishedServiceId = pubSvc.id;

    const draftSvc = await prisma.service.create({
      data: {
        title: "P4B Draft Service",
        slug: `p4b-draft-${ts}`,
        description: "Draft description",
        price: 2000,
        status: "DRAFT",
        providerId: prov.id,
        categoryId: cat.id,
      },
    });
    draftServiceId = draftSvc.id;

    await prisma.blogPost.createMany({
      data: [
        {
          title: "P4B Published Post",
          slug: `p4b-post-pub-${ts}`,
          content: "<p>Hello world</p>",
          isPublished: true,
        },
        {
          title: "P4B Draft Post",
          slug: `p4b-post-draft-${ts}`,
          content: "<p>Secret draft</p>",
          isPublished: false,
        },
      ],
    });

    await prisma.cmsPage.createMany({
      data: [
        {
          title: "P4B Published Page",
          slug: `p4b-page-pub-${ts}`,
          content: "<p>Public CMS</p>",
          seoTitle: "SEO P4B",
          isPublished: true,
        },
        {
          title: "P4B Draft Page",
          slug: `p4b-page-draft-${ts}`,
          content: "<p>Unpublished CMS</p>",
          isPublished: false,
        },
      ],
    });

    await prisma.faqItem.createMany({
      data: [
        { question: "P4B Active FAQ?", answer: "Yes", isActive: true, sortOrder: 1 },
        { question: "P4B Hidden FAQ?", answer: "No", isActive: false, sortOrder: 2 },
      ],
    });

    const login = async (email: string) => {
      const r = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .send({ email, password: pass });
      expect(r.status).toBe(200);
      return extractCookie(r);
    };

    customerCookie = await login(cust.email);
    providerCookie = await login(prov.email);
    adminCookie = await login(adm.email);
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it("returns public home, category, provider, blog, FAQ, and CMS data while hiding unpublished/inactive records", async () => {
    const homeRes = await request(app.getHttpServer()).get("/api/v1/public/home");
    expect(homeRes.status).toBe(200);
    expect(Array.isArray(homeRes.body.categories)).toBe(true);
    expect(Array.isArray(homeRes.body.services)).toBe(true);
    expect(homeRes.body.services.some((s: { id: string }) => s.id === draftServiceId)).toBe(false);

    const catRes = await request(app.getHttpServer()).get(`/api/v1/public/categories/${categorySlug}`);
    expect(catRes.status).toBe(200);
    expect(catRes.body.category.services.some((s: { id: string }) => s.id === publishedServiceId)).toBe(true);
    expect(catRes.body.category.services.some((s: { id: string }) => s.id === draftServiceId)).toBe(false);

    const provList = await request(app.getHttpServer()).get("/api/v1/public/providers");
    expect(provList.status).toBe(200);
    expect(provList.body.providers.some((p: { id: string }) => p.id === providerId)).toBe(true);
    expect(provList.body.providers.some((p: { id: string }) => p.id === inactiveProviderId)).toBe(false);
    for (const p of provList.body.providers) {
      expect(p.email).toBeUndefined();
    }

    const inactDetail = await request(app.getHttpServer()).get(`/api/v1/public/providers/${inactiveProviderId}`);
    expect(inactDetail.status).toBe(404);

    const blogList = await request(app.getHttpServer()).get("/api/v1/public/blog");
    expect(blogList.status).toBe(200);
    expect(blogList.body.posts.some((p: { title: string }) => p.title === "P4B Published Post")).toBe(true);
    expect(blogList.body.posts.some((p: { title: string }) => p.title === "P4B Draft Post")).toBe(false);

    const draftPostSlug = `p4b-post-draft-${categorySlug.replace("p4b-cat-", "")}`;
    const draftBlogRes = await request(app.getHttpServer()).get(`/api/v1/public/blog/${draftPostSlug}`);
    expect(draftBlogRes.status).toBe(404);

    const draftPageSlug = `p4b-page-draft-${categorySlug.replace("p4b-cat-", "")}`;
    const draftPageRes = await request(app.getHttpServer()).get(`/api/v1/public/pages/${draftPageSlug}`);
    expect(draftPageRes.status).toBe(404);

    const pubPageSlug = `p4b-page-pub-${categorySlug.replace("p4b-cat-", "")}`;
    const pubPageRes = await request(app.getHttpServer()).get(`/api/v1/public/pages/${pubPageSlug}`);
    expect(pubPageRes.status).toBe(200);
    expect(pubPageRes.body.page.seoTitle).toBe("SEO P4B");

    const faqRes = await request(app.getHttpServer()).get("/api/v1/public/faqs");
    expect(faqRes.status).toBe(200);
    expect(faqRes.body.faqs.some((f: { question: string }) => f.question === "P4B Active FAQ?")).toBe(true);
    expect(faqRes.body.faqs.some((f: { question: string }) => f.question === "P4B Hidden FAQ?")).toBe(false);
  });

  it("enforces RBAC on GET /api/v1/admin/services/:id and validates /api/v1/auth/me session revocation", async () => {
    const unauth = await request(app.getHttpServer()).get(`/api/v1/admin/services/${publishedServiceId}`);
    expect(unauth.status).toBe(401);

    const cust = await request(app.getHttpServer())
      .get(`/api/v1/admin/services/${publishedServiceId}`)
      .set("Cookie", customerCookie);
    expect(cust.status).toBe(403);

    const prov = await request(app.getHttpServer())
      .get(`/api/v1/admin/services/${publishedServiceId}`)
      .set("Cookie", providerCookie);
    expect(prov.status).toBe(403);

    const adm = await request(app.getHttpServer())
      .get(`/api/v1/admin/services/${publishedServiceId}`)
      .set("Cookie", adminCookie);
    expect(adm.status).toBe(200);
    expect(adm.body.service.id).toBe(publishedServiceId);

    const meValid = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", customerCookie);
    expect(meValid.status).toBe(200);
    expect(meValid.body.user.role).toBe("CUSTOMER");

    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie);

    const meRevoked = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", customerCookie);
    expect(meRevoked.status).toBe(401);
    expect(meRevoked.body.user).toBeNull();
  });
});
