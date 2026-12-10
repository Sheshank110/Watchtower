# BullMQ Monitor Scheduler Architecture

## Scheduler Identifiers & Deduplication

Watchtower uses **BullMQ v5 Job Schedulers** (`upsertJobScheduler` / `removeJobScheduler`) keyed deterministically by `monitor:<monitorId>`.

- Repeating `POST`, `PATCH`, or `/resume` API requests overwrite the same scheduler entry instead of spawning duplicate repeating jobs.
- Pausing (`POST /pause`) or deleting (`DELETE /:monitorId`) removes `monitor:<monitorId>` via `removeJobScheduler`.

## Startup & Crash Recovery Reconciliation

In `apps/worker/src/schedulers/monitor-scheduler.service.ts`:
1. `reconcileMonitorSchedules` queries PostgreSQL for all monitors where `enabled = true AND isPaused = false AND deletedAt IS NULL`.
2. It lists active schedulers via `queue.getJobSchedulers()`.
3. Any `monitor:*` scheduler in Redis that is no longer active in PostgreSQL is removed (`orphansRemoved`).
4. Every active PostgreSQL monitor is upserted cleanly into Redis (`activeScheduled`).
5. Reconciliation runs at worker boot and every 5 minutes thereafter.

## Retry & Failure Isolation Policy

- **Network / Target Failures** (timeouts, 5xx responses, TLS errors, DNS NXDOMAIN, TCP refusal) are caught by `@watchtower/monitoring` checkers, classified into `CheckOutcome`, and written cleanly to PostgreSQL. The BullMQ job succeeds normally with no retry amplification.
- **Worker Infrastructure Errors** (transient database/network exceptions while reading monitor config) are bounded at `attempts: 2` with exponential backoff (`2000ms`), preventing infinite retry storms.
