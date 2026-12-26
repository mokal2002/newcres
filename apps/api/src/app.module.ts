import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AddressesModule } from "./addresses/addresses.module";
import { AuthModule } from "./auth/auth.module";
import { JsonParseExceptionFilter } from "./auth/filters/json-parse.filter";
import { EngagementModule } from "./engagement/engagement.module";
import { HealthModule } from "./health/health.module";
import { RequestIdMiddleware } from "./common/request-id.middleware";

@Module({
  imports: [HealthModule, AuthModule, AddressesModule, EngagementModule],
  providers: [{ provide: APP_FILTER, useClass: JsonParseExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes("{*path}");
  }
}
