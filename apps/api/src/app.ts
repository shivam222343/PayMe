import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { apiRateLimiter } from './middleware/rateLimiter';
import { apiV1Router } from './routes';
import { healthRouter } from './routes/health.routes';
import { logger } from './utils/logger';

export function createApp(): express.Express {
  const app = express();

  const allowedOrigins = Array.from(
    new Set(
      [
        env.CLIENT_URL,
        env.ADMIN_URL,
        'http://localhost:8081',
        'http://localhost:5173',
        'http://127.0.0.1:8081',
        'http://127.0.0.1:5173',
      ]
        .flatMap((entry) => entry.split(','))
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    ),
  );

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.trim().replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized) || allowedOrigins.includes('*')) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );

  app.use(
    pinoHttp({
      logger,
      autoLogging: env.NODE_ENV !== 'test',
    }),
  );

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        service: 'payme-api',
        status: 'ok',
        timestamp: new Date().toISOString(),
        healthCheck: '/health',
        apiHealthCheck: '/api/v1/health',
      },
    });
  });

  app.use('/health', healthRouter);
  app.use('/api/v1', apiRateLimiter, apiV1Router);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
