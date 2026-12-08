import { NextFunction, Request, Response } from 'express';
import { normalizeAmountToInr, parseVoiceAmount } from '@payme/shared';
import {
  cancelMerchantPaymentOrder,
  confirmManualMerchantPaymentOrder,
  createMerchantPaymentOrder,
  getMerchantPaymentOrderById,
  listMerchantPaymentOrders,
  verifyIncomingPaymentMessage,
} from '../services/paymentOrder.service';
import { transcribeAndParseVoiceAudio } from '../services/speechTranscription.service';
import {
  getMerchantPaymentSummary,
  getMerchantTransactionById,
  listMerchantTransactions,
  recordCashCollection,
  refundMerchantTransaction,
} from '../services/transaction.service';
import { AppError } from '../utils/AppError';

export async function parseVoiceTranscriptController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { transcript, preferredLanguage } = req.body as {
      transcript: string;
      preferredLanguage?: 'EN' | 'HI' | 'MR';
    };

    const parsed = parseVoiceAmount(transcript, preferredLanguage ?? 'EN');
    if (!parsed.success || parsed.amountPaise === undefined) {
      throw new AppError(
        422,
        parsed.errorCode ?? 'UNRECOGNIZED_AMOUNT',
        parsed.errorMessage ?? 'Unable to extract payment amount from speech',
      );
    }

    const normalized = normalizeAmountToInr(parsed.amountPaise);
    if (!normalized.valid) {
      throw new AppError(
        422,
        normalized.errorCode ?? 'INVALID_AMOUNT',
        normalized.errorMessage ?? 'Amount outside valid range',
      );
    }

    res.json({
      success: true,
      data: {
        amountPaise: normalized.amountPaise,
        inrDecimalString: normalized.inrDecimalString,
        displayAmount: normalized.displayAmount,
        currency: normalized.currency,
        detectedLanguage: parsed.language,
        confidence: parsed.confidence,
        normalizedTranscript: parsed.normalizedTranscript,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function transcribeVoiceAudioController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const file = (req as Request & { file?: Express.Multer.File }).file;
    const body = (req.body ?? {}) as {
      audioBase64?: string;
      mimeType?: string;
      preferredLanguage?: string;
    };

    let buffer: Buffer | null = file?.buffer ?? null;
    let mimeType = file?.mimetype || body.mimeType || 'audio/mp4';
    const filename = file?.originalname || 'voice.m4a';

    if ((!buffer || buffer.length === 0) && typeof body.audioBase64 === 'string') {
      const cleaned = body.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
      if (cleaned) {
        buffer = Buffer.from(cleaned, 'base64');
      }
    }

    if (!buffer || buffer.length === 0) {
      throw new AppError(400, 'AUDIO_REQUIRED', 'Audio recording is required.');
    }

    if (buffer.length > 5 * 1024 * 1024) {
      throw new AppError(413, 'AUDIO_TOO_LARGE', 'Audio recording exceeds 5MB limit.');
    }

    const rawLang = typeof body.preferredLanguage === 'string' ? body.preferredLanguage : undefined;
    const preferredLanguage =
      rawLang === 'EN' || rawLang === 'HI' || rawLang === 'MR' ? rawLang : 'EN';

    const result = await transcribeAndParseVoiceAudio({
      merchantId: req.auth?.merchantId ?? undefined,
      buffer,
      filename,
      mimeType,
      preferredLanguage,
    });

    res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function createPaymentOrderController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const result = await createMerchantPaymentOrder(merchantId, userId, req.body);
    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: result.order,
      ...(result.idempotentReplay ? { idempotentReplay: true } : {}),
    });
  } catch (err) {
    next(err);
  }
}

export async function getPaymentOrderController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const order = await getMerchantPaymentOrderById(merchantId, String(req.params.id));
    res.json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
}

export async function listPaymentOrdersController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listMerchantPaymentOrders(merchantId, { page, limit });
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (err) {
    next(err);
  }
}

export async function cancelPaymentOrderController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const cancelled = await cancelMerchantPaymentOrder(
      merchantId,
      userId,
      String(req.params.id),
    );
    res.json({ success: true, data: cancelled });
  } catch (err) {
    next(err);
  }
}

export async function confirmManualPaymentOrderController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const result = await confirmManualMerchantPaymentOrder(
      merchantId,
      userId,
      String(req.params.id),
    );
    res.json({
      success: true,
      data: result.order,
      transactionId: result.transactionId,
      alreadyConfirmed: result.alreadyConfirmed,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyIncomingMessageController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const result = await verifyIncomingPaymentMessage(merchantId, userId, req.body);
    res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function listTransactionsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const q = req.query as unknown as {
      page: number;
      limit: number;
      range: 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';
      from?: string;
      to?: string;
      search?: string;
      method?: 'UPI' | 'CASH';
      status?:
        | 'CREATED'
        | 'PENDING'
        | 'PROCESSING'
        | 'SUCCESS'
        | 'FAILED'
        | 'EXPIRED'
        | 'CANCELLED'
        | 'REFUNDED';
    };
    const result = await listMerchantTransactions(merchantId, q);
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (err) {
    next(err);
  }
}

export async function getTransactionByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const txn = await getMerchantTransactionById(merchantId, String(req.params.id));
    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

export async function recordCashPaymentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const txn = await recordCashCollection(merchantId, userId, req.body);
    res.status(201).json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

export async function refundTransactionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const userId = req.auth!.userId;
    const refunded = await refundMerchantTransaction(
      merchantId,
      userId,
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data: refunded });
  } catch (err) {
    next(err);
  }
}

export async function getPaymentSummaryController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const merchantId = req.auth!.merchantId!;
    const summary = await getMerchantPaymentSummary(merchantId);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}
