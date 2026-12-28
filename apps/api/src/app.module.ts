import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AddressesModule } from "./addresses/addresses.module";
import { AdminContentModule } from "./admin-content/admin-content.module";
import { AdminDeletionRequestsModule } from "./admin-deletion-requests/admin-deletion-requests.module";
import { AdminFinanceModule } from "./admin-finance/admin-finance.module";
import { AdminOperationsModule } from "./admin-operations/admin-operations.module";
import { AdminOversightModule } from "./admin-oversight/admin-oversight.module";
import { AdminRolesModule } from "./admin-roles/admin-roles.module";
import { AdminSettingsModule } from "./admin-settings/admin-settings.module";
import { AdminSystemModule } from "./admin-system/admin-system.module";
import { AdminUsersModule } from "./admin-users/admin-users.module";
import { AuthModule } from "./auth/auth.module";
import { BookingsModule } from "./bookings/bookings.module";
import { JsonParseExceptionFilter } from "./auth/filters/json-parse.filter";
import { CategoriesModule } from "./categories/categories.module";
import { EngagementModule } from "./engagement/engagement.module";
import { HealthModule } from "./health/health.module";
import { MessagingModule } from "./messaging/messaging.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { OffersModule } from "./offers/offers.module";
import { PaymentsModule } from "./payments/payments.module";
import { PayoutsModule } from "./payouts/payouts.module";
import { ProviderModule } from "./provider/provider.module";
import { PublicModule } from "./public/public.module";
import { RefundsModule } from "./refunds/refunds.module";
import { ReviewsModule } from "./reviews/reviews.module";
import { ServicesModule } from "./services/services.module";
import { StaffModule } from "./staff/staff.module";
import { UploadsModule } from "./uploads/uploads.module";
import { RequestIdMiddleware } from "./common/request-id.middleware";

@Module({
  imports: [
    HealthModule,
    AuthModule,
    AddressesModule,
    EngagementModule,
    CategoriesModule,
    ServicesModule,
    OffersModule,
    ProviderModule,
    PublicModule,
    StaffModule,
    BookingsModule,
    NotificationsModule,
    MessagingModule,
    ReviewsModule,
    UploadsModule,
    PayoutsModule,
    RefundsModule,
    PaymentsModule,
    AdminOversightModule,
    AdminContentModule,
    AdminOperationsModule,
    AdminUsersModule,
    AdminDeletionRequestsModule,
    AdminRolesModule,
    AdminSettingsModule,
    AdminSystemModule,
    AdminFinanceModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: JsonParseExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes("{*path}");
  }
}
