import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

function futureDateStr(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

describeIfDb("Phase 3C Provider, Staff & Scheduling — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  async function cleanPhase3cRows() {
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { email: { startsWith: "p3c-" } } },
          { provider: { email: { startsWith: "p3c-" } } },
        ],
      },
    });
    await prisma.staffMember.deleteMany({
      where: { provider: { email: { startsWith: "p3c-" } } },
    });
    await prisma.verificationRequest.deleteMany({
      where: { user: { email: { startsWith: "p3c-" } } },
    });
    await prisma.service.deleteMany({
      where: { provider: { email: { startsWith: "p3c-" } } },
    });
    await prisma.providerSubscription.deleteMany({
      where: { provider: { email: { startsWith: "p3c-" } } },
    });
    await prisma.membershipPlan.deleteMany({
      where: { slug: { startsWith: "p3c-" } },
    });
    await prisma.category.deleteMany({
      where: { slug: { startsWith: "p3c-" } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3c-" } },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();
    await cleanPhase3cRows();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanPhase3cRows();
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
  });

  async function registerAndLogin(
    prefix: string,
    role: "CUSTOMER" | "PROVIDER" = "PROVIDER"
  ) {
    const email = `p3c-${prefix}-${Date.now()}@crescent.local`;
    const password = "StrongPassword123!";
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "Test",
        lastName: prefix,
        email,
        password,
        role,
        businessName: role === "PROVIDER" ? `Biz ${prefix}` : undefined,
      });
    expect(reg.status).toBe(201);
    const cookie = extractCookie(reg);
    expect(cookie).toContain("crescent_session=");
    return { user: reg.body.user as { id: string; email: string }, cookie, password };
  }

  it("enforces role and OriginGuard on ProviderModule and supports availability, conflicts, entitlements, and verification", async () => {
    const cust = await registerAndLogin("cust", "CUSTOMER");
    const provA = await registerAndLogin("provA", "PROVIDER");

    // Unauthenticated & CUSTOMER blocked
    await request(app.getHttpServer()).get("/api/v1/provider/availability").expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/provider/availability")
      .set("Cookie", cust.cookie)
      .expect(403);

    // OriginGuard on mutating endpoints
    await request(app.getHttpServer())
      .put("/api/v1/provider/availability")
      .set("Cookie", provA.cookie)
      .send({ bookingBufferMinutes: 15 })
      .expect(403);

    await request(app.getHttpServer())
      .post("/api/v1/provider/verification")
      .set("Cookie", provA.cookie)
      .send({ documentType: "ID_CARD", documentUrl: "/api/uploads/verifications/a.pdf" })
      .expect(403);

    // Entitlements GET
    const entRes = await request(app.getHttpServer())
      .get("/api/v1/provider/entitlements")
      .set("Cookie", provA.cookie)
      .expect(200);
    expect(entRes.body.entitlements).toBeDefined();
    expect(typeof entRes.body.entitlements.canPublish).toBe("boolean");

    // Availability GET + PUT with holiday range expansion
    const holStart = futureDateStr(20);
    const holEnd = futureDateStr(21);
    const workDate = futureDateStr(25);
    const dayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][
      new Date(`${workDate}T00:00:00`).getDay()
    ];

    const putAvail = await request(app.getHttpServer())
      .put("/api/v1/provider/availability")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        workingHours: {
          [dayKey]: {
            enabled: true,
            intervals: [{ start: "09:00 AM", end: "05:00 PM" }],
          },
        },
        holidayEntries: [
          { id: "h-1", startDate: holStart, endDate: holEnd, description: "Holiday" },
        ],
        bookingBufferMinutes: 15,
        minBookingNoticeMinutes: 60,
        maxAdvanceBookingDays: 90,
        timezone: "Asia/Kolkata",
      })
      .expect(200);

    expect(putAvail.body.availability.holidayDates).toEqual([holStart, holEnd]);
    expect(putAvail.body.availability.workingHours._holidays).toBeUndefined();
    expect(putAvail.body.availability.holidayEntries).toHaveLength(1);

    const getAvail = await request(app.getHttpServer())
      .get("/api/v1/provider/availability")
      .set("Cookie", provA.cookie)
      .expect(200);
    expect(getAvail.body.availability.holidayDates).toEqual([holStart, holEnd]);
    expect(getAvail.body.availability.bookingBufferMinutes).toBe(15);

    // Create category, service, and upcoming booking on workDate to test 409 conflict confirmation
    const cat = await prisma.category.create({
      data: { name: "P3C Cat", slug: `p3c-cat-${Date.now()}` },
    });
    const svc = await prisma.service.create({
      data: {
        title: "P3C Cleaning",
        slug: `p3c-svc-${Date.now()}`,
        description: "Test service for Phase 3C",
        price: 500,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });
    await prisma.booking.create({
      data: {
        bookingNumber: `P3C-${Date.now()}`,
        status: "CONFIRMED",
        startDate: new Date(`${workDate}T10:00:00`),
        timeSlot: "10:00 AM",
        totalPrice: 500,
        customerId: cust.user.id,
        providerId: provA.user.id,
        serviceId: svc.id,
      },
    });

    // Adding workDate as holiday without confirmConflicts -> 409
    const conflictRes = await request(app.getHttpServer())
      .put("/api/v1/provider/availability")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        workingHours: {
          [dayKey]: { enabled: true, intervals: [{ start: "09:00 AM", end: "05:00 PM" }] },
        },
        holidayEntries: [{ id: "h-2", startDate: workDate, endDate: workDate }],
      })
      .expect(409);
    expect(conflictRes.body.requiresConfirmation).toBe(true);
    expect(conflictRes.body.conflicts).toHaveLength(1);

    // With confirmConflicts: true -> 200
    const confirmedRes = await request(app.getHttpServer())
      .put("/api/v1/provider/availability")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        workingHours: {
          [dayKey]: { enabled: true, intervals: [{ start: "09:00 AM", end: "05:00 PM" }] },
        },
        holidayEntries: [{ id: "h-2", startDate: workDate, endDate: workDate }],
        confirmConflicts: true,
      })
      .expect(200);
    expect(confirmedRes.body.conflictsPreserved).toBe(1);

    // Verification GET + POST + duplicate PENDING 409
    const verPost = await request(app.getHttpServer())
      .post("/api/v1/provider/verification")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        documentType: "BUSINESS_LICENSE",
        documentUrl: "/api/uploads/verifications/p3c-doc.pdf",
        notes: "License attached",
      })
      .expect(201);
    expect(verPost.body.request.status).toBe("PENDING");

    await request(app.getHttpServer())
      .post("/api/v1/provider/verification")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        documentType: "ID_CARD",
        documentUrl: "/api/uploads/verifications/p3c-doc2.pdf",
      })
      .expect(409);

    const verGet = await request(app.getHttpServer())
      .get("/api/v1/provider/verification")
      .set("Cookie", provA.cookie)
      .expect(200);
    expect(verGet.body.isVerifiedProvider).toBe(false);
    expect(verGet.body.requests).toHaveLength(1);
  });

  it("supports StaffModule lifecycle, isolation, skill ownership, conflicts, session revocation, archival and deletion", async () => {
    const cust = await registerAndLogin("staff-cust", "CUSTOMER");
    const provA = await registerAndLogin("staff-provA", "PROVIDER");
    const provB = await registerAndLogin("staff-provB", "PROVIDER");

    const cat = await prisma.category.create({
      data: { name: "P3C Staff Cat", slug: `p3c-staff-cat-${Date.now()}` },
    });
    const svcA = await prisma.service.create({
      data: {
        title: "ProvA Svc",
        slug: `p3c-svca-${Date.now()}`,
        description: "Provider A service",
        price: 400,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });
    const svcB = await prisma.service.create({
      data: {
        title: "ProvB Svc",
        slug: `p3c-svcb-${Date.now()}`,
        description: "Provider B service",
        price: 400,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: provB.user.id,
        status: "PUBLISHED",
      },
    });

    // Create staff without login account
    const noLoginRes = await request(app.getHttpServer())
      .post("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ name: "Helper One", role: "Assistant" })
      .expect(201);
    const helperId = noLoginRes.body.member.id as string;
    expect(noLoginRes.body.member.userId).toBeNull();

    // Create staff WITH login account
    const staffEmail = `p3c-staff-${Date.now()}@crescent.local`;
    const staffPassword = "StaffPassword123!";
    const withLoginRes = await request(app.getHttpServer())
      .post("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        name: "Tech Two",
        email: staffEmail,
        password: staffPassword,
        role: "Technician",
      })
      .expect(201);
    const techId = withLoginRes.body.member.id as string;
    expect(withLoginRes.body.member.userId).toBeTruthy();

    // Duplicate email under same provider -> 409
    await request(app.getHttpServer())
      .post("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ name: "Dup Tech", email: staffEmail })
      .expect(409);

    // Staff logs in -> valid session
    const staffLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: staffEmail, password: staffPassword })
      .expect(200);
    const staffCookie = extractCookie(staffLogin);
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", staffCookie)
      .expect(200);

    // Staff cannot access /api/v1/staff
    await request(app.getHttpServer())
      .get("/api/v1/staff")
      .set("Cookie", staffCookie)
      .expect(403);

    // Provider A lists & filters; Provider B sees 0
    const listA = await request(app.getHttpServer())
      .get("/api/v1/staff?q=Tech")
      .set("Cookie", provA.cookie)
      .expect(200);
    expect(listA.body.staff).toHaveLength(1);
    expect(listA.body.staff[0].id).toBe(techId);

    const listB = await request(app.getHttpServer())
      .get("/api/v1/staff")
      .set("Cookie", provB.cookie)
      .expect(200);
    expect(listB.body.staff).toHaveLength(0);

    // Cross-provider PATCH / DELETE -> 403
    await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provB.cookie)
      .set("Origin", ORIGIN)
      .send({ id: techId, name: "Hijacked" })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/staff?id=${techId}`)
      .set("Cookie", provB.cookie)
      .set("Origin", ORIGIN)
      .expect(403);

    // Assigning Provider B's serviceId -> 403
    await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ id: techId, serviceIds: [svcB.id] })
      .expect(403);

    // Valid skill + workingHours update, then explicit null workingHours (Prisma.DbNull)
    const leaveDate = futureDateStr(30);
    await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        id: techId,
        serviceIds: [svcA.id],
        workingHours: { mon: { enabled: true, start: "09:00 AM", end: "05:00 PM" } },
        leaveDates: [leaveDate],
      })
      .expect(200);

    const clearedHours = await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ id: techId, workingHours: null })
      .expect(200);
    expect(clearedHours.body.member.workingHours).toBeNull();

    // Active booking assigned to tech -> PATCH isActive: false triggers 409 unless confirmConflicts
    const activeBooking = await prisma.booking.create({
      data: {
        bookingNumber: `P3C-ACT-${Date.now()}`,
        status: "CONFIRMED",
        staffAssignmentStatus: "ASSIGNED",
        staffId: techId,
        startDate: new Date(`${futureDateStr(15)}T10:00:00`),
        timeSlot: "10:00 AM",
        totalPrice: 400,
        customerId: cust.user.id,
        providerId: provA.user.id,
        serviceId: svcA.id,
      },
    });

    const deactConflict = await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ id: techId, isActive: false })
      .expect(409);
    expect(deactConflict.body.requiresConfirmation).toBe(true);

    // Confirm deactivation -> revokes staff session!
    await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ id: techId, isActive: false, confirmConflicts: true })
      .expect(200);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", staffCookie)
      .expect(401);

    // Hard delete helper (no historical bookings) -> archived: false
    const delHelper = await request(app.getHttpServer())
      .delete(`/api/v1/staff?id=${helperId}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .expect(200);
    expect(delHelper.body).toEqual({ ok: true, archived: false });

    // Add a historical COMPLETED booking to techId, then DELETE -> unassigns active booking + archives (archived: true)
    await prisma.booking.create({
      data: {
        bookingNumber: `P3C-HIST-${Date.now()}`,
        status: "COMPLETED",
        staffAssignmentStatus: "COMPLETED",
        staffId: techId,
        startDate: new Date(Date.now() - 86_400_000),
        timeSlot: "10:00 AM",
        totalPrice: 400,
        customerId: cust.user.id,
        providerId: provA.user.id,
        serviceId: svcA.id,
      },
    });

    const delTech = await request(app.getHttpServer())
      .delete(`/api/v1/staff?id=${techId}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .expect(200);
    expect(delTech.body).toEqual({ ok: true, archived: true });

    const reloadedActive = await prisma.booking.findUniqueOrThrow({
      where: { id: activeBooking.id },
    });
    expect(reloadedActive.staffId).toBeNull();
    expect(reloadedActive.staffAssignmentStatus).toBe("NONE");
  });
});
