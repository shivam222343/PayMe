import { inrStringToPaise } from './currency';

const MIN_PAYMENT_PAISE = 100; // ₹1
const MAX_PAYMENT_PAISE = 10_000_000; // ₹1,00,000

export interface IncomingPaymentMessageInput {
  rawMessage: string;
  sender?: string;
  packageName?: string;
}

export interface ParsedIncomingPaymentMessage {
  isCredit: boolean;
  amountPaise: number | null;
  utrReference: string | null;
  payerVpa: string | null;
  sourceApp: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  rejectionReason?: string;
}

export const PAYMENT_APP_PACKAGES: Record<string, string> = {
  'net.one97.paytm': 'PAYTM',
  'com.paytm.business': 'PAYTM',
  'com.phonepe.app': 'PHONEPE',
  'com.phonepe.app.business': 'PHONEPE',
  'com.google.android.apps.nbu.paisa.user': 'GPAY',
  'com.google.android.apps.nbu.paisa.merchant': 'GPAY',
  'in.org.npci.upiapp': 'BHIM',
  'in.amazon.mShop.android.shopping': 'AMAZON_PAY',
  'com.dreamplug.androidapp': 'CRED',
  'com.whatsapp': 'WHATSAPP',
  'com.whatsapp.w4b': 'WHATSAPP',
  'money.super.payments': 'SUPER_MONEY',
  'com.naviapp': 'NAVI',
  'in.gokiwi.kiwitpap': 'KIWI',
  'com.fampay.in': 'FAMPAY',
  'money.jupiter': 'JUPITER',
  'com.epifi.paisa': 'FI',
  'com.sbi.lotusintouch': 'SBI',
  'com.sbi.SBIFreedomPlus': 'SBI',
  'com.snapwork.hdfc': 'HDFC',
  'com.hdfc.retail.netbanking': 'HDFC',
  'com.csam.icici.bank.imobile': 'ICICI',
  'com.axis.mobile': 'AXIS',
  'com.msf.kbank.mobile': 'KOTAK',
  'com.kotak.bank': 'KOTAK',
  'com.bankofbaroda.mconnect': 'BOB',
  'com.Version1': 'PNB',
  'com.canarabank.mobility': 'CANARA',
  'com.idfcfirstbank.optimus': 'IDFC',
  'com.fss.indus': 'INDUSIND',
  'com.fedmobile': 'FEDERAL',
};

export const SMS_MESSAGING_PACKAGES = new Set([
  'android.sms',
  'com.google.android.apps.messaging',
  'com.android.mms',
  'com.samsung.android.messaging',
  'com.oneplus.mms',
  'com.miui.mms',
  'com.truecaller',
]);

export function detectPaymentSourceApp(
  packageName?: string,
  sender?: string,
  rawMessage?: string,
): string {
  const pkg = packageName?.trim();
  if (pkg && PAYMENT_APP_PACKAGES[pkg]) {
    return PAYMENT_APP_PACKAGES[pkg];
  }

  const combined = `${sender ?? ''} ${rawMessage ?? ''}`.toLowerCase();
  if (combined.includes('paytm')) return 'PAYTM';
  if (combined.includes('phonepe')) return 'PHONEPE';
  if (combined.includes('gpay') || combined.includes('google pay')) return 'GPAY';
  if (combined.includes('bhim')) return 'BHIM';
  if (combined.includes('amazon pay')) return 'AMAZON_PAY';
  if (combined.includes('hdfc')) return 'HDFC';
  if (combined.includes('sbi')) return 'SBI';
  if (combined.includes('icici')) return 'ICICI';
  if (combined.includes('axis')) return 'AXIS';
  if (combined.includes('kotak')) return 'KOTAK';
  if (combined.includes('idfc')) return 'IDFC';
  if (combined.includes('indus')) return 'INDUSIND';
  if (combined.includes('canara')) return 'CANARA';
  if (combined.includes('bob') || combined.includes('baroda')) return 'BOB';
  if (combined.includes('pnb') || combined.includes('punjab national')) return 'PNB';
  if (combined.includes('yes bank') || combined.includes('yesb')) return 'YES_BANK';
  if (combined.includes('federal')) return 'FEDERAL';

  if (pkg && !SMS_MESSAGING_PACKAGES.has(pkg)) {
    return 'UPI_APP';
  }
  return 'BANK_SMS';
}

const SECURITY_OR_NON_CREDIT_PATTERN =
  /\b(otp|one[\s-]*time[\s-]*password|verification[\s-]*code|cvv|mpin|upi[\s-]*pin|declined|failed|unsuccessful|cancelled|canceled|rejected|collect[\s-]*request|has[\s-]*requested|requesting[\s-]+money|approve[\s-]+to[\s-]+pay|mandate[\s-]+created|autopay)\b/i;

const OUTGOING_OR_DEBIT_PATTERN =
  /\b(debited|withdrawn|spent|dr\.?\s*from|paid\s+to|sent\s+to|transferred\s+to|you\s+paid|money\s+sent)\b/i;

const EXPLICIT_CREDIT_TO_YOU_PATTERN =
  /\b(credited(?:\s+to|\s+by|\s+with|\s+for|\s+in)?|cr\.?\s+to|credit\s+alert|received(?:\s+from|\s+in|\s+to)?|money\s+received|payment\s+received|has\s+paid\s+you|paid\s+you|sent\s+you|deposited)\b/i;

const STRONG_RECEIVER_PHRASE_PATTERN =
  /(?:credited\s+to\s+your|received\s+(?:in|to)\s+your|paid\s+you|sent\s+you)/i;

const BALANCE_SEGMENT_PATTERN =
  /(?:avail(?:able)?|avl|avbl|total|clr|clear|current|closing)?\s*(?:bal(?:ance)?|amt\s*bal)\b[\s:.-]*(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d{1,2})?/gi;

function extractTransactionAmountPaise(cleanedText: string): number | null {
  const withoutBalances = cleanedText.replace(BALANCE_SEGMENT_PATTERN, ' ');

  const candidatePatterns = [
    /(?:credited(?:\s+(?:by|with|for|to))?|received|paid\s+you|sent\s+you|deposited|payment\s+(?:of|received))\s*(?:rs\.?|inr|₹)?\.?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:rs\.?|inr|₹)\.?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|is\s+|was\s+)?(?:credited|received|deposited)/i,
    /(?:₹|rs\.?|inr)\.?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\b([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹)\b/i,
  ];

  for (const pattern of candidatePatterns) {
    const match = withoutBalances.match(pattern);
    const rawNum = match?.[1]?.replace(/,/g, '');
    if (!rawNum || !/^\d+(?:\.\d{1,2})?$/.test(rawNum)) {
      continue;
    }

    try {
      const paise = inrStringToPaise(rawNum);
      if (paise >= MIN_PAYMENT_PAISE && paise <= MAX_PAYMENT_PAISE) {
        return paise;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function extractUtrReference(text: string): string | null {
  const labeledPattern =
    /(?:utr|rrn|upi[\s:/-]*(?:ref(?:erence)?(?:\s*no)?|id)?|ref(?:erence)?(?:\s*no)?|txn(?:\s*(?:id|ref(?:erence)?))?)[\s:#/-]*([a-z0-9]{8,24})/i;
  const labeled = text.match(labeledPattern);
  if (labeled?.[1] && /\d{4,}/.test(labeled[1])) {
    return labeled[1].toUpperCase();
  }

  const standaloneRrn = text.match(/\b(\d{12})\b/);
  if (standaloneRrn?.[1]) {
    return standaloneRrn[1];
  }

  return null;
}

function extractPayerVpa(text: string): string | null {
  const vpaMatch = text.match(/\b([a-z0-9._-]{2,64}@[a-z]{2,32})\b/i);
  return vpaMatch?.[1] ? vpaMatch[1].toLowerCase() : null;
}

export function parseIncomingPaymentMessage(
  input: IncomingPaymentMessageInput,
): ParsedIncomingPaymentMessage {
  const normalized = input.rawMessage.replace(/\s+/g, ' ').trim();
  const sourceApp = detectPaymentSourceApp(input.packageName, input.sender, normalized);

  if (normalized.length < 6) {
    return {
      isCredit: false,
      amountPaise: null,
      utrReference: null,
      payerVpa: null,
      sourceApp,
      confidence: 'LOW',
      rejectionReason: 'Message too short',
    };
  }

  if (SECURITY_OR_NON_CREDIT_PATTERN.test(normalized)) {
    return {
      isCredit: false,
      amountPaise: null,
      utrReference: null,
      payerVpa: null,
      sourceApp,
      confidence: 'LOW',
      rejectionReason: 'Non-credit alert (OTP, failed, or request)',
    };
  }

  const hasDebitCue = OUTGOING_OR_DEBIT_PATTERN.test(normalized);
  const hasExplicitCreditCue = EXPLICIT_CREDIT_TO_YOU_PATTERN.test(normalized);
  const hasStrongCreditToYou = STRONG_RECEIVER_PHRASE_PATTERN.test(normalized);

  if (hasDebitCue && !hasStrongCreditToYou) {
    return {
      isCredit: false,
      amountPaise: null,
      utrReference: null,
      payerVpa: null,
      sourceApp,
      confidence: 'LOW',
      rejectionReason: 'Outgoing debit message ignored',
    };
  }

  if (!hasExplicitCreditCue) {
    return {
      isCredit: false,
      amountPaise: null,
      utrReference: null,
      payerVpa: null,
      sourceApp,
      confidence: 'LOW',
      rejectionReason: 'No incoming payment credit keywords detected',
    };
  }

  const amountPaise = extractTransactionAmountPaise(normalized);
  if (!amountPaise) {
    return {
      isCredit: false,
      amountPaise: null,
      utrReference: null,
      payerVpa: null,
      sourceApp,
      confidence: 'LOW',
      rejectionReason: 'Valid INR amount not detected',
    };
  }

  const utrReference = extractUtrReference(normalized);
  const payerVpa = extractPayerVpa(normalized);
  const hasUpiOrBankCue = /\b(upi|vpa|a\/c|acct|account|neft|imps|utr|rrn|ref)\b/i.test(normalized);
  const confidence: 'HIGH' | 'MEDIUM' =
    utrReference || payerVpa || hasUpiOrBankCue || Boolean(input.packageName && PAYMENT_APP_PACKAGES[input.packageName])
      ? 'HIGH'
      : 'MEDIUM';

  return {
    isCredit: true,
    amountPaise,
    utrReference,
    payerVpa,
    sourceApp,
    confidence,
  };
}
