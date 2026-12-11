# Network Device Monitoring

Watchtower monitors explicitly authorized routers, switches, firewalls, access points, and infrastructure devices using encrypted SNMP polling scheduled through the existing BullMQ worker architecture.

## 1. Non-Goals & Security Guardrails

- **No Unrestricted Discovery**: Watchtower never conducts subnet sweeps, arbitrary IP-range probing, or automated port scanning. Every monitored target must be explicitly registered by an authorized tenant administrator (`Permissions.MONITOR_WRITE`).
- **SSRF Enforcement**: Private/loopback/link-local and RFC-reserved IP addresses are blocked by default via `isProhibitedIpAddress` unless explicitly opted in via `ALLOW_PRIVATE_NETWORK_TARGETS=true` in controlled deployments.

## 2. Database & Worker Pipeline

- **Models**: `NetworkDevice`, `NetworkInterface` (`inOctets`, `outOctets`, `inErrors`, `outErrors`, `inDiscards`, `outDiscards`, `adminStatus`, `operStatus`, `speedMbps`), `NetworkMetricSample` (`isAvailable`, `uptimeSeconds`, `cpuPercent`, `memoryPercent`, `responseTimeMs`, `interfacesSummaryJson`), and unified `Incident` (`networkDeviceId`).
- **BullMQ Queue**: `watchtower-network-polls` ([network-queue.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/worker/src/queues/network-queue.ts)) processes `execute-network-poll` jobs inside `apps/worker`.
- **Reconciliation**: [network-scheduler.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/worker/src/schedulers/network-scheduler.service.ts) syncs repeatable schedules from PostgreSQL at startup and every 5 minutes, removing orphan schedules cleanly.

## 3. Supported MIB Metrics (Zero Fabrication)

Implemented in [snmp.poller.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/snmp.poller.ts):

- **SNMPv2-MIB / RFC 1213**: `sysDescr` (`1.3.6.1.2.1.1.1.0`), `sysObjectID` (`1.3.6.1.2.1.1.2.0`), `sysUpTime` (`1.3.6.1.2.1.1.3.0`).
- **IF-MIB**: `ifDescr` (`1.3.6.1.2.1.2.2.1.2`), `ifSpeed` (`1.3.6.1.2.1.2.2.1.5`), `ifAdminStatus`, `ifOperStatus`, `ifInOctets`, `ifOutOctets`, `ifInDiscards`, `ifInErrors`, `ifOutDiscards`, `ifOutErrors`.
- **HOST-RESOURCES-MIB**: `hrProcessorLoad` (`1.3.6.1.2.1.25.3.3.1.2`).

If a device does not expose a given OID (e.g., `hrProcessorLoad` or memory MIB), Watchtower persists `null` rather than fabricating metrics. Subtree walks are bounded (max 256 OIDs, visited-OID cycle guard, and configured `timeoutMs` timer) so faulty UDP agents never stall worker concurrency.
