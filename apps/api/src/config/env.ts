import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(Number(process.env.PORT) || 4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://payme:payme_dev_password@localhost:5432/payme_db?schema=public'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('dev-only-access-secret-change-in-production'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('dev-only-refresh-secret-change-in-production'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  CLIENT_URL: z.string().default('http://localhost:8081'),
  ADMIN_URL: z.string().default('http://localhost:5173'),
  PAYMENT_PROVIDER: z.string().default('direct_upi_dev'),
  PAYMENT_PROVIDER_API_KEY: z.string().default(''),
  PAYMENT_PROVIDER_SECRET: z.string().default(''),
  PAYMENT_PROVIDER_WEBHOOK_SECRET: z.string().default(''),
  OTP_PROVIDER: z.string().default('dev_console'),
  OTP_PROVIDER_API_KEY: z.string().default(''),
  AI_PROVIDER: z.string().default('local_grounded'),
  AI_PROVIDER_API_KEY: z.string().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  (parsed.data.JWT_ACCESS_SECRET.startsWith('dev-only') ||
    parsed.data.JWT_REFRESH_SECRET.startsWith('dev-only'))
) {
  throw new Error('Production environment requires explicit JWT_ACCESS_SECRET and JWT_REFRESH_SECRET');
}

export const env = parsed.data;
