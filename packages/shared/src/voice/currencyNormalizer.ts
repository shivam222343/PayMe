import { formatInrDisplay, paiseToInrDecimalString } from '../currency';

export const DEFAULT_MIN_PAYMENT_PAISE = 100; // ₹1
export const DEFAULT_MAX_PAYMENT_PAISE = 10_000_000; // ₹1,00,000

export interface NormalizedCurrencyAmount {
  valid: boolean;
  amountPaise?: number;
  inrDecimalString?: string;
  displayAmount?: string;
  currency: 'INR';
  errorCode?: 'BELOW_MINIMUM' | 'EXCEEDS_LIMIT' | 'INVALID_INTEGER';
  errorMessage?: string;
}

export function normalizeAmountToInr(
  amountPaise: number,
  limits: { minPaise?: number; maxPaise?: number } = {},
): NormalizedCurrencyAmount {
  const minPaise = limits.minPaise ?? DEFAULT_MIN_PAYMENT_PAISE;
  const maxPaise = limits.maxPaise ?? DEFAULT_MAX_PAYMENT_PAISE;

  if (!Number.isInteger(amountPaise)) {
    return {
      valid: false,
      currency: 'INR',
      errorCode: 'INVALID_INTEGER',
      errorMessage: 'Amount must resolve to whole paise.',
    };
  }

  if (amountPaise < minPaise) {
    return {
      valid: false,
      currency: 'INR',
      errorCode: 'BELOW_MINIMUM',
      errorMessage: `Minimum payment amount is ${formatInrDisplay(minPaise)}.`,
    };
  }

  if (amountPaise > maxPaise) {
    return {
      valid: false,
      currency: 'INR',
      errorCode: 'EXCEEDS_LIMIT',
      errorMessage: `Amount exceeds maximum limit of ${formatInrDisplay(maxPaise)}.`,
    };
  }

  return {
    valid: true,
    amountPaise,
    inrDecimalString: paiseToInrDecimalString(amountPaise),
    displayAmount: formatInrDisplay(amountPaise),
    currency: 'INR',
  };
}
