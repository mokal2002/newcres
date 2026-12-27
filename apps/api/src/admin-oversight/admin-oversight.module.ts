import { Module } from "@nestjs/common";
import { AdminOversightController } from "./admin-oversight.controller";
import { AdminOversightService } from "./admin-oversight.service";

@Module({
  controllers: [AdminOversightController],
  providers: [AdminOversightService],
})
export class AdminOversightModule {}
