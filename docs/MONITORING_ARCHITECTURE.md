# Watchtower Monitoring Architecture (Phase 3)

## Overview

Watchtower's core monitoring engine separates **API control-plane operations** (`apps/api`), **shared pure-Node check & SSRF primitives** (`packages/monitoring`), and **distributed background execution** (`apps/worker`) backed by **PostgreSQL + Prisma** and **Redis + BullMQ**.

```mermaid
flowchart LR
  User["Customer / Web UI (apps/web)"] -->|REST + RBAC + Zod| API["Control Plane API (apps/api)"]
  API -->|SSRF Preflight + Monitor CRUD| PG[("PostgreSQL (Prisma)")]
  API -->|upsertJobScheduler / removeJobScheduler| Redis[("Redis + BullMQ")]
  Worker["Worker Process (apps/worker)"] -->|Boot & Periodic Reconciliation| PG
  Worker -->|Consume Jobs (Concurrency=N)| Redis
  Worker -->|Validated Probe via Pinned IP Lookup| Target["Customer Endpoint (HTTP/TLS/DNS/TCP)"]
  Worker -->|Atomic Transaction: Check + Status + Incident| PG
```

## Process Separation

1. **`apps/api`**:
   - Validates user authorization via `AuthGuard`, `TenantGuard`, `PermissionsGuard`, and `RateLimitGuard`.
   - Enforces SSRF validation and platform interval constraints prior to persisting monitor records.
   - Synchronizes BullMQ job schedulers (`monitor:<monitorId>`) cleanly on create, update, pause, resume, and delete.
   - Provides read/aggregation endpoints for check history, latency averages, and incidents.

2. **`packages/monitoring`**:
   - Isolates Node-only network code (`node:dns/promises`, `node:net`, `node:tls`, `node:http`, `node:https`) outside browser-bundled packages (`@watchtower/shared`).
   - Implements `validateMonitorTarget`, `createPinnedLookup`, modular checkers (`runHttpCheck`, `runSslCheck`, `runDnsCheck`, `runTcpCheck`), and the transactional `recordCheckAndUpdateHealth` state machine.

3. **`apps/worker`**:
   - Independent Node.js process consuming `watchtower-monitor-checks` queue via BullMQ `Worker`.
   - Reconciles DB monitors into BullMQ schedulers at startup and every 5 minutes so Redis restarts or transient missed writes recover without duplicate jobs.
   - Captures target timeouts, HTTP errors, TLS failures, and DNS lookup failures into `MonitorCheckResult` records instead of triggering uncontrolled BullMQ retries.
