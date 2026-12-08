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
  const phone = `+9195${suffix}`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `AutoMsg Shop ${suffix}`,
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
      businessName: `AutoMsg Merchant ${suffix}`,
      businessCategory: 'Grocery',
      address: 'MG Road, Pune',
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
  assert.equal(upiRes.status, 201);

  return { phone, token, merchantId: merchantJson.data.id };
}

test('Automatic SMS and UPI notification verification matches open orders safely and prevents UTR reuse', async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    t.skip('PostgreSQL not reachable');
    return;
  }

  const server = await startTestServer();
  const suffix = Date.now().toString().slice(-8);
  const phone = `+9195${suffix}`;
  const utr1 = `4343${suffix}`;
  const utr2 = `5454${suffix}`;

  try {
    const merchant = await setupMerchant(server.baseUrl, suffix, 'automsg@okicici');

    // 1. Create open QR order for ₹150
    const orderRes1 = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        amountPaise: 15000,
        source: 'VOICE',
        idempotencyKey: `automsg_${suffix}_1`,
      }),
    });
    assert.equal(orderRes1.status, 201);
    const order1 = (await orderRes1.json()) as { data: { id: string; orderReference: string } };

    // 2. Ignore outgoing debit SMS even for matching amount
    const debitRes = await fetch(`${server.baseUrl}/payments/verify-incoming-message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        rawMessage: `Rs. 150.00 debited from A/c XX1234 via UPI Ref ${utr1}`,
        sender: 'VM-HDFCBK',
        channel: 'SMS',
        orderId: order1.data.id,
      }),
    });
    assert.equal(debitRes.status, 200);
    const debitJson = (await debitRes.json()) as { data: { matched: boolean; reason: string } };
    assert.equal(debitJson.data.matched, false);

    // 3. Verify open order automatically from HDFC bank credit SMS (ignoring Avl Bal)
    const smsRes = await fetch(`${server.baseUrl}/payments/verify-incoming-message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        rawMessage: `Rs. 150.00 credited to HDFC Bank A/c XX9012 from customer@ybl (UPI ${utr1}). Avl Bal: Rs 18,450.00`,
        sender: 'VM-HDFCBK',
        channel: 'SMS',
        orderId: order1.data.id,
        receivedAt: new Date(Date.now() + 2000).toISOString(),
      }),
    });
    assert.equal(smsRes.status, 200);
    const smsJson = (await smsRes.json()) as {
      data: {
        matched: boolean;
        transactionId: string | null;
        order: { status: string } | null;
      };
    };
    assert.equal(smsJson.data.matched, true);
    assert.equal(smsJson.data.order?.status, 'SUCCESS');
    assert.ok(smsJson.data.transactionId);

    const txn1 = await prisma.transaction.findUnique({ where: { id: smsJson.data.transactionId! } });
    assert.equal(txn1?.provider, 'android_sms_listener');
    assert.equal(txn1?.providerTransactionReference, `UTR_${utr1}`);

    // 4. Create second open QR order for ₹150 and confirm SAME UTR cannot be reused
    const orderRes2 = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        amountPaise: 15000,
        source: 'MANUAL',
        idempotencyKey: `automsg_${suffix}_2`,
      }),
    });
    assert.equal(orderRes2.status, 201);
    const order2 = (await orderRes2.json()) as { data: { id: string } };

    const reuseRes = await fetch(`${server.baseUrl}/payments/verify-incoming-message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        rawMessage: `Rs. 150.00 credited to HDFC Bank A/c XX9012 (UPI ${utr1})`,
        sender: 'VM-HDFCBK',
        channel: 'SMS',
        orderId: order2.data.id,
      }),
    });
    assert.equal(reuseRes.status, 200);
    const reuseJson = (await reuseRes.json()) as { data: { matched: boolean; reason: string } };
    assert.equal(reuseJson.data.matched, false);
    assert.equal(reuseJson.data.reason, 'UTR_ALREADY_USED');

    // 5. Old notification timestamp before order creation is ignored
    const staleRes = await fetch(`${server.baseUrl}/payments/verify-incoming-message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        rawMessage: `PhonePe Business: Received ₹150.00 Ref ${utr2}`,
        packageName: 'com.phonepe.app.business',
        channel: 'NOTIFICATION',
        orderId: order2.data.id,
        receivedAt: new Date(Date.now() - 120_000).toISOString(),
      }),
    });
    assert.equal(staleRes.status, 200);
    const staleJson = (await staleRes.json()) as { data: { matched: boolean; reason: string } };
    assert.equal(staleJson.data.matched, false);
    assert.equal(staleJson.data.reason, 'MESSAGE_OLDER_THAN_ORDER');

    // 6. Fresh PhonePe notification matches order2 automatically even without passing orderId
    const notifRes = await fetch(`${server.baseUrl}/payments/verify-incoming-message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchant.token}`,
      },
      body: JSON.stringify({
        rawMessage: `PhonePe Business: Money Received ₹150.00 from Buyer Ref ${utr2}`,
        sender: 'PhonePe Business',
        packageName: 'com.phonepe.app.business',
        channel: 'NOTIFICATION',
        receivedAt: new Date(Date.now() + 2000).toISOString(),
      }),
    });
    assert.equal(notifRes.status, 200);
    const notifJson = (await notifRes.json()) as {
      data: { matched: boolean; order: { id: string; status: string } | null; transactionId: string | null };
    };
    assert.equal(notifJson.data.matched, true);
    assert.equal(notifJson.data.order?.id, order2.data.id);
    assert.equal(notifJson.data.order?.status, 'SUCCESS');
  } finally {
    await prisma.user.deleteMany({ where: { phone } });
    await server.close();
  }
});
