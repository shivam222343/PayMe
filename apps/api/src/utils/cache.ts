import { env } from '../config/env';
import { redis } from '../config/redis';
import { logger } from './logger';

interface MemoryEntry {
  value: string;
  expiresAtMs: number;
}

const devMemoryFallback = new Map<string, MemoryEntry>();

function cleanupExpiredMemory(key: string): void {
  const entry = devMemoryFallback.get(key);
  if (entry && entry.expiresAtMs <= Date.now()) {
    devMemoryFallback.delete(key);
  }
}

export async function setEphemeralValue(key: string, value: string, ttlSeconds: number): Promise<void> {
  try {
    if (redis.status === 'ready') {
      await redis.set(key, value, 'EX', ttlSeconds);
      return;
    }
  } catch (err) {
    logger.warn({ key, err: (err as Error).message }, 'Redis set failed; using dev fallback if allowed');
  }

  if (env.NODE_ENV !== 'production') {
    devMemoryFallback.set(key, {
      value,
      expiresAtMs: Date.now() + ttlSeconds * 1000,
    });
  }
}

export async function getEphemeralValue(key: string): Promise<string | null> {
  try {
    if (redis.status === 'ready') {
      return await redis.get(key);
    }
  } catch (err) {
    logger.warn({ key, err: (err as Error).message }, 'Redis get failed');
  }

  if (env.NODE_ENV !== 'production') {
    cleanupExpiredMemory(key);
    return devMemoryFallback.get(key)?.value ?? null;
  }

  return null;
}

export async function deleteEphemeralValue(key: string): Promise<void> {
  try {
    if (redis.status === 'ready') {
      await redis.del(key);
    }
  } catch (err) {
    logger.warn({ key, err: (err as Error).message }, 'Redis del failed');
  }

  devMemoryFallback.delete(key);
}

export async function incrementCounterWithTtl(key: string, ttlSeconds: number): Promise<number> {
  try {
    if (redis.status === 'ready') {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, ttlSeconds);
      }
      return count;
    }
  } catch (err) {
    logger.warn({ key, err: (err as Error).message }, 'Redis incr failed');
  }

  if (env.NODE_ENV !== 'production') {
    cleanupExpiredMemory(key);
    const existing = devMemoryFallback.get(key);
    const next = existing ? Number.parseInt(existing.value, 10) + 1 : 1;
    devMemoryFallback.set(key, {
      value: String(next),
      expiresAtMs: existing ? existing.expiresAtMs : Date.now() + ttlSeconds * 1000,
    });
    return next;
  }

  return 1;
}
