# WATCHTOWER — Phase 7 Security Audit Report

## 1. Scope & Methodology

Audited all Watchtower application layers (`apps/web`, `apps/api`, `apps/worker`, `apps/agent`) and shared packages (`@watchtower/database`, `@watchtower/shared`, `@watchtower/validators`, `@watchtower/monitoring`) for OWASP Top 10, multi-tenant isolation, RBAC/privilege escalation, SSRF, cryptographic verification, supply-chain dependencies, and production configuration hygiene.

## 2. Vulnerabilities Identified & Resolved

| Finding | Severity | Resolution Applied | Verification |
| :--- | :---: | :--- | :--- |
| **AUD-01**: Sandbox billing bypass in production (`billing.service.ts`) | **CRITICAL** | Blocked `PaymentProvider.SANDBOX`, `simulateOutcome`, and `/webhooks/payments/sandbox` when `NODE_ENV=production` unless `ALLOW_SANDBOX_PAYMENTS=true`. | Unit spec `phase7-security.spec.ts` |
| **AUD-02**: Cross-tenant API key read on `/dashboard/*` & user profile mutation (`dashboard.service.ts`, `users.controller.ts`, `organizations.controller.ts`) | **HIGH** | Scoped `DashboardService.resolveAuthorizedOrgId` strictly to `apiKeyOrganizationId` + `apiKeyScopes`, and blocked `authType === 'api_key'` on `/users/me` and `POST /organizations`. | PostgreSQL E2E `phase7-security.e2e-spec.ts` |
| **AUD-03**: Dev secrets & insecure flags accepted in production (`env.validator.ts`) | **HIGH** | Added production `.superRefine` rejecting dev `JWT_SECRET`, dev `ENCRYPTION_KEY`, `COOKIE_SECURE=false`, `http://` `APP_URL`, and placeholder webhook secrets. | Unit spec `phase7-security.spec.ts` |
| **AUD-04**: Missing Next.js standalone/CSP headers & API security headers/Swagger gate (`apps/web/next.config.mjs`, `apps/api/src/main.ts`) | **HIGH** | Added `next.config.mjs` security headers + CSP + cross-platform standalone tracing; added API `nosniff`/`DENY`/HSTS/body-limit middleware, disabled `x-powered-by`, gated Swagger behind `!isProduction \|\| ENABLE_SWAGGER`, enabled shutdown hooks. | Staging smoke + `phase7-security.e2e-spec.ts` |
| **AUD-05**: Critical & High transitive CVEs (`pnpm audit`) | **HIGH** | Applied patched minor/patch overrides in `pnpm-workspace.yaml` (`cross-spawn`, `js-yaml`, `qs`, `body-parser`, `lodash`, `engine.io`, `ws`, `postcss`, `tmp`, `picomatch`); reduced `pnpm audit --prod` from 1 critical / 22 high / 13 mod / 2 low to **0 critical / 10 high / 4 mod / 1 low**. | Re-verified via `pnpm audit --prod` |
| **AUD-06**: Webhook DNS rebinding TOCTOU (`notification.dispatcher.ts`) | **MEDIUM** | Pinned validated DNS resolutions via `createPinnedLookup` when `!allowPrivateNetworkTargets`. | `notification.dispatcher.spec.ts` + `phase7-security.e2e-spec.ts` |
| **AUD-07**: Unbounded `RateLimitGuard` fallback map & missing guards on management/webhook routes | **MEDIUM** | Added `MAX_MEMORY_ENTRIES = 10_000` eviction in `RateLimitGuard`; applied `RateLimitGuard` to webhooks, incidents, API keys, orgs, users, memberships, invitations, and audit logs. | `phase7-security.e2e-spec.ts` + benchmark |
| **AUD-08**: Missing rawBody check on production webhooks (`webhooks.controller.ts`) | **MEDIUM** | Rejected missing `req.rawBody` for Stripe/Razorpay verification in `production`. | `webhooks.controller.ts` + typecheck |
| **AUD-09**: Uncorrelated logs & query tokens in HTTP logs (`main.ts`, `logging.interceptor.ts`, `http-exception.filter.ts`) | **MEDIUM** | Moved `X-Request-Id` assignment before guards, redacted sensitive query keys (`token`, `secret`, `key`, `apiKey`, `password`, `code`, `signature`), and structured JSON logging. | `phase7-security.spec.ts` + `phase7-security.e2e-spec.ts` |

## 3. Remaining Residual Dependency Advisories (Non-Critical)

After `pnpm-workspace.yaml` security overrides (`0 CRITICAL` remaining), 15 upstream advisories remain in `pnpm audit --prod`:
- `multer` (6 high, 1 mod, 1 low): Transitive via `@nestjs/platform-express`; Watchtower has **zero** multipart file-upload endpoints in production routes (upstream patch requires NestJS major upgrade or multer v2 replacement).
- `zod <4.6.6` (1 high): Zod v3 used workspace-wide; upgrade to Zod v4 is deferred to a planned major validator migration.
- `@nestjs/core <=11.1.17` (1 mod) & `file-type` (2 mod): Transitive Nest 10 core/common advisories pending NestJS 11 upgrade.
- `deepmerge-ts <8.0.0` (1 high) & `effect <=3.22.0` (1 high): Transitive via `@prisma/config` CLI dependency, not executed on untrusted HTTP input.
