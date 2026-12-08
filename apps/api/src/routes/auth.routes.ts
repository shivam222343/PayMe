import { Router } from 'express';
import { z } from 'zod';
import {
  indianPhoneSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  verifyOtpSchema,
} from '@payme/validation';
import {
  loginController,
  logoutController,
  meController,
  refreshController,
  registerController,
  resendOtpController,
  verifyOtpController,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimiter';
import { validateBody } from '../middleware/validate';

export const authRouter = Router();

authRouter.post('/register', authRateLimiter, validateBody(registerSchema), registerController);
authRouter.post(
  '/resend-otp',
  authRateLimiter,
  validateBody(z.object({ phone: indianPhoneSchema })),
  resendOtpController,
);
authRouter.post('/verify-otp', authRateLimiter, validateBody(verifyOtpSchema), verifyOtpController);
authRouter.post('/login', authRateLimiter, validateBody(loginSchema), loginController);
authRouter.post('/refresh', validateBody(refreshTokenSchema), refreshController);
authRouter.post('/logout', authenticate, logoutController);
authRouter.get('/me', authenticate, meController);
