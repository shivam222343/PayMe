import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import { generateDailyComparisonNotificationForMerchant } from './dailySummaryCron';

test('Daily comparison cron creates today vs yesterday notification once per IST day', async (t) => {
  let dbAvailable = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbAvailable = false;
  }
  if (!dbAvailable) {
    t.skip('PostgreSQL not reachable');
    return;
  }

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  const phone = `+9194${Date.now().toString().slice(-8)}`;
  try {
    const reg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Cron Shop',
        phone,
        password: 'StrongPassword#2026',
        preferredLanguage: 'EN',
      }),
    });
    const regJson = (await reg.json()) as { data: { devOtpPreview: string } };
    const verify = await fetch(`${baseUrl}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, otp: regJson.data.devOtpPreview }),
    });
    const verifyJson = (await verify.json()) as {
      data: { tokens: { accessToken: string } };
    };
    const token = verifyJson.data.tokens.accessToken;

    const mRes = await fetch(`${baseUrl}/merchants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        businessName: 'Cron Mart',
        businessCategory: 'Kirana / Grocery',
        address: 'Main Road, Pune',
      }),
    });
    const mJson = (await mRes.json()) as { data: { id: string } };
    const merchantId = mJson.data.id;

    // Seed one yesterday cash txn (₹100) and one today cash txn (₹250)
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await prisma.transaction.createMany({
      data: [
        {
          merchantId,
          provider: 'cash_counter',
          providerTransactionReference: `CASH_Y_${Date.now()}`,
          amountPaise: 10000,
          paymentMethod: 'CASH',
          status: 'SUCCESS',
          paidAt: yesterday,
          createdAt: yesterday,
        },
        {
          merchantId,
          provider: 'cash_counter',
          providerTransactionReference: `CASH_T_${Date.now()}`,
          amountPaise: 25000,
          paymentMethod: 'CASH',
          status: 'SUCCESS',
          paidAt: now,
          createdAt: now,
        },
      ],
    });

    const first = await generateDailyComparisonNotificationForMerchant(merchantId, now);
    assert.equal(first.created, true);
    assert.ok(first.notification?.message.includes('₹250'));
    assert.ok(first.notification?.message.includes('Up ₹150'));

    // Running again on the same IST day does not duplicate
    const second = await generateDailyComparisonNotificationForMerchant(merchantId, now);
    assert.equal(second.created, false);
    assert.equal(second.reason, 'ALREADY_SENT_TODAY');
  } finally {
    await prisma.user.deleteMany({ where: { phone } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
});
