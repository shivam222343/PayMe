import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import {
  ADMIN_ANDROID_GROQ_KEY,
  clearAdminGroqApiKey,
  resolveEffectiveAndroidSttKey,
  setAdminGroqApiKey,
} from '../services/voiceSettings.service';

async function apiCall(
  baseUrl: string,
  path: string,
  opts: { method: string; token?: string; body?: unknown },
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test('Admin and Merchant Groq STT settings honor merchant override and admin fallback', async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    t.skip('PostgreSQL not reachable');
    return;
  }

  const existingAdminKeyRow = await prisma.platformSetting.findUnique({
    where: { key: ADMIN_ANDROID_GROQ_KEY },
  });

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (existingAdminKeyRow) {
      await prisma.platformSetting.upsert({
        where: { key: ADMIN_ANDROID_GROQ_KEY },
        create: {
          key: ADMIN_ANDROID_GROQ_KEY,
          valueEncrypted: existingAdminKeyRow.valueEncrypted,
        },
        update: { valueEncrypted: existingAdminKeyRow.valueEncrypted },
      });
    } else {
      await prisma.platformSetting.deleteMany({
        where: { key: ADMIN_ANDROID_GROQ_KEY },
      });
    }
  });

  // Register and onboard a merchant
  const phone = `+9193${Date.now().toString().slice(-8)}`;
  const reg = await apiCall(baseUrl, '/auth/register', {
    method: 'POST',
    body: {
      name: 'Groq Test Merchant',
      phone,
      password: 'Password123!',
      preferredLanguage: 'EN',
    },
  });
  assert.equal(reg.status, 201);
  const devOtp = (reg.body as { data: { devOtpPreview: string } }).data.devOtpPreview;

  const verify = await apiCall(baseUrl, '/auth/verify-otp', {
    method: 'POST',
    body: { phone, otp: devOtp },
  });
  assert.equal(verify.status, 200);
  const merchantToken = (verify.body as { data: { tokens: { accessToken: string } } }).data.tokens
    .accessToken;

  const merchantRes = await apiCall(baseUrl, '/merchants', {
    method: 'POST',
    token: merchantToken,
    body: {
      businessName: 'Groq Kirana Store',
      businessCategory: 'Grocery',
      address: 'Pune Station Road',
    },
  });
  assert.equal(merchantRes.status, 201);
  const merchantId = (merchantRes.body as { data: { id: string } }).data.id;

  // Verify merchant cannot access admin voice-settings route (RBAC enforced)
  const forbidden = await apiCall(baseUrl, '/admin/voice-settings', {
    method: 'GET',
    token: merchantToken,
  });
  assert.equal(forbidden.status, 403);

  // Set Admin Groq API key
  const adminUser = await prisma.user.findFirst({ select: { id: true } });
  assert.ok(adminUser);
  const adminSet = await setAdminGroqApiKey(adminUser.id, 'gsk_admin_platform_key_1234');
  assert.equal(adminSet.configured, true);
  assert.equal(adminSet.maskedKey, 'gsk_••••1234');

  // Merchant should inherit ADMIN key
  const mGet1 = await apiCall(baseUrl, '/merchants/voice-settings', {
    method: 'GET',
    token: merchantToken,
  });
  assert.equal(mGet1.status, 200);
  const mData1 = (
    mGet1.body as {
      data: { effectiveSource: string; hasCustomKey: boolean; adminKeyConfigured: boolean };
    }
  ).data;
  assert.equal(mData1.hasCustomKey, false);
  assert.equal(mData1.adminKeyConfigured, true);
  assert.equal(mData1.effectiveSource, 'ADMIN');

  const resolved1 = await resolveEffectiveAndroidSttKey(merchantId);
  assert.equal(resolved1?.source, 'ADMIN');
  assert.equal(resolved1?.apiKey, 'gsk_admin_platform_key_1234');

  // Merchant overrides with account-level Groq API key
  const mPut = await apiCall(baseUrl, '/merchants/voice-settings', {
    method: 'PUT',
    token: merchantToken,
    body: { apiKey: 'gsk_merchant_custom_key_9876' },
  });
  assert.equal(mPut.status, 200);
  const mData2 = (
    mPut.body as {
      data: { effectiveSource: string; hasCustomKey: boolean; maskedCustomKey: string };
    }
  ).data;
  assert.equal(mData2.hasCustomKey, true);
  assert.equal(mData2.maskedCustomKey, 'gsk_••••9876');
  assert.equal(mData2.effectiveSource, 'MERCHANT');

  const resolved2 = await resolveEffectiveAndroidSttKey(merchantId);
  assert.equal(resolved2?.source, 'MERCHANT');
  assert.equal(resolved2?.apiKey, 'gsk_merchant_custom_key_9876');

  // Clearing merchant custom key falls back to Admin key again
  const mDel = await apiCall(baseUrl, '/merchants/voice-settings', {
    method: 'DELETE',
    token: merchantToken,
  });
  assert.equal(mDel.status, 200);
  const mData3 = (mDel.body as { data: { effectiveSource: string; hasCustomKey: boolean } }).data;
  assert.equal(mData3.hasCustomKey, false);
  assert.equal(mData3.effectiveSource, 'ADMIN');

  await clearAdminGroqApiKey(adminUser.id);
});
