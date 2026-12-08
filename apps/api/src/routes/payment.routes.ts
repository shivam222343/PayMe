import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  cashPaymentSchema,
  createPaymentOrderSchema,
  paginationQuerySchema,
  refundTransactionSchema,
  supportedLanguageSchema,
  transactionFilterQuerySchema,
  verifyIncomingPaymentMessageSchema,
} from '@payme/validation';
import {
  cancelPaymentOrderController,
  confirmManualPaymentOrderController,
  createPaymentOrderController,
  getPaymentOrderController,
  getPaymentSummaryController,
  getTransactionByIdController,
  listPaymentOrdersController,
  listTransactionsController,
  parseVoiceTranscriptController,
  recordCashPaymentController,
  refundTransactionController,
  transcribeVoiceAudioController,
  verifyIncomingMessageController,
} from '../controllers/payment.controller';
import { authenticate, requireMerchant } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';

const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

export const paymentRouter = Router();

paymentRouter.use(authenticate, requireMerchant);

paymentRouter.post(
  '/voice/parse',
  validateBody(
    z.object({
      transcript: z.string().max(300),
      preferredLanguage: supportedLanguageSchema.optional(),
    }),
  ),
  parseVoiceTranscriptController,
);

paymentRouter.post('/voice/transcribe', voiceUpload.single('audio'), transcribeVoiceAudioController);

paymentRouter.post('/orders', validateBody(createPaymentOrderSchema), createPaymentOrderController);
paymentRouter.get('/orders', validateQuery(paginationQuerySchema), listPaymentOrdersController);
paymentRouter.get('/orders/:id', getPaymentOrderController);
paymentRouter.post('/:id/cancel', cancelPaymentOrderController);
paymentRouter.post('/:id/confirm-manual', confirmManualPaymentOrderController);
paymentRouter.post(
  '/verify-incoming-message',
  validateBody(verifyIncomingPaymentMessageSchema),
  verifyIncomingMessageController,
);

paymentRouter.get('/transactions', validateQuery(transactionFilterQuerySchema), listTransactionsController);
paymentRouter.get('/transactions/:id', getTransactionByIdController);
paymentRouter.post('/cash', validateBody(cashPaymentSchema), recordCashPaymentController);
paymentRouter.post('/:id/refund', validateBody(refundTransactionSchema), refundTransactionController);
paymentRouter.get('/summary', getPaymentSummaryController);
