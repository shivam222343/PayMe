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
  const phone = `+9195${suffix}`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Trader ${suffix}`,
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
  const verifyJson = (await verifyRes.json()) as { data: { tokens: { accessToken: string } } };
  const token = verifyJson.data.tokens.accessToken;

  await fetch(`${baseUrl}/merchants`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      businessName: `Bazaar ${suffix}`,
      businessCategory: 'Kirana / Grocery',
      address: 'Market Chowk, Nashik',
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

test('Phase 6 Expenses CRUD, Financial P&L Calculations, Isolation, and CSV/PDF Exports', async (t) => {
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
  const testSecret = 'phase6_test_webhook_secret_2026';
  (env as { PAYMENT_PROVIDER_WEBHOOK_SECRET: string }).PAYMENT_PROVIDER_WEBHOOK_SECRET = testSecret;

  const server = await startTestServer();
  const stamp = Date.now().toString().slice(-8);
  const suffixA = `${stamp.slice(0, 6)}41`;
  const suffixB = `${stamp.slice(0, 6)}42`;
  const phoneA = `+9195${suffixA}`;
  const phoneB = `+9195${suffixB}`;
  const eventId = `evt_p6_${Date.now()}`;

  try {
    const merchantA = await createMerchant(server.baseUrl, suffixA, 'bazaara@okicici');
    const merchantB = await createMerchant(server.baseUrl, suffixB, 'bazaarb@okaxis');

    // 1. Categories list includes seeded system categories
    const catRes = await fetch(`${server.baseUrl}/expenses/categories`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as { data: Array<{ id: string; name: string }> };
    assert.ok(catJson.data.length >= 9);
    const inventoryCat = catJson.data.find((c) => c.name === 'Inventory and stock') ?? catJson.data[0]!;
    const electricityCat = catJson.data.find((c) => c.name === 'Electricity') ?? catJson.data[1]!;

    // 2. Create expenses (₹150 + ₹50 = ₹200) and a third temporary expense to test update & soft-delete
    const todayIso = new Date().toISOString().slice(0, 10);
    const exp1Res = await fetch(`${server.baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({
        categoryId: inventoryCat.id,
        amountPaise: 15000,
        description: 'Sugar & rice stock',
        expenseDate: todayIso,
      }),
    });
    assert.equal(exp1Res.status, 201);
    const exp1 = (await exp1Res.json()) as { data: { id: string } };

    const exp2Res = await fetch(`${server.baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({
        categoryId: electricityCat.id,
        amountPaise: 5000,
        description: 'Shop electricity bill',
        expenseDate: todayIso,
      }),
    });
    assert.equal(exp2Res.status, 201);

    const expTempRes = await fetch(`${server.baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({
        categoryId: electricityCat.id,
        amountPaise: 9000,
        description: 'Mistaken entry',
        expenseDate: todayIso,
      }),
    });
    const expTemp = (await expTempRes.json()) as { data: { id: string } };

    // Merchant B cannot access or delete Merchant A's expense
    const crossExpRes = await fetch(`${server.baseUrl}/expenses/${exp1.data.id}`, {
      headers: { Authorization: `Bearer ${merchantB.token}` },
    });
    assert.equal(crossExpRes.status, 404);

    // Update & soft-delete temp expense
    const patchRes = await fetch(`${server.baseUrl}/expenses/${expTemp.data.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 7500 }),
    });
    assert.equal(patchRes.status, 200);

    const delRes = await fetch(`${server.baseUrl}/expenses/${expTemp.data.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(delRes.status, 200);

    // 3. Create Pending order (must be excluded), Verified UPI order (₹500), and Cash payment (₹200) -> partial refund ₹100
    await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 99900, source: 'VOICE' }),
    });

    const paidOrderRes = await fetch(`${server.baseUrl}/payments/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 50000, source: 'VOICE' }),
    });
    const paidOrder = (await paidOrderRes.json()) as { data: { orderReference: string } };

    const webhookBody = JSON.stringify({
      eventId,
      eventType: 'payment.captured',
      orderReference: paidOrder.data.orderReference,
      providerTransactionReference: `UTR_P6_${Date.now()}`,
      amountPaise: 50000,
    });
    const sig = crypto.createHmac('sha256', testSecret).update(webhookBody).digest('hex');
    const webhookRes = await fetch(`${server.baseUrl}/webhooks/test_gw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-payme-signature': sig },
      body: webhookBody,
    });
    const webhookJson = (await webhookRes.json()) as { data: { transactionId: string } };

    await fetch(`${server.baseUrl}/payments/cash`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 20000, description: 'Cash counter' }),
    });

    await fetch(`${server.baseUrl}/payments/${webhookJson.data.transactionId}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchantA.token}`,
      },
      body: JSON.stringify({ amountPaise: 10000, reason: 'Partial return' }),
    });

    // 4. Verify Profit & Loss math:
    // Gross = 50000 + 20000 = 70000 | Refunded = 10000 | Net Revenue = 60000
    // Expenses = 15000 + 5000 = 20000 (temp soft-deleted excluded)
    // Estimated Profit = 60000 - 20000 = 40000 (₹400)
    const pnlRes = await fetch(`${server.baseUrl}/analytics/profit-loss?range=month`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(pnlRes.status, 200);
    const pnlJson = (await pnlRes.json()) as {
      data: {
        revenue: { netRevenuePaise: number; upiGrossPaise: number; cashGrossPaise: number };
        expenses: { totalExpensesPaise: number; highestCategory: { categoryName: string } };
        estimatedProfitPaise: number;
        disclaimer: string;
      };
    };
    assert.equal(pnlJson.data.revenue.upiGrossPaise, 50000);
    assert.equal(pnlJson.data.revenue.cashGrossPaise, 20000);
    assert.equal(pnlJson.data.revenue.netRevenuePaise, 60000);
    assert.equal(pnlJson.data.expenses.totalExpensesPaise, 20000);
    assert.equal(pnlJson.data.expenses.highestCategory.categoryName, inventoryCat.name);
    assert.equal(pnlJson.data.estimatedProfitPaise, 40000);
    assert.ok(pnlJson.data.disclaimer.length > 20);

    // 5. Daily & Monthly series
    const dailyRes = await fetch(`${server.baseUrl}/analytics/daily?days=7`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(dailyRes.status, 200);
    const dailyJson = (await dailyRes.json()) as { data: { series: unknown[] } };
    assert.equal(dailyJson.data.series.length, 7);

    // 6. CSV & PDF exports
    const csvRes = await fetch(`${server.baseUrl}/analytics/export?format=csv&range=month`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Net Revenue (INR),600.00'));
    assert.ok(csvText.includes('Estimated Profit (INR),400.00'));

    const pdfRes = await fetch(`${server.baseUrl}/analytics/export?format=pdf&range=month`, {
      headers: { Authorization: `Bearer ${merchantA.token}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.ok(pdfRes.headers.get('content-type')?.includes('application/pdf'));
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    const pdfStr = pdfBuf.toString('utf8');
    assert.ok(pdfStr.startsWith('%PDF-1.4'));
    assert.ok(pdfStr.includes('%%EOF'));
  } finally {
    (env as { PAYMENT_PROVIDER_WEBHOOK_SECRET: string }).PAYMENT_PROVIDER_WEBHOOK_SECRET =
      originalSecret;
    await prisma.paymentWebhook.deleteMany({ where: { eventReference: eventId } });
    await prisma.user.deleteMany({ where: { phone: { in: [phoneA, phoneB] } } });
    await server.close();
  }
});
