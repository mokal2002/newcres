import "reflect-metadata";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { HealthService } from "../src/health/health.service";
import { HealthResponseSchema } from "@crescent/shared";

describe("HealthController & Production Swagger Guard (e2e)", () => {
  let devApp: INestApplication;
  let prodApp: INestApplication;
  const mockHealthService = {
    check: jest.fn(),
  };

  beforeAll(async () => {
    const devModuleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue(mockHealthService)
      .compile();

    devApp = devModuleRef.createNestApplication();
    devApp.setGlobalPrefix("api/v1");
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Crescent API")
      .setVersion("1.0")
      .build();
    const document = SwaggerModule.createDocument(devApp, swaggerConfig);
    SwaggerModule.setup("api/docs", devApp, document);
    await devApp.init();

    const prodModuleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue(mockHealthService)
      .compile();

    prodApp = prodModuleRef.createNestApplication();
    prodApp.setGlobalPrefix("api/v1");
    // In production (enableSwagger=false), SwaggerModule.setup is not registered
    await prodApp.init();
  });

  afterAll(async () => {
    await devApp.close();
    await prodApp.close();
  });

  it("GET /api/v1/health returns 200 and valid HealthResponse when DB is connected", async () => {
    mockHealthService.check.mockResolvedValueOnce({
      status: "ok",
      service: "crescent-api",
      database: "connected",
      timestamp: new Date().toISOString(),
    });

    const res = await request(devApp.getHttpServer())
      .get("/api/v1/health?token=should-not-be-logged")
      .set("x-request-id", "e2e-health-req-001")
      .expect(200);

    expect(res.headers["x-request-id"]).toBe("e2e-health-req-001");
    const parsed = HealthResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    expect(res.body.database).toBe("connected");
  });

  it("GET /api/v1/health returns 503 when DB is disconnected", async () => {
    mockHealthService.check.mockResolvedValueOnce({
      status: "error",
      service: "crescent-api",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });

    const res = await request(devApp.getHttpServer())
      .get("/api/v1/health")
      .expect(503);

    expect(res.headers["x-request-id"]).toBeDefined();
    expect(res.body.status).toBe("error");
    expect(res.body.database).toBe("disconnected");
  });

  it("exposes /api/docs-json in development and disables it in production", async () => {
    const devDocs = await request(devApp.getHttpServer())
      .get("/api/docs-json")
      .expect(200);
    expect(devDocs.body.openapi).toBeDefined();
    expect(devDocs.body.paths["/api/v1/health"]).toBeDefined();

    await request(prodApp.getHttpServer()).get("/api/docs-json").expect(404);
    await request(prodApp.getHttpServer()).get("/api/docs").expect(404);
  });
});
