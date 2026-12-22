# Prowider – Lead Generation & Automatic Distribution System

A complete full-stack lead intake, concurrency-safe automatic distribution, monthly quota management, HMAC-verified payment webhook simulation, and outbox notification recovery system built with **Next.js App Router**, **TypeScript (strict mode)**, **PostgreSQL**, **Prisma ORM**, **Zod**, **TanStack Query**, **Nodemailer**, **Tailwind CSS**, and **Vitest**.

---

## Key Features

- **Public Customer Enquiry Form (`/request-service`)**: Accessible without authentication; fetches services from PostgreSQL; normalizes mobile numbers; enforces database-level unique `(mobileNumber, serviceId)`; automatically runs allocation.
- **Exact Automatic Lead Distribution**: Assigns every allocated lead to **exactly 3 distinct eligible providers** with mandatory provider rules and persistent PostgreSQL round-robin rotation.
- **Concurrency-Safe Transactions**: Serializes lead allocation, retries, provider status changes, and payment quota resets using PostgreSQL transaction-scoped advisory locks (`pg_advisory_xact_lock`) plus atomic conditional quota updates and DB `CHECK` constraints.
- **Monthly Quota Management**: Shared 10-lead monthly quota per provider with full historical retention of lead assignments and prior quota cycles.
- **Provider Dashboard (`/dashboard`)**: Evaluator-protected common dashboard displaying all 8 providers, live overview KPIs, search, service/provider filters, server-side pagination, and **automatic 2-second TanStack Query polling**.
- **Secure Simulated Payment Webhooks**: `POST /api/subscribe` creates pending subscriptions without resetting quotas; `POST /api/webhook/payment-success` verifies HMAC-SHA256 `X-Webhook-Signature` against the exact raw request body using `crypto.timingSafeEqual` with dual idempotency on event IDs and payment references.
- **Transactional Outbox Notifications & Recovery**: Creates notification jobs inside the allocation transaction, dispatches outside the transaction via Nodemailer (or clearly labeled `simulation` mode when SMTP is unconfigured), and uses atomic job claiming with stale-job recovery.
- **Protected Evaluator Testing Panel (`/test-tools`)**: Execute 1 / 10 / 20 parallel lead generation tests, duplicate race tests, provider status toggles, HMAC webhook simulations, pending allocation retries, notification failure/retry tests, and 9 live SQL consistency checks.

---

## Technology Stack

- **Framework**: Next.js 15 (App Router) + React 19 + TypeScript (strict)
- **Styling & UI**: Tailwind CSS v4 + Shadcn-style UI components + Lucide React + Sonner
- **Database & ORM**: PostgreSQL (Neon / Supabase compatible) + Prisma ORM v6
- **Validation & Auth**: Zod + HMAC-SHA256 HttpOnly signed evaluator session cookies
- **Data Fetching**: TanStack Query v5 (2-second polling on `/dashboard`)
- **Notifications**: Nodemailer (with explicit `simulation` fallback)
- **Testing**: Vitest (unit + PostgreSQL integration/concurrency suite) + `scripts/concurrency-test.ts`

---

## Project Architecture

```text
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   │   ├── migration_lock.toml
│   │   └── 20261222000000_init/migration.sql
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── page.tsx
│   │   ├── request-service/page.tsx
│   │   ├── dashboard/page.tsx
│   │   ├── test-tools/page.tsx
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── services/route.ts
│   │       ├── leads/route.ts
│   │       ├── providers/route.ts
│   │       ├── providers/[id]/leads/route.ts
│   │       ├── dashboard/route.ts
│   │       ├── allocations/pending/route.ts
│   │       ├── allocations/retry/route.ts
│   │       ├── subscribe/route.ts
│   │       ├── webhook/payment-success/route.ts
│   │       ├── payments/route.ts
│   │       ├── notifications/route.ts
│   │       ├── notifications/retry/route.ts
│   │       └── test-tools/
│   │           ├── login/route.ts
│   │           ├── logout/route.ts
│   │           ├── session/route.ts
│   │           ├── generate-leads/route.ts
│   │           ├── simulate-payment/route.ts
│   │           ├── provider-status/route.ts
│   │           └── consistency/route.ts
│   ├── components/
│   │   ├── ui/
│   │   ├── providers/
│   │   ├── dashboard/
│   │   ├── enquiry/
│   │   ├── test-tools/
│   │   ├── evaluator-login-card.tsx
│   │   └── site-nav.tsx
│   ├── services/
│   │   ├── allocation-core.ts
│   │   ├── allocation.service.ts
│   │   ├── lead.service.ts
│   │   ├── provider.service.ts
│   │   ├── payment.service.ts
│   │   ├── notification.service.ts
│   │   └── consistency.service.ts
│   ├── lib/
│   │   ├── prisma.ts
│   │   ├── auth.ts
│   │   ├── webhook.ts
│   │   ├── phone.ts
│   │   ├── rate-limit.ts
│   │   ├── logger.ts
│   │   ├── errors.ts
│   │   └── utils.ts
│   ├── validators/index.ts
│   ├── hooks/use-prowider.ts
│   └── types/index.ts
├── tests/
│   ├── unit/
│   └── integration/
├── scripts/concurrency-test.ts
├── .env.example
└── README.md
```

---

## Database Schema & ER Diagram

```mermaid
erDiagram
    Service ||--o{ ProviderService : offers
    Provider ||--o{ ProviderService : offers
    Service ||--o{ AllocationRule : configures
    Provider ||--o{ AllocationRule : assigned_in
    Service ||--|| AllocationRotation : rotates
    Service ||--o{ Lead : receives
    Provider ||--o{ ProviderQuota : tracks
    Subscription ||--o| ProviderQuota : unlocks
    Provider ||--o{ Subscription : purchases
    Subscription ||--o{ Payment : paid_by
    Provider ||--o{ Payment : initiates
    Payment ||--o{ PaymentEvent : logs
    Lead ||--o{ LeadAssignment : allocated_to
    Provider ||--o{ LeadAssignment : receives
    ProviderQuota ||--o{ LeadAssignment : consumes
    LeadAssignment ||--o| Notification : triggers
```

Database-level constraints enforced in PostgreSQL:
- `Lead`: `UNIQUE ("mobileNumber", "serviceId")`
- `LeadAssignment`: `UNIQUE ("leadId", "providerId")`
- `ProviderService`: `UNIQUE ("providerId", "serviceId")`
- `AllocationRule`: `UNIQUE ("serviceId", "providerId")`
- `AllocationRotation`: `UNIQUE ("serviceId")`
- `Payment`: `UNIQUE ("externalPaymentId")`
- `PaymentEvent`: `UNIQUE ("externalEventId")`
- `Notification`: `UNIQUE ("assignmentId")`
- `ProviderQuota`: `UNIQUE ("subscriptionCycleId")`, partial unique index `("providerId") WHERE "isCurrent" = true`, and `CHECK` constraints enforcing `"quotaLimit" > 0`, `"usedCount" >= 0`, and `"usedCount" <= "quotaLimit"`.

---

## Lead Distribution Algorithm & Concurrency Strategy

| Service | Mandatory Provider(s) | Rotating Pool | Picked from Pool | Rotation Example |
|---|---|---|---|---|
| **Service 1** | Provider 1 | P2, P3, P4 | 2 | `P1+P2+P3` → `P1+P4+P2` → `P1+P3+P4` |
| **Service 2** | Provider 5 | P6, P7, P8 | 2 | `P5+P6+P7` → `P5+P8+P6` → `P5+P7+P8` |
| **Service 3** | Provider 1, Provider 4 | P2, P3, P5, P6, P7, P8 | 1 | `P1+P4+P2` → `P1+P4+P3` → … → `P1+P4+P8` |

```mermaid
flowchart TD
    A[POST /api/leads] --> B[Zod Validation & Mobile Normalization]
    B --> C[BEGIN TX + pg_advisory_xact_lock]
    C --> D[Insert Lead - DB unique mobile+service]
    D -- P2002 Unique Violation --> E[Return HTTP 409 DUPLICATE_ENQUIRY]
    D -- Inserted --> F[Load AllocationRule, AllocationRotation, ProviderQuota]
    F --> G{Mandatory providers active & have quota?}
    G -- No --> H[Save PENDING_ALLOCATION + reason; 0 quota used]
    G -- Yes --> I[Round-robin pick eligible rotating providers]
    I --> J{Exactly 3 distinct providers?}
    J -- No --> H
    J -- Yes --> K[Atomic conditional quota UPDATE x3]
    K --> L[Create 3 LeadAssignments + 3 Notification jobs]
    L --> M[Persist AllocationRotation.nextIndex + Mark ALLOCATED]
    M --> N[COMMIT TX]
    N --> O[Dispatch Outbox Notifications outside TX]
```

**Locking strategy**: A single constant PostgreSQL transaction-scoped advisory lock (`ALLOCATION_ADVISORY_LOCK_KEY = 7391826450192837n`) is acquired at the start of every lead allocation, allocation retry, provider status update, and payment webhook quota reset. This guarantees zero race conditions across concurrent serverless invocations while keeping deadlocks impossible.

### Monthly Quota Cycle Policy

- Each provider begins with a shared quota of **10 leads** (`usedCount = 0`, `isCurrent = true`).
- A lead consumes 1 unit from the selected provider's current cycle regardless of service.
- Remaining quota is always computed as `quotaLimit - usedCount`.
- A verified `payment.success` webhook marks the previous active subscription as `EXPIRED`, sets prior `ProviderQuota.isCurrent = false` (retaining full history and lead assignments), activates the new subscription for **30 days**, and creates a new `ProviderQuota` cycle linked uniquely via `subscriptionCycleId`.

---

## Payment Webhook Security & Workflow

```mermaid
sequenceDiagram
    participant Caller as Evaluator / Test Tools
    participant Sub as POST /api/subscribe
    participant WH as POST /api/webhook/payment-success
    participant DB as PostgreSQL (TX + Advisory Lock)

    Caller->>Sub: { providerId }
    Sub->>DB: Create Subscription(PENDING) + Payment(PENDING)
    Sub-->>Caller: 201 { externalPaymentId, status: PENDING }
    Note over Sub,DB: Quota is NOT reset here.

    Caller->>WH: Raw JSON + X-Webhook-Signature (HMAC-SHA256)
    WH->>WH: Read raw text BEFORE JSON.parse
    WH->>WH: timingSafeEqual(expected, received)
    alt Invalid / Missing Signature
        WH-->>Caller: 401 INVALID_WEBHOOK_SIGNATURE
    else Valid Signature
        WH->>DB: Acquire advisory lock
        WH->>DB: Check PaymentEvent.externalEventId & Payment.status
        alt Duplicate event or already SUCCESS
            WH-->>Caller: 200 idempotent acknowledgment
        else payment.failed
            WH->>DB: Record event + mark Payment FAILED
            WH-->>Caller: 200 (quota unchanged)
        else payment.success
            WH->>DB: Record event + Payment SUCCESS + Sub ACTIVE + New ProviderQuota(10/0)
            WH-->>Caller: 200 Subscription activated & quota reset
        end
    end
```

---

## Notification Outbox & Recovery

1. Allocation commits **3 `Notification` rows** (`status = PENDING`) inside the same DB transaction as assignments.
2. After commit, `dispatchNotifications()` atomically claims each job (`status = PROCESSING`, `lockedAt = NOW()`, `attemptCount + 1`) so concurrent workers cannot double-send.
3. Abandoned `PROCESSING` jobs older than 2 minutes are automatically eligible for reclaim.
4. When `NOTIFICATION_MODE=simulation` (or SMTP credentials are missing), delivery clearly records `deliveryMode: "simulation"` and never falsely claims real email delivery.
5. `POST /api/notifications/retry` retries failed/pending jobs without creating new assignments or consuming quota.

---

## Environment Variables

Copy `.env.example` to `.env`:

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | **Yes** | Pooled PostgreSQL URL (Neon/Supabase pooler) |
| `DIRECT_URL` | **Yes** | Direct non-pooled PostgreSQL URL for Prisma migrations |
| `WEBHOOK_SECRET` | **Yes** | Secret for HMAC-SHA256 webhook verification (≥16 chars) |
| `EVALUATOR_PASSWORD` | **Yes** | Password protecting `/dashboard`, `/test-tools`, and privileged APIs |
| `SESSION_SECRET` | **Yes** | Secret for signing HttpOnly evaluator cookies (≥16 chars) |
| `APP_URL` | Prod | Canonical app origin (e.g. `https://your-app.vercel.app`) |
| `TEST_DATABASE_URL` | Tests | Separate PostgreSQL database URL for integration tests |
| `SUBSCRIPTION_AMOUNT` | No | Test amount in minor units (default: `99900` = ₹999.00) |
| `SUBSCRIPTION_CURRENCY` | No | Currency code (default: `INR`) |
| `NOTIFICATION_MODE` | No | `simulation` (default) or `smtp` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Required only when `NOTIFICATION_MODE=smtp` |

---

## Local Setup & Commands

```bash
# 1. Install dependencies (auto-generates Prisma Client)
npm install

# 2. Configure environment variables
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL, DIRECT_URL, and strong random secrets

# 3. Apply database migrations
npm run db:migrate:deploy

# 4. Seed initial 3 services, 8 providers, quotas, rules, and rotation cursors (idempotent)
npm run db:seed

# 5. Start development server
npm run dev
```

### Verification & Test Commands

```bash
npm run typecheck         # TypeScript strict check
npm run lint              # ESLint check
npm run test:unit         # Pure unit tests (allocation rules, validation, HMAC, auth)
npm run test:integration  # PostgreSQL integration & concurrency suite (requires TEST_DATABASE_URL)
npm run test:concurrency  # Parallel HTTP load + duplicate-race test against running server
npm run build             # Production build (prisma generate && next build)
```

---

## API Reference Summary

All responses follow the standard envelope:
- Success: `{ "success": true, "message": "...", "data": {} }`
- Error: `{ "success": false, "error": { "code": "...", "message": "..." } }`

| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Database connectivity & notification mode health check |
| `GET /api/services` | Public | List available services (Service 1, 2, 3) |
| `POST /api/leads` | Public (rate-limited) | Validate, deduplicate, save, and allocate customer enquiry (`201` / `409`) |
| `GET /api/providers` | Evaluator | List all 8 providers with current quota cycles and lifetime counts |
| `GET /api/dashboard` | Evaluator | Live dashboard overview, providers, filtered/paginated assignments |
| `GET /api/providers/[id]/leads` | Evaluator | Server-side paginated leads for one provider |
| `GET /api/allocations/pending` | Evaluator | List leads with `PENDING_ALLOCATION` status |
| `POST /api/allocations/retry` | Evaluator | Retry one (`{ leadId }`) or all (`{ all: true }`) pending allocations |
| `POST /api/subscribe` | Evaluator | Create pending subscription and payment (`201`, no quota reset) |
| `POST /api/webhook/payment-success` | HMAC-SHA256 | Verified webhook for `payment.success` / `payment.failed` |
| `GET /api/payments` | Evaluator | List payments and webhook event audit history |
| `GET /api/notifications` | Evaluator | List notification jobs & active delivery mode |
| `POST /api/notifications/retry` | Evaluator | Retry failed/pending jobs or simulate delivery failure |
| `POST /api/test-tools/login` | Public | Authenticate evaluator and set HttpOnly signed cookie |
| `POST /api/test-tools/logout` | Evaluator | Clear evaluator session cookie |
| `POST /api/test-tools/generate-leads` | Evaluator | Execute parallel lead tests (`single`, `concurrent_10`, `concurrent_20`, `duplicate_race`, `cross_service`) |
| `POST /api/test-tools/simulate-payment` | Evaluator | Server-side HMAC-signed webhook test actions |
| `POST /api/test-tools/provider-status` | Evaluator | Activate or deactivate a provider |
| `GET /api/test-tools/consistency` | Evaluator | Run 9 live PostgreSQL invariant checks |

---

## Evaluator Access Instructions

1. Navigate to `/request-service` (public) to submit enquiries directly.
2. Navigate to `/dashboard` or `/test-tools` and sign in using the configured `EVALUATOR_PASSWORD`.
3. To test live polling: open `/dashboard` in tab 1 and `/request-service` in tab 2, submit an enquiry, and observe the dashboard update automatically within ~2 seconds.

---

## Deployment (Vercel + Neon/Supabase)

1. Provision a PostgreSQL database on **Neon** or **Supabase**.
2. Set `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `WEBHOOK_SECRET`, `EVALUATOR_PASSWORD`, `SESSION_SECRET`, and `APP_URL` in Vercel project environment variables.
3. Run migrations and seed against production:
   ```bash
   DATABASE_URL="..." DIRECT_URL="..." npm run db:migrate:deploy
   DATABASE_URL="..." DIRECT_URL="..." npm run db:seed
   ```
4. Deploy to Vercel (`vercel --prod` or via GitHub integration).
5. **Live Demo URL**: _Pending external PostgreSQL & Vercel deployment credentials._

## Known Limitations

- Integration tests truncate their database before each case. Use a dedicated disposable database for `TEST_DATABASE_URL`. Run HTTP concurrency tests on an isolated server with a fresh rate-limit window. The script waits 61 seconds between batches.
- Email notifications default to explicit `simulation` mode unless valid SMTP credentials and `NOTIFICATION_MODE=smtp` are configured.
