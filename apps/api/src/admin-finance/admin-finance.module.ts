import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { PayoutsModule } from "../payouts/payouts.module";
import { AdminFinanceController } from "./admin-finance.controller";
import { AdminFinanceService } from "./admin-finance.service";

@Module({
  imports: [PaymentsModule, PayoutsModule],
  controllers: [AdminFinanceController],
  providers: [AdminFinanceService],
})
export class AdminFinanceModule {}
