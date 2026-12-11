# Alert Rules & Escalation Policies

Watchtower supports multi-step alerting, cooldown deduplication, maintenance suppression, and recovery routing via [alerts.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/alerts/alerts.service.ts) and [notification.processor.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/worker/src/processors/notification.processor.ts).

## 1. Alert Rule Anatomy (`OrgAlertRule`)

- **Event Types**: `MONITOR_DOWN`, `API_FAILURE`, `SSL_EXPIRING`, `AGENT_OFFLINE`, `APPLICATION_FAILURE`, `NETWORK_DEVICE_DOWN`, `HIGH_RESOURCE_USAGE`, `SECURITY_ALERT`, `INTEGRATION_FAILURE`, `INCIDENT_RECOVERY`.
- **Cooldown & Deduplication**: `cooldownSeconds` suppresses repeated notifications for the same rule window to prevent alert storms.
- **Maintenance Suppression**: Active `MaintenanceWindow` entries matching the organization (or specific `monitorIds`) suppress alert evaluation during planned maintenance.

## 2. Two-Stage Escalation Lifecycle (`AlertEscalationState`)

1. Initial alert fires primary `channelIds` and records an `AlertEscalationState` (`nextEscalationAt = now + escalationDelaySeconds`).
2. If an operator acknowledges (`INCIDENT_ACKNOWLEDGED`) or resolves the incident before `nextEscalationAt`, `acknowledgedStop` / `resolvedStop` cancels secondary escalation.
3. If the incident stays unacknowledged past `escalationDelaySeconds`, `apps/worker` (`runAlertEscalationCycle`) or `POST .../alert-rules/evaluate-escalations` triggers `escalationChannelIds` (`Step 2`).
