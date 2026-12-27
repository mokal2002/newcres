import "reflect-metadata";
import cookieParser from "cookie-parser";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { loadApiEnv } from "./config/env";
import { createApiLogger } from "./common/logger";

async function bootstrap() {
  const env = loadApiEnv();
  const log = createApiLogger("bootstrap");

  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: ["error", "warn", "log"],
  });

  app.use(cookieParser());
  app.setGlobalPrefix("api/v1");
  app.enableCors({
    origin: env.corsOrigins,
    credentials: true,
  });

  if (env.enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Crescent API")
      .setDescription("Crescent Service Marketplace REST API (Phase 1 Foundation)")
      .setVersion("1.0")
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document);
  }

  await app.listen(env.API_PORT);
  log.info(
    {
      event: "api_started",
      port: env.API_PORT,
      env: env.NODE_ENV,
      swaggerEnabled: env.enableSwagger,
    },
    `Crescent NestJS API listening on port ${env.API_PORT}`
  );
}

void bootstrap();
