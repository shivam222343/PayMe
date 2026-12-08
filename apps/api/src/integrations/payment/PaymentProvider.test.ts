import test from 'node:test';
import assert from 'node:assert/strict';
import { DirectUpiDevProvider } from './PaymentProvider';

test('DirectUpiDevProvider creates unverified QR URI and never reports authoritative success', async () => {
  const provider = new DirectUpiDevProvider();

  assert.equal(provider.isConfigured, false);

  const order = await provider.createPaymentOrder({
    orderReference: 'PAYME_100001',
    merchantId: 'MERCHANT_1',
    merchantName: 'Patel Stores',
    upiId: 'patel@okaxis',
    amountPaise: 15000,
  });

  assert.equal(order.verificationMode, 'UNVERIFIED_DEV_QR');
  assert.equal(order.status, 'PENDING');
  assert.ok(order.upiUri.includes('am=150.00'));
  assert.ok(order.upiUri.includes('pa=patel%40okaxis'));

  const status = await provider.getPaymentStatus('PAYME_100001');
  assert.equal(status.authoritative, false);
  assert.equal(status.status, 'PENDING');

  const webhook = provider.verifyWebhook();
  assert.equal(webhook.verified, false);
});
