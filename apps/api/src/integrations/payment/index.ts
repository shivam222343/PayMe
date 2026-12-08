import { env } from '../../config/env';
import { HmacWebhookProvider } from './HmacWebhookProvider';
import { DirectUpiDevProvider, PaymentProvider } from './PaymentProvider';

export * from './PaymentProvider';
export * from './HmacWebhookProvider';

export function getPaymentProvider(overrideName?: string): PaymentProvider {
  const providerName = overrideName ?? env.PAYMENT_PROVIDER;

  if (env.PAYMENT_PROVIDER_WEBHOOK_SECRET) {
    return new HmacWebhookProvider({
      providerName: providerName || 'authorized_webhook_provider',
      apiKey: env.PAYMENT_PROVIDER_API_KEY,
      apiSecret: env.PAYMENT_PROVIDER_SECRET,
      webhookSecret: env.PAYMENT_PROVIDER_WEBHOOK_SECRET,
    });
  }

  return new DirectUpiDevProvider();
}
