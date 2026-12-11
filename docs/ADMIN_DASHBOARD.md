# Platform Administrator Dashboard

Watchtower strictly isolates customer organization roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`, `BILLING`) from platform-wide administrative access.

## 1. Platform Authorization Security

- **Dedicated `PlatformRole` Enum**: `USER` (default), `PLATFORM_SUPPORT`, `PLATFORM_ADMIN`, and `SUPER_ADMIN` stored on the `User` model.
- **Guard Enforcement**: [platform-admin.guard.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/common/guards/platform-admin.guard.ts) requires an active interactive JWT user session (API keys are rejected) carrying a non-`USER` `PlatformRole`. Organization owners automatically receive `403 PLATFORM_ADMIN_REQUIRED` on `/api/v1/admin/*`.
- **Non-Disclosure & Audit**: Customer secrets (`credentialEnc`, `snmpAuthPassEnc`, API keys, password hashes) are never exposed. Admin actions log to `AuditLog` (`ADMIN_ORGANIZATIONS_VIEWED`, `ADMIN_ORG_DETAIL_INSPECTED`, `ADMIN_ORG_SUSPENDED`, `ADMIN_ORG_REACTIVATED`).

## 2. Admin Console Routes & APIs

Backend ([admin.controller.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/admin/admin.controller.ts)) and Frontend (`/admin/*`):
- `/admin` (`GET /api/v1/admin/overview`): Platform counts + DB/Redis/queue health.
- `/admin/organizations` (`GET /api/v1/admin/organizations`, `PATCH .../suspension`): Tenant listing, tier/usage summary, and audited suspension.
- `/admin/users` (`GET /api/v1/admin/users`): Platform users & role matrix.
- `/admin/subscriptions` (`GET /api/v1/admin/subscriptions`): Plan catalog and tenant subscriptions.
- `/admin/payments` (`GET /api/v1/admin/payments`): Platform payment ledger.
- `/admin/monitoring` (`GET /api/v1/admin/monitoring`): Aggregate monitor/agent/incident/delivery counts.
- `/admin/platform-health` (`GET /api/v1/admin/platform-health`): Live DB ping latency, Redis health, BullMQ queue counts, integration health.
- `/admin/audit-logs` (`GET /api/v1/admin/audit-logs`): Global security & admin audit trail.
