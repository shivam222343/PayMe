# PayMe Database Schema Architecture

PostgreSQL is the single source of truth for all PayMe business, payment, and accounting data, managed via Prisma ORM (`apps/api/prisma/schema.prisma`).

## Design Rules

1. **Integer Paise**: Every monetary column (`amountPaise`) is stored as an integer (`Int` / `BigInt` where appropriate; `Int` supports up to ~₹2.14 crore per order and we use `BigInt` or `Int` safely — `Int` for single order/expense amounts and `BigInt` or SQL `SUM()::bigint` for aggregates).
2. **Strict State Machines**: `PaymentOrder.status` and `Transaction.status` follow explicit enums (`CREATED`, `PENDING`, `PROCESSING`, `SUCCESS`, `FAILED`, `EXPIRED`, `CANCELLED`, `REFUNDED`).
3. **Idempotency**:
   - `PaymentOrder.orderReference` is unique (`PAYME_...`).
   - `Transaction.providerTransactionReference` has a unique constraint (`(provider, providerTransactionReference)` or unique nullable token) to block duplicate ledger entries.
   - `PaymentWebhook` enforces uniqueness on `(provider, eventReference)` so duplicate webhook deliveries are safely ignored.
4. **Soft Audit & Immutability**: Financial transactions are never hard-deleted. Expenses and administrative actions emit rows into `AuditLog`.
5. **UTC Storage**: All `createdAt`, `updatedAt`, `expiresAt`, `paidAt`, and `expenseDate` timestamps are stored in UTC (`timestamptz`) and formatted in `Asia/Kolkata` (IST) for merchant presentation.

## Core Models

- **`User`**: Authentication identity, bcrypt password hash, phone/email, role (`MERCHANT`, `ADMIN`), preferred language (`EN`, `HI`, `MR`), verification flag.
- **`RefreshToken`**: Hashed refresh tokens supporting rotation and revocation on logout/compromise.
- **`Merchant`**: Business profile (`businessName`, `businessCategory`, `address`, `merchantStatus`) linked 1:1 to `User`.
- **`MerchantPaymentAccount`**: Configured UPI payment identity (`upiId`, `provider`, `providerMerchantReference`, `verificationStatus`, `isActive`). Never stores UPI PINs or banking passwords.
- **`PaymentOrder`**: Payment initiation request (`orderReference`, `amountPaise`, `currency`, `upiUri`, `status`, `verificationMode`, `expiresAt`).
- **`Transaction`**: Verified/tracked payment record linked to `PaymentOrder` with `providerTransactionReference`, `paymentMethod`, `status`, `paidAt`, and refund tracking (`refundedAmountPaise`, `refundReference`).
- **`PaymentWebhook`**: Durable webhook inbox storing raw event metadata, `signatureVerified`, and `processingStatus` for idempotent processing and replay diagnostics.
- **`ExpenseCategory`**: Default system categories (Inventory & Stock, Rent, Electricity, Transportation, Employee Salaries, Maintenance, Food, Marketing, Miscellaneous) plus merchant-custom categories.
- **`Expense`**: Daily business expenses (`amountPaise`, `categoryId`, `description`, `expenseDate`, `receiptUrl`, `deletedAt` for audit-safe soft deletion).
- **`MerchantNotification`**: In-app alerts for payments, expirations, and summaries.
- **`AuditLog`**: Immutable trail of security, financial, and admin actions.
