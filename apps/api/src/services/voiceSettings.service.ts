import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/AppError';
import { recordAuditLog } from '../utils/audit';
import { deleteEphemeralValue } from '../utils/cache';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/secretCrypto';

export const ADMIN_ANDROID_GROQ_KEY = 'ANDROID_GROQ_API_KEY';

function getEnvSttKey(): string {
  return (
    env.AI_PROVIDER_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();
}

export interface AdminVoiceSettingsDto {
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
  envFallbackConfigured: boolean;
}

export interface MerchantVoiceSettingsDto {
  hasCustomKey: boolean;
  maskedCustomKey: string | null;
  adminKeyConfigured: boolean;
  envFallbackConfigured: boolean;
  effectiveSource: 'MERCHANT' | 'ADMIN' | 'ENV' | 'NONE';
}

export async function getAdminGroqSettings(): Promise<AdminVoiceSettingsDto> {
  const row = await prisma.platformSetting.findUnique({
    where: { key: ADMIN_ANDROID_GROQ_KEY },
  });

  const decrypted = row ? decryptSecret(row.valueEncrypted) : null;
  return {
    configured: Boolean(decrypted),
    maskedKey: decrypted ? maskSecret(decrypted) : null,
    updatedAt: row ? row.updatedAt.toISOString() : null,
    envFallbackConfigured: Boolean(getEnvSttKey()),
  };
}

export async function setAdminGroqApiKey(
  adminUserId: string,
  rawApiKey: string,
): Promise<AdminVoiceSettingsDto> {
  const apiKey = rawApiKey.trim();
  if (apiKey.length < 10) {
    throw new AppError(400, 'INVALID_API_KEY', 'Enter a valid Groq API key.');
  }

  const encrypted = encryptSecret(apiKey);
  await prisma.platformSetting.upsert({
    where: { key: ADMIN_ANDROID_GROQ_KEY },
    create: { key: ADMIN_ANDROID_GROQ_KEY, valueEncrypted: encrypted },
    update: { valueEncrypted: encrypted },
  });

  await recordAuditLog({
    userId: adminUserId,
    action: 'ADMIN_GROQ_KEY_UPDATED',
    entityType: 'PlatformSetting',
    entityId: ADMIN_ANDROID_GROQ_KEY,
    metadata: { maskedKey: maskSecret(apiKey) },
  });

  return getAdminGroqSettings();
}

export async function clearAdminGroqApiKey(adminUserId: string): Promise<AdminVoiceSettingsDto> {
  await prisma.platformSetting.deleteMany({
    where: { key: ADMIN_ANDROID_GROQ_KEY },
  });

  await recordAuditLog({
    userId: adminUserId,
    action: 'ADMIN_GROQ_KEY_CLEARED',
    entityType: 'PlatformSetting',
    entityId: ADMIN_ANDROID_GROQ_KEY,
  });

  return getAdminGroqSettings();
}

export async function getMerchantGroqSettings(
  merchantId: string,
): Promise<MerchantVoiceSettingsDto> {
  const [merchant, adminRow] = await Promise.all([
    prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { groqApiKeyEncrypted: true },
    }),
    prisma.platformSetting.findUnique({
      where: { key: ADMIN_ANDROID_GROQ_KEY },
      select: { valueEncrypted: true },
    }),
  ]);

  if (!merchant) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant profile not found');
  }

  const merchantKey = merchant.groqApiKeyEncrypted
    ? decryptSecret(merchant.groqApiKeyEncrypted)
    : null;
  const adminKey = adminRow ? decryptSecret(adminRow.valueEncrypted) : null;
  const envConfigured = Boolean(getEnvSttKey());

  const effectiveSource: MerchantVoiceSettingsDto['effectiveSource'] = merchantKey
    ? 'MERCHANT'
    : adminKey
      ? 'ADMIN'
      : envConfigured
        ? 'ENV'
        : 'NONE';

  return {
    hasCustomKey: Boolean(merchantKey),
    maskedCustomKey: merchantKey ? maskSecret(merchantKey) : null,
    adminKeyConfigured: Boolean(adminKey),
    envFallbackConfigured: envConfigured,
    effectiveSource,
  };
}

export async function setMerchantGroqApiKey(
  userId: string,
  merchantId: string,
  rawApiKey: string,
): Promise<MerchantVoiceSettingsDto> {
  const apiKey = rawApiKey.trim();
  if (apiKey.length < 10) {
    throw new AppError(400, 'INVALID_API_KEY', 'Enter a valid Groq API key.');
  }

  await prisma.merchant.update({
    where: { id: merchantId },
    data: { groqApiKeyEncrypted: encryptSecret(apiKey) },
  });

  await deleteEphemeralValue(`merchant:cache:${merchantId}`);

  await recordAuditLog({
    userId,
    merchantId,
    action: 'MERCHANT_GROQ_KEY_UPDATED',
    entityType: 'Merchant',
    entityId: merchantId,
    metadata: { maskedKey: maskSecret(apiKey) },
  });

  return getMerchantGroqSettings(merchantId);
}

export async function clearMerchantGroqApiKey(
  userId: string,
  merchantId: string,
): Promise<MerchantVoiceSettingsDto> {
  await prisma.merchant.update({
    where: { id: merchantId },
    data: { groqApiKeyEncrypted: null },
  });

  await deleteEphemeralValue(`merchant:cache:${merchantId}`);

  await recordAuditLog({
    userId,
    merchantId,
    action: 'MERCHANT_GROQ_KEY_CLEARED',
    entityType: 'Merchant',
    entityId: merchantId,
  });

  return getMerchantGroqSettings(merchantId);
}

export async function resolveEffectiveAndroidSttKey(merchantId?: string): Promise<{
  apiKey: string;
  source: 'MERCHANT' | 'ADMIN';
} | null> {
  if (merchantId) {
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { groqApiKeyEncrypted: true },
    });
    const merchantKey = merchant?.groqApiKeyEncrypted
      ? decryptSecret(merchant.groqApiKeyEncrypted)
      : null;
    if (merchantKey) {
      return { apiKey: merchantKey, source: 'MERCHANT' };
    }
  }

  const adminRow = await prisma.platformSetting.findUnique({
    where: { key: ADMIN_ANDROID_GROQ_KEY },
    select: { valueEncrypted: true },
  });
  const adminKey = adminRow ? decryptSecret(adminRow.valueEncrypted) : null;
  if (adminKey) {
    return { apiKey: adminKey, source: 'ADMIN' };
  }

  return null;
}
