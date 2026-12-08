# PayMe Architecture & Implementation Plan

> **PayMe** — *Speak. Generate. Get Paid.*
> Voice-First UPI Payment Acceptance & Smart Financial Management Platform for Indian Shopkeepers and Small Businesses.

---

## 1. High-Level Architecture

PayMe uses a modular TypeScript monorepo separating client applications, backend API, and shared contracts:

```text
payme/
├── apps/
│   ├── mobile/          # Merchant Android-first mobile app (React Native + Expo + Expo Router)
│   ├── admin/           # Platform Administration Dashboard (React + Vite + Tailwind CSS)
│   └── api/             # REST & Socket.IO Backend (Node.js + Express + Prisma + Redis)
├── packages/
│   ├── types/           # Shared domain types, enums, API contracts, design tokens
│   ├── validation/      # Shared Zod schemas (auth, payments, expenses, amounts)
│   └── shared/          # Pure utilities (paise currency math, UPI URI builder, constants)
├── infrastructure/
│   ├── docker/          # Dockerfiles for API and Admin
│   └── deployment/      # Production deployment & reverse-proxy notes
├── docs/                # Architecture, schema, API, and payment integration docs
├── docker-compose.yml   # Local PostgreSQL 16 + Redis 7 + API + Admin stack
├── .env.example         # Root environment template
└── package.json         # npm workspaces root
```

### Runtime Topology

1. **Merchant Mobile App (`apps/mobile`)**:
   - Voice-first home screen supporting English, Hindi, and Marathi amount recognition.
   - Connects to `apps/api` via HTTPS/REST (`/api/v1`) and authenticated Socket.IO rooms (`merchant:{merchantId}`).
   - Stores JWT tokens in `expo-secure-store`.
2. **Backend API (`apps/api`)**:
   - Express + TypeScript REST API (`/api/v1`) with Helmet, CORS, Pino structured logging, Zod validation, and Redis-backed rate limiting.
   - **PostgreSQL (via Prisma ORM)** is the single source of truth for all users, merchants, payment orders, transactions, webhooks, expenses, notifications, and audit logs.
   - **Redis** stores ephemeral data only: OTP codes with TTL, temporary QR/payment sessions, short-lived merchant profile cache, rate-limit counters, and distributed locks (`payment:lock:{orderId}`).
   - **Socket.IO** pushes real-time verified payment updates (`payment:created`, `payment:success`, `payment:failed`, `payment:expired`, `dashboard:updated`).
   - **Modular `PaymentProvider` interface** abstracts payment order creation, status polling, webhook signature verification, refunds, and settlements.
3. **Web Admin Dashboard (`apps/admin`)**:
   - React + Vite + Tailwind CSS + Recharts + TanStack Query.
   - Role-based access control (`ADMIN` / `SUPER_ADMIN`), merchant oversight, transaction monitoring, system health (API, Postgres, Redis), and audit log inspection.

---

## 2. Core Engineering & Financial Principles

- **Monetary Precision**: All monetary amounts are stored and computed exclusively as **integer paise** (`100 paise = ₹1`). Floating-point arithmetic is prohibited for money calculations.
- **Authoritative Payment Verification**:
  - A dynamic `upi://pay?...` QR initiates payment; it is **not** proof of payment.
  - Only cryptographically verified webhooks or signed status responses from an authorized acquiring bank / payment aggregator can transition a `PaymentOrder` / `Transaction` to `SUCCESS`.
  - Without configured provider credentials, PayMe runs in `UNVERIFIED_DEV_QR` mode, clearly labeling orders as unverified/pending and never simulating authoritative real payments.
  - SMS/email scraping (e.g., as explored in experimental self-hosted projects like YouPI-PG) is intentionally excluded from production verification.
- **Data Isolation & Auditability**:
  - Every merchant-scoped query filters by authenticated `merchantId`.
  - Successful financial transactions are never deleted; corrections use `REFUNDED` / reversal records with `AuditLog` entries.
  - No UPI PINs, bank passwords, or card credentials are ever collected or stored.

---

## 3. Incremental Delivery Roadmap

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **Phase 1** | Workspace inspection, monorepo setup, TypeScript, shared packages, Express API skeleton, Prisma schema, Redis client, Expo mobile skeleton, Vite Admin skeleton, Docker Compose, env templates | **In Progress** |
| **Phase 2** | Splash, onboarding, auth (register, login, OTP provider interface, JWT refresh rotation), merchant profile setup, mobile navigation & design system | Planned |
| **Phase 3** | Voice recognition engine (EN/HI/MR), amount parser, INR normalizer, confirmation flow, payment session creation | Planned |
| **Phase 4** | Dynamic UPI QR generation, QR screen, expiration timer, payment request history | Planned |
| **Phase 5** | Modular `PaymentProvider`, webhook signature verification, idempotent processing, Socket.IO real-time updates | Planned |
| **Phase 6** | Financial management, expense CRUD + categories, P&L estimates, Recharts/mobile charts, CSV/PDF exports | Planned |
| **Phase 7** | Admin dashboard (RBAC, merchant/transaction management, system health, audit logs) | Planned |
| **Phase 8** | Modular AI Financial Assistant grounded strictly in PostgreSQL records | Planned |
| **Phase 9** | Comprehensive unit/integration/security tests, production build, deployment hardening | Planned |
