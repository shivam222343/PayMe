import { NextFunction, Request, Response } from 'express';
import { processPaymentWebhook } from '../services/webhook.service';
import { AppError } from '../utils/AppError';

export async function handleProviderWebhookController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!rawBody) {
      throw new AppError(400, 'MISSING_RAW_BODY', 'Raw request payload is required for signature verification');
    }

    const result = await processPaymentWebhook({
      providerParam: String(req.params.provider),
      headers: req.headers,
      rawBody,
    });

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
