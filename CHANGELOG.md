# WATCHTOWER — Changelog

## [0.7.0] — Phase 7: Final Security Audit, QA & Production Release Preparation

### Security & Hardening
- **Production Sandbox & Webhook Locks (`apps/api/src/billing/`)**: Disabled `PaymentProvider.SANDBOX` checkout, `simulateOutcome`, and `/webhooks/payments/sandbox` in `production` unless `ALLOW_SANDBOX_PAYMENTS=true`; required `req.rawBody` on production Stripe/Razorpay webhooks and rate-limited `PaymentWebhooksController`.
- **API-Key Tenant & Profile Isolation (`dashboard/`, `users/`, `organizations/`)**: Scoped `DashboardService` strictly to `apiKeyOrganizationId` + `apiKeyScopes` and blocked API keys from `/users/me` and `POST /organizations`.
- **Production Env Validation (`packages/validators/src/env.validator.ts`)**: Enforced `.superRefine` rejecting dev `JWT_SECRET`, `ENCRYPTION_KEY`, placeholder webhook secrets, insecure `APP_URL`, `COOKIE_SECURE=false`, and `PAYMENT_PROVIDER=sandbox` in production.
- **HTTP Headers, Correlation IDs, Rate Limits & SSRF (`apps/api/src/main.ts`, `apps/web/next.config.mjs`, `packages/monitoring`)**: Added CSP + security headers, cross-platform Next.js standalone build config, pre-guard `X-Request-Id` assignment, bounded `1mb` request body caps preserving `req.rawBody`, `RateLimitGuard` bounded fallback eviction, URL secret redaction, production Swagger gating, shutdown hooks, and `createPinnedLookup` pinning on webhook dispatch.
- **Supply Chain (`pnpm-workspace.yaml`, `scripts/generate-sbom.js`)**: Applied security overrides eliminating the `CRITICAL` production advisory (`cross-spawn`) and generated [docs/SBOM_INVENTORY.json](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SBOM_INVENTORY.json).

### Reliability, DevOps & Observability
- **Metrics & Self-Monitoring (`apps/api/src/metrics/`, `apps/worker/`, `scripts/self-monitor-check.js`)**: Added `MetricsModule` (`/api/v1/metrics` JSON and `/metrics/prometheus` text guarded by `METRICS_AUTH_TOKEN`), non-blocking worker `/health` + `/health/live` health endpoints, and standalone external self-monitor script.
- **Backups, Docker, HTTPS & CI/CD**: Added `scripts/backup-postgres.sh`, `scripts/restore-postgres.sh`, `scripts/db-backup-restore.js`, `infrastructure/docker/Dockerfile.worker`, hardened `Dockerfile.api`/`Dockerfile.web`/`docker-compose.yml`, parameterized `infrastructure/caddy/Caddyfile`, `.github/workflows/{ci,release}.yml`, load benchmark harness (`scripts/load-benchmark.js`), local staging smoke harness (`scripts/staging-smoke-check.js`), and full Phase 7 QA/DR/Operations documentation.

## [0.6.0] — Phase 6: Complete SaaS Product, Dashboard, Notifications & Billing

### Added
- **Database Schema & Migration (`packages/database`)**:
  - Added `PlatformRole`, `IncidentSource`, `IncidentStatus.INVESTIGATING`, expanded `IncidentSeverity`, `SubscriptionTier.BUSINESS`, `BillingInterval`, `PaymentProvider`, `PaymentStatus`, `InvoiceStatus`, `IncidentNote`, `InAppNotification`, `NotificationPreference`, `NotificationDelivery`, `OrgAlertRule`, `AlertEscalationState`, `MaintenanceWindow`, `Report`, `BillingProfile`, `Payment`, `Invoice`, `PaymentWebhookEvent`, `UsageRecord`, and extended `Plan`/`Subscription`/`NotificationChannel`/`Organization`.
  - Applied migration `20261212010000_phase6_saas_product` and expanded `seed.ts` for all 5 commercial tiers.
- **Dashboard, Platform Admin & Central Incident APIs (`apps/api`)**:
  - Implemented `DashboardModule` (`/dashboard/overview`, `/health`, `/activity`), `AdminModule` guarded by dedicated `PlatformAdminGuard` (`/admin/*`), upgraded `IncidentsModule` (search/sort/acknowledge/assign/notes/resolve), and upgraded `EventsGateway` WebSocket authentication & tenant room checks.
- **Notifications, Alert Escalation & Analytics (`apps/api`, `apps/worker`, `packages/monitoring`)**:
  - Added `NotificationsModule` (Email, encrypted Telegram, HMAC-signed SSRF-guarded Webhooks, secret rotation, In-App notifications & preferences), `AlertsModule` (`OrgAlertRule`, `MaintenanceWindow`, 2-step `AlertEscalationState` + BullMQ `watchtower-notifications` worker processor), and `ReportsModule` (analytics aggregation, saved reports, CSV/PDF/JSON exports).
- **Subscriptions, Payment Gateways & Usage Metering (`apps/api`)**:
  - Implemented `@Global()` `BillingModule` (`EntitlementsService` enforcing backend resource quotas, `PaymentWebhooksController` with Stripe/Razorpay/Sandbox HMAC signature verification and `PaymentWebhookEvent` idempotency, configurable `BillingProfile` taxes, and downloadable PDF invoices).
- **Frontend UI (`apps/web`)**:
  - Replaced `/dashboard` with Recharts command dashboard, added unread notification bell + WebSocket hook (`realtime.ts`), upgraded `/incidents` + `/incidents/[incidentId]`, added `/alerts`, `/notifications`, `/reports`, `/billing`, `/billing/subscription`, `/billing/invoices`, `/settings/organization`, and full `/admin/*` administrator console.

## [0.5.0] — Phase 5: Advanced Monitoring & Integration Platform

### Added
- **Database Schema & Migration (`packages/database`)**:
  - Extended `Organization`, `Incident`, `NetworkDevice`, `IoTDevice`, `IoTTelemetry`, and `SecurityEvent`; added `Application`, `ApplicationHeartbeat`, `ApplicationJob`, `ApplicationJobExecution`, `NetworkInterface`, `NetworkMetricSample`, `SecurityDetectionRule`, `SecurityDetection`, `Integration`, and `IntegrationExecution`.
  - Applied migration `20261211190000_phase5_advanced_monitoring`.
- **Shared Contracts, Encryption & Engines (`@watchtower/shared`, `@watchtower/validators`, `@watchtower/monitoring`)**:
  - Added Phase 5 enums, DTOs, constants (`X-Application-Key`, `X-Device-Key`, `watchtower-network-polls`), and Zod validators enforcing SNMPv3 defaults and authorization confirmations.
  - Added `encryption.util.ts` (AES-256-GCM), `application-health.engine.ts`, `snmp.poller.ts` (`net-snmp` with bounded subtree walk), `security-detection.engine.ts` (7 default rules + cooldown deduplication), and `integrations.engine.ts` (HTTP vendor probe + explicit `isTestFixture` adapter).
- **NestJS Backend & BullMQ Worker (`apps/api`, `apps/worker`)**:
  - Implemented `ApplicationsModule`, `NetworkDevicesModule`, `SecurityMonitoringModule`, `IoTDevicesModule` (read-only), and `IntegrationsModule`.
  - Added `network-poll.processor.ts`, `network-scheduler.service.ts`, and periodic `evaluateStaleApplicationsAndJobs` sweeps inside `apps/worker`.
- **Frontend UI (`apps/web`)**:
  - Added `/applications`, `/applications/[applicationId]`, `/network-devices`, `/network-devices/[deviceId]`, `/security-events`, `/security-rules`, `/iot-devices`, `/iot-devices/[deviceId]`, `/integrations`, and `/integrations/[integrationId]` wired to live backend APIs.

## [0.4.0] — Phase 4: Cross-Platform Monitoring Agent Implementation

### Added
- **Database Schema & Migrations (`packages/database`)**:
  - Added `AgentCredential` and `AgentHeartbeat` models, extended `AgentStatus` (`PENDING`, `ERROR`, `REVOKED`), `AgentCredentialStatus`, `Agent`, `AgentEnrollmentToken`, `AgentMetric` (`idempotencyKey`, nullable OS load averages, capabilities), `ServerProcess`, and `ServerService`.
  - Applied PostgreSQL migrations `20261211173000_phase4_agent_enums` and `20261211173001_phase4_agent_tables` including `incidents_agent_open_unique_idx`.
- **Backend Agent Modules (`apps/api`)**:
  - Implemented `AgentAuthenticationModule` (`AgentAuthGuard`, `@CurrentAgent()`), `AgentEnrollmentModule` (atomic bounded enrollment tokens & `/agents/enroll`), `AgentsModule` (management, allowlists, rotation, revocation), and `AgentMetricsModule` (`/heartbeat`, `/metrics`, `/rotate-credentials`).
- **Telemetry & Offline Worker (`packages/monitoring`, `apps/worker`)**:
  - Implemented `persistAgentTelemetrySample`, `detectAndMarkOfflineAgents`, BullMQ telemetry processor (`agent-telemetry.processor.ts`), and periodic offline scanner (`agent-offline-detector.service.ts`).
- **Cross-Platform Monitoring Agent (`apps/agent`)**:
  - Built `@watchtower/agent` CLI/daemon with OS adapters (`win32`, `linux`, `darwin`), DPAPI/Keychain/SecretService credential storage, bounded offline JSONL queue, 7 read-only collectors (`cpu`, `memory`, `disk`, `network`, `process`, `service`, `hardware`), systemd/launchd/Windows install/uninstall scripts, and release checksum generator (`scripts/build-agent-release.js`).
- **Frontend UI (`apps/web`)**:
  - Implemented `/agents`, `/agents/enroll`, `/agents/install`, and `/agents/[agentId]` management views.

## [0.3.0] — Phase 3: Core Monitoring Engine Implementation

### Added
- **Database Schema & Migrations (`packages/database`)**:
  - Extended `Monitor`, `MonitorCheckResult`, `SslCertificate`, `Incident`, and enums (`MonitorType.API`, `MonitorStatus.UNKNOWN`/`MAINTENANCE`, `CheckOutcome`, `DnsRecordType`, `IncidentStatus.OPEN`, `DomainVerificationStatus`).
  - Added `VerifiedDomain` model for DNS TXT ownership verification (`_watchtower.<domain>`).
  - Applied migrations `20261210101524_phase3_core_monitoring` and `20261210101525_phase3_tables_indexes` including atomic partial unique index `incidents_monitor_open_unique_idx`.
- **Shared SSRF & Check Engine (`packages/monitoring`)**:
  - Added SSRF validator (`validateMonitorTarget`, `isProhibitedIpAddress`, `createPinnedLookup`) blocking loopback, RFC 1918, link-local/IMDS, IPv6 ULA, embedded URL credentials, and DNS rebinding.
  - Implemented `runHttpCheck`, `runSslCheck`, `runDnsCheck`, `runTcpCheck`, and transactional `recordCheckAndUpdateHealth`.
- **Distributed Worker (`apps/worker`)**:
  - Added BullMQ job processor, startup + periodic scheduler reconciliation (`reconcileMonitorSchedules`), graceful shutdown, structured JSON logging, and `/health/live` + `/health/ready` probe server.
- **Backend API (`apps/api`)**:
  - Added `MonitoringModule`, `MonitorsModule` (monitor CRUD, `/test` probe, pause/resume, `/checks`, `/stats`, `/incidents`, and domain verification routes), and `IncidentsModule`.
  - Updated `HttpExceptionFilter` to preserve explicit application error codes alongside HTTP fallback codes.
- **Frontend Monitoring UI (`apps/web`)**:
  - Added `/monitors`, `/monitors/new`, `/monitors/[monitorId]`, `/monitors/[monitorId]/history`, and `/incidents` wired to live backend APIs.
- **Documentation & Automated Testing**:
  - Added `packages/monitoring` unit/local fixture suites, `apps/worker` scheduler tests, and `apps/api/test/phase3-monitoring.e2e-spec.ts` PostgreSQL E2E tests.
  - Added Phase 3 documentation suite in `docs/` (`MONITORING_ARCHITECTURE.md`, `MONITOR_TYPES.md`, `SCHEDULER.md`, `WORKER_ARCHITECTURE.md`, `INCIDENT_LIFECYCLE.md`, `TARGET_VALIDATION.md`, `MONITORING_API.md`, `PHASE_3_REPORT.md`).

## [0.2.0] — Phase 2: Authentication, Authorization & Multi-Tenant SaaS Infrastructure

### Added
- **Database Schema & Migrations (`packages/database`)**:
  - Added `UserSession`, `EmailVerificationToken`, `PasswordResetToken`, `Permission`, `RolePermission`, and `InvitationStatus` enum.
  - Upgraded `User`, `OrganizationInvitation`, `ApiKey`, and `AuditLog` models for hashed token storage, key rotation tracking, and nullable pre-org audit events.
  - Created Prisma migration `20261205114044_init_phase2_auth_multitenancy` and expanded `seed.ts` with RBAC permissions and role mappings.
  - Expanded `createTenantPrismaClient` in `packages/database/src/client.ts` to cover `findMany`, `findFirst`, `findUnique`, `count`, `create`, `update`, `updateMany`, `delete`, `deleteMany`.
- **Shared Permissions & Validation (`packages/shared`, `packages/validators`)**:
  - Centralized `Permissions`, `ROLE_PERMISSIONS`, `ASSIGNABLE_API_KEY_SCOPES`, and cookie/CSRF constants.
  - Added Zod validation schemas for password policy, email verification, password recovery, user profile/password updates, organizations, memberships, invitations, and API keys.
- **NestJS Backend Modules (`apps/api`)**:
  - `AuthModule`: Registration with transactional initial organization creation, Argon2id login, refresh token rotation & reuse detection, logout/logout-all, email verification, password reset.
  - `UsersModule`, `SessionsModule`, `OrganizationsModule`, `MembershipsModule`, `InvitationsModule`, `ApiKeysModule`, `PermissionsModule`, `AuditModule`, `EmailModule`.
  - Security guards: `AuthGuard` (JWT cookie/Bearer & `X-Api-Key`), `TenantGuard`, `PermissionsGuard`, `CsrfGuard`, and `RateLimitGuard`.
- **Email & Local Infrastructure**:
  - Added `EmailModule` with `SmtpEmailAdapter` (`nodemailer`) and `ConsoleEmailAdapter`.
  - Added `mailpit` service (`axllent/mailpit`) to `infrastructure/compose/docker-compose.dev.yml`.
- **Frontend Auth & Workspace UI (`apps/web`)**:
  - Added `AuthProvider` and CSRF-aware `apiRequest` client with silent refresh.
  - Public pages: `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/invitations/accept`.
  - Authenticated pages: `/dashboard`, `/settings/profile`, `/settings/security`, `/settings/organizations`, `/settings/team`, `/settings/api-keys`.
  - Updated `AppSidebar` with live workspace switcher, permission-aware navigation, and Sign Out.
- **Testing & Documentation**:
  - Added backend unit tests (`crypto.util.spec.ts`, `permissions.guard.spec.ts`, `csrf.guard.spec.ts`), frontend unit test (`password-strength-meter.spec.tsx`), PostgreSQL Supertest E2E suite (`phase2-auth-tenancy.e2e-spec.ts`), and Playwright browser E2E suite (`auth-org-flows.spec.ts`).
  - Added Phase 2 documentation suite in `docs/` (`AUTHENTICATION.md`, `SAAS_MULTI_TENANCY.md`, `RBAC.md`, `INVITATIONS.md`, `API_KEY_MANAGEMENT.md`, `EMAIL_CONFIGURATION.md`, `SECURITY_IMPLEMENTATION.md`, `PHASE_2_REPORT.md`).

## [0.1.0] — Phase 1: Project Foundation
- Established pnpm + Turborepo monorepo (`apps/web`, `apps/api`, `packages/shared`, `packages/validators`, `packages/database`, `packages/config`), Docker development stack, Prisma schema, health probes, and base dashboard UI.
