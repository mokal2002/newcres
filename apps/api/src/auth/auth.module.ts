import { Global, Module } from "@nestjs/common";
import { prisma } from "@crescent/db";
import { MailModule } from "../mail/mail.module";
import { AuthController } from "./auth.controller";
import { AuthService, PRISMA_CLIENT } from "./auth.service";
import { JwtSessionGuard } from "./guards/jwt-session.guard";
import { OriginGuard } from "./guards/origin.guard";
import { RolesGuard } from "./guards/roles.guard";
import { RateLimitService } from "./rate-limit.service";

@Global()
@Module({
  imports: [MailModule],
  controllers: [AuthController],
  providers: [
    { provide: PRISMA_CLIENT, useValue: prisma },
    AuthService,
    RateLimitService,
    JwtSessionGuard,
    OriginGuard,
    RolesGuard,
  ],
  exports: [
    PRISMA_CLIENT,
    AuthService,
    RateLimitService,
    JwtSessionGuard,
    OriginGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
