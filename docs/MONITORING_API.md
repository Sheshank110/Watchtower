# Monitoring & Incidents REST API (`apps/api`)

All endpoints require authentication (`AuthGuard`), active tenant membership (`TenantGuard`), RBAC permission (`PermissionsGuard`), and CSRF protection on cookie-authenticated mutations.

## Monitor Management (`/api/v1/organizations/:organizationId/monitors`)

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `POST` | `/` | `monitor:write` | Create monitor & register BullMQ schedule |
| `POST` | `/test` | `monitor:write` | Execute one-off probe (`@RateLimit(20, 60)`) |
| `GET` | `/` | `monitor:read` | Paginated list (`status`, `type`, `search` filters) |
| `GET` | `/:monitorId` | `monitor:read` | Monitor details + latest SSL cert + open incident |
| `PATCH` | `/:monitorId` | `monitor:write` | Update settings & sync BullMQ schedule |
| `DELETE` | `/:monitorId` | `monitor:write` | Soft delete & remove BullMQ schedule |
| `POST` | `/:monitorId/pause` | `monitor:write` | Set `PAUSED` & unschedule jobs |
| `POST` | `/:monitorId/resume` | `monitor:write` | Set `PENDING` & restore schedule |
| `GET` | `/:monitorId/checks` | `monitor:read` | Paginated `MonitorCheckResult` history |
| `GET` | `/:monitorId/stats` | `monitor:read` | Aggregated checks count, uptime %, avg latency |
| `GET` | `/:monitorId/incidents` | `incident:read` | Paginated incidents for a monitor |

## Domain Ownership Verification (`/api/v1/organizations/:organizationId/domains`)

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `POST` | `/` | `monitor:write` | Generate `_watchtower.<domain>` TXT verification challenge |
| `GET` | `/` | `monitor:read` | List domain challenges for organization |
| `POST` | `/:domainId/verify` | `monitor:write` | Query DNS TXT and mark `VERIFIED` if matched |
| `DELETE` | `/:domainId` | `monitor:write` | Delete domain challenge record |

## Incidents (`/api/v1/organizations/:organizationId/incidents`)

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/` | `incident:read` | List organization incidents (`status`, `monitorId` filters) |
| `GET` | `/:incidentId` | `incident:read` | Get incident details + `IncidentEvent` timeline |
