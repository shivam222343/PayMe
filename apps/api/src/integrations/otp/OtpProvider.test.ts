import test from 'node:test';
import assert from 'node:assert/strict';
import { DevConsoleOtpProvider } from './OtpProvider';
import { env } from '../../config/env';

test('DevConsoleOtpProvider delivers in non-production and blocks fake OTP in production', async () => {
  const provider = new DevConsoleOtpProvider();
  const originalEnv = env.NODE_ENV;

  try {
    (env as { NODE_ENV: string }).NODE_ENV = 'test';
    const result = await provider.sendOtp('+919876543210', '123456');
    assert.equal(result.delivered, true);
    assert.equal(result.provider, 'dev_console');

    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    await assert.rejects(
      () => provider.sendOtp('+919876543210', '123456'),
      /authorized OTP provider must be configured in production/,
    );
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = originalEnv;
  }
});
