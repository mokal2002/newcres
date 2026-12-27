import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module";
import { AdminOperationsController } from "./admin-operations.controller";
import { AdminOperationsService } from "./admin-operations.service";

@Module({
  imports: [MailModule],
  controllers: [AdminOperationsController],
  providers: [AdminOperationsService],
})
export class AdminOperationsModule {}
