# Usage Metering & Entitlement Enforcement

Watchtower enforces plan quotas at the NestJS backend boundary rather than relying on frontend UI controls ([entitlements.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/billing/entitlements.service.ts)).

## 1. Enforcement Checkpoints

`EntitlementsService.assertQuotaAvailable(organizationId, resource)` blocks creation requests returning `403 QUOTA_EXCEEDED` when current usage reaches plan limits:

- **Synthetic Monitors**: Enforced in `MonitorsService.createMonitor` (`monitor`).
- **Local Server Agents**: Enforced in `AgentEnrollmentService.enrollAgent` (`agent`) prior to consuming enrollment tokens (counting active non-revoked agents).
- **Applications**: Enforced in `ApplicationsService.createApplication` (`application`).
- **Network Devices**: Enforced in `NetworkDevicesService.createDevice` (`network_device`).
- **Alert Rules**: Enforced in `AlertsService.createRule` (`alert_rule`).

## 2. Idempotent Usage Ledger (`UsageRecord`)

`EntitlementsService.recordUsage(organizationId, metricKey, quantity, idempotencyKey)` enforces `@@unique([organizationId, idempotencyKey])` cleanly so duplicate metering calls are safely ignored.
