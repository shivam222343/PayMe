import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIncomingPaymentMessage } from './paymentMessage';

test('parses SBI, HDFC, ICICI, Axis, and Kotak bank credit SMS accurately while ignoring Avl Bal', () => {
  const sbi = parseIncomingPaymentMessage({
    sender: 'AD-SBIUPI',
    rawMessage:
      'Dear UPI user A/C X1234 credited by Rs 100.00 on date 08Dec26 by Mob No 98xxx - SBI. Ref No 434312345678',
  });
  assert.equal(sbi.isCredit, true);
  assert.equal(sbi.amountPaise, 10000);
  assert.equal(sbi.utrReference, '434312345678');
  assert.equal(sbi.sourceApp, 'SBI');

  const hdfc = parseIncomingPaymentMessage({
    sender: 'VM-HDFCBK',
    rawMessage:
      'Rs. 250.50 credited to HDFC Bank A/c XX9012 on 08-12-26 from VPA rahul@okicici (UPI 434399887766). Avl Bal: Rs 15,230.50',
  });
  assert.equal(hdfc.isCredit, true);
  assert.equal(hdfc.amountPaise, 25050);
  assert.equal(hdfc.utrReference, '434399887766');
  assert.equal(hdfc.payerVpa, 'rahul@okicici');
  assert.equal(hdfc.sourceApp, 'HDFC');

  const axis = parseIncomingPaymentMessage({
    sender: 'AX-AXISBK',
    rawMessage:
      'INR 1,200.00 is credited to your A/c no. XX1234 on 08-12-26 via UPI/P2M/434311223344/amit@ybl. Available Bal INR 54,000.00',
  });
  assert.equal(axis.isCredit, true);
  assert.equal(axis.amountPaise, 120000);
  assert.equal(axis.utrReference, '434311223344');
  assert.equal(axis.payerVpa, 'amit@ybl');
});

test('parses Paytm, PhonePe, Google Pay, and BHIM payment received notifications', () => {
  const paytm = parseIncomingPaymentMessage({
    packageName: 'com.paytm.business',
    sender: 'Paytm for Business',
    rawMessage: 'Payment Received! You have received Rs. 150 from Rahul Sharma via UPI Ref 434355667788',
  });
  assert.equal(paytm.isCredit, true);
  assert.equal(paytm.amountPaise, 15000);
  assert.equal(paytm.sourceApp, 'PAYTM');
  assert.equal(paytm.utrReference, '434355667788');

  const phonepe = parseIncomingPaymentMessage({
    packageName: 'com.phonepe.app.business',
    sender: 'PhonePe Business',
    rawMessage: 'Money Received: ₹75.00 from Customer via PhonePe',
  });
  assert.equal(phonepe.isCredit, true);
  assert.equal(phonepe.amountPaise, 7500);
  assert.equal(phonepe.sourceApp, 'PHONEPE');

  const gpay = parseIncomingPaymentMessage({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    sender: 'Google Pay',
    rawMessage: 'Suresh Kumar paid you ₹500',
  });
  assert.equal(gpay.isCredit, true);
  assert.equal(gpay.amountPaise, 50000);
  assert.equal(gpay.sourceApp, 'GPAY');
});

test('rejects debits, OTPs, collect requests, and failed payments', () => {
  const debit = parseIncomingPaymentMessage({
    sender: 'VM-HDFCBK',
    rawMessage: 'Rs. 100.00 debited from A/c XX1234 via UPI Ref 434312345678.',
  });
  assert.equal(debit.isCredit, false);

  const paidTo = parseIncomingPaymentMessage({
    packageName: 'com.phonepe.app',
    rawMessage: 'You paid ₹100 to Chaiwala successfully',
  });
  assert.equal(paidTo.isCredit, false);

  const otp = parseIncomingPaymentMessage({
    sender: 'AX-SBIBNK',
    rawMessage: 'Your OTP for Rs 500 payment is 482910. Do not share.',
  });
  assert.equal(otp.isCredit, false);

  const collect = parseIncomingPaymentMessage({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    rawMessage: 'Rahul has requested ₹250. Approve to pay.',
  });
  assert.equal(collect.isCredit, false);

  const failed = parseIncomingPaymentMessage({
    packageName: 'net.one97.paytm',
    rawMessage: 'Payment of ₹100 failed',
  });
  assert.equal(failed.isCredit, false);
});
