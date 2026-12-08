import { Router } from 'express';
import { z } from 'zod';
import {
  configurePaymentAccountSchema,
  createMerchantSchema,
  updateMerchantSchema,
} from '@payme/validation';
import {
  clearMerchantVoiceSettingsController,
  configurePaymentAccountController,
  createMerchantController,
  getMerchantProfileController,
  getMerchantVoiceSettingsController,
  getPaymentAccountsController,
  setMerchantVoiceSettingsController,
  updateMerchantProfileController,
} from '../controllers/merchant.controller';
import { authenticate, requireMerchant } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

export const merchantRouter = Router();

merchantRouter.use(authenticate);

merchantRouter.post('/', validateBody(createMerchantSchema), createMerchantController);
merchantRouter.get('/profile', requireMerchant, getMerchantProfileController);
merchantRouter.patch(
  '/profile',
  requireMerchant,
  validateBody(updateMerchantSchema),
  updateMerchantProfileController,
);
merchantRouter.get('/payment-account', requireMerchant, getPaymentAccountsController);
merchantRouter.post(
  '/payment-account',
  requireMerchant,
  validateBody(configurePaymentAccountSchema),
  configurePaymentAccountController,
);
merchantRouter.get('/voice-settings', requireMerchant, getMerchantVoiceSettingsController);
merchantRouter.put(
  '/voice-settings',
  requireMerchant,
  validateBody(z.object({ apiKey: z.string().trim().min(10).max(300) })),
  setMerchantVoiceSettingsController,
);
merchantRouter.delete('/voice-settings', requireMerchant, clearMerchantVoiceSettingsController);
