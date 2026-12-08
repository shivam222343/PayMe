import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpokenLanguage, normalizeAmountToInr, parseVoiceAmount } from './index';

test('parses English spoken amounts', () => {
  assert.equal(parseVoiceAmount('Eighty rupees').amountPaise, 8000);
  assert.equal(parseVoiceAmount('One hundred and fifty rupees').amountPaise, 15000);
  assert.equal(parseVoiceAmount('Two thousand rupees').amountPaise, 200000);
  assert.equal(parseVoiceAmount('80 rupees 50 paise').amountPaise, 8050);
  assert.equal(parseVoiceAmount('2 thousand').amountPaise, 200000);
  assert.equal(parseVoiceAmount('1 hundred 50').amountPaise, 15000);
  assert.equal(parseVoiceAmount('bhaiya 150 dena please').amountPaise, 15000);
  assert.equal(parseVoiceAmount('one fifty').amountPaise, 15000);
  assert.equal(parseVoiceAmount('two fifty rupees').amountPaise, 25000);
  assert.equal(parseVoiceAmount('a.t. rupees').amountPaise, 8000);
  assert.equal(parseVoiceAmount('pachas rupees').amountPaise, 5000);
  assert.equal(parseVoiceAmount('दो सो पचास रुपये').amountPaise, 25000);
});

test('parses Hindi spoken amounts including fractions and Devanagari digits', () => {
  const r1 = parseVoiceAmount('अस्सी रुपये');
  assert.equal(r1.success, true);
  assert.equal(r1.amountPaise, 8000);
  assert.equal(r1.language, 'HI');

  const r2 = parseVoiceAmount('डेढ़ सौ रुपये');
  assert.equal(r2.success, true);
  assert.equal(r2.amountPaise, 15000);

  const r3 = parseVoiceAmount('दो हजार रुपये');
  assert.equal(r3.success, true);
  assert.equal(r3.amountPaise, 200000);

  const r4 = parseVoiceAmount('१५० रुपये');
  assert.equal(r4.success, true);
  assert.equal(r4.amountPaise, 15000);
});

test('parses Marathi spoken amounts including दीडशे and अडीचशे', () => {
  const r1 = parseVoiceAmount('ऐंशी रुपये');
  assert.equal(r1.success, true);
  assert.equal(r1.amountPaise, 8000);
  assert.equal(r1.language, 'MR');

  const r2 = parseVoiceAmount('दीडशे रुपये');
  assert.equal(r2.success, true);
  assert.equal(r2.amountPaise, 15000);
  assert.equal(r2.language, 'MR');

  const r3 = parseVoiceAmount('दोन हजार रुपये');
  assert.equal(r3.success, true);
  assert.equal(r3.amountPaise, 200000);
  assert.equal(r3.language, 'MR');

  const r4 = parseVoiceAmount('अडीचशे रुपये द्या');
  assert.equal(r4.success, true);
  assert.equal(r4.amountPaise, 25000);
});

test('rejects zero, negative, empty, and ambiguous inputs', () => {
  assert.equal(parseVoiceAmount('').errorCode, 'EMPTY_TRANSCRIPT');
  assert.equal(parseVoiceAmount('zero rupees').errorCode, 'NEGATIVE_OR_ZERO_AMOUNT');
  assert.equal(parseVoiceAmount('-50 rupees').errorCode, 'NEGATIVE_OR_ZERO_AMOUNT');
  assert.equal(parseVoiceAmount('give 50 or 80 rupees').errorCode, 'AMBIGUOUS_AMOUNT');
  assert.equal(parseVoiceAmount('hello world').errorCode, 'UNRECOGNIZED_AMOUNT');
});

test('currencyNormalizer enforces transaction limits', () => {
  const ok = normalizeAmountToInr(15000);
  assert.equal(ok.valid, true);
  assert.equal(ok.displayAmount, '₹150');
  assert.equal(ok.inrDecimalString, '150.00');

  assert.equal(normalizeAmountToInr(50).errorCode, 'BELOW_MINIMUM');
  assert.equal(normalizeAmountToInr(20_000_000).errorCode, 'EXCEEDS_LIMIT');
});

test('detectSpokenLanguage identifies EN, HI, and MR', () => {
  assert.equal(detectSpokenLanguage('one hundred rupees').language, 'EN');
  assert.equal(detectSpokenLanguage('डेढ़ सौ रुपये').language, 'HI');
  assert.equal(detectSpokenLanguage('दीडशे रुपये').language, 'MR');
});
