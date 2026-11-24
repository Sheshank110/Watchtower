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

### 2.1 Authentication & Profile (`/api/v1/auth`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Register new user account and default organization | Public |
| `POST` | `/api/v1/auth/login` | Authenticate with email/password; returns session cookie/JWT | Public |
| `POST` | `/api/v1/auth/logout` | Invalidate current session token in Redis and clear cookie | Authenticated |
| `GET` | `/api/v1/auth/me` | Fetch authenticated user profile and organization list | Authenticated |
| `POST` | `/api/v1/auth/mfa/setup` | Generate TOTP secret and QR code data URL | Authenticated |
| `POST` | `/api/v1/auth/mfa/verify` | Confirm TOTP token and activate MFA | Authenticated |
| `POST` | `/api/v1/auth/password-reset/request` | Dispatch password reset email with signed token | Public |
| `POST` | `/api/v1/auth/password-reset/confirm` | Reset password using valid cryptographic token | Public |

### 2.2 Organizations & Team RBAC (`/api/v1/orgs`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/orgs` | List organizations accessible to current user | User |
| `POST` | `/api/v1/orgs` | Create new organization workspace | User |
| `GET` | `/api/v1/orgs/:id` | Get organization details and current subscription tier | Viewer |
| `PATCH` | `/api/v1/orgs/:id` | Update organization name and settings | Admin |
| `GET` | `/api/v1/orgs/:id/members` | List members and their assigned roles | Viewer |
| `POST` | `/api/v1/orgs/:id/invites` | Send invitation link to prospective member email | Admin |
| `DELETE` | `/api/v1/orgs/:id/members/:userId` | Remove member from organization | Admin |
| `PATCH` | `/api/v1/orgs/:id/members/:userId` | Change member role (Owner, Admin, Member, Viewer) | Owner |

### 2.3 API Keys Management (`/api/v1/api-keys`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/api-keys` | List active API keys (hashes hidden, prefixes shown) | Admin |
| `POST` | `/api/v1/api-keys` | Generate new API key with name, scopes, and expiration | Admin |
| `DELETE` | `/api/v1/api-keys/:id` | Immediately revoke and delete API key | Admin |

### 2.4 Synthetic Monitors (`/api/v1/monitors`)

| Method | Endpoint | Description | Minimum Role |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/monitors` | List monitors with filter by status, type, and group | Viewer |
| `POST` | `/api/v1/monitors` | Create synthetic monitor (HTTP, SSL, DNS, TCP, Ping) | Member |
| `GET` | `/api/v1/monitors/:id` | Get monitor configuration, recent status, and uptime % | Viewer |
| `PATCH` | `/api/v1/monitors/:id` | Update target URL, interval, headers, or assertions | Member |
| `DELETE` | `/api/v1/monitors/:id` | Soft-delete monitor | Member |
| `POST` | `/api/v1/monitors/:id/pause` | Temporarily pause synthetic check execution | Member |
| `POST` | `/api/v1/monitors/:id/resume` | Resume scheduled synthetic checks | Member |
| `GET` | `/api/v1/monitors/:id/results` | Paginated check results with latency breakdown | Viewer |
| `GET` | `/api/v1/monitors/:id/stats` | Aggregated uptime and response time graphs (24h/7d/30d) | Viewer |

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

### 2.5 Server Agents & Telemetry Ingestion (`/api/v1/agents` & `/api/v1/ingest`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/agents/tokens` | Generate short-lived agent enrollment token (15 min) | Admin |
| `POST` | `/api/v1/agents/enroll` | Agent exchanges enrollment token for permanent credentials | Enrollment Token |
| `POST` | `/api/v1/ingest/metrics` | High-frequency telemetry batch ingestion endpoint | Agent HMAC / Key |
| `GET` | `/api/v1/agents` | List enrolled servers, online status, and resource stats | Viewer |
| `GET` | `/api/v1/agents/:id` | Get server detail: specs, OS, processes, services | Viewer |
| `GET` | `/api/v1/agents/:id/metrics` | Time-series metrics (CPU, RAM, Disk I/O, Network) | Viewer |
| `DELETE` | `/api/v1/agents/:id` | De-register agent and purge configuration | Admin |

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
