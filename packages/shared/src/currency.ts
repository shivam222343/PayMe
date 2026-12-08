/**
 * Integer-safe monetary and UPI helpers for PayMe.
 * Never uses floating-point arithmetic for financial sums or conversions.
 */

export function normalizeIndianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return phone.trim();
}

export function paiseToInrDecimalString(amountPaise: number): string {
  if (!Number.isInteger(amountPaise)) {
    throw new Error('amountPaise must be an integer');
  }
  const sign = amountPaise < 0 ? '-' : '';
  const abs = Math.abs(amountPaise);
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  return `${sign}${rupees}.${paise.toString().padStart(2, '0')}`;
}

export function formatInrDisplay(amountPaise: number): string {
  if (!Number.isInteger(amountPaise)) {
    throw new Error('amountPaise must be an integer');
  }
  const sign = amountPaise < 0 ? '-' : '';
  const abs = Math.abs(amountPaise);
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  if (paise === 0) {
    return `${sign}₹${formattedRupees}`;
  }
  return `${sign}₹${formattedRupees}.${paise.toString().padStart(2, '0')}`;
}

export function inrStringToPaise(input: string): number {
  const cleaned = input.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid INR amount format: "${input}"`);
  }
  const [rupeePart = '0', paisePart = ''] = cleaned.split('.');
  const rupees = Number.parseInt(rupeePart, 10);
  const paise = Number.parseInt(paisePart.padEnd(2, '0'), 10);
  return rupees * 100 + paise;
}

export interface BuildUpiUriInput {
  upiId: string;
  merchantName: string;
  amountPaise: number;
  orderReference: string;
  note?: string;
}

export function buildUpiPaymentUri(input: BuildUpiUriInput): string {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Payment URI requires positive integer amountPaise');
  }
  const params = new URLSearchParams({
    pa: input.upiId.trim(),
    pn: input.merchantName.trim().slice(0, 50),
    am: paiseToInrDecimalString(input.amountPaise),
    cu: 'INR',
    tr: input.orderReference,
    tn: (input.note?.trim() || input.orderReference).slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}

export function generateOrderReference(prefix = 'PAYME'): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `${prefix}_${timestamp}_${random}`;
}
