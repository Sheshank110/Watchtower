# WATCHTOWER — Phase 7 Initial Repository & Security Audit

> **Audit Basis**: Direct inspection of workspace source code, package lockfiles, Prisma schema/migrations, Docker configuration, and `pnpm audit` output prior to Phase 7 hardening.

---

## 1. Existing Security Controls Verified in Code

- **Authentication & Sessions (`apps/api/src/auth/`)**:
  - Argon2id password hashing (`hashPassword`, `verifyPassword`), HTTP-only cookies, short-lived `HS256` JWT access tokens verified strictly via `algorithms: ['HS256']`, and server-side `UserSession` validation checking `revokedAt` and `expiresAt`.
  - Refresh token rotation and reuse detection implemented in `AuthService`.
- **CSRF & RBAC (`apps/api/src/common/guards/`)**:
  - `CsrfGuard` globally registered via `APP_GUARD`, enforcing constant-time double-submit validation (`X-CSRF-Token` vs `CSRF_TOKEN_COOKIE_NAME`) for cookie-authenticated mutations while allowing explicit `@SkipCsrf()` webhooks and stateless header-authenticated clients.
  - `TenantGuard` validates UUID format, prevents `apiKeyOrganizationId` mismatch (`TENANT_MISMATCH`), and resolves organization membership against Prisma before `PermissionsGuard` runs.
  - `PlatformAdminGuard` explicitly blocks API key callers and `PlatformRole.USER` accounts from `/api/v1/admin/*`.
- **Agent Security (`apps/api/src/agent-authentication/`, `apps/agent/`)**:
  - Dedicated `AgentAuthGuard` authenticates `X-Agent-Id` + hashed credentials via constant-time comparison, checking `REVOKED`/`ROTATED`/`SUSPENDED`/`expiresAt` states and agent-to-org binding.
  - `apps/agent/src/config/agent-config.ts` requires `https://` outside localhost unless explicitly overridden.
- **SSRF & Secret Protection (`packages/monitoring/`)**:
  - Dual-stack CIDR/IPv6-embedded IPv4 blocklists (`target-validator.ts`) + pinned DNS lookup (`createPinnedLookup`) in `http.checker.ts`.
  - AES-256-GCM credential encryption (`encryption.util.ts`) for SNMPv3, integration credentials, Telegram tokens, and webhook secrets.
- **Webhook Signatures & Idempotency (`apps/api/src/billing/`)**:
  - Constant-time HMAC-SHA256 verification with 300s timestamp tolerance (`verifyStripeStyleWebhook`) and `PaymentWebhookEvent` unique constraints preventing replay/double-processing.

---

## 2. Discovered Vulnerabilities & Security Gaps

### Critical & High Severity Findings

| ID | Severity | Component | Finding | Planned Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **AUD-01** | **CRITICAL** | `apps/api/src/billing/billing.service.ts` | `PaymentProvider.SANDBOX` checkout (`simulateOutcome`) and `/webhooks/payments/sandbox` were executable even when `NODE_ENV=production`, signing fake upgrades using `stripeWebhookSecret`. | Reject `SANDBOX` checkout and `/webhooks/payments/sandbox` in production unless `ALLOW_SANDBOX_PAYMENTS=true` (staging only). |
| **AUD-02** | **HIGH** | `apps/api/src/dashboard/`, `users/`, `organizations/` | `DashboardController` omits `TenantGuard`; an org-scoped `X-Api-Key` resolves `apiKey.createdById` via `organizationMember`, allowing cross-tenant dashboard reads if the creator belongs to multiple orgs. Similarly `UsersController` and `POST /organizations` allowed `api_key` principals to mutate creator accounts. | Enforce `apiKeyOrganizationId` and API key permission scopes inside `DashboardService.resolveAuthorizedOrgId`, and block `authType === 'api_key'` on user-account endpoints. |
| **AUD-03** | **HIGH** | `packages/validators/src/env.validator.ts` | `validateEnv` accepted default dev secrets (`JWT_SECRET`, `ENCRYPTION_KEY`, default webhook secrets) and insecure `http://` `APP_URL` / `COOKIE_SECURE=false` when `NODE_ENV=production`. | Enforce production `.superRefine` checks rejecting dev defaults, insecure `APP_URL`/`COOKIE_SECURE`, and `PAYMENT_PROVIDER=sandbox` in `production`. |
| **AUD-04** | **HIGH** | `apps/api/src/main.ts`, `apps/web/` | Missing `next.config.mjs` (breaking `Dockerfile.web`'s `.next/standalone` output and omitting web CSP/frame headers); API lacked security headers (`X-Frame-Options`, `X-Content-Type-Options`, `HSTS`, `Cross-Origin-Resource-Policy`), exposed Swagger unconditionally in prod, and lacked explicit body size caps and shutdown hooks. | Add `apps/web/next.config.mjs` (`output: 'standalone'`, CSP & headers), add API security headers, explicit `1mb` JSON/urlencoded limits (preserving `rawBody`), gate Swagger (`ENABLE_SWAGGER=true`), and call `enableShutdownHooks()`. |
| **AUD-05** | **HIGH** | `node_modules` / `pnpm audit` | `pnpm audit --prod` flagged **1 critical** (`cross-spawn <7.1.1` via `argon2>cross-env`), **22 high** (`engine.io`, `ws`, `multer`, `lodash`, `js-yaml`, `body-parser`, `postcss`, `zod`, `deepmerge-ts`, `effect`). Total workspace: **1 critical, 25 high, 20 moderate, 6 low (52 advisories)**. | Add targeted compatible `pnpm.overrides` for patch/minor security fixes (`cross-spawn`, `js-yaml`, `qs`, `body-parser`, `lodash`, `engine.io`, `ws`, `glob`, `tmp`, `picomatch`) and document remaining upstream major/framework advisories. |

### Medium & Low Severity Findings

| ID | Severity | Component | Finding | Planned Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **AUD-06** | **MEDIUM** | `packages/monitoring/src/notification.dispatcher.ts` | `validateWebhookDestination` resolved DNS prior to `http/https.request` without passing a pinned `lookup`, leaving a DNS rebinding TOCTOU window on outbound webhooks. | Pin the validated IP via `createPinnedLookup` when `!allowPrivateNetworkTargets`. |
| **AUD-07** | **MEDIUM** | `apps/api/src/common/guards/rate-limit.guard.ts`, controllers | `RateLimitGuard.memoryStore` fallback Map had no upper bound/eviction; `PaymentWebhooksController`, `IncidentsController`, `ApiKeysController`, `OrganizationsController`, `UsersController`, `MembershipsController`, `InvitationsController`, `AuditController`, `DomainsController` lacked `RateLimitGuard`. | Add bounded eviction (`10,000` max keys) and apply `RateLimitGuard` consistently across webhook & management controllers. |
| **AUD-08** | **MEDIUM** | `apps/api/src/billing/webhooks.controller.ts` | Missing `req.rawBody` fell back to `JSON.stringify(body)` even in production, creating ambiguity for cryptographic verification. | Require `req.rawBody` for Stripe/Razorpay verification in `production`. |
| **AUD-09** | **MEDIUM** | `apps/api/src/common/interceptors/logging.interceptor.ts` | Plaintext logs lacked `X-Request-Id` correlation IDs and logged unsanitized query strings that could carry verification/reset tokens. | Inject `X-Request-Id`, redact sensitive query parameters (`token`, `secret`, `key`, `password`, `code`), emit structured JSON logs, and record latency/status metrics. |

---

## 3. Infrastructure, Reliability & Operations Gaps

1. **Production Containers & Proxy**: `infrastructure/compose/docker-compose.yml` omits the `worker` service (`Dockerfile.worker` missing), hardcodes `app.watchtower.io`, lacks `infrastructure/caddy/Caddyfile`, lacks container healthchecks/resource limits/`no-new-privileges`, and omits `output: 'standalone'` in `apps/web`.
2. **CI/CD Pipeline**: No `.github/workflows/` CI or gated release workflows exist.
3. **Database Backups & Disaster Recovery**: No automated backup/restore scripts, integrity checks, or documented RPO/RTO runbooks exist yet.
4. **Observability & Self-Monitoring**: API lacks Prometheus/JSON operational metrics endpoint and structured request metrics; external self-monitoring configuration and Watchtower operational runbooks are not yet implemented.
5. **Local Docker Daemon**: Docker CLI is not installed on the local development host, preventing live `docker build` / `docker compose up` runtime execution here (all production configs and Dockerfiles will be authored, syntax-checked, and documented with exact `NEEDS CONFIGURATION` staging/runtime status).

---

## 4. Baseline Verification Summary (Start of Phase 7)

- **Workspace Build / Lint / Typecheck**: Passing across all 9 packages (`pnpm lint`, `pnpm typecheck`, `pnpm build`).
- **Existing Automated Tests**: **21 unit test suites / 96 tests** passing (`--concurrency=2`) + **6 PostgreSQL E2E suites / 35 tests** passing (`apps/api/test/jest-e2e.json`).
- **Browser Runtime (`apps/web/e2e/phase6-saas-flows.spec.ts`)**: Authored and type-checked (Playwright CLI `v1.65.1`); live Chromium runtime execution queued in Stage 3 if browser binaries & servers run cleanly locally.
