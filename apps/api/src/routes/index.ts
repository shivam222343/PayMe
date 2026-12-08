import { Router } from 'express';
import { adminRouter } from './admin.routes';
import { analyticsRouter } from './analytics.routes';
import { authRouter } from './auth.routes';
import { expenseRouter } from './expense.routes';
import { healthRouter } from './health.routes';
import { merchantRouter } from './merchant.routes';
import { notificationRouter } from './notification.routes';
import { paymentRouter } from './payment.routes';
import { webhookRouter } from './webhook.routes';

export const apiV1Router = Router();

apiV1Router.use('/health', healthRouter);
apiV1Router.use('/admin', adminRouter);
apiV1Router.use('/auth', authRouter);
apiV1Router.use('/merchants', merchantRouter);
apiV1Router.use('/notifications', notificationRouter);
apiV1Router.use('/payments', paymentRouter);
apiV1Router.use('/expenses', expenseRouter);
apiV1Router.use('/analytics', analyticsRouter);
apiV1Router.use('/webhooks', webhookRouter);

apiV1Router.get('/', (_req, res) => {
  res.json({
    success: true,
    data: {
      name: 'PayMe API v1',
      tagline: 'Speak. Generate. Get Paid.',
      status: 'phase_2_auth_ready',
    },
  });
});
