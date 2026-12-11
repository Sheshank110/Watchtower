# Customer Dashboard & Real-Time UI

Watchtower's customer dashboard ([dashboard/page.tsx](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/app/dashboard/page.tsx)) aggregates live organization telemetry backed by [dashboard.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/dashboard/dashboard.service.ts).

## 1. Backend Endpoints

- `GET /api/v1/dashboard/overview?organizationId=<uuid>`: Returns live counts (`totalMonitors`, `onlineMonitors`, `offlineMonitors`, `pausedMonitors`, `registeredAgents`, `onlineAgents`, `offlineAgents`, `monitoredApplications`, `healthyApplications`, `networkDevices`, `onlineNetworkDevices`, `iotDevices`, `openIncidents`, `recentRecoveries`, `unreadNotifications`) plus current `subscription` plan and resource usage.
- `GET /api/v1/dashboard/health?organizationId=<uuid>`: Returns 24h probe sample uptime %, hourly latency/uptime Recharts series, recent host/app/device snapshots, and 24h notification delivery counts.
- `GET /api/v1/dashboard/activity?organizationId=<uuid>`: Returns recent incidents, probe check outcomes, and organization audit log events.

All endpoints enforce `AuthGuard` and membership verification (`resolveAuthorizedOrgId`).

## 2. Real-Time Telemetry Transport

- **WebSocket Gateway**: [events.gateway.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/events/events.gateway.ts) (`/ws/telemetry` Socket.IO namespace) authenticates connections via JWT/cookie (`wt_access_token`) and validates `organizationMember` membership before joining `org:<organizationId>` rooms.
- **Browser Client**: [realtime.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/web/src/lib/realtime.ts) connects over Engine.IO v4 WebSocket framing with automatic 10s reconnect and API polling/manual refresh fallback.
