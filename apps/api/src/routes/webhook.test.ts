import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app';
import { env } from '../config/env';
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

async function createMerchant(baseUrl: string, suffix: string, upiId: string) {
  const phone = `+9196${suffix}`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Owner ${suffix}`,
      phone,
      password: 'StrongPassword#2026',
      preferredLanguage: 'EN',
    }),
  });
  const regJson = (await regRes.json()) as { data: { devOtpPreview: string } };
  const verifyRes = await fetch(`${baseUrl}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp: regJson.data.devOtpPreview }),
  });
  const verifyJson = (await verifyRes.json()) as {
    data: { tokens: { accessToken: string } };
  };
  const token = verifyJson.data.tokens.accessToken;

  await fetch(`${baseUrl}/merchants`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      businessName: `Store ${suffix}`,
      businessCategory: 'Kirana / Grocery',
      address: 'Station Road, Mumbai',
    }),
  });

  await fetch(`${baseUrl}/merchants/payment-account`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ upiId }),
  });

  return { phone, token };
}

test('Phase 5 Webhook Signature, Idempotency, Cash, Refund, and Summary Calculations', async (t) => {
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

  const originalSecret = env.PAYMENT_PROVIDER_WEBHOOK_SECRET;
  const testSecret = 'phase5_test_webhook_hmac_secret_2026';
  (env as { PAYMENT_PROVIDER_WEBHOOK_SECRET: string }).PAYMENT_PROVIDER_WEBHOOK_SECRET = testSecret;

  const server = await startTestServer();
  const stamp = Date.now().toString().slice(-8);
  const suffixA = `${stamp.slice(0, 6)}31`;
  const suffixB = `${stamp.slice(0, 6)}32`;
  const phoneA = `+9196${suffixA}`;
  const phoneB = `+9196${suffixB}`;
  const eventId = `evt_${Date.now()}`;

  try {
    const merchantA = await createMerchant(server.baseUrl, suffixA, 'storea@okicici');
    const merchantB = await createMerchant(server.baseUrl, suffixB, 'storeb@okaxis');

    const orderRes = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 25000, source: 'VOICE' }),
    });
    assert.equal(orderRes.status, 201);
    const orderJson = (await orderRes.json()) as {
      data: { id: string; orderReference: string; amountPaise: number };
    };

    const webhookBody = JSON.stringify({
      eventId,
      eventType: 'payment.captured',
      orderReference: orderJson.data.orderReference,
      providerTransactionReference: `UTR_${Date.now()}`,
      amountPaise: 25000,
    });

    // 1. Invalid signature rejected
    const badSigRes = await fetch(`${server.baseUrl}/webhooks/test_gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payme-signature': '0000deadbeef',
      },
      body: webhookBody,
    });
    assert.equal(badSigRes.status, 401);

    // 2. Amount mismatch rejected
    const mismatchPayload = JSON.stringify({
      eventId: `${eventId}_mismatch`,
      eventType: 'payment.captured',
      orderReference: orderJson.data.orderReference,
      providerTransactionReference: `UTR_MISMATCH_${Date.now()}`,
      amountPaise: 1000,
    });
    const mismatchSig = crypto
      .createHmac('sha256', testSecret)
      .update(mismatchPayload)
      .digest('hex');
    const mismatchRes = await fetch(`${server.baseUrl}/webhooks/test_gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payme-signature': mismatchSig,
      },
      body: mismatchPayload,
    });
    assert.equal(mismatchRes.status, 422);

    // 3. Valid signed webhook succeeds
    const validSig = crypto.createHmac('sha256', testSecret).update(webhookBody).digest('hex');
    const okRes = await fetch(`${server.baseUrl}/webhooks/test_gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payme-signature': validSig,
      },
      body: webhookBody,
    });
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as {
      data: { status: string; orderStatus: string; transactionId: string };
    };
    assert.equal(okJson.data.status, 'PROCESSED');
    assert.equal(okJson.data.orderStatus, 'SUCCESS');
    const txnId = okJson.data.transactionId;

    // 4. Duplicate webhook ignored idempotently
    const dupRes = await fetch(`${server.baseUrl}/webhooks/test_gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payme-signature': validSig,
      },
      body: webhookBody,
    });
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as { data: { status: string } };
    assert.equal(dupJson.data.status, 'IGNORED_DUPLICATE');

    // 5. Cash payment recorded separately
    const cashRes = await fetch(`${server.baseUrl}/payments/cash`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 10000, description: 'Counter cash' }),
    });
    assert.equal(cashRes.status, 201);

    // Summary before refund: UPI 25000 + Cash 10000 = 35000
    const summaryBeforeRes = await fetch(`${server.baseUrl}/payments/summary`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    const summaryBefore = (await summaryBeforeRes.json()) as {
      data: {
        today: { upiGrossPaise: number; cashGrossPaise: number; netCollectedPaise: number };
      };
    };
    assert.equal(summaryBefore.data.today.upiGrossPaise, 25000);
    assert.equal(summaryBefore.data.today.cashGrossPaise, 10000);
    assert.equal(summaryBefore.data.today.netCollectedPaise, 35000);

    // 6. Merchant B cannot access or refund Merchant A's transaction
    const crossRefundRes = await fetch(`${server.baseUrl}/payments/${txnId}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantB.token}`,
      },
      body: JSON.stringify({ reason: 'Unauthorized attempt' }),
    });
    assert.equal(crossRefundRes.status, 404);

    // 7. Merchant A refunds ₹250 transaction -> net collection becomes ₹100 (10000 paise)
    const refundRes = await fetch(`${server.baseUrl}/payments/${txnId}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ reason: 'Customer returned item' }),
    });
    assert.equal(refundRes.status, 200);
    const refundJson = (await refundRes.json()) as { data: { status: string; refundedAmountPaise: number } };
    assert.equal(refundJson.data.status, 'REFUNDED');
    assert.equal(refundJson.data.refundedAmountPaise, 25000);

    const summaryAfterRes = await fetch(`${server.baseUrl}/payments/summary`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    const summaryAfter = (await summaryAfterRes.json()) as {
      data: { today: { refundedPaise: number; netCollectedPaise: number } };
    };
    assert.equal(summaryAfter.data.today.refundedPaise, 25000);
    assert.equal(summaryAfter.data.today.netCollectedPaise, 10000);
  } finally {
    (env as { PAYMENT_PROVIDER_WEBHOOK_SECRET: string }).PAYMENT_PROVIDER_WEBHOOK_SECRET =
      originalSecret;
    await prisma.paymentWebhook.deleteMany({
      where: { eventReference: { startsWith: eventId } },
    });
    await prisma.user.deleteMany({ where: { phone: { in: [phoneA, phoneB] } } });
    await server.close();
  }
});
