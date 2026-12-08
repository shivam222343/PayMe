import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { normalizeIndianPhone } from '@payme/shared';
import { AuthTokens, AuthenticatedUser, SupportedLanguage, UserRole } from '@payme/types';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { getOtpProvider } from '../integrations/otp/OtpProvider';
import { AppError } from '../utils/AppError';
import { recordAuditLog } from '../utils/audit';
import {
  deleteEphemeralValue,
  getEphemeralValue,
  incrementCounterWithTtl,
  setEphemeralValue,
} from '../utils/cache';

const BCRYPT_ROUNDS = 12;
const OTP_TTL_SECONDS = 300;
const MAX_OTP_ATTEMPTS = 5;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_SECONDS = 900;

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function hashOtp(phone: string, otp: string): string {
  return crypto.createHash('sha256').update(`${phone}:${otp}:${env.JWT_ACCESS_SECRET}`).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseRefreshExpiryDate(): Date {
  // Default 7 days if JWT_REFRESH_EXPIRES_IN is e.g. "7d"
  const match = /^(\d+)([dhm])$/.exec(env.JWT_REFRESH_EXPIRES_IN.trim());
  const now = Date.now();
  if (!match) return new Date(now + 7 * 24 * 60 * 60 * 1000);
  const amount = Number.parseInt(match[1] ?? '7', 10);
  const unit = match[2];
  const multiplier =
    unit === 'd' ? 24 * 60 * 60 * 1000 : unit === 'h' ? 60 * 60 * 1000 : 60 * 1000;
  return new Date(now + amount * multiplier);
}

function signAccessToken(user: {
  id: string;
  role: UserRole;
  merchantId: string | null;
}): string {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      merchantId: user.merchantId,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

async function issueTokenPair(user: {
  id: string;
  role: UserRole;
  merchantId: string | null;
}): Promise<AuthTokens> {
  const accessToken = signAccessToken(user);
  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(rawRefreshToken);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt: parseRefreshExpiryDate(),
    },
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  };
}

async function generateAndSendOtp(phone: string) {
  const otp = String(crypto.randomInt(100000, 1000000));
  const otpDigest = hashOtp(phone, otp);
  await setEphemeralValue(`otp:${phone}`, otpDigest, OTP_TTL_SECONDS);
  await deleteEphemeralValue(`otp:attempts:${phone}`);
  const provider = getOtpProvider();
  return provider.sendOtp(phone, otp);
}

export async function registerMerchantUser(input: {
  name: string;
  phone: string;
  email?: string;
  password: string;
  preferredLanguage: SupportedLanguage;
}) {
  const phone = normalizeIndianPhone(input.phone);
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ phone }, ...(email ? [{ email }] : [])],
    },
  });

  if (existing) {
    throw new AppError(409, 'USER_ALREADY_EXISTS', 'An account with this phone or email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      phone,
      email,
      passwordHash,
      role: 'MERCHANT',
      preferredLanguage: input.preferredLanguage,
      isVerified: false,
    },
  });

  await recordAuditLog({
    userId: user.id,
    action: 'USER_REGISTERED',
    entityType: 'User',
    entityId: user.id,
    metadata: { preferredLanguage: user.preferredLanguage },
  });

  const otpDispatch = await generateAndSendOtp(phone);

  return {
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      preferredLanguage: user.preferredLanguage,
      isVerified: user.isVerified,
    },
    requiresOtpVerification: true,
    otpProvider: otpDispatch.provider,
    ...(otpDispatch.devOnlyPreview ? { devOtpPreview: otpDispatch.devOnlyPreview } : {}),
  };
}

export async function resendVerificationOtp(rawPhone: string) {
  const phone = normalizeIndianPhone(rawPhone);
  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'No account found for this mobile number');
  }
  if (user.isVerified) {
    throw new AppError(400, 'ALREADY_VERIFIED', 'Account is already verified');
  }

  const resendCount = await incrementCounterWithTtl(`otp:resend:${phone}`, LOGIN_LOCK_SECONDS);
  if (resendCount > 4) {
    throw new AppError(429, 'OTP_RESEND_LIMIT', 'Too many OTP requests. Please wait 15 minutes.');
  }

  const otpDispatch = await generateAndSendOtp(phone);
  return {
    sent: otpDispatch.delivered,
    otpProvider: otpDispatch.provider,
    ...(otpDispatch.devOnlyPreview ? { devOtpPreview: otpDispatch.devOnlyPreview } : {}),
  };
}

export async function verifyUserOtp(rawPhone: string, otp: string) {
  const phone = normalizeIndianPhone(rawPhone);
  const user = await prisma.user.findUnique({
    where: { phone },
    include: { merchant: { select: { id: true } } },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Account not found');
  }

  const attempts = await incrementCounterWithTtl(`otp:attempts:${phone}`, OTP_TTL_SECONDS);
  if (attempts > MAX_OTP_ATTEMPTS) {
    await deleteEphemeralValue(`otp:${phone}`);
    throw new AppError(429, 'OTP_ATTEMPTS_EXCEEDED', 'Too many invalid OTP attempts. Request a new OTP.');
  }

  const storedDigest = await getEphemeralValue(`otp:${phone}`);
  if (!storedDigest) {
    throw new AppError(400, 'OTP_EXPIRED', 'OTP has expired or was not requested');
  }

  const candidateDigest = hashOtp(phone, otp);
  if (!safeEqualHex(storedDigest, candidateDigest)) {
    throw new AppError(400, 'INVALID_OTP', 'Invalid verification code');
  }

  await deleteEphemeralValue(`otp:${phone}`);
  await deleteEphemeralValue(`otp:attempts:${phone}`);

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { isVerified: true },
    include: { merchant: { select: { id: true } } },
  });

  const merchantId = updatedUser.merchant?.id ?? null;
  const tokens = await issueTokenPair({
    id: updatedUser.id,
    role: updatedUser.role,
    merchantId,
  });

  await recordAuditLog({
    userId: updatedUser.id,
    merchantId,
    action: 'USER_OTP_VERIFIED',
    entityType: 'User',
    entityId: updatedUser.id,
  });

  return {
    user: toAuthenticatedUser(updatedUser, merchantId),
    tokens,
  };
}

export async function loginUser(input: { phone?: string; email?: string; password: string }) {
  const normalizedPhone = input.phone ? normalizeIndianPhone(input.phone) : undefined;
  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : undefined;
  const identifier = normalizedPhone ?? normalizedEmail ?? 'unknown';

  const failKey = `login:fail:${identifier}`;
  const currentFails = await getEphemeralValue(failKey);
  if (currentFails && Number.parseInt(currentFails, 10) >= MAX_LOGIN_FAILURES) {
    throw new AppError(
      429,
      'ACCOUNT_LOCKED_TEMPORARILY',
      'Too many failed login attempts. Try again in 15 minutes.',
    );
  }

  const user = await prisma.user.findFirst({
    where: normalizedPhone ? { phone: normalizedPhone } : { email: normalizedEmail },
    include: { merchant: { select: { id: true } } },
  });

  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    await incrementCounterWithTtl(failKey, LOGIN_LOCK_SECONDS);
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  await deleteEphemeralValue(failKey);

  if (!user.isVerified) {
    const otpDispatch = await generateAndSendOtp(user.phone);
    throw new AppError(403, 'VERIFICATION_REQUIRED', 'Please verify your mobile number via OTP', {
      requiresOtp: true,
      phone: user.phone,
      ...(otpDispatch.devOnlyPreview ? { devOtpPreview: otpDispatch.devOnlyPreview } : {}),
    });
  }

  const merchantId = user.merchant?.id ?? null;
  const tokens = await issueTokenPair({
    id: user.id,
    role: user.role,
    merchantId,
  });

  await recordAuditLog({
    userId: user.id,
    merchantId,
    action: 'USER_LOGIN',
    entityType: 'User',
    entityId: user.id,
  });

  return {
    user: toAuthenticatedUser(user, merchantId),
    tokens,
  };
}

export async function rotateRefreshToken(rawRefreshToken: string) {
  const tokenHash = hashToken(rawRefreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: { merchant: { select: { id: true } } },
      },
    },
  });

  if (!stored) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
  }

  if (stored.revokedAt) {
    // Reuse detection: revoke all tokens for this user immediately
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      userId: stored.userId,
      merchantId: stored.user.merchant?.id ?? null,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      entityType: 'RefreshToken',
      entityId: stored.id,
    });
    throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Session compromised; please sign in again');
  }

  if (stored.expiresAt <= new Date()) {
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
  }

  const merchantId = stored.user.merchant?.id ?? null;
  const newRawRefreshToken = crypto.randomBytes(48).toString('hex');
  const newTokenHash = hashToken(newRawRefreshToken);

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    }),
    prisma.refreshToken.create({
      data: {
        userId: stored.userId,
        tokenHash: newTokenHash,
        expiresAt: parseRefreshExpiryDate(),
      },
    }),
  ]);

  const accessToken = signAccessToken({
    id: stored.user.id,
    role: stored.user.role,
    merchantId,
  });

  return {
    user: toAuthenticatedUser(stored.user, merchantId),
    tokens: {
      accessToken,
      refreshToken: newRawRefreshToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    },
  };
}

export async function logoutUser(userId: string, rawRefreshToken?: string) {
  if (rawRefreshToken) {
    const tokenHash = hashToken(rawRefreshToken);
    await prisma.refreshToken.updateMany({
      where: { userId, tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } else {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await recordAuditLog({
    userId,
    action: 'USER_LOGOUT',
    entityType: 'User',
    entityId: userId,
  });
}

export async function getAuthenticatedProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      merchant: {
        include: {
          paymentAccounts: {
            where: { isActive: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const merchantId = user.merchant?.id ?? null;
  return {
    user: toAuthenticatedUser(user, merchantId),
    merchant: user.merchant
      ? {
          id: user.merchant.id,
          businessName: user.merchant.businessName,
          businessCategory: user.merchant.businessCategory,
          address: user.merchant.address,
          merchantStatus: user.merchant.merchantStatus,
          activePaymentAccount: user.merchant.paymentAccounts[0] ?? null,
        }
      : null,
  };
}

export async function getAdminBootstrapStatus() {
  const adminCount = await prisma.user.count({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
  });
  return { needsAdminSetup: adminCount === 0 };
}

export async function bootstrapSuperAdminUser(input: {
  name: string;
  phone: string;
  email?: string;
  password: string;
}) {
  const phone = normalizeIndianPhone(input.phone);
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  const user = await prisma.$transaction(async (tx) => {
    const existingAdminCount = await tx.user.count({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
    });
    if (existingAdminCount > 0) {
      throw new AppError(
        409,
        'ADMIN_ALREADY_EXISTS',
        'An admin account already exists. Please sign in instead.',
      );
    }

    const existingContact = await tx.user.findFirst({
      where: {
        OR: [{ phone }, ...(email ? [{ email }] : [])],
      },
    });
    if (existingContact) {
      throw new AppError(
        409,
        'USER_ALREADY_EXISTS',
        'Phone or email is already in use by another account.',
      );
    }

    return tx.user.create({
      data: {
        name: input.name.trim(),
        phone,
        email,
        passwordHash,
        role: 'SUPER_ADMIN',
        preferredLanguage: 'EN',
        isVerified: true,
      },
    });
  });

  const tokens = await issueTokenPair({
    id: user.id,
    role: user.role,
    merchantId: null,
  });

  await recordAuditLog({
    userId: user.id,
    action: 'ADMIN_BOOTSTRAP_CREATED',
    entityType: 'User',
    entityId: user.id,
  });

  return {
    user: toAuthenticatedUser(user, null),
    tokens,
  };
}

export async function loginAdminUser(input: {
  phone?: string;
  email?: string;
  password: string;
}) {
  const result = await loginUser(input);
  if (result.user.role !== 'ADMIN' && result.user.role !== 'SUPER_ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Admin console access requires an ADMIN or SUPER_ADMIN role.');
  }
  return result;
}

function toAuthenticatedUser(
  user: {
    id: string;
    name: string;
    email: string | null;
    phone: string;
    role: UserRole;
    preferredLanguage: SupportedLanguage;
    isVerified: boolean;
  },
  merchantId: string | null,
): AuthenticatedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    preferredLanguage: user.preferredLanguage,
    isVerified: user.isVerified,
    merchantId,
  };
}
