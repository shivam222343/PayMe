import {
  formatInrDisplay,
  inrStringToPaise,
  normalizeAmountToInr,
  parseVoiceAmount,
} from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { PaymentOrderDto, paymentsApi } from '../../services/api';

export type VoiceFlowState =
  | 'IDLE'
  | 'LISTENING'
  | 'PROCESSING'
  | 'AMOUNT_DETECTED'
  | 'CONFIRMATION'
  | 'QR_GENERATED'
  | 'EXPIRED'
  | 'ERROR';

export interface VoiceDetectionSummary {
  transcript: string;
  amountPaise: number;
  displayAmount: string;
  detectedLanguage: SupportedLanguage;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  idempotencyKey: string;
}

function createIdempotencyKey(): string {
  return `voice_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export class VoicePaymentController {
  private isCreatingOrder = false;

  public processTranscript(
    transcript: string,
    preferredLanguage: SupportedLanguage,
  ): { ok: true; detection: VoiceDetectionSummary } | { ok: false; error: string } {
    const parsed = parseVoiceAmount(transcript, preferredLanguage);
    if (!parsed.success || parsed.amountPaise === undefined) {
      return {
        ok: false,
        error: parsed.errorMessage ?? 'Could not detect a valid amount from speech.',
      };
    }

    const normalized = normalizeAmountToInr(parsed.amountPaise);
    if (!normalized.valid || normalized.amountPaise === undefined || !normalized.displayAmount) {
      return {
        ok: false,
        error: normalized.errorMessage ?? 'Amount is outside supported UPI limits.',
      };
    }

    return {
      ok: true,
      detection: {
        transcript: transcript.trim(),
        amountPaise: normalized.amountPaise,
        displayAmount: normalized.displayAmount,
        detectedLanguage: parsed.language,
        confidence: parsed.confidence,
        idempotencyKey: createIdempotencyKey(),
      },
    };
  }

  public editDetectedAmount(
    current: VoiceDetectionSummary,
    newRupeeString: string,
  ): { ok: true; detection: VoiceDetectionSummary } | { ok: false; error: string } {
    try {
      const paise = inrStringToPaise(newRupeeString);
      const normalized = normalizeAmountToInr(paise);
      if (!normalized.valid || normalized.amountPaise === undefined || !normalized.displayAmount) {
        return { ok: false, error: normalized.errorMessage ?? 'Invalid amount' };
      }

      return {
        ok: true,
        detection: {
          ...current,
          amountPaise: normalized.amountPaise,
          displayAmount: formatInrDisplay(normalized.amountPaise),
          idempotencyKey: createIdempotencyKey(),
        },
      };
    } catch {
      return { ok: false, error: 'Enter a valid INR amount (e.g. 150 or 80.50).' };
    }
  }

  public async confirmAndCreateOrder(
    detection: VoiceDetectionSummary,
  ): Promise<PaymentOrderDto> {
    if (this.isCreatingOrder) {
      throw new Error('Payment order creation already in progress.');
    }

    this.isCreatingOrder = true;
    try {
      return await paymentsApi.createOrder({
        amountPaise: detection.amountPaise,
        source: 'VOICE',
        spokenTranscript: detection.transcript,
        spokenLanguage: detection.detectedLanguage,
        idempotencyKey: detection.idempotencyKey,
      });
    } finally {
      this.isCreatingOrder = false;
    }
  }
}

export const voicePaymentController = new VoicePaymentController();
