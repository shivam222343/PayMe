import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiPaymentUri,
  formatInrDisplay,
  inrStringToPaise,
  normalizeIndianPhone,
  paiseToInrDecimalString,
} from './index';

test('paiseToInrDecimalString formats exact integer paise without float drift', () => {
  assert.equal(paiseToInrDecimalString(8000), '80.00');
  assert.equal(paiseToInrDecimalString(15050), '150.50');
  assert.equal(paiseToInrDecimalString(105), '1.05');
});

test('inrStringToPaise parses strings cleanly into integer paise', () => {
  assert.equal(inrStringToPaise('80'), 8000);
  assert.equal(inrStringToPaise('19.99'), 1999);
  assert.equal(inrStringToPaise('1,500.5'), 150050);
  assert.throws(() => inrStringToPaise('-10'));
  assert.throws(() => inrStringToPaise('10.123'));
});

test('formatInrDisplay uses Indian numbering system', () => {
  assert.equal(formatInrDisplay(15000000), '₹1,50,000');
  assert.equal(formatInrDisplay(8050), '₹80.50');
});

test('normalizeIndianPhone normalizes 10-digit numbers to +91', () => {
  assert.equal(normalizeIndianPhone('9876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('+919876543210'), '+919876543210');
});

test('buildUpiPaymentUri builds valid UPI URI', () => {
  const uri = buildUpiPaymentUri({
    upiId: 'sharma@okicici',
    merchantName: 'Sharma Kirana',
    amountPaise: 8000,
    orderReference: 'PAYME_100001',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  const parsed = new URL(uri);
  assert.equal(parsed.searchParams.get('pa'), 'sharma@okicici');
  assert.equal(parsed.searchParams.get('am'), '80.00');
  assert.equal(parsed.searchParams.get('cu'), 'INR');
  assert.equal(parsed.searchParams.get('tn'), 'PAYME_100001');
});
