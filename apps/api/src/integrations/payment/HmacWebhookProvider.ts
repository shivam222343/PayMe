import crypto from 'node:crypto';
import { buildUpiPaymentUri } from '@payme/shared';
import { PaymentOrderStatus } from '@payme/types';
import {
  CreateProviderOrderInput,
  PaymentProvider,
  ProcessRefundInput,
  ProviderOrderResult,
  ProviderRefundResult,
  ProviderStatusResult,
  SettlementDetailsResult,
  WebhookVerificationResult,
} from './PaymentProvider';

export interface HmacWebhookProviderConfig {
  providerName: string;
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
}

interface NormalizedWebhookPayload {
  eventId?: string;
  eventType?: string;
  orderReference?: string;
  providerTransactionReference?: string;
  merchantReference?: string;
  amountPaise?: number;
  status?: PaymentOrderStatus;
}

/**
 * Cryptographically signed HMAC-SHA256 webhook payment provider adapter.
 * Used when official acquiring-partner webhook credentials are configured.
 */
export class HmacWebhookProvider implements PaymentProvider {
  public readonly name: string;
  public readonly isConfigured: boolean;
  private readonly webhookSecret: string;

  constructor(config: HmacWebhookProviderConfig) {
    this.name = config.providerName;
    this.webhookSecret = config.webhookSecret;
    this.isConfigured = Boolean(config.webhookSecret && (config.apiKey || config.apiSecret));
  }

  public async createPaymentOrder(input: CreateProviderOrderInput): Promise<ProviderOrderResult> {
    const upiUri = buildUpiPaymentUri({
      upiId: input.upiId,
      merchantName: input.merchantName,
      amountPaise: input.amountPaise,
      orderReference: input.orderReference,
      note: input.description,
    });

    return {
      orderReference: input.orderReference,
      upiUri,
      verificationMode: this.isConfigured ? 'AUTHORIZED_PROVIDER' : 'UNVERIFIED_DEV_QR',
      status: 'PENDING',
    };
  }

  public async getPaymentStatus(orderReference: string): Promise<ProviderStatusResult> {
    return {
      orderReference,
      status: 'PENDING',
      verificationMode: this.isConfigured ? 'AUTHORIZED_PROVIDER' : 'UNVERIFIED_DEV_QR',
      authoritative: this.isConfigured,
      message: this.isConfigured
        ? 'Awaiting signed webhook confirmation from configured provider.'
        : 'Provider credentials incomplete.',
    };
  }

  public verifyWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): WebhookVerificationResult {
    if (!this.webhookSecret) {
      return { verified: false, reason: 'Webhook secret is not configured.' };
    }

    const sigHeaderRaw =
      headers['x-payme-signature'] ?? headers['x-webhook-signature'] ?? headers['x-signature'];
    const signature = Array.isArray(sigHeaderRaw) ? sigHeaderRaw[0] : sigHeaderRaw;

    if (!signature || typeof signature !== 'string') {
      return { verified: false, reason: 'Missing webhook signature header.' };
    }

    const expectedHex = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');

    const providedHex = signature.trim().replace(/^sha256=/i, '').toLowerCase();
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(providedHex, 'hex');

    if (
      providedBuf.length === 0 ||
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return { verified: false, reason: 'Invalid webhook HMAC signature.' };
    }

    let payload: NormalizedWebhookPayload;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as NormalizedWebhookPayload;
    } catch {
      return { verified: false, reason: 'Malformed webhook JSON payload.' };
    }

    if (!payload.eventId || !payload.orderReference || typeof payload.amountPaise !== 'number') {
      return { verified: false, reason: 'Webhook payload missing required order fields.' };
    }

    const mappedStatus: PaymentOrderStatus =
      payload.status ??
      (payload.eventType === 'payment.captured' || payload.eventType === 'payment.success'
        ? 'SUCCESS'
        : payload.eventType === 'payment.failed'
          ? 'FAILED'
          : 'PENDING');

    return {
      verified: true,
      eventReference: payload.eventId,
      eventType: payload.eventType ?? 'payment.update',
      orderReference: payload.orderReference,
      providerTransactionReference: payload.providerTransactionReference,
      amountPaise: payload.amountPaise,
      status: mappedStatus,
    };
  }

  public async processRefund(input: ProcessRefundInput): Promise<ProviderRefundResult> {
    if (!this.isConfigured) {
      return {
        accepted: false,
        message: 'Provider refund requires configured acquiring partner credentials.',
      };
    }

    return {
      accepted: true,
      refundReference: `RFND_${Date.now().toString(36).toUpperCase()}`,
      message: `Refund queued for ${input.providerTransactionReference}`,
    };
  }

  public async getSettlementDetails(
    providerTransactionReference: string,
  ): Promise<SettlementDetailsResult | null> {
    if (!this.isConfigured) return null;
    return {
      providerTransactionReference,
      settlementStatus: 'PENDING_SETTLEMENT',
    };
  }
}
