# Agent Management & Telemetry REST API (Phase 4)

## Organization Agent Management (`/api/v1/organizations/:organizationId/agents`)

Protected by `AuthGuard`, `TenantGuard`, `PermissionsGuard`, and `RateLimitGuard`.

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `POST` | `/enrollment-tokens` | `monitor:write` | Generate bounded, single-use enrollment token |
| `GET` | `/enrollment-tokens` | `monitor:read` | List enrollment tokens (hashes omitted) |
| `DELETE` | `/enrollment-tokens/:tokenId` | `monitor:write` | Revoke an unused enrollment token |
| `GET` | `/` | `monitor:read` | List enrolled organization agents |
| `GET` | `/:agentId` | `monitor:read` | Get hardware profile, latest telemetry, processes, services & credentials |
| `GET` | `/:agentId/status` | `monitor:read` | Get heartbeat lag, status, and intervals |
| `GET` | `/:agentId/metrics` | `monitor:read` | Get paginated historical `AgentMetric` samples |
| `PATCH` | `/:agentId` | `monitor:write` | Configure heartbeat/metric intervals and process/service allowlists |
| `POST` | `/:agentId/rotate-credentials` | `monitor:write` | Rotate credential immediately (old active key marked `ROTATED`) |
| `POST` | `/:agentId/revoke` | `monitor:write` | Permanently revoke agent and invalidate all credentials |

## Agent-Facing Machine Endpoints (`/api/v1/agents`)

Protected by `AgentAuthGuard` (`X-Agent-Id` + `X-Agent-Secret`) except enrollment (`enrollmentToken` auth):

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/enroll` | Enrollment Token | Exchange token for unique `agentId` + `wt_agt_...` credential |
| `POST` | `/heartbeat` | Agent Credential | Record liveness, sync config, auto-resolve `OFFLINE` incident |
| `POST` | `/metrics` | Agent Credential | Idempotent telemetry ingestion (`202 Accepted`, queued or DB-persisted) |
| `POST` | `/rotate-credentials` | Agent Credential | Self-service agent credential rotation |
