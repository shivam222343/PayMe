import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app';
import { prisma } from '../config/prisma';

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('Phase 2 Auth, OTP, Refresh Rotation, and Merchant Setup flow', async (t) => {
  const testPhone = `+9198${Date.now().toString().slice(-8)}`;
  const testEmail = `merchant_${Date.now()}@payme.test`;

  let dbAvailable = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbAvailable = false;
  }

  if (!dbAvailable) {
    t.skip('PostgreSQL not reachable for integration test');
    return;
  }

  const server = await startTestServer();

  try {
    // 1. Unauthorized access check
    const unauthRes = await fetch(`${server.baseUrl}/auth/me`);
    assert.equal(unauthRes.status, 401);

    // 2. Register merchant user
    const regRes = await fetch(`${server.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ramesh Kirana',
        phone: testPhone,
        email: testEmail,
        password: 'StrongPassword#2026',
        preferredLanguage: 'MR',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as {
      success: boolean;
      data: { requiresOtpVerification: boolean; devOtpPreview?: string };
    };
    assert.equal(regJson.success, true);
    assert.equal(regJson.data.requiresOtpVerification, true);
    assert.ok(regJson.data.devOtpPreview);

    // 3. Reject invalid OTP
    const badOtpRes = await fetch(`${server.baseUrl}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: testPhone, otp: '000000' }),
    });
    assert.equal(badOtpRes.status, 400);

    // 4. Verify valid OTP -> receives tokens
    const otpRes = await fetch(`${server.baseUrl}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: testPhone, otp: regJson.data.devOtpPreview }),
    });
    assert.equal(otpRes.status, 200);
    const otpJson = (await otpRes.json()) as {
      data: { tokens: { accessToken: string; refreshToken: string } };
    };
    const { accessToken, refreshToken } = otpJson.data.tokens;
    assert.ok(accessToken && refreshToken);

    // 5. Login with phone & password
    const loginRes = await fetch(`${server.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: testPhone, password: 'StrongPassword#2026' }),
    });
    assert.equal(loginRes.status, 200);

    // 6. Refresh token rotation + reuse detection
    const refreshRes = await fetch(`${server.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    assert.equal(refreshRes.status, 200);
    const refreshJson = (await refreshRes.json()) as {
      data: { tokens: { accessToken: string; refreshToken: string } };
    };
    const rotatedRefresh = refreshJson.data.tokens.refreshToken;
    assert.notEqual(rotatedRefresh, refreshToken);

    // Replay old refresh token -> rejected & invalidates session
    const replayRes = await fetch(`${server.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    assert.equal(replayRes.status, 401);

    // 7. Create merchant profile & configure UPI ID
    const merchantRes = await fetch(`${server.baseUrl}/merchants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refreshJson.data.tokens.accessToken}`,
      },
      body: JSON.stringify({
        businessName: 'Ramesh General Store',
        businessCategory: 'Kirana / Grocery',
        address: 'Shop 12, MG Road, Pune',
        preferredLanguage: 'MR',
      }),
    });
    assert.equal(merchantRes.status, 201);

    const meBeforeUpi = await fetch(`${server.baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${refreshJson.data.tokens.accessToken}` },
    });
    const meJson = (await meBeforeUpi.json()) as { data: { merchant: { id: string } } };
    assert.ok(meJson.data.merchant.id);

    // Re-login so token includes merchantId claim
    const loginAfterMerchant = await fetch(`${server.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: testPhone, password: 'StrongPassword#2026' }),
    });
    const loginAfterJson = (await loginAfterMerchant.json()) as {
      data: { tokens: { accessToken: string } };
    };
    const merchantAccessToken = loginAfterJson.data.tokens.accessToken;

    const upiRes = await fetch(`${server.baseUrl}/merchants/payment-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantAccessToken}`,
      },
      body: JSON.stringify({ upiId: 'ramesh@okicici' }),
    });
    assert.equal(upiRes.status, 201);
    const upiJson = (await upiRes.json()) as {
      data: { upiId: string; verificationStatus: string };
    };
    assert.equal(upiJson.data.upiId, 'ramesh@okicici');
    assert.equal(upiJson.data.verificationStatus, 'UNVERIFIED');
  } finally {
    await prisma.user.deleteMany({ where: { phone: testPhone } });
    await server.close();
  }
});
