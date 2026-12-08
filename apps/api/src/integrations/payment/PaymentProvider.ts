import { buildUpiPaymentUri } from '@payme/shared';
import { PaymentOrderStatus, VerificationMode } from '@payme/types';

export interface CreateProviderOrderInput {
  orderReference: string;
  merchantId: string;
  merchantName: string;
  upiId: string;
  amountPaise: number;
  description?: string;
}

export interface ProviderOrderResult {
  orderReference: string;
  upiUri: string;
  verificationMode: VerificationMode;
  status: PaymentOrderStatus;
  providerOrderReference?: string;
}

export interface ProviderStatusResult {
  orderReference: string;
  status: PaymentOrderStatus;
  verificationMode: VerificationMode;
  providerTransactionReference?: string;
  authoritative: boolean;
  message: string;
}

export interface WebhookVerificationResult {
  verified: boolean;
  eventReference?: string;
  eventType?: string;
  orderReference?: string;
  providerTransactionReference?: string;
  amountPaise?: number;
  status?: PaymentOrderStatus;
  reason?: string;
}

export interface ProcessRefundInput {
  providerTransactionReference: string;
  amountPaise: number;
  reason: string;
}

export interface ProviderRefundResult {
  accepted: boolean;
  refundReference?: string;
  message: string;
}

export interface SettlementDetailsResult {
  providerTransactionReference: string;
  settledAt?: Date;
  utr?: string;
  settlementStatus: string;
}

export interface PaymentProvider {
  readonly name: string;
  readonly isConfigured: boolean;
  createPaymentOrder(input: CreateProviderOrderInput): Promise<ProviderOrderResult>;
  getPaymentStatus(orderReference: string): Promise<ProviderStatusResult>;
  verifyWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): WebhookVerificationResult;
  processRefund(input: ProcessRefundInput): Promise<ProviderRefundResult>;
  getSettlementDetails(providerTransactionReference: string): Promise<SettlementDetailsResult | null>;
}

/**
 * Development / direct merchant UPI QR provider.
 * Generates valid NPCI `upi://pay` URIs without claiming authoritative payment verification.
 */
export class DirectUpiDevProvider implements PaymentProvider {
  public readonly name = 'direct_upi_dev';
  public readonly isConfigured = false;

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
      verificationMode: 'UNVERIFIED_DEV_QR',
      status: 'PENDING',
    };
  }

  public async getPaymentStatus(orderReference: string): Promise<ProviderStatusResult> {
    return {
      orderReference,
      status: 'PENDING',
      verificationMode: 'UNVERIFIED_DEV_QR',
      authoritative: false,
      message: 'Automatic payment verification requires an authorized acquiring bank/payment provider.',
    };
  }

  public verifyWebhook(): WebhookVerificationResult {
    return {
      verified: false,
      reason: 'No authorized payment provider webhook secret is configured in direct_upi_dev mode.',
    };
  }

  public async processRefund(): Promise<ProviderRefundResult> {
    return {
      accepted: false,
      message: 'Automated refunds require an authorized payment provider integration.',
    };
  }

  public async getSettlementDetails(): Promise<SettlementDetailsResult | null> {
    return null;
  }
}
