# WATCHTOWER — API & Protocol Design

## 1. REST API Standards & Conventions

All external and internal REST interactions adhere to standardized JSON specifications:
- **Base URL**: `/api/v1`
- **Transport**: Strict HTTPS / TLS 1.3
- **Character Encoding**: UTF-8
- **Date/Time Formatting**: ISO 8601 (`YYYY-MM-DDTHH:mm:ss.sssZ`)
- **Resource Identifiers**: Standard UUID v4 strings

### 1.1 Standard Response Envelopes

#### Success Envelope
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "page": 1,
    "limit": 25,
    "total": 142,
    "hasMore": true
  }
}
```

#### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "MONITOR_NOT_FOUND",
    "message": "The requested monitor was not found in this organization.",
    "statusCode": 404,
    "details": [
      {
        "field": "id",
        "issue": "Invalid UUID format"
      }
    ]
  }
}
```

### 1.2 Authentication & Tenant Context Headers

Requests must provide one of the following authentication mechanisms:
1. **Interactive Web User**: `Cookie: wt_session=<JWT/SessionToken>` or `Authorization: Bearer <JWT>`
2. **Programmatic API Client**: `X-Api-Key: wt_live_abcdef123456789...`
3. **Local Monitoring Agent**: `X-Agent-Id: <UUID>` and `X-Agent-Signature: <HMAC-SHA256>`
4. **Active Organization Selector**: `X-Organization-Id: <UUID>` (required when a user belongs to multiple organizations)

---

## 2. Comprehensive Endpoint Catalog

### 2.1 Authentication & Sessions (`/api/v1/auth` & `/api/v1/sessions`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Register new user account and optional initial organization | Public |
| `POST` | `/api/v1/auth/login` | Authenticate with email/password; sets HttpOnly JWT + refresh + CSRF cookies | Public |
| `POST` | `/api/v1/auth/refresh` | Rotate refresh token (with token-family reuse detection) | Refresh Cookie / Token |
| `POST` | `/api/v1/auth/logout` | Revoke current session and clear cookies | Authenticated |
| `POST` | `/api/v1/auth/logout-all` | Revoke all active sessions for current user | Authenticated |
| `POST` | `/api/v1/auth/verify-email` | Consume one-time email verification token | Public |
| `POST` | `/api/v1/auth/resend-verification` | Resend verification email (generic anti-enumeration response) | Public |
| `POST` | `/api/v1/auth/forgot-password` | Request one-time password recovery email (generic response) | Public |
| `POST` | `/api/v1/auth/reset-password` | Consume reset token, update password, revoke all active sessions | Public |
| `GET` | `/api/v1/sessions` | List active server-side sessions for authenticated user | Authenticated |
| `DELETE` | `/api/v1/sessions/:sessionId` | Revoke a specific active session | Authenticated |

### 2.1b User Profile (`/api/v1/users`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users/me` | Fetch authenticated user profile and organization memberships | Authenticated |
| `PATCH` | `/api/v1/users/me` | Update authenticated user profile | Authenticated |
| `POST` | `/api/v1/users/me/change-password` | Update password and revoke all other active sessions | Authenticated |

### 2.2 Organizations, Members & Invitations (`/api/v1/organizations`)

| Method | Endpoint | Description | Permission / Role |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/organizations` | Create new organization workspace and assign caller as OWNER | Authenticated User |
| `GET` | `/api/v1/organizations` | List organizations accessible to current user | Authenticated User |
| `GET` | `/api/v1/organizations/:organizationId` | Get organization details | `organization:read` |
| `PATCH` | `/api/v1/organizations/:organizationId` | Update organization name and slug | `organization:update` |
| `GET` | `/api/v1/organizations/:organizationId/members` | List members and their assigned roles | `member:read` |
| `PATCH` | `/api/v1/organizations/:organizationId/members/:memberId` | Change member role (enforces owner hierarchy & last-owner check) | `member:update_role` |
| `DELETE` | `/api/v1/organizations/:organizationId/members/:memberId` | Remove member from organization | `member:remove` |
| `POST` | `/api/v1/organizations/:organizationId/invitations` | Create and email invitation | `invitation:create` |
| `GET` | `/api/v1/organizations/:organizationId/invitations` | List organization invitations | `invitation:read` |
| `DELETE` | `/api/v1/organizations/:organizationId/invitations/:invitationId` | Revoke pending invitation | `invitation:revoke` |
| `POST` | `/api/v1/invitations/accept` | Accept invitation using one-time token (email-bound) | Authenticated User |
| `POST` | `/api/v1/invitations/reject` | Decline invitation using one-time token (email-bound) | Authenticated User |
| `GET` | `/api/v1/organizations/:organizationId/audit-logs` | Paginated organization security audit logs | `audit:read` |

### 2.3 API Keys Management (`/api/v1/organizations/:organizationId/api-keys`)

| Method | Endpoint | Description | Permission |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/organizations/:organizationId/api-keys` | List API keys (hashes hidden, prefixes shown) | `api_key:read` |
| `POST` | `/api/v1/organizations/:organizationId/api-keys` | Generate scoped API key (raw key returned once) | `api_key:create` |
| `POST` | `/api/v1/organizations/:organizationId/api-keys/:keyId/rotate` | Atomically rotate API key and revoke previous version | `api_key:rotate` |
| `DELETE` | `/api/v1/organizations/:organizationId/api-keys/:keyId` | Immediately revoke API key | `api_key:revoke` |

### 2.4 Synthetic Monitors (`/api/v1/monitors`)

| Method | Endpoint | Description | Permission / Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/organizations/:organizationId/monitors` | List monitors with status, type, and search filters | `monitor:read` |
| `POST` | `/api/v1/organizations/:organizationId/monitors` | Create synthetic monitor (`HTTP`, `HTTPS`, `API`, `SSL_CERTIFICATE`, `DNS`, `TCP_PORT`) | `monitor:write` |
| `POST` | `/api/v1/organizations/:organizationId/monitors/test` | Synchronously execute a validated one-off probe | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/monitors/:monitorId` | Get monitor config, SSL metadata, and active incident | `monitor:read` |
| `PATCH` | `/api/v1/organizations/:organizationId/monitors/:monitorId` | Update monitor target, interval, thresholds, or assertions | `monitor:write` |
| `DELETE` | `/api/v1/organizations/:organizationId/monitors/:monitorId` | Soft-delete monitor and remove BullMQ schedule | `monitor:write` |
| `POST` | `/api/v1/organizations/:organizationId/monitors/:monitorId/pause` | Pause monitor execution and remove schedule | `monitor:write` |
| `POST` | `/api/v1/organizations/:organizationId/monitors/:monitorId/resume` | Resume scheduled synthetic checks | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/monitors/:monitorId/checks` | Paginated check results with latency breakdown | `monitor:read` |
| `GET` | `/api/v1/organizations/:organizationId/monitors/:monitorId/stats` | Aggregated uptime %, check counts, and avg latency | `monitor:read` |
| `GET` | `/api/v1/organizations/:organizationId/monitors/:monitorId/incidents` | Paginated incidents for a monitor | `incident:read` |
| `POST` | `/api/v1/organizations/:organizationId/domains` | Create DNS TXT domain ownership challenge | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/domains` | List verified/pending domain challenges | `monitor:read` |
| `POST` | `/api/v1/organizations/:organizationId/domains/:domainId/verify` | Verify `_watchtower.<domain>` TXT record ownership | `monitor:write` |
| `DELETE` | `/api/v1/organizations/:organizationId/domains/:domainId` | Remove a domain verification record | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/incidents` | List organization incidents | `incident:read` |
| `GET` | `/api/v1/organizations/:organizationId/incidents/:incidentId` | Get incident details and timeline events | `incident:read` |

#### Example: Monitor Creation Payload (`POST /api/v1/monitors`)
```json
{
  "name": "Production Checkout API",
  "type": "HTTPS",
  "target": "https://api.example.com/health/checkout",
  "httpMethod": "GET",
  "intervalSeconds": 30,
  "timeoutSeconds": 5,
  "requestHeaders": {
    "User-Agent": "Watchtower-Synthetic/1.0"
  },
  "assertions": {
    "statusCode": 200,
    "maxResponseTimeMs": 800,
    "bodyContains": "HEALTHY",
    "jsonPath": {
      "expression": "$.database.status",
      "expected": "UP"
    }
  },
  "activeAlertPolicyId": "d3b07384-d113-4f9e-b924-f7b5ec45f123"
}
```

### 2.5 Server Agents & Telemetry Ingestion

| Method | Endpoint | Description | Auth / Permission |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/organizations/:organizationId/agents/enrollment-tokens` | Generate bounded/single-use agent enrollment token | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/agents/enrollment-tokens` | List enrollment tokens (hashes omitted) | `monitor:read` |
| `DELETE` | `/api/v1/organizations/:organizationId/agents/enrollment-tokens/:tokenId` | Revoke an active enrollment token | `monitor:write` |
| `GET` | `/api/v1/organizations/:organizationId/agents` | List enrolled agents, status, hardware, and last heartbeat | `monitor:read` |
| `GET` | `/api/v1/organizations/:organizationId/agents/:agentId` | Get agent details, latest telemetry, processes, services, credentials | `monitor:read` |
| `GET` | `/api/v1/organizations/:organizationId/agents/:agentId/status` | Get agent liveness, heartbeat lag, and status | `monitor:read` |
| `GET` | `/api/v1/organizations/:organizationId/agents/:agentId/metrics` | Paginated time-series metrics (CPU, RAM, Disk, Network) | `monitor:read` |
| `PATCH` | `/api/v1/organizations/:organizationId/agents/:agentId` | Update intervals and allowed monitored processes/services | `monitor:write` |
| `POST` | `/api/v1/organizations/:organizationId/agents/:agentId/rotate-credentials` | Rotate agent credential (old active key immediately invalidated) | `monitor:write` |
| `POST` | `/api/v1/organizations/:organizationId/agents/:agentId/revoke` | Revoke agent and immediately invalidate all credentials | `monitor:write` |
| `POST` | `/api/v1/agents/enroll` | Exchange enrollment token for unique agent ID + secret credential | Enrollment Token |
| `POST` | `/api/v1/agents/heartbeat` | Submit liveness heartbeat, recover offline state, sync config | Agent Credential |
| `POST` | `/api/v1/agents/metrics` | Idempotent telemetry batch ingestion (`202 Accepted`) | Agent Credential |
| `POST` | `/api/v1/agents/rotate-credentials` | Self-service active agent credential rotation | Agent Credential |

#### Example: Agent Ingestion Payload (`POST /api/v1/ingest/metrics`)
```json
{
  "agentId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "timestamp": "2026-11-19T14:30:00.000Z",
  "metrics": {
    "cpu": {
      "usagePercent": 24.5,
      "tempCelsius": 48.0,
      "loadAvg": [1.25, 0.95, 0.88]
    },
    "memory": {
      "totalBytes": 16777216000,
      "usedBytes": 8388608000,
      "freeBytes": 8388608000,
      "swapUsedBytes": 0
    },
    "disk": [
      {
        "mount": "/",
        "totalBytes": 512000000000,
        "usedBytes": 128000000000,
        "readIops": 42.1,
        "writeIops": 18.4
      }
    ],
    "network": [
      {
        "interface": "eth0",
        "rxBytesSec": 1048576,
        "txBytesSec": 524288,
        "errors": 0
      }
    ],
    "topProcesses": [
      { "pid": 1245, "name": "node", "cpu": 12.1, "mem": 4.5, "user": "app" }
    ],
    "services": [
      { "name": "docker", "status": "running" },
      { "name": "nginx", "status": "running" }
    ]
  }
}
```

### 2.6 Application Heartbeats (`/api/v1/heartbeats`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/heartbeats` | List configured cron heartbeats and last ping status | Viewer |
| `POST` | `/api/v1/heartbeats` | Create heartbeat monitor with interval and grace period | Member |
| `GET` | `/api/v1/heartbeats/:id` | Get heartbeat history, execution times, and logs | Viewer |
| `POST` | `/api/v1/heartbeats/ping/:token` | External job ping endpoint (start, finish, or fail) | Public Token |

### 2.7 Incidents & Alert Policies (`/api/v1/incidents` & `/api/v1/alert-policies`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/incidents` | List active and historical incidents with status filter | Viewer |
| `GET` | `/api/v1/incidents/:id` | Incident details, root-cause diagnosis, event timeline | Viewer |
| `POST` | `/api/v1/incidents/:id/acknowledge` | Acknowledge incident (halts escalation timer) | Member |
| `POST` | `/api/v1/incidents/:id/resolve` | Manually mark incident as resolved with resolution note | Member |
| `POST` | `/api/v1/incidents/:id/notes` | Post operator comment or post-mortem investigation note | Member |
| `GET` | `/api/v1/alert-policies` | List alert policies, thresholds, and escalation steps | Viewer |
| `POST` | `/api/v1/alert-policies` | Create multi-step alert policy and escalation chain | Admin |

### 2.8 Notification Channels (`/api/v1/notification-channels`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notification-channels` | List configured notification destinations | Viewer |
| `POST` | `/api/v1/notification-channels` | Add Email, Slack, Discord, Telegram, or PagerDuty | Admin |
| `PATCH` | `/api/v1/notification-channels/:id` | Update channel webhook URL or credentials | Admin |
| `POST` | `/api/v1/notification-channels/:id/test` | Dispatch immediate test notification to verify config | Admin |
| `DELETE` | `/api/v1/notification-channels/:id` | Remove notification destination | Admin |

### 2.9 Billing & Subscriptions (`/api/v1/billing`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/billing/subscription` | Current tier, quota utilization, and renewal date | Billing / Owner |
| `POST` | `/api/v1/billing/checkout` | Generate Stripe Checkout session URL for upgrade | Billing / Owner |
| `POST` | `/api/v1/billing/portal` | Generate Stripe Customer Portal session URL | Billing / Owner |
| `POST` | `/api/v1/billing/webhook` | Process inbound Stripe billing webhooks | Stripe Signature |

---

## 3. Real-Time WebSocket Gateway Specification

- **Endpoint**: `/ws/telemetry`
- **Handshake Protocol**: WebSocket connection over WSS
- **Handshake Authentication**: Query param `?token=<JWT>&orgId=<UUID>`

### 3.1 Room Subscriptions
Upon connection, clients emit room subscription requests:
- `subscribe:agent`: Joins `org:{orgId}:agent:{agentId}`
- `subscribe:monitors`: Joins `org:{orgId}:monitors`
- `subscribe:incidents`: Joins `org:{orgId}:incidents`

### 3.2 Server-to-Client Event Payloads

#### Event: `agent:metrics`
Emitted every time a metric batch is ingested for an active agent view:
```json
{
  "agentId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "timestamp": "2026-11-19T14:30:15.000Z",
  "cpu": 28.4,
  "memoryUsed": 8589934592,
  "networkRx": 1245000,
  "networkTx": 612000
}
```

#### Event: `incident:created`
Emitted immediately when an outage or threshold trigger occurs:
```json
{
  "incidentId": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
  "title": "Production Checkout API is DOWN (HTTP 502)",
  "severity": "CRITICAL",
  "status": "TRIGGERED",
  "timestamp": "2026-11-19T14:30:22.000Z"
}
```

---

## 4. Rate Limiting & Throttling Rules

To safeguard platform stability, multi-tiered token bucket rate limiting is applied via Redis:
- **Public Auth Endpoints** (`/auth/login`, `/register`): 10 requests per minute per IP.
- **Agent Metric Ingestion** (`/ingest/metrics`): 1 request every 10 seconds per enrolled `agentId`.
- **Standard Authenticated REST Endpoints**: 120 requests per minute per authenticated user.
- **External Webhooks & Heartbeat Pings**: 300 requests per minute per unique token.
- **HTTP 429 Response Header**: `Retry-After: <seconds>` accompanied by standardized JSON error body.

---

## 5. Phase 5 Advanced Monitoring & Integration Endpoints

All tenant management routes require `AuthGuard`, `TenantGuard`, `PermissionsGuard` (`MONITOR_READ` / `MONITOR_WRITE` / `AUDIT_READ` / `INCIDENT_READ`), and `RateLimitGuard`.

- **Applications & Background Jobs**:
  - `POST/GET /api/v1/organizations/:organizationId/applications`
  - `GET/DELETE /api/v1/organizations/:organizationId/applications/:applicationId`
  - `POST /api/v1/applications/:applicationId/heartbeat` (`X-Application-Key`)
  - `POST /api/v1/applications/:applicationId/jobs` (`X-Application-Key`)
  - `POST /api/v1/applications/:applicationId/jobs/events` (`X-Application-Key`)
- **Network Devices & SNMPv3**:
  - `POST/GET /api/v1/organizations/:organizationId/network-devices`
  - `GET/DELETE /api/v1/organizations/:organizationId/network-devices/:deviceId`
  - `GET /api/v1/organizations/:organizationId/network-devices/:deviceId/metrics`
  - `POST /api/v1/organizations/:organizationId/network-devices/:deviceId/poll`
- **Security Events & Detection Rules**:
  - `POST/GET /api/v1/organizations/:organizationId/security-events`
  - `POST/GET /api/v1/organizations/:organizationId/security-rules`
  - `PATCH /api/v1/organizations/:organizationId/security-rules/:ruleId`
  - `GET /api/v1/organizations/:organizationId/security-detections`
- **IoT & Physical Equipment (Read-Only)**:
  - `POST/GET /api/v1/organizations/:organizationId/iot-devices`
  - `GET/DELETE /api/v1/organizations/:organizationId/iot-devices/:deviceId`
  - `POST /api/v1/iot-devices/:deviceId/telemetry` (`X-Device-Key`)
- **External Integrations**:
  - `POST/GET /api/v1/organizations/:organizationId/integrations`
  - `GET/DELETE /api/v1/organizations/:organizationId/integrations/:integrationId`
  - `POST /api/v1/organizations/:organizationId/integrations/:integrationId/test`
  - `POST /api/v1/organizations/:organizationId/integrations/:integrationId/sync`

---

## 6. Phase 6 SaaS Product, Notifications, Reporting & Billing Endpoints

- **Dashboard**: `GET /api/v1/dashboard/overview`, `/dashboard/health`, `/dashboard/activity`.
- **Central Incidents**: `POST /api/v1/organizations/:organizationId/incidents/:incidentId/acknowledge`, `PATCH .../:incidentId`, `POST .../:incidentId/notes`.
- **Notifications & Channels**: `GET .../notifications`, `POST .../notifications/:id/read`, `POST .../notifications/read-all`, `GET/PATCH .../notification-preferences`, `GET/POST/DELETE .../notification-channels`, `POST .../notification-channels/:id/test`, `POST .../rotate-secret`, `GET .../notification-deliveries`.
- **Alert Rules & Maintenance**: `GET/POST/PATCH/DELETE .../alert-rules`, `POST .../alert-rules/evaluate-escalations`, `GET/POST/DELETE .../maintenance-windows`.
- **Analytics & Reports**: `GET .../analytics`, `GET/POST .../reports`, `GET .../reports/:reportId`, `GET .../reports/:reportId/export?format=CSV|PDF|JSON`.
- **Subscriptions, Billing & Webhooks**: `GET /api/v1/plans`, `GET .../subscription`, `POST .../subscription/checkout`, `POST .../subscription/cancel`, `GET .../billing`, `PATCH .../billing/profile`, `GET .../invoices`, `GET .../invoices/:invoiceId/download`, `GET .../payments`, and `POST /api/v1/webhooks/payments/:provider` (`@SkipCsrf()`, HMAC verified).
- **Platform Admin (`PlatformAdminGuard`)**: `GET /api/v1/admin/overview`, `/organizations`, `/organizations/:id`, `PATCH /organizations/:id/suspension`, `/users`, `/subscriptions`, `/payments`, `/monitoring`, `/platform-health`, `/audit-logs`.

---

## 7. Phase 7 Observability & Correlation Contract

- **Observability Metrics (`MetricsModule`)**: `GET /api/v1/metrics` (JSON) and `GET /api/v1/metrics/prometheus` (`text/plain; version=0.0.4`), guarded in production by `METRICS_AUTH_TOKEN` (`X-Metrics-Token` or `Authorization: Bearer`).
- **Correlation & Security Headers**: Every HTTP response returns `X-Request-Id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy: same-site`, and omits `X-Powered-By`.
- **Production Guardrails**: Sandbox payment simulation/webhooks and public `/api/docs` Swagger UI are disabled in `NODE_ENV=production` unless explicitly overridden for staging.


