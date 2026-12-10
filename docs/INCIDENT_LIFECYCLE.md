# Health Status & Incident Lifecycle Engine

## Monitor Status States

- `PENDING`: Newly created or resumed monitor awaiting first check result.
- `UP`: Healthy; either recovered after `recoveryThreshold` consecutive successes or passing initial check.
- `DOWN`: Unhealthy; reached `failureThreshold` consecutive check failures.
- `PAUSED`: Administratively paused (`enabled = false`, removed from BullMQ scheduler).
- `MAINTENANCE`: Planned maintenance window preserving existing incident records.
- `UNKNOWN`: Status indeterminate prior to valid telemetry.

## State Transition & Atomic Incident Rules

Implemented in `packages/monitoring/src/health-state.engine.ts`:

1. Inside a single PostgreSQL transaction, `SELECT id FROM monitors WHERE id = $1 FOR UPDATE` locks the monitor row so concurrent jobs cannot double-create incidents.
2. Each execution persists a `MonitorCheckResult` (`SUCCESS`, `FAILURE`, `TIMEOUT`, or `ERROR`).
3. **Failure Threshold**:
   - Failed checks increment `consecutiveFailures` and reset `consecutiveSuccesses = 0`.
   - When `consecutiveFailures >= failureThreshold`:
     - If not yet `DOWN`, monitor transitions to `DOWN` and creates a single `Incident` (`status = OPEN`, linking `triggerCheckId`) plus an `INCIDENT_OPENED` `IncidentEvent`.
     - If already `DOWN`, updates the existing active incident's `lastObservedAt` and `rootCauseSummary` without opening a duplicate.
   - Database partial unique index `incidents_monitor_open_unique_idx` enforces at most one active (`OPEN` / `TRIGGERED` / `ACKNOWLEDGED`) incident per `monitor_id` even at the storage layer.
4. **Recovery Threshold**:
   - Successful checks increment `consecutiveSuccesses` and reset `consecutiveFailures = 0`.
   - When `status === DOWN` and `consecutiveSuccesses >= recoveryThreshold`, monitor transitions back to `UP`, resolves the open incident (`status = RESOLVED`, `resolvedAt = checkedAt`), and writes an `INCIDENT_RESOLVED` event.

*(External alert notifications such as email/Telegram/webhooks belong strictly to Phase 7.)*
