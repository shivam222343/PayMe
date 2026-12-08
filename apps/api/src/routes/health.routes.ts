import { Router } from 'express';
import { checkDatabaseHealth } from '../config/prisma';
import { checkRedisHealth } from '../config/redis';
import { env } from '../config/env';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const [database, redis] = await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);

  const overallStatus = database.status === 'up' ? 'ok' : 'degraded';

  res.status(database.status === 'up' ? 200 : 503).json({
    success: true,
    data: {
      service: 'payme-api',
      status: overallStatus,
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        redis,
      },
      paymentProvider: {
        name: env.PAYMENT_PROVIDER,
        configured: Boolean(env.PAYMENT_PROVIDER_API_KEY && env.PAYMENT_PROVIDER_SECRET),
      },
    },
  });
});
