# WATCHTOWER — Security & Penetration Testing Verification

## 1. Automated Penetration & Security Verification Scope

Executed via Jest + Supertest against live PostgreSQL (`apps/api/test/phase7-security.e2e-spec.ts`) and security unit tests (`apps/api/src/common/phase7-security.spec.ts`).

| Security Test Scenario | Expected Outcome | Verified Result |
| :--- | :--- | :---: |
| Unauthenticated protected read (`/api/v1/dashboard/overview`) | HTTP `401` + `X-Request-Id` + `X-Content-Type-Options: nosniff` + no `X-Powered-By` | **PASSED** |
| Org-A API Key (`X-Api-Key`) requesting Org-B Dashboard (IDOR / Cross-Tenant) | HTTP `403` (`TENANT_MISMATCH`) even when creator is a member of Org B | **PASSED** |
| Org-A API Key calling personal user/org-creation endpoints (`/users/me`, `POST /organizations`) | HTTP `403 FORBIDDEN` | **PASSED** |
| Customer Org Owner accessing `/api/v1/admin/overview` | HTTP `403 PLATFORM_ADMIN_REQUIRED` | **PASSED** |
| `SUPER_ADMIN` user calling `/api/v1/admin/overview` via API Key | HTTP `403 PLATFORM_ADMIN_REQUIRED` | **PASSED** |
| `VIEWER` member attempting monitor creation | HTTP `403 FORBIDDEN` | **PASSED** |
| SSRF targets on Monitor & Webhook creation (`169.254.169.254`, `127.0.0.1`) | HTTP `400` SSRF policy block | **PASSED** |
| Cross-tenant billing invoice read (`Org B` token -> `Org A` invoices) | HTTP `403 FORBIDDEN` | **PASSED** |
| Payment webhook invalid HMAC & stale timestamp (`> 300s`) | HTTP `401 WEBHOOK_SIGNATURE_INVALID` | **PASSED** |
| Sandbox checkout & webhook call when `NODE_ENV=production` | `ForbiddenException` thrown | **PASSED** |
| Revoked API Key (`X-Api-Key`) usage | HTTP `401 UNAUTHORIZED` | **PASSED** |
| Valid Agent Heartbeat (`X-Agent-Id`, `X-Agent-Secret`) -> Revoke -> Reuse | `200` before revoke -> `401` immediately after revoke | **PASSED** |
| Refresh token reuse detection (cookie rotation replay) | `401` on replay + immediate session revocation (`401` on `/users/me`) | **PASSED** |
| URL secret redaction (`token`, `apiKey` in query params) | Scrubbed to `[REDACTED]` in log strings | **PASSED** |
