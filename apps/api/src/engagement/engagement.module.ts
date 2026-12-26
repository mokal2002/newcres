import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module";
import { AccountDeletionController } from "./account-deletion.controller";
import { ContactController } from "./contact.controller";
import { EngagementService } from "./engagement.service";
import { FavoritesController } from "./favorites.controller";
import { NewsletterController } from "./newsletter.controller";

@Module({
  imports: [MailModule],
  controllers: [
    AccountDeletionController,
    FavoritesController,
    ContactController,
    NewsletterController,
  ],
  providers: [EngagementService],
  exports: [EngagementService],
})
export class EngagementModule {}
