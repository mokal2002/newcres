import { SetMetadata } from "@nestjs/common";

export const REQUIRE_RECENT_2FA_KEY = "require_recent_2fa";
export const RequireRecent2FA = () => SetMetadata(REQUIRE_RECENT_2FA_KEY, true);
