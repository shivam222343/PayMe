import { NextFunction, Request, Response } from 'express';
import {
  getAuthenticatedProfile,
  loginUser,
  logoutUser,
  registerMerchantUser,
  resendVerificationOtp,
  rotateRefreshToken,
  verifyUserOtp,
} from '../services/auth.service';
import { AppError } from '../utils/AppError';

export async function registerController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await registerMerchantUser(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function resendOtpController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await resendVerificationOtp(req.body.phone);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function verifyOtpController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await verifyUserOtp(req.body.phone, req.body.otp);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function loginController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await loginUser(req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function refreshController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await rotateRefreshToken(req.body.refreshToken);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function logoutController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }
    await logoutUser(req.auth.userId, req.body?.refreshToken);
    res.json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
}

export async function meController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }
    const result = await getAuthenticatedProfile(req.auth.userId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
