# Central Incident Management

Watchtower consolidates all automated failure and threshold alerts from synthetic monitors, agents, applications, background jobs, SNMP devices, security detection rules, IoT sensors, and external integrations into [incidents.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/incidents/incidents.service.ts).

## 1. Status & Severity Lifecycle

- **Sources**: `MONITOR`, `AGENT`, `APPLICATION`, `JOB`, `NETWORK`, `SECURITY`, `IOT`, `INTEGRATION`, `MANUAL`.
- **Statuses**: `OPEN`, `TRIGGERED`, `ACKNOWLEDGED`, `INVESTIGATING`, `RESOLVED`.
- **Severities**: `INFO`, `LOW`, `MEDIUM`, `WARNING`, `HIGH`, `ERROR`, `CRITICAL`.
- **Non-Resolving Acknowledgment**: Calling `POST /api/v1/organizations/:organizationId/incidents/:incidentId/acknowledge` sets `status = ACKNOWLEDGED`, sets `acknowledgedAt` / `acknowledgedById`, and halts pending escalations (`acknowledgedStop = true`), **without** automatically resolving the incident (`resolvedAt` remains `null`).

## 2. Features & Endpoints

- `GET /api/v1/organizations/:organizationId/incidents`: Filter by `status`, `severity`, `source`, `monitorId`, case-insensitive `search`, sorting (`startedAt`, `lastObservedAt`, `severity`, `createdAt`), and pagination (`INCIDENT_READ`).
- `GET /api/v1/organizations/:organizationId/incidents/:incidentId`: Incident detail with `IncidentEvent` timeline, `IncidentNote` entries, and recent related probe checks.
- `POST .../acknowledge`, `PATCH .../:incidentId`, `POST .../:incidentId/notes` (`INCIDENT_MANAGE`): Audited assignment (member verified in org), severity/status updates, internal notes, and resolution notes, broadcasting WebSocket `incident:updated`.
- **UI**: [/incidents](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/app/incidents/page.tsx) and [/incidents/[incidentId]](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/app/incidents/%5BincidentId%5D/page.tsx).
