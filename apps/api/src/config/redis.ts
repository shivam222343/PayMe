import Redis from 'ioredis';
import { env } from './env';
import { logger } from '../utils/logger';

export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 2,
  enableOfflineQueue: false,
  retryStrategy(times) {
    if (times > 3) {
      return null;
    }
    return Math.min(times * 200, 1000);
  },
});

redis.on('error', (err) => {
  logger.warn({ err: err.message }, 'Redis connection error (ephemeral cache degraded)');
});

export async function connectRedis(): Promise<boolean> {
  try {
    if (redis.status === 'ready') return true;
    await redis.connect();
    return true;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Redis unavailable; continuing without ephemeral cache');
    return false;
  }
}

export async function checkRedisHealth(): Promise<{ status: 'up' | 'down'; latencyMs?: number }> {
  const start = Date.now();
  try {
    if (redis.status !== 'ready') {
      await redis.connect();
    }
    const pong = await redis.ping();
    return pong === 'PONG'
      ? { status: 'up', latencyMs: Date.now() - start }
      : { status: 'down' };
  } catch {
    return { status: 'down' };
  }
}
