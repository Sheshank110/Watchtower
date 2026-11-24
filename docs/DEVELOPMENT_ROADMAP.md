# WATCHTOWER — Phased Development Roadmap

## 1. Roadmap Architecture & Execution Principles

This roadmap outlines the complete development trajectory of WATCHTOWER from initial architecture through production release.

Execution rules strictly mandate:
- **Sequential Phase Execution**: Work proceeds on one phase at a time; no phase begins without explicit sign-off on the previous phase.
- **Strict Verification**: Every phase includes explicit Acceptance Criteria, Security Requirements, and Testing Requirements that must pass before progression.
- **Git Checkpoints**: Atomic git commits and tagged releases mark the completion of each phase.

```mermaid
flowchart LR
    P0[Phase 0:<br>Architecture] --> P1[Phase 1:<br>Foundation]
    P1 --> P2[Phase 2:<br>Auth & Tenancy]
    P2 --> P3[Phase 3:<br>Monitoring Engine]
    P3 --> P4[Phase 4:<br>Local Agents]
    P4 --> P5[Phase 5:<br>Advanced Mon.]
    P5 --> P6[Phase 6:<br>Dashboard]
    P6 --> P7[Phase 7:<br>Notifications]
    P7 --> P8[Phase 8:<br>Billing]
    P8 --> P9[Phase 9:<br>Production Release]
```

---

## 2. Granular Phase Breakdown

### Phase 0 — Architecture, Requirements & Technical Planning (Current)
- **Objectives**: Complete end-to-end technical blueprints, threat modeling, API contracts, schema models, and execution roadmap.
- **Key Tasks**:
  1. Inspect workspace and initialize version control.
  2. Create all 11 foundational architecture documents.
  3. Validate internal consistency across data models, security mitigations, and API contracts.
  4. Submit Phase 0 completion checklist for stakeholder review and approval.
- **Dependencies**: None.
- **Acceptance Criteria**:
  - All 11 architectural documents created in `docs/` and referenced at root.
  - Complete Prisma schema specified with relations, indices, and constraints.
  - SSRF defense pipeline and zero-RCE agent principles documented.
- **Security Requirements**: Complete STRIDE threat analysis; zero arbitrary execution surface.
- **Testing Requirements**: Architecture documentation peer review and internal consistency audit.

---

### Phase 1 — Foundation & Monorepo Tooling
- **Objectives**: Establish the monorepo scaffold, build pipelines, shared libraries, database package, and local development infrastructure.
- **Key Tasks**:
  1. Initialize `pnpm-workspace.yaml` and configure `turbo.json`.
  2. Set up `packages/config` (ESLint, Prettier, strict TypeScript configs).
  3. Implement `packages/shared` (enums, shared domain types, interfaces).
  4. Implement `packages/validators` (Zod validation schemas).
  5. Implement `packages/database` (Prisma client, initial migration, seed script, extended tenant client).
  6. Configure `infrastructure/compose/docker-compose.dev.yml` (PostgreSQL 16, Redis 7).
- **Dependencies**: Phase 0 sign-off.
- **Acceptance Criteria**:
  - `pnpm install` and `pnpm build` succeed cleanly across all packages.
  - Docker Compose spins up PostgreSQL and Redis with automated health checks.
  - `pnpm db:migrate` runs and verifies schema in PostgreSQL.
- **Security Requirements**: Type-safe environment variable parsing via Zod; strict database connection credential management.
- **Testing Requirements**: Unit tests for Zod schemas in `packages/validators`; database connectivity and migration integration tests.

---

### Phase 2 — Authentication, Multi-Tenancy & Access Control
- **Objectives**: Build the central NestJS backend core (`apps/api`), user authentication, organization management, RBAC, API keys, and audit logging.
- **Key Tasks**:
  1. Bootstrap `apps/api` with NestJS, Fastify/Express, and Prisma integration.
  2. Implement `AuthModule` (Argon2id password hashing, session tokens, login, register, logout, TOTP MFA).
  3. Implement `OrganizationsModule` (workspace CRUD, member invitations, role assignment).
  4. Implement `ApiKeysModule` (cryptographic key generation, SHA-256 hashing, scoped verification).
  5. Implement `TenantContextInterceptor` and `AuditLogInterceptor`.
  6. Implement rate-limiting guards backed by Redis.
- **Dependencies**: Phase 1.
- **Acceptance Criteria**:
  - Users can register, log in, enable TOTP MFA, and switch organizations.
  - RBAC strictly enforces role boundaries (Viewer cannot create monitors; Member cannot manage billing).
  - Cross-tenant queries are blocked and verified by automated integration tests.
  - API keys with valid scopes authenticate successfully.
- **Security Requirements**: Argon2id parameters enforced; constant-time API key verification; audit logs generated on all sensitive actions.
- **Testing Requirements**: Unit tests for Auth guards; Supertest E2E tests for registration, login, RBAC restrictions, and tenant isolation leaks.

---

### Phase 3 — Synthetic Monitoring & Worker Engine
- **Objectives**: Implement the asynchronous BullMQ worker cluster (`apps/worker`) and active synthetic probing engine with SSRF defense.
- **Key Tasks**:
  1. Bootstrap `apps/worker` with BullMQ connection to Redis.
  2. Implement `SyntheticProbeProcessor` supporting HTTP/HTTPS, SSL certificate inspection, DNS resolution, and TCP port checks.
  3. Implement multi-tier SSRF defense pipeline (safe DNS pre-resolution, IP blacklist validation, socket pinning, redirect re-validation).
  4. Implement assertion evaluation engine (status codes, body regex/JSON path, latency).
  5. Implement double-check retry logic to eliminate false-positive incident creation.
  6. Implement `MonitorsModule` in `apps/api` (CRUD, pause, resume, check history).
- **Dependencies**: Phase 2.
- **Acceptance Criteria**:
  - Synthetic probes execute on exact scheduled intervals (10s – 60m).
  - Probes targeting private IPs (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`) are rejected with audit security alerts.
  - SSL expiry tracking accurately calculates days remaining.
  - Failed probes automatically trigger secondary verification before logging failure.
- **Security Requirements**: Strict isolation of worker egress; zero private IP reachability.
- **Testing Requirements**: Mock HTTP target tests; SSRF bypass test suite (IPv6, decimal IP, DNS rebinding simulations); Supertest endpoints for monitor CRUD.

---

### Phase 4 — Cross-Platform Local Monitoring Agent
- **Objectives**: Build the standalone Node.js/TypeScript monitoring daemon (`apps/agent`) for customer servers.
- **Key Tasks**:
  1. Build agent daemon using `systeminformation` for CPU, RAM, Disk, Network, Process, and Service metrics.
  2. Implement enrollment CLI (`watchtower-agent enroll <token>`).
  3. Implement outbound HTTPS transport with Gzip compression and HMAC-SHA256 request signing.
  4. Implement local disk write-ahead log (WAL) buffer with exponential backoff for offline network partition resiliency.
  5. Implement `systemd` (Linux), Windows Service, and `launchd` (macOS) service registration scripts.
  6. Implement `TelemetryIngestModule` in `apps/api` with high-throughput batching into PostgreSQL.
- **Dependencies**: Phase 3.
- **Acceptance Criteria**:
  - Agent installs cleanly and connects to API without opening any inbound ports.
  - Agent CPU overhead is < 1.0% and memory footprint is < 35 MB RAM.
  - Metrics buffer locally when API is disconnected and seamlessly replay without data loss upon reconnection.
  - Strict absence of remote shell execution verified.
- **Security Requirements**: HMAC signature verification on all ingestion payloads; strict configuration file permissions (`0600`).
- **Testing Requirements**: Benchmarking resource footprint on Linux and Windows; network fault injection tests; payload signature verification tests.

---

### Phase 5 — Advanced Monitoring (Heartbeats, SNMP, Security & IoT)
- **Objectives**: Implement application cron heartbeats, network SNMP polling, security event ingestion, and IoT telemetry.
- **Key Tasks**:
  1. Implement `HeartbeatsModule` (dead-man's snitch endpoints, cron schedule drift, grace period tracking).
  2. Implement local agent SNMP bridge (v2c/v3 polling for local network switches/routers).
  3. Implement `SecurityEventModule` (auth.log ingestion, failed SSH brute-force alerts).
  4. Implement `IoTModule` (read-only environmental and power sensor ingestion).
- **Dependencies**: Phase 4.
- **Acceptance Criteria**:
  - Missing cron jobs trigger incidents when grace periods expire.
  - SNMP metrics (octets, errors, uptime) are collected from local devices without exposing them to the internet.
  - Failed SSH login spikes trigger security incident alerts.
  - IoT endpoints accept sensor JSON and enforce threshold policies.
- **Security Requirements**: Read-only boundary for IoT; AES-256-GCM encryption for stored SNMP secrets.
- **Testing Requirements**: Cron jitter and grace period edge-case tests; SNMP mock agent tests; security log parsing tests.

---

### Phase 6 — Frontend Dashboard & Real-Time Visualization
- **Objectives**: Build the Next.js 15+ frontend application (`apps/web`) with Tailwind CSS, shadcn/ui, Recharts, and live WebSockets.
- **Key Tasks**:
  1. Scaffold `apps/web` with App Router, server actions, and responsive layout.
  2. Implement Auth UI (login, register, MFA challenge, organization switcher).
  3. Implement Synthetic Monitor Dashboard (uptime bars, latency charts, SSL badges, live status indicators).
  4. Implement Server Agent View (real-time CPU/RAM/Disk gauges, process tables, network graphs).
  5. Implement Incident Management UI (alert timeline, acknowledge/resolve workflows, post-mortem notes).
  6. Implement WebSocket client integration for sub-second telemetry updates.
- **Dependencies**: Phase 5.
- **Acceptance Criteria**:
  - Dashboard loads in < 1.5s; chart rendering completes in < 200ms.
  - Live agent metrics update dynamically via WebSocket without page refresh.
  - Fully responsive on mobile, tablet, and desktop viewports.
  - Accessible color palettes with dark and light theme support.
- **Security Requirements**: XSS prevention via React escaping; CSRF token validation on mutating actions; secure cookie storage.
- **Testing Requirements**: Component unit tests with React Testing Library; end-to-end smoke testing with Playwright.

---

### Phase 7 — Notifications, Escalation Policies & Integrations
- **Objectives**: Build the multi-channel notification engine and incident escalation state machine.
- **Key Tasks**:
  1. Implement `NotificationDispatcherProcessor` in `apps/worker`.
  2. Implement notification providers: Email (SMTP / Resend), Slack webhooks/App, Discord embeds, Telegram bot, PagerDuty Events API v2.
  3. Implement multi-step escalation chains with delayed triggers ($0\text{m} \to 15\text{m} \to 30\text{m}$).
  4. Implement alert deduplication and flapping circuit breakers.
- **Dependencies**: Phase 6.
- **Acceptance Criteria**:
  - Incidents trigger instant notifications across configured channels within 15 seconds.
  - Acknowledging an incident halts further escalation steps.
  - Flapping monitors are automatically throttled to prevent notification spam.
- **Security Requirements**: AES-256-GCM encryption for all webhook URLs and integration API keys; rate limiting per tenant.
- **Testing Requirements**: Mock integration tests for each notification provider; escalation timer integration tests.

---

### Phase 8 — Billing, Metering & Quota Enforcement
- **Objectives**: Integrate Stripe for subscription tiers, usage metering, and automatic quota enforcement.
- **Key Tasks**:
  1. Implement `BillingModule` in `apps/api` with Stripe SDK.
  2. Configure subscription tiers (Free, Starter, Pro, Enterprise) and feature flags.
  3. Implement Stripe Checkout sessions and Customer Portal redirects.
  4. Implement Stripe webhook handler for subscription lifecycle events (`invoice.payment_succeeded`, `customer.subscription.deleted`).
  5. Enforce plan quotas (max monitors, min check interval, max server agents).
- **Dependencies**: Phase 7.
- **Acceptance Criteria**:
  - Customers can upgrade, downgrade, or cancel subscriptions through Stripe Customer Portal.
  - Quotas strictly prevent monitor or agent creation beyond plan limits.
  - Webhook signatures are verified; subscription state syncs reliably.
- **Security Requirements**: Stripe webhook signature verification; idempotent webhook processing.
- **Testing Requirements**: Stripe CLI mock webhook test suite; quota boundary tests.

---

### Phase 9 — Production Hardening, Infrastructure & Release
- **Objectives**: Containerize the complete platform, configure reverse proxy with TLS, conduct security audits, and prepare deployment scripts.
- **Key Tasks**:
  1. Author production multi-stage Dockerfiles (`Dockerfile.web`, `api`, `worker`, `agent`).
  2. Finalize `docker-compose.yml` and Caddy ingress configuration.
  3. Implement automated database backup and WAL archival scripts.
  4. Conduct end-to-end load testing (10,000 checks/min) and penetration testing.
  5. Draft complete administrator and user operational documentation.
- **Dependencies**: Phase 8.
- **Acceptance Criteria**:
  - Single-command production deployment via Docker Compose.
  - Automated SSL issuance and renewal verified via Caddy.
  - Zero critical or high vulnerabilities in security and dependency scans.
  - Complete test suite passes with > 85% code coverage.
- **Security Requirements**: Read-only root filesystems where possible; drop Linux capabilities; non-root container users.
- **Testing Requirements**: Full E2E Playwright test suite; k6 / Artillery load testing; OWASP ZAP automated security scan.
