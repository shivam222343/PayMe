import { SupportedLanguage } from '@payme/types';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/AppError';
import { recordAuditLog } from '../utils/audit';
import { deleteEphemeralValue, getEphemeralValue, setEphemeralValue } from '../utils/cache';

const MERCHANT_CACHE_TTL_SECONDS = 60;

export async function createMerchantProfile(
  userId: string,
  input: {
    businessName: string;
    businessCategory: string;
    address: string;
    preferredLanguage?: SupportedLanguage;
  },
) {
  const existing = await prisma.merchant.findUnique({ where: { userId } });
  if (existing) {
    throw new AppError(409, 'MERCHANT_ALREADY_EXISTS', 'Merchant profile already exists for this user');
  }

  const merchant = await prisma.$transaction(async (tx) => {
    if (input.preferredLanguage) {
      await tx.user.update({
        where: { id: userId },
        data: { preferredLanguage: input.preferredLanguage },
      });
    }

    return tx.merchant.create({
      data: {
        userId,
        businessName: input.businessName.trim(),
        businessCategory: input.businessCategory.trim(),
        address: input.address.trim(),
        merchantStatus: 'PENDING_SETUP',
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            preferredLanguage: true,
          },
        },
        paymentAccounts: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
  });

  await recordAuditLog({
    userId,
    merchantId: merchant.id,
    action: 'MERCHANT_PROFILE_CREATED',
    entityType: 'Merchant',
    entityId: merchant.id,
  });

  return merchant;
}

export async function getMerchantProfile(merchantId: string) {
  const cacheKey = `merchant:cache:${merchantId}`;
  const cached = await getEphemeralValue(cacheKey);
  if (cached) {
    return JSON.parse(cached);
  }

  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          preferredLanguage: true,
        },
      },
      paymentAccounts: {
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!merchant) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant profile not found');
  }

  await setEphemeralValue(cacheKey, JSON.stringify(merchant), MERCHANT_CACHE_TTL_SECONDS);
  return merchant;
}

export async function updateMerchantProfile(
  userId: string,
  merchantId: string,
  input: {
    businessName?: string;
    businessCategory?: string;
    address?: string;
    preferredLanguage?: SupportedLanguage;
  },
) {
  const updated = await prisma.$transaction(async (tx) => {
    if (input.preferredLanguage) {
      await tx.user.update({
        where: { id: userId },
        data: { preferredLanguage: input.preferredLanguage },
      });
    }

    return tx.merchant.update({
      where: { id: merchantId },
      data: {
        ...(input.businessName !== undefined ? { businessName: input.businessName.trim() } : {}),
        ...(input.businessCategory !== undefined
          ? { businessCategory: input.businessCategory.trim() }
          : {}),
        ...(input.address !== undefined ? { address: input.address.trim() } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            preferredLanguage: true,
          },
        },
        paymentAccounts: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
  });

  await deleteEphemeralValue(`merchant:cache:${merchantId}`);

  await recordAuditLog({
    userId,
    merchantId,
    action: 'MERCHANT_PROFILE_UPDATED',
    entityType: 'Merchant',
    entityId: merchantId,
    metadata: { fields: Object.keys(input) },
  });

  return updated;
}

export async function getMerchantPaymentAccounts(merchantId: string) {
  return prisma.merchantPaymentAccount.findMany({
    where: { merchantId },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      merchantId: true,
      provider: true,
      providerMerchantReference: true,
      upiId: true,
      verificationStatus: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

export async function configureMerchantPaymentAccount(
  userId: string,
  merchantId: string,
  input: {
    upiId: string;
    provider: string;
    providerMerchantReference?: string;
  },
) {
  const account = await prisma.$transaction(async (tx) => {
    await tx.merchantPaymentAccount.updateMany({
      where: { merchantId, isActive: true },
      data: { isActive: false },
    });

    const created = await tx.merchantPaymentAccount.create({
      data: {
        merchantId,
        upiId: input.upiId.trim().toLowerCase(),
        provider: input.provider.trim(),
        providerMerchantReference: input.providerMerchantReference?.trim() || null,
        // Never mark arbitrary entered UPI IDs as bank-verified
        verificationStatus: 'UNVERIFIED',
        isActive: true,
      },
    });

    await tx.merchant.update({
      where: { id: merchantId },
      data: { merchantStatus: 'ACTIVE' },
    });

    return created;
  });

  await deleteEphemeralValue(`merchant:cache:${merchantId}`);

  await recordAuditLog({
    userId,
    merchantId,
    action: 'PAYMENT_ACCOUNT_CONFIGURED',
    entityType: 'MerchantPaymentAccount',
    entityId: account.id,
    metadata: { provider: account.provider, verificationStatus: account.verificationStatus },
  });

  return account;
}
