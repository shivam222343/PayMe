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

async function setupVerifiedMerchant(baseUrl: string, suffix: string, upiId: string) {
  const phone = `+9197${suffix}`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Shop ${suffix}`,
      phone,
      password: 'StrongPassword#2026',
      preferredLanguage: 'MR',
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
      businessName: `Merchant ${suffix}`,
      businessCategory: 'Kirana / Grocery',
      address: 'Main Market Road, Pune',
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

test('Phase 3 Voice Parsing, Idempotent Order Creation, Expiration, and Merchant Isolation', async (t) => {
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

  const server = await startTestServer();
  const stamp = Date.now().toString().slice(-8);
  const suffixA = `${stamp.slice(0, 6)}11`;
  const suffixB = `${stamp.slice(0, 6)}22`;
  const phoneA = `+9197${suffixA}`;
  const phoneB = `+9197${suffixB}`;

  try {
    const merchantA = await setupVerifiedMerchant(server.baseUrl, suffixA, 'shopa@okicici');
    const merchantB = await setupVerifiedMerchant(server.baseUrl, suffixB, 'shopb@okaxis');

    // 1. Voice parse endpoint (Marathi + invalid amount rejection)
    const parseRes = await fetch(`${server.baseUrl}/payments/voice/parse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ transcript: 'दीडशे रुपये', preferredLanguage: 'MR' }),
    });
    assert.equal(parseRes.status, 200);
    const parseJson = (await parseRes.json()) as {
      data: { amountPaise: number; detectedLanguage: string; displayAmount: string };
    };
    assert.equal(parseJson.data.amountPaise, 15000);
    assert.equal(parseJson.data.detectedLanguage, 'MR');
    assert.equal(parseJson.data.displayAmount, '₹150');

    const badParseRes = await fetch(`${server.baseUrl}/payments/voice/parse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ transcript: '-100 rupees' }),
    });
    assert.equal(badParseRes.status, 422);

    // 2. Create payment order with idempotencyKey
    const idempKey = `voice_${Date.now()}_001`;
    const orderRes1 = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({
        amountPaise: 15000,
        source: 'VOICE',
        spokenTranscript: 'दीडशे रुपये',
        spokenLanguage: 'MR',
        idempotencyKey: idempKey,
      }),
    });
    assert.equal(orderRes1.status, 201);
    const orderJson1 = (await orderRes1.json()) as {
      data: { id: string; orderReference: string; upiUri: string; qrDataUrl: string; status: string };
    };
    assert.ok(orderJson1.data.upiUri.includes('am=150.00'));
    assert.ok(orderJson1.data.qrDataUrl.startsWith('data:image/png;base64,'));
    assert.equal(orderJson1.data.status, 'PENDING');

    // Duplicate submission with same idempotencyKey returns original order
    const orderRes2 = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({
        amountPaise: 15000,
        source: 'VOICE',
        idempotencyKey: idempKey,
      }),
    });
    assert.equal(orderRes2.status, 200);
    const orderJson2 = (await orderRes2.json()) as {
      idempotentReplay?: boolean;
      data: { id: string };
    };
    assert.equal(orderJson2.idempotentReplay, true);
    assert.equal(orderJson2.data.id, orderJson1.data.id);

    // 3. Merchant data isolation: Merchant B cannot fetch or cancel Merchant A's order
    const crossFetch = await fetch(`${server.baseUrl}/payments/orders/${orderJson1.data.id}`, {
      headers: { Authorization: `Bearer ${merchantB.token}` },
    });
    assert.equal(crossFetch.status, 404);

    // 4. Expiration transition
    await prisma.paymentOrder.update({
      where: { id: orderJson1.data.id },
      data: { expiresAt: new Date(Date.now() - 5000) },
    });
    const expiredRes = await fetch(`${server.baseUrl}/payments/orders/${orderJson1.data.id}`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(expiredRes.status, 200);
    const expiredJson = (await expiredRes.json()) as { data: { status: string } };
    assert.equal(expiredJson.data.status, 'EXPIRED');
  } finally {
    await prisma.user.deleteMany({ where: { phone: { in: [phoneA, phoneB] } } });
    await server.close();
  }
});
