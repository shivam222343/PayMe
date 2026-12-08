import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { bootstrapSuperAdminUser, getAdminBootstrapStatus, loginAdminUser } from '../services/auth.service';
import {
  clearAdminGroqApiKey,
  getAdminGroqSettings,
  setAdminGroqApiKey,
} from '../services/voiceSettings.service';

export const adminRouter = Router();

adminRouter.get('/bootstrap-status', async (_req, res, next) => {
  try {
    const status = await getAdminBootstrapStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/bootstrap',
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(80),
      phone: z.string().trim().min(10).max(16),
      email: z.string().trim().email().optional().or(z.literal('')),
      password: z.string().min(8).max(72),
    }),
  ),
  async (req, res, next) => {
    try {
      const result = await bootstrapSuperAdminUser(req.body);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/login',
  validateBody(
    z.object({
      phone: z.string().trim().optional(),
      email: z.string().trim().email().optional(),
      password: z.string().min(8).max(72),
    }),
  ),
  async (req, res, next) => {
    try {
      const result = await loginAdminUser(req.body);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.use(authenticate, requireRole('ADMIN', 'SUPER_ADMIN'));

adminRouter.get('/voice-settings', async (_req, res, next) => {
  try {
    const data = await getAdminGroqSettings();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

adminRouter.put(
  '/voice-settings',
  validateBody(
    z.object({
      apiKey: z.string().trim().min(10).max(300),
    }),
  ),
  async (req, res, next) => {
    try {
      const data = await setAdminGroqApiKey(req.auth!.userId, req.body.apiKey);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.delete('/voice-settings', async (req, res, next) => {
  try {
    const data = await clearAdminGroqApiKey(req.auth!.userId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
