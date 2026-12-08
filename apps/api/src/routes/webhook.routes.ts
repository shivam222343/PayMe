import { Router } from 'express';
import { handleProviderWebhookController } from '../controllers/webhook.controller';

export const webhookRouter = Router();

webhookRouter.post('/:provider', handleProviderWebhookController);
