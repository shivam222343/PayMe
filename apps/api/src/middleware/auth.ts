import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole } from '@payme/types';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/AppError';

export interface AuthContext {
  userId: string;
  role: UserRole;
  merchantId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface AccessJwtPayload {
  sub: string;
  role: UserRole;
  merchantId: string | null;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHORIZED', 'Missing or invalid Authorization header'));
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessJwtPayload;
    req.auth = {
      userId: decoded.sub,
      role: decoded.role,
      merchantId: decoded.merchantId ?? null,
    };
    next();
  } catch {
    next(new AppError(401, 'TOKEN_EXPIRED_OR_INVALID', 'Access token is invalid or expired'));
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.auth.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this resource'));
      return;
    }
    next();
  };
}

export async function requireMerchant(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.auth) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
  }

  if (req.auth.merchantId) {
    next();
    return;
  }

  try {
    const merchant = await prisma.merchant.findUnique({
      where: { userId: req.auth.userId },
      select: { id: true },
    });

    if (!merchant) {
      next(new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Complete merchant profile setup first'));
      return;
    }

    req.auth.merchantId = merchant.id;
    next();
  } catch (err) {
    next(err);
  }
}
