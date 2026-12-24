-- Invalidate any legacy plaintext reset tokens so only SHA-256 hashed tokens are accepted
UPDATE "User" SET "resetToken" = NULL, "resetTokenExpiry" = NULL WHERE "resetToken" IS NOT NULL;

-- CreateIndex
CREATE INDEX "User_resetToken_idx" ON "User"("resetToken");
