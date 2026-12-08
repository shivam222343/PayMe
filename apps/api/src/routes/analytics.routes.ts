import { Router } from 'express';
import { analyticsQuerySchema } from '@payme/validation';
import {
  dailyAnalyticsController,
  expenseAnalyticsController,
  exportReportController,
  monthlyAnalyticsController,
  profitLossController,
  revenueAnalyticsController,
} from '../controllers/analytics.controller';
import { authenticate, requireMerchant } from '../middleware/auth';
import { validateQuery } from '../middleware/validate';

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, requireMerchant);

analyticsRouter.get('/daily', validateQuery(analyticsQuerySchema), dailyAnalyticsController);
analyticsRouter.get('/monthly', validateQuery(analyticsQuerySchema), monthlyAnalyticsController);
analyticsRouter.get('/revenue', validateQuery(analyticsQuerySchema), revenueAnalyticsController);
analyticsRouter.get('/expenses', validateQuery(analyticsQuerySchema), expenseAnalyticsController);
analyticsRouter.get('/profit-loss', validateQuery(analyticsQuerySchema), profitLossController);
analyticsRouter.get('/export', exportReportController);
