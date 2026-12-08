# PayMe API Documentation (v1)

Base URL: `/api/v1`

## Foundation Endpoints (Phase 1)

### `GET /api/v1`
Returns API metadata and version status.

### `GET /api/v1/health`
Checks service availability, PostgreSQL connectivity (`SELECT 1`), Redis connectivity (`PING`), and active payment provider configuration status.

## Planned Modules (Phases 2–8)

- **Authentication (`/auth`)**: `POST /register`, `POST /login`, `POST /verify-otp`, `POST /refresh`, `POST /logout`, `GET /me`
- **Merchants (`/merchants`)**: `POST /`, `GET /profile`, `PATCH /profile`, `GET /payment-account`, `POST /payment-account`
- **Payments (`/payments`)**: `POST /orders`, `GET /orders/:id`, `GET /transactions`, `GET /transactions/:id`, `POST /:id/cancel`, `POST /:id/refund`, `GET /summary`
- **Webhooks (`/webhooks/:provider`)**: Signature-verified, idempotent payment confirmation webhook endpoint
- **Expenses (`/expenses`)**: CRUD + `/summary`
- **Analytics (`/analytics`)**: `/daily`, `/monthly`, `/revenue`, `/expenses`, `/profit-loss`
- **Notifications (`/notifications`)**: `GET /`, `PATCH /:id/read`
