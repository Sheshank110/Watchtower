# Agent Metrics Collection & Storage Strategy

## Collectors Implemented (`apps/agent/src/collectors/`)

1. **CPU (`cpu.collector.ts`)**: `usagePercent` (0-100), `logicalCores`, `physicalCores`, and POSIX `loadAvg1m` / `loadAvg5m` / `loadAvg15m` (`null` on Windows where unsupported).
2. **Memory (`memory.collector.ts`)**: `totalBytes`, `usedBytes`, `availableBytes`, `utilizationPercent`, `swapTotalBytes`, `swapUsedBytes`.
3. **Disk (`disk.collector.ts`)**: Mount path, filesystem type, `totalBytes`, `usedBytes`, `availableBytes`, `utilizationPercent`; excludes virtual pseudo-filesystems (`tmpfs`, `devtmpfs`, `squashfs`, `overlay`, `proc`, `sysfs`).
4. **Network (`network.collector.ts`)**: Interface name, `operState`, `rxBytesTotal`, `txBytesTotal`, counter-delta `rxBytesPerSec` / `txBytesPerSec`, `errors`, `dropped`, and `counterResetDetected` (never emits negative rates on wrap/sleep).
5. **Processes (`process.collector.ts`)**: Explicitly allowlisted process names only (`pid`, `name`, `cpuPercent`, `memoryPercent`, `memoryBytes`, `state`). CLI arguments and environment variables are strictly excluded.
6. **Services (`service.collector.ts`)**: Read-only status queries against allowlisted `monitoredServices` via OS adapter (`Get-Service` on Windows, `systemctl show` on Linux, `launchctl list` on macOS).
7. **Hardware (`hardware.collector.ts`)**: `hostname`, `platform`, `osDistro`, `osRelease`, `architecture`, `manufacturer`, `deviceModel`, `cpuModel`, `cpuCores`, `totalMemoryBytes`, `diskSummary` (zero serial numbers or PII).

## Storage & Cardinality Strategy (`packages/database`)

- Periodic samples persist to `agent_metrics` indexed by `(agent_id, collected_at DESC)` and `(organization_id, created_at DESC)`, with `(agent_id, idempotency_key)` preventing duplicate writes during offline queue replay.
- `server_processes` keeps latest snapshots cleanly without unbounded process-table growth; `server_services` maintains unique `(agent_id, name)` current status rows.
