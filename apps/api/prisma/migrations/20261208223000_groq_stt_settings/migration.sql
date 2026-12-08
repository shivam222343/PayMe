-- Add merchant optional encrypted Groq API key for Android STT and global platform settings
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "groqApiKeyEncrypted" TEXT;

CREATE TABLE IF NOT EXISTS "PlatformSetting" (
    "key" TEXT NOT NULL,
    "valueEncrypted" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);
