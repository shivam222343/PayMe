import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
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

async function setupMerchant(baseUrl: string, suffix: string, upiId: string) {
  const phone = `+9196${suffix}`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Manual Shop ${suffix}`,
      phone,
      password: 'StrongPassword#2026',
      preferredLanguage: 'EN',
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { data: { devOtpPreview: string } };

  const verifyRes = await fetch(`${baseUrl}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp: regJson.data.devOtpPreview }),
  });
  assert.equal(verifyRes.status, 200);
  const verifyJson = (await verifyRes.json()) as {
    data: { tokens: { accessToken: string } };
  };
  const token = verifyJson.data.tokens.accessToken;

  const merchantRes = await fetch(`${baseUrl}/merchants`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      businessName: `Manual Merchant ${suffix}`,
      businessCategory: 'General Store',
      address: 'Station Road, Nashik',
    }),
  });
  assert.equal(merchantRes.status, 201);
  const merchantJson = (await merchantRes.json()) as { data: { id: string } };

  const upiRes = await fetch(`${baseUrl}/merchants/payment-account`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ upiId }),
  });
  assert.equal(upiRes.status, 200);

  return { phone, token, merchantId: merchantJson.data.id };
}

test('Manual Done confirmation records merchant_manual_confirmed payment, replays idempotently, and blocks cancelled orders', async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    t.skip('PostgreSQL not reachable');
    return;
  }

  const server = await startTestServer();
  const suffix = Date.now().toString().slice(-8);
  const phone = `+9196${suffix}`;

  try {
    const merchant = await setupMerchant(server.baseUrl, suffix, 'manualtest@okaxis');

    // 1. Create pending payment order for Rs 250
    const orderRes = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        amountPaise: 25000,
        source: 'QUICK_KEYPAD',
        idempotencyKey: `manual_confirm_${suffix}_1`,
      }),
    });
    assert.equal(orderRes.status, 201);
    const orderJson = (await orderRes.json()) as {
      data: { id: string; orderReference: string; status: string };
    };
    assert.equal(orderJson.data.status, 'PENDING');

    // 2. Confirm manual receipt via POST /payments/:id/confirm-manual
    const confirmRes = await fetch(
      `${server.baseUrl}/payments/${orderJson.data.id}/confirm-manual`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${merchant.token}`,
        },
      },
    );
    assert.equal(confirmRes.status, 200);
    const confirmJson = (await confirmRes.json()) as {
      success: boolean;
      alreadyConfirmed: boolean;
      transactionId: string | null;
      data: { id: string; status: string; amountInr: number };
    };
    assert.equal(confirmJson.success, true);
    assert.equal(confirmJson.alreadyConfirmed, false);
    assert.ok(confirmJson.transactionId);
    assert.equal(confirmJson.data.status, 'SUCCESS');
    assert.equal(confirmJson.data.amountInr, 250);

    // Verify Transaction and MerchantNotification rows
    const txn = await prisma.transaction.findUnique({
      where: { id: confirmJson.transactionId! },
    });
    assert.ok(txn);
    assert.equal(txn.provider, 'merchant_manual_confirmed');
    assert.equal(txn.providerTransactionReference, `MANUAL_${orderJson.data.orderReference}`);
    assert.equal(txn.status, 'SUCCESS');
    assert.equal(txn.amountPaise, 25000);

    const notif = await prisma.merchantNotification.findFirst({
      where: { merchantId: merchant.merchantId, eventType: 'PAYMENT_SUCCESS' },
    });
    assert.ok(notif);

    // 3. Idempotent replay returns alreadyConfirmed=true without creating duplicate transaction
    const replayRes = await fetch(
      `${server.baseUrl}/payments/${orderJson.data.id}/confirm-manual`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${merchant.token}`,
        },
      },
    );
    assert.equal(replayRes.status, 200);
    const replayJson = (await replayRes.json()) as {
      alreadyConfirmed: boolean;
      transactionId: string | null;
      data: { status: string };
    };
    assert.equal(replayJson.alreadyConfirmed, true);
    assert.equal(replayJson.transactionId, confirmJson.transactionId);
    assert.equal(replayJson.data.status, 'SUCCESS');

    const txnCount = await prisma.transaction.count({
      where: { paymentOrderId: orderJson.data.id },
    });
    assert.equal(txnCount, 1);

    // 4. Reject manual confirmation for CANCELLED order with 409
    const cancelOrderRes = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        amountPaise: 5000,
        source: 'QUICK_KEYPAD',
        idempotencyKey: `manual_confirm_${suffix}_2`,
      }),
    });
    assert.equal(cancelOrderRes.status, 201);
    const cancelOrderJson = (await cancelOrderRes.json()) as { data: { id: string } };

    const cancelRes = await fetch(
      `${server.baseUrl}/payments/${cancelOrderJson.data.id}/cancel`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${merchant.token}` },
      },
    );
    assert.equal(cancelRes.status, 200);

    const blockedConfirmRes = await fetch(
      `${server.baseUrl}/payments/${cancelOrderJson.data.id}/confirm-manual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${merchant.token}` },
      },
    );
    assert.equal(blockedConfirmRes.status, 409);
  } finally {
    await prisma.user.deleteMany({ where: { phone } });
    await server.close();
  }
});
