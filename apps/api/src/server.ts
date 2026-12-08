import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { connectRedis, redis } from './config/redis';
import { startDailySummaryCron } from './jobs/dailySummaryCron';
import { initSocketServer } from './sockets';
import { logger } from './utils/logger';

async function bootstrap(): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);

  initSocketServer(server);
  await connectRedis();
  const stopDailyCron = startDailySummaryCron();

  server.listen(env.API_PORT, '0.0.0.0', () => {
    logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'PayMe API server listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down PayMe API server');
    stopDailyCron();
    server.close(async () => {
      await prisma.$disconnect();
      if (redis.status === 'ready') {
        await redis.quit();
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  logger.error({ error }, 'Failed to start PayMe API server');
  process.exit(1);
});
