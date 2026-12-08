import { NextFunction, Request, Response } from 'express';
import {
  configureMerchantPaymentAccount,
  createMerchantProfile,
  getMerchantPaymentAccounts,
  getMerchantProfile,
  updateMerchantProfile,
} from '../services/merchant.service';
import {
  clearMerchantGroqApiKey,
  getMerchantGroqSettings,
  setMerchantGroqApiKey,
} from '../services/voiceSettings.service';
import { AppError } from '../utils/AppError';

export async function createMerchantController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    const merchant = await createMerchantProfile(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: merchant });
  } catch (err) {
    next(err);
  }
}

export async function getMerchantProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth?.merchantId) throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    const merchant = await getMerchantProfile(req.auth.merchantId);
    res.json({ success: true, data: merchant });
  } catch (err) {
    next(err);
  }
}

export async function updateMerchantProfileController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth?.merchantId) throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    const merchant = await updateMerchantProfile(req.auth.userId, req.auth.merchantId, req.body);
    res.json({ success: true, data: merchant });
  } catch (err) {
    next(err);
  }
}

export async function getPaymentAccountsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth?.merchantId) throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    const accounts = await getMerchantPaymentAccounts(req.auth.merchantId);
    res.json({ success: true, data: accounts });
  } catch (err) {
    next(err);
  }
}

export async function configurePaymentAccountController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth?.merchantId) throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    const account = await configureMerchantPaymentAccount(
      req.auth.userId,
      req.auth.merchantId,
      req.body,
    );
    res.status(201).json({ success: true, data: account });
  } catch (err) {
    next(err);
  }
}

export async function getMerchantVoiceSettingsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth?.merchantId) {
      throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    }
    const data = await getMerchantGroqSettings(req.auth.merchantId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function setMerchantVoiceSettingsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth?.merchantId) {
      throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    }
    const data = await setMerchantGroqApiKey(
      req.auth.userId,
      req.auth.merchantId,
      req.body.apiKey,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function clearMerchantVoiceSettingsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth?.merchantId) {
      throw new AppError(403, 'MERCHANT_PROFILE_REQUIRED', 'Merchant profile required');
    }
    const data = await clearMerchantGroqApiKey(req.auth.userId, req.auth.merchantId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
