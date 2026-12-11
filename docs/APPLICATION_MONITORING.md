# Application Monitoring

Watchtower Phase 5 adds passive, push-based **Application Health & Heartbeat Monitoring** (`ApplicationsModule`) scoped strictly per organization within the shared multi-tenant platform.

## 1. Architecture & Data Model

- **PostgreSQL Models** ([schema.prisma](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/database/prisma/schema.prisma)):
  - `Application`: Stores `organizationId`, `name`, `environment` (`DEVELOPMENT`, `TESTING`, `STAGING`, `PRODUCTION`), `version`, `healthStatus` (`PENDING`, `HEALTHY`, `DEGRADED`, `DOWN`), `apiKeyPrefix`, `apiKeyHash` (SHA-256), `heartbeatIntervalSeconds`, `failureThreshold`, `missedHeartbeatCount`, `uptimePercent`, `lastHeartbeatAt`, and `metadataJson`.
  - `ApplicationHeartbeat`: Stores timestamped heartbeat telemetry (`status`, `version`, `ipAddress`, `reportedAt`, `metadataJson`).
  - `Incident`: Links outages cleanly to the unified incident lifecycle via nullable `applicationId`.
- **Evaluator Engine**: [application-health.engine.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/application-health.engine.ts) exposes `evaluateStaleApplicationsAndJobs(prisma, now)` executed periodically by `apps/worker`.

## 2. Authentication & Security Model

- Creating an application (`POST /api/v1/organizations/:organizationId/applications`) generates a cryptographically random `wt_app_...` ingestion key.
- Watchtower returns the raw key **once** (`rawApiKey`), persists only `sha256Hash(rawApiKey)` (`apiKeyHash`) plus `apiKeyPrefix`, and verifies `X-Application-Key` in constant time (`constantTimeEquals`).
-RBAC requires `Permissions.MONITOR_WRITE` to create or soft-delete applications and `Permissions.MONITOR_READ` to list or inspect them.

## 3. Lifecycle & Stale Heartbeat Detection

1. Newly created applications start in `PENDING` health status.
2. When an application pushes `POST /api/v1/applications/:applicationId/heartbeat`, `healthStatus` updates to the reported status, `lastHeartbeatAt` updates, and any open `APPLICATION_DOWN` incident resolves automatically upon `HEALTHY`.
3. When elapsed time since `lastHeartbeatAt` exceeds `heartbeatIntervalSeconds * failureThreshold * 1000`, `evaluateStaleApplicationsAndJobs` acquires a row lock (`SELECT ... FOR UPDATE`), marks the application `DOWN`, increments `missedHeartbeatCount`, and opens a single deduplicated `Incident` (`APPLICATION_DOWN`).

## 4. API & UI Routes

- **REST Management**:
  - `POST /api/v1/organizations/:organizationId/applications`
  - `GET /api/v1/organizations/:organizationId/applications`
  - `GET /api/v1/organizations/:organizationId/applications/:applicationId`
  - `DELETE /api/v1/organizations/:organizationId/applications/:applicationId`
- **Telemetry Ingestion** (`X-Application-Key` header, rate-limited):
  - `POST /api/v1/applications/:applicationId/heartbeat`
- **Web UI**: [/applications](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/app/applications/page.tsx) and [/applications/[applicationId]](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/app/applications/%5BapplicationId%5D/page.tsx)
