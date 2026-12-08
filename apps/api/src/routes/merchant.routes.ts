import { Router } from 'express';
import {
  configurePaymentAccountSchema,
  createMerchantSchema,
  updateMerchantSchema,
} from '@payme/validation';
import {
  configurePaymentAccountController,
  createMerchantController,
  getMerchantProfileController,
  getPaymentAccountsController,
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
