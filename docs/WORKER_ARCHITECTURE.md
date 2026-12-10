# Worker Process Architecture (`apps/worker`)

## Structure

- `apps/worker/src/main.ts`: Process entrypoint, environment validation (`validateEnv`), graceful `SIGINT`/`SIGTERM` shutdown, DB & Redis initialization.
- `apps/worker/src/queues/monitor-queue.ts`: BullMQ queue instantiation (`maxRetriesPerRequest: null`) and queue counter inspection (`waiting`, `active`, `delayed`, `completed`, `failed`).
- `apps/worker/src/schedulers/monitor-scheduler.service.ts`: Scheduler CRUD synchronization and periodic DB reconciliation.
- `apps/worker/src/processors/monitor-check.processor.ts`: Job handler fetching monitor state, delegating probe execution to `@watchtower/monitoring`, invoking transactional state updates, and emitting structured JSON logs with redacted query parameters.
- `apps/worker/src/services/worker-health.server.ts`: Standalone HTTP health endpoint on `WORKER_HEALTH_HOST:WORKER_HEALTH_PORT` (default `127.0.0.1:4010`).

## Health Endpoints

- `GET /health/live`: Returns `200 OK` with process uptime.
- `GET /health/ready`: Verifies PostgreSQL (`SELECT 1`), Redis (`Queue.getJobCounts`), and `worker.isRunning()`, returning `200 OK` when ready or `503 Service Unavailable` with queue/job metrics when degraded.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `WORKER_CONCURRENCY` | `10` | Parallel BullMQ job processors per worker instance |
| `WORKER_HEALTH_HOST` | `127.0.0.1` | Bind host for worker probe server |
| `WORKER_HEALTH_PORT` | `4010` | Bind port for `/health/live` and `/health/ready` |
| `MAX_HTTP_RESPONSE_BYTES` | `1048576` | Response read cap (1 MB) before destroying stream |
| `ALLOW_PRIVATE_NETWORK_TARGETS` | `false` | Safety lock blocking private/loopback targets |
