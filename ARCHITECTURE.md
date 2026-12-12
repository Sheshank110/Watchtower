# WATCHTOWER — Technical Architecture

## 1. High-Level Architecture Overview

WATCHTOWER is designed as a distributed, high-throughput, multi-tenant monitoring platform. It combines active synthetic probing from distributed worker pools with passive telemetry ingestion from lightweight customer-installed local agents.

The architecture decouples ingestion, processing, alerting, and presentation layers using asynchronous message queues (Redis + BullMQ) and an enterprise relational database (PostgreSQL with time-series partitioning and Prisma ORM).

```mermaid
flowchart TB
    subgraph Clients["Presentation & Edge Layer"]
        UserBrowser["User Browser (Web Dashboard)"]
        PublicEdge["Edge Reverse Proxy (Caddy / TLS 1.3)"]
        NextFrontend["Next.js Web App (apps/web)"]
    end

    subgraph CentralAPI["Core SaaS API Layer (apps/api)"]
        NestGateway["NestJS API Gateway & HTTP Controllers"]
        AuthModule["Auth & RBAC Module (Argon2 / JWT)"]
        IngestModule["Telemetry Ingestion Gateway"]
        WSGateway["WebSocket Telemetry Gateway"]
        TenantContext["Tenant Isolation Interceptor"]
    end

    subgraph MessageQueue["Distributed Asynchronous Backbone (Redis)"]
        QueueSynthetic["Queue: synthetic-checks"]
        QueueTelemetry["Queue: telemetry-ingest"]
        QueueAlerts["Queue: alert-evaluation"]
        QueueNotifications["Queue: notifications-dispatch"]
        RedisPubSub["Redis Pub/Sub (Live Telemetry Stream)"]
    end

    subgraph Workers["Distributed Worker Engine (apps/worker)"]
        ProbeWorker["Synthetic Probe Workers (Isolated Egress)"]
        MetricWorker["Batch Metric Ingestion Workers"]
        AlertWorker["Alert Evaluation & Incident Engine"]
        NotifyWorker["Notification Dispatch Workers"]
        PruneWorker["Data Downsampling & Pruning Worker"]
    end

    subgraph Persistence["Storage & Persistence Layer"]
        PostgresDB[(PostgreSQL 16 + Partitioning / Prisma)]
        RedisCache[(Redis 7 - State, Cache, Rate Limits)]
    end

    subgraph ExternalTargets["Monitored Targets & Integrations"]
        CustomerWeb["Customer Websites & APIs"]
        CustomerAgent["Customer Servers (apps/agent daemon)"]
        NetworkSNMP["Network Devices & SNMP Switches"]
        IoTDevices["IoT Environmental Sensors"]
        Channels["Slack, Discord, Email, PagerDuty, Webhooks"]
    end

    %% Network Connections
    UserBrowser -->|HTTPS / WSS| PublicEdge
    PublicEdge -->|Reverse Proxy / Dashboard| NextFrontend
    PublicEdge -->|Reverse Proxy / API & WebSockets| NestGateway
    
    CustomerAgent -->|Outbound HTTPS POST| PublicEdge
    IoTDevices -->|Outbound HTTP / MQTT| PublicEdge
    
    NestGateway --> AuthModule
    NestGateway --> IngestModule
    NestGateway --> TenantContext
    TenantContext --> PostgresDB
    
    IngestModule -->|Enqueues Payload| QueueTelemetry
    NestGateway -->|Enqueues Scheduled Checks| QueueSynthetic
    
    QueueSynthetic --> ProbeWorker
    QueueTelemetry --> MetricWorker
    
    ProbeWorker -->|Probes / Double-Check| CustomerWeb
    ProbeWorker -->|Check Results| QueueAlerts
    ProbeWorker -->|Write Results| PostgresDB

    MetricWorker -->|Batch Inserts| PostgresDB
    MetricWorker -->|Publish Live Stats| RedisPubSub
    MetricWorker -->|Evaluate Agent Thresholds| QueueAlerts
    
    RedisPubSub --> WSGateway
    WSGateway -->|Live Updates| UserBrowser

    QueueAlerts --> AlertWorker
    AlertWorker -->|Create / Update Incidents| PostgresDB
    AlertWorker -->|Trigger Escalation| QueueNotifications
    
    QueueNotifications --> NotifyWorker
    NotifyWorker -->|Dispatch Alerts| Channels
    
    CustomerAgent -.->|Internal SNMP Bridge| NetworkSNMP
```

---

## 2. Monorepo Topology & Project Structure

The project is structured as a unified TypeScript monorepo managed via **pnpm workspaces** and coordinated by **Turborepo** for optimal caching and parallel builds:

```
watchtower/
├── apps/
│   ├── web/                     # Next.js 15+ frontend application
│   │   ├── src/
│   │   │   ├── app/             # App Router pages, layouts, server actions
│   │   │   ├── components/      # UI components (shadcn/ui + custom charts)
│   │   │   ├── hooks/           # Custom React hooks (useWebSocket, useMetrics)
│   │   │   └── lib/             # API client, state utilities, chart helpers
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── api/                     # NestJS backend REST & WebSocket API
│   │   ├── src/
│   │   │   ├── modules/         # Domain modules (auth, orgs, monitors, agents, etc.)
│   │   │   ├── common/          # Guards, interceptors, decorators, filters
│   │   │   ├── config/          # Environment configuration & validation
│   │   │   └── main.ts          # Application bootstrap & middleware pipeline
│   │   ├── test/                # Unit and e2e integration tests (Supertest)
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── worker/                  # BullMQ background processing worker pool
│   │   ├── src/
│   │   │   ├── processors/      # Queue processors (probe, metrics, alerts, notifications)
│   │   │   ├── probes/          # Synthetic probe engines (HTTP, SSL, DNS, TCP)
│   │   │   ├── engine/          # Alert evaluation state machine & deduplicator
│   │   │   └── main.ts          # Worker startup and queue subscription
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── agent/                   # Cross-platform monitoring agent daemon
│       ├── src/
│       │   ├── collectors/      # Hardware, OS, process, service metric collectors
│       │   ├── buffer/          # Local offline WAL / SQLite buffer
│       │   ├── transport/       # Outbound TLS HTTP client with retry logic
│       │   ├── cli/             # CLI installer & service registration commands
│       │   └── index.ts         # Agent daemon entrypoint
│       ├── package.json
│       └── tsconfig.json
│
├── packages/
│   ├── database/                # Prisma schema, migrations, client singleton
│   │   ├── prisma/
│   │   │   ├── schema.prisma    # Complete relational database model
│   │   │   └── migrations/      # Version-controlled SQL migrations
│   │   ├── src/
│   │   │   ├── client.ts        # Extended Prisma client with tenant enforcement
│   │   │   └── seed.ts          # Development seed data
│   │   └── package.json
│   │
│   ├── shared/                  # Common TypeScript types, interfaces, enums, constants
│   │   ├── src/
│   │   │   ├── types/           # Shared domain entities, DTOs, API responses
│   │   │   ├── enums/           # MonitorType, IncidentStatus, UserRole, etc.
│   │   │   └── constants/       # Default thresholds, check intervals, error codes
│   │   └── package.json
│   │
│   ├── validators/              # Zod validation schemas shared between client/server/agent
│   │   ├── src/
│   │   │   ├── auth.ts          # Login, registration, password reset schemas
│   │   │   ├── monitor.ts       # Synthetic monitor creation/update schemas
│   │   │   ├── telemetry.ts     # Ingestion payload schemas for agent metrics
│   │   │   └── alert.ts         # Alert policy & channel schemas
│   │   └── package.json
│   │
│   └── config/                  # Shared ESLint, Prettier, and TypeScript configurations
│       ├── eslint/
│       ├── tsconfig/
│       └── package.json
│
├── infrastructure/              # Deployment and operational configurations
│   ├── docker/
│   │   ├── Dockerfile.web
│   │   ├── Dockerfile.api
│   │   ├── Dockerfile.worker
│   │   └── Dockerfile.agent
│   ├── compose/
│   │   ├── docker-compose.yml       # Production stack orchestration
│   │   └── docker-compose.dev.yml   # Local dev dependencies (Postgres, Redis)
│   ├── caddy/
│   │   └── Caddyfile                # Reverse proxy, SSL, and routing configuration
│   └── scripts/                     # Backup, migration, and maintenance scripts
│
├── docs/                        # Complete technical architecture & planning docs
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
└── tsconfig.base.json
```

---

## 3. Core Data Flows

### 3.1 Synthetic Monitoring Flow

```mermaid
sequenceDiagram
    autonumber
    participant Scheduler as BullMQ Repeatable Scheduler
    participant Queue as Redis Queue: synthetic-checks
    participant Worker as Synthetic Probe Worker
    participant Target as Monitored Target (Customer Web/API)
    participant DB as PostgreSQL Database
    participant AlertQueue as Redis Queue: alert-evaluation

    Scheduler->>Queue: Enqueue check job (monitorId, url, assertions)
    Queue->>Worker: Worker picks up job
    Worker->>Worker: SSRF Validation (IP pre-check & DNS verify)
    Worker->>Target: Outbound HTTP / TLS / DNS / TCP Probe
    Target-->>Worker: Response (Status code, Latency, Body, Cert)
    Worker->>Worker: Evaluate Assertions & SSL validity
    alt Probe Failed
        Worker->>Worker: Schedule immediate secondary retry (Double-Check)
        Worker->>Target: Retry Probe via alternate node/network
        Target-->>Worker: Probe Result
    end
    Worker->>DB: Write Check Result (latency, status, errors)
    Worker->>AlertQueue: Enqueue evaluation payload (state transition)
```

### 3.2 Agent Telemetry Ingestion Flow

```mermaid
sequenceDiagram
    autonumber
    participant Agent as Customer Server (apps/agent)
    participant Buffer as Local Disk WAL Buffer
    participant API as Ingestion Gateway (apps/api)
    participant Queue as Redis Queue: telemetry-ingest
    participant Worker as Batch Metric Worker
    participant DB as PostgreSQL (Partitioned Tables)
    participant PubSub as Redis Pub/Sub
    participant Dashboard as Next.js Dashboard (WebSocket Client)

    Agent->>Agent: Sample hardware metrics via systeminformation
    Agent->>Buffer: Write metric record to local write-ahead log
    Agent->>API: Outbound HTTPS POST /api/v1/ingest/metrics (Gzipped JSON + HMAC)
    alt Central API Reachable
        API->>API: Validate HMAC, Agent Auth & Schema
        API->>Queue: Push payload to telemetry-ingest queue
        API-->>Agent: HTTP 202 Accepted
        Agent->>Buffer: Flush committed records from local buffer
    else Central API Offline / Network Partition
        Agent->>Buffer: Retain records locally (up to 50MB / 24 hrs)
        Agent->>Agent: Exponential backoff retry timer
    end

    Queue->>Worker: Worker consumes batch (e.g., 500 metrics)
    Worker->>DB: Batch bulk insert into AgentMetric partitions
    Worker->>PubSub: Publish live metrics (orgId:agentId)
    PubSub->>Dashboard: Real-time graph update via WebSocket
```

### 3.3 Incident Lifecycle & Escalation Flow

```mermaid
stateDiagram-v2
    [*] --> Healthy: Monitor Created / Enrolled

    Healthy --> Degraded: 1 Check Failed (Retrying via secondary node)
    Degraded --> Healthy: Retry Successful (Transient glitch ignored)
    
    Degraded --> Triggered: Retry Failed (Outage Confirmed)
    
    state Triggered {
        [*] --> SendTier1Alert
        SendTier1Alert --> EscalationTimerActive
        EscalationTimerActive --> SendTier2Alert: Timer Expires (Unacknowledged)
        SendTier2Alert --> SendTier3Alert: Timer Expires (Unacknowledged)
    }

    Triggered --> Acknowledged: Operator clicks "Acknowledge" (Escalation Halted)
    Triggered --> Resolved: Consecutive Successful Checks (Auto-resolved)
    Acknowledged --> Resolved: Target Recovers or Manual Operator Resolve

    Resolved --> Healthy: Recovery Confirmed & Notification Sent
    Healthy --> Flapping: Rapid state oscillations (>3 times in 15 mins)
    Flapping --> Healthy: Stable state maintained for >30 mins
```

---

## 4. Component Responsibilities & Module Boundaries

### 4.1 Frontend Application (`apps/web`)
- **Technology**: Next.js 15+ (App Router), React 19, Tailwind CSS, shadcn/ui, Recharts, Lucide Icons.
- **Responsibilities**:
  - Render administrative dashboards, time-series charts, and live status displays.
  - Deliver instant reactivity via WebSocket integration (`/ws/telemetry`).
  - Manage user sessions, organization switching, and role permissions on the client side.
  - Implement accessible, responsive UX with dark/light theme support.
  - Zero direct database access; all interactions strictly route through `apps/api` REST endpoints or Server Actions acting as API proxies.

### 4.2 Backend API Gateway (`apps/api`)
- **Technology**: NestJS, TypeScript, class-validator / Zod, Passport.js, Prisma ORM, Socket.IO / ws.
- **Responsibilities**:
  - Expose versioned REST endpoints (`/api/v1/*`).
  - Enforce tenant isolation via NestJS Interceptors and Prisma Client Extensions.
  - Authenticate users (Argon2id, JWT) and validate API keys (`X-Api-Key`).
  - Accept and validate high-frequency agent telemetry payloads with minimal overhead.
  - Host WebSocket gateway for live client dashboard updates.
  - Delegate asynchronous, heavy, and scheduled tasks to Redis/BullMQ.

### 4.3 Background Worker Engine (`apps/worker`)
- **Technology**: Node.js, TypeScript, BullMQ, Axios, Node DNS, Net, SNMP2, Systeminformation.
- **Processors**:
  1. `SyntheticProbeProcessor`: Executes scheduled HTTP, SSL, DNS, TCP, and Ping probes with strict SSRF filtering.
  2. `MetricIngestionProcessor`: Dequeues agent metric batches, aggregates metrics, downsamples, and bulk-inserts into PostgreSQL.
  3. `AlertEvaluatorProcessor`: Evaluates check results against alert rules (thresholds, missing heartbeats, flapping conditions) and manages incident state.
  4. `NotificationDispatcherProcessor`: Dispatches alerts across email (Resend/SMTP), Slack webhooks, Discord, Telegram, and PagerDuty with per-tenant rate-limiting and deduplication.
  5. `RetentionPruningProcessor`: Scheduled maintenance job that drops expired partition tables and generates hourly/daily rollups.

### 4.4 Cross-Platform Monitoring Agent (`apps/agent`)
- **Technology**: Node.js, TypeScript, `systeminformation`, SQLite / custom WAL file, Commander CLI.
- **Responsibilities**:
  - Cross-platform daemon installed as a system service (Linux systemd, Windows Service, macOS launchd).
  - Collects core OS and hardware metrics (CPU, RAM, Disk, Network, Top Processes, Service status) every $N$ seconds (default: 30s).
  - Outbound-only communication: pushes data to SaaS API over HTTPS; opens zero inbound listening ports.
  - Local buffer: guarantees zero metric loss during temporary network disconnects.
  - Absolute security: strictly no remote code execution; executes only compiled metric collectors.

---

## 5. Storage & Time-Series Strategy

Monitoring systems generate massive volumes of append-only time-series data. Storing millions of raw telemetry rows in an unpartitioned relational table rapidly degrades index performance, inflates VACUUM times, and leads to query timeouts.

WATCHTOWER solves this using **PostgreSQL Declarative Partitioning** coupled with an automated **Tiered Rollup & Retention Architecture**:

### 5.1 Partitioning Strategy
- Tables designated for partitioning: `AgentMetric`, `MonitorCheckResult`, `IoTTelemetry`, and `SecurityEvent`.
- Partition Key: Composite range partitioning by `(organizationId, createdAt)` or range partitioning by `createdAt` with sub-indices on `(organizationId, createdAt DESC)`.
- Monthly / Weekly Partition Lifecycle: Partitions are pre-created dynamically 1 month in advance. Dropping aged data is accomplished instantly via `DROP TABLE agent_metrics_y2026_m11;` with zero row-by-row DELETE overhead and zero WAL bloat.

### 5.2 Metric Downsampling Lifecycle
1. **Raw Tier (0 to 30 Days)**:
   - High-resolution data collected every 10–60 seconds.
   - Retained for granular incident debugging and real-time drill-downs.
2. **5-Minute Rollup Tier (30 to 90 Days)**:
   - Worker computes `avg`, `min`, `max`, `p95`, `p99` over 5-minute buckets.
   - Raw records aged beyond 30 days are pruned; rollup rows retained.
3. **1-Hour Rollup Tier (90 to 365 Days)**:
   - Aggregated into 1-hour intervals for long-term capacity planning and historical SLA reporting.

---

## 6. Real-Time Telemetry & WebSocket Architecture

To achieve live dashboard responsiveness without polling the database repeatedly:

1. When a user navigates to an agent or monitor detail view in `apps/web`, the browser establishes a WebSocket connection to `apps/api` (`/ws/telemetry?token=JWT&orgId=...`).
2. The user's connection joins a scoped room: `org:${orgId}:agent:${agentId}`.
3. When the `MetricIngestionProcessor` in `apps/worker` commits a metric batch to the database, it publishes the compressed summary to Redis Pub/Sub: `channel:telemetry:${orgId}:${agentId}`.
4. The NestJS WebSocket Gateway receives the message from Redis and immediately broadcasts it to all connected sockets in that specific room.
5. Latency from agent collection to chart update on the client is under 500 milliseconds end-to-end.

---

## 7. Phase 3 Implementation Notes (`packages/monitoring` & `apps/worker`)

- Pure-Node SSRF target validation (`validateMonitorTarget`, `createPinnedLookup`) and synthetic probe engines (`http.checker.ts`, `ssl.checker.ts`, `dns.checker.ts`, `tcp.checker.ts`) live in `@watchtower/monitoring` (`packages/monitoring`) to keep browser bundles (`apps/web`) strictly free of Node networking modules while sharing validation and execution logic cleanly between `apps/api` and `apps/worker`.
- `apps/worker` operates as a standalone BullMQ v5 process synchronized via deterministic `monitor:<id>` job schedulers and startup/periodic PostgreSQL reconciliation.

---

## 8. Phase 4 Implementation Notes (`apps/agent` & Stale-Agent Detection)

- `apps/agent` operates strictly via outbound HTTPS requests with `X-Agent-Id` + `X-Agent-Secret` (`AgentAuthGuard` SHA-256 verification against `AgentCredential`). No listening TCP/UDP ports or remote command execution handlers exist.
- `packages/monitoring/src/agent-telemetry.engine.ts` centralizes transactional metric persistence (`persistAgentTelemetrySample`) and atomic offline-agent incident detection (`detectAndMarkOfflineAgents`) shared between `apps/api` and `apps/worker`.

---

## 9. Phase 5 Implementation Notes (Advanced Monitoring & Integrations)

- **Applications & Background Jobs (`ApplicationsModule`, `application-health.engine.ts`)**: Push-based `wt_app_...` ingestion (`POST /api/v1/applications/:applicationId/heartbeat`, `/jobs`, `/jobs/events`) paired with periodic worker evaluation (`evaluateStaleApplicationsAndJobs`) for missed heartbeats, missed cron windows, and `maxDurationMs` overruns.
- **Network & SNMPv3 (`NetworkDevicesModule`, `snmp.poller.ts`, `network-poll.processor.ts`)**: `net-snmp` polling defaulting to SNMPv3 `authPriv` (AES-256-GCM encrypted credentials via `encryption.util.ts`), bounded subtree walks, BullMQ `watchtower-network-polls` scheduling, and SSRF validation.
- **Security Event Ingestion & Rules (`SecurityMonitoringModule`, `security-detection.engine.ts`)**: Normalized, secret-redacted multi-tenant event stream evaluating 7 default + custom threshold/window/cooldown detection rules (`SecurityDetection` + linked `Incident`).
- **IoT, IP Camera Health & External Integrations (`IoTDevicesModule`, `IntegrationsModule`, `integrations.engine.ts`)**: Strictly read-only health/sensor ingestion (`X-Device-Key` + MQTT topic isolation + 128 KiB payload limit, zero video footage, zero actuator control) and pluggable external vendor adapters (`httpVendorHealthAdapter` + explicitly marked `isTestFixture` adapter).

---

## 10. Phase 6 Implementation Notes (SaaS Product, Notifications & Billing)

- **Customer & Admin Separation (`DashboardModule`, `AdminModule`, `PlatformAdminGuard`)**: Organization-scoped dashboard aggregations (`/dashboard/overview`, `/health`, `/activity`) remain strictly tenant-isolated, while `/admin/*` endpoints enforce a dedicated `User.platformRole` (`PLATFORM_SUPPORT`, `PLATFORM_ADMIN`, `SUPER_ADMIN`) independent of organization `OWNER` roles.
- **Notifications & Escalations (`NotificationsModule`, `AlertsModule`, `apps/worker`)**: Supports Email (`EmailService`), Telegram Bot API, HMAC-signed SSRF-guarded Webhooks (`X-Watchtower-Signature`), and In-App notifications (`EventsGateway` JWT+org verified WebSocket broadcasts + polling fallback) backed by `OrgAlertRule`, `AlertEscalationState`, `MaintenanceWindow`, and `watchtower-notifications` BullMQ worker processing.
- **Analytics, Subscriptions & Billing (`ReportsModule`, `BillingModule`, `EntitlementsService`)**: Computes historical uptime/MTTR/MTTA ratios with non-SLA disclaimers and CSV/PDF export; enforces central `Plan` quotas on resource creation (`403 QUOTA_EXCEEDED`); processes verified Stripe/Razorpay/Sandbox webhooks idempotently (`PaymentWebhookEvent`) before upgrading subscriptions and issuing taxed `Invoice` PDFs.

---

## 11. Phase 7 Implementation Notes (Security Hardening, Observability & Release Readiness)

- **Hardened Gateway & Runtime (`apps/api/src/main.ts`, `apps/web/next.config.mjs`)**: Pre-guard correlation middleware assigns `X-Request-Id` on every response (including `401`/`403`/`429`), sets strict security HTTP headers + CSP, enforces `1mb` request body caps preserving `req.rawBody`, disables `x-powered-by`, gates Swagger behind `ENABLE_SWAGGER`, enables shutdown hooks, and sets cross-platform Next.js standalone output (`output: 'standalone'` on Linux/Docker).
- **Observability & Self-Monitoring (`MetricsModule`, `scripts/self-monitor-check.js`)**: Exposes `/api/v1/metrics` and `/api/v1/metrics/prometheus` protected by `METRICS_AUTH_TOKEN`, logs sanitized JSON request telemetry (`LoggingInterceptor`, `HttpExceptionFilter`), and validates worker/web/API health externally.
- **Production Deployment Topology (`infrastructure/`, `.github/workflows/`)**: Multi-stage Dockerfiles for `web`, `api`, and `worker` with `HEALTHCHECK` and non-root UIDs, internal-network Compose isolation (`backend-net`), parameterized Caddy automatic HTTPS, and CI/CD pipelines with a manual `production` approval gate.




