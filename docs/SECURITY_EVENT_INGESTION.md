# Security Event Ingestion & Normalization

Watchtower provides multi-tenant **Security Event Collection & Normalization** (`SecurityMonitoringModule`) across Watchtower authentication, machine agents, application telemetry, audit actions, and authorized customer integrations. It is a foundational monitoring and alerting layer rather than a complete SIEM or EDR product.

## 1. Normalized Event Schema

Implemented in `SecurityEvent` ([schema.prisma](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/database/prisma/schema.prisma)) and ingested via `ingestSecurityEventAndEvaluateRules` ([security-detection.engine.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/security-detection.engine.ts)):

- `id`, `organizationId`, `agentId?`, `relatedUserId?`
- `source` (e.g., `watchtower-auth`, `customer-idp`, `external-integration`)
- `category`: `AUTHENTICATION`, `AGENT`, `APPLICATION`, `INTEGRATION`, `ORGANIZATION`, `SERVICE`, `NETWORK`
- `eventType`: Bounded identifier (`^[A-Za-z0-9_.:-]+$`)
- `severity`: `INFO`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
- `rawMessage` (exposed as `description`), `sourceIp`, `processingStatus` (`PROCESSED`, `ALERTED`)
- `dedupeKey`, `metadata` (JSONB), `occurredAt`

## 2. Secret Sanitization & Deduplication

- **Recursive Redaction**: `sanitizeSecurityMetadata` inspects nested objects and replaces any key matching `/password|token|secret|credential|authorization|apiKey|privateKey|cookie/i` with `"[REDACTED]"` prior to database insertion.
- **Windowed Deduplication**: If a `dedupeKey` matches an event stored within the preceding 60 seconds for the same `organizationId`, Watchtower returns the existing event (`deduplicated: true`) without inflating rule counters.
- **Strict Tenant Isolation**: All event queries, rules, and detections are scoped by `organizationId` with `TenantGuard` and RBAC (`Permissions.AUDIT_READ` for reading events/rules, `Permissions.MONITOR_WRITE` for ingesting/editing rules, `Permissions.INCIDENT_READ` for viewing detections).
