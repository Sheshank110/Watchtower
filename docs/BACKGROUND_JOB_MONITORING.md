# Background Job Monitoring

Watchtower monitors customer background workers, cron jobs, ETL pipelines, and batch queues without executing arbitrary scripts or remote job code.

## 1. Data Model

- `ApplicationJob`: `organizationId`, `applicationId`, `jobKey` (unique per application), `name`, `category`, `expectedIntervalSeconds`, `maxDurationMs`, `failureThreshold`, `consecutiveFailures`, `status` (`STARTED`, `COMPLETED`, `FAILED`, `TIMED_OUT`, `MISSED`), `lastStartedAt`, `lastCompletedAt`, `lastFailedAt`, `lastDurationMs`.
- `ApplicationJobExecution`: Historical execution log storing `status`, `durationMs`, `errorMessage`, `metadataJson`, `startedAt`, `finishedAt`.

## 2. Failure & Timeout Detection

Implemented in `recordJobEventTransition` and `evaluateStaleApplicationsAndJobs` inside [application-health.engine.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/application-health.engine.ts):

- **Explicit Failure**: Receiving `FAILED` increments `consecutiveFailures`. When `consecutiveFailures >= failureThreshold`, an open `Incident` is created/updated under `applicationId`.
- **Duration Overrun (Timeout)**: If a `COMPLETED` event reports `durationMs > maxDurationMs`, it transitions to `TIMED_OUT` and counts as a failure against `failureThreshold`.
- **Stuck `STARTED` Jobs**: The periodic worker scan marks `STARTED` jobs running beyond `maxDurationMs` as `TIMED_OUT`.
- **Missed Schedules**: Jobs with `expectedIntervalSeconds` that do not complete within grace intervals transition to `MISSED` and raise an incident.
- **Automatic Recovery**: A healthy `COMPLETED` execution resets `consecutiveFailures = 0` and resolves the job's open incident.

## 3. Customer REST Integration

Customers authenticate with `X-Application-Key`:

```http
POST /api/v1/applications/:applicationId/jobs
X-Application-Key: wt_app_<raw_key>
Content-Type: application/json

{
  "jobKey": "nightly-invoice-sync",
  "name": "Nightly Invoice Sync",
  "category": "billing",
  "expectedIntervalSeconds": 86400,
  "maxDurationMs": 300000,
  "failureThreshold": 2
}
```

Report execution lifecycle transitions (`STARTED`, `COMPLETED`, `FAILED`):

```http
POST /api/v1/applications/:applicationId/jobs/events
X-Application-Key: wt_app_<raw_key>
Content-Type: application/json

{
  "jobKey": "nightly-invoice-sync",
  "status": "COMPLETED",
  "durationMs": 4120
}
```

Watchtower strictly rejects executable payloads and never triggers arbitrary remote commands.
