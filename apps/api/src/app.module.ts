import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AuthModule } from "./auth/auth.module";
import { JsonParseExceptionFilter } from "./auth/filters/json-parse.filter";
import { HealthModule } from "./health/health.module";
import { RequestIdMiddleware } from "./common/request-id.middleware";

@Module({
  imports: [HealthModule, AuthModule],
  providers: [{ provide: APP_FILTER, useClass: JsonParseExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes("{*path}");
  }
}
