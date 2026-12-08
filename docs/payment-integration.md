# PayMe UPI Payment Integration Architecture

## 1. Regulatory & Security Boundary

PayMe is a **voice-first payment acceptance and financial management platform**, **not** an unauthorized payment aggregator or payment gateway.

- **Direct UPI QR Initiation (MVP / Development Mode)**:
  - Generates standard NPCI-compatible `upi://pay` URIs using the merchant's configured UPI ID (`pa`), merchant display name (`pn`), exact INR amount (`am` formatted with 2 decimals from integer paise), currency (`cu=INR`), and unique order reference (`tn` / `tr`).
  - **Important**: A UPI QR code only initiates a payment request. It does **not** confirm payment completion.
- **Authoritative Confirmation**:
  - Reliable confirmation requires integration with an **authorized acquiring bank** or **licensed UPI payment aggregator** via official APIs and cryptographically signed webhooks.
  - PayMe **never** uses SMS scraping, notification listeners, Gmail/IMAP reading, customer screenshots, or frontend success callbacks as authoritative proof of payment.
  - When no authorized payment provider credentials are configured, PayMe operates in `UNVERIFIED_DEV_QR` mode, explicitly labeling QR orders as unverified/pending and disabling automatic `SUCCESS` transitions.

---

## 2. Modular `PaymentProvider` Contract

All provider integrations implement the TypeScript `PaymentProvider` interface in `apps/api/src/integrations/payment/`:

```ts
export interface PaymentProvider {
  readonly name: string;
  readonly isConfigured: boolean;
  createPaymentOrder(input: CreateProviderOrderInput): Promise<ProviderOrderResult>;
  getPaymentStatus(orderReference: string): Promise<ProviderStatusResult>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): WebhookVerificationResult;
  processRefund(input: ProcessRefundInput): Promise<ProviderRefundResult>;
  getSettlementDetails(providerTransactionReference: string): Promise<SettlementDetailsResult | null>;
}
```

### Reference Study (`youpi-pg/YouPI-PG`)

We reviewed the architectural concepts of `youpi-pg/YouPI-PG`:
- Dynamic SVG/QR checkout generation tied to exact order amounts.
- Unique order references and checkout session expiration windows.
- Signed webhook delivery to merchant backends.
- Concurrency/collision awareness when matching static-VPA transactions.

PayMe intentionally **rejects** YouPI-PG's SMS/email/notification-scraper verification pattern for production reliability and compliance, adopting a strict authorized-provider `PaymentProvider` abstraction + PostgreSQL idempotency constraints instead.
