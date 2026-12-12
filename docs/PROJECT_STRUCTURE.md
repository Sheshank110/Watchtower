# WATCHTOWER — Project Structure & Monorepo Topology

## 1. Directory Tree & Package Roles

```
watchtower/
├── apps/
│   ├── web/                          # Next.js 15+ Enterprise Web Dashboard
│   │   ├── src/
│   │   │   ├── app/                  # App Router: dashboard, admin/*, incidents/*, alerts, notifications, reports, billing/*, settings/*
│   │   │   ├── components/           # shadcn/ui components (button, card, badge, skeleton, etc.)
│   │   │   │   ├── layout/           # Sidebar, Header, OrgSwitcher, Navigation
│   │   │   │   ├── ui/               # Reusable atomic UI primitives
│   │   │   │   └── theme-provider.tsx # Next-themes dark/light mode provider
│   │   │   └── lib/                  # Utilities (cn helper via clsx + tailwind-merge)
│   │   ├── e2e/                      # Playwright end-to-end smoke tests
│   │   ├── tailwind.config.ts        # Tailwind CSS configuration with dark mode
│   │   ├── postcss.config.mjs        # PostCSS configuration
│   │   ├── playwright.config.ts      # Playwright test configuration
│   │   ├── jest.config.js            # React Testing Library configuration
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── api/                          # NestJS Backend API & Gateway
│       ├── src/
│       │   ├── common/               # Global filters, interceptors, pipes
│       │   │   ├── filters/          # HttpExceptionFilter (standardized error envelopes)
│       │   │   ├── guards/           # PlatformAdminGuard, TenantGuard, PermissionsGuard
│       │   │   ├── interceptors/     # LoggingInterceptor, TransformInterceptor (ApiResponse)
│       │   │   └── pipes/            # ZodValidationPipe
│       │   ├── admin/                # Platform-level operator endpoints (/api/v1/admin/*)
│       │   ├── alerts/               # Alert rules, cooldowns, escalation & maintenance windows
│       │   ├── billing/              # EntitlementsService, Plan/Subscription, Stripe/Razorpay/Sandbox webhooks & Invoices
│       │   ├── dashboard/            # Customer dashboard aggregation (/api/v1/dashboard/*)
│       │   ├── notifications/        # Email, Telegram, signed Webhooks & In-App inbox/preferences
│       │   ├── reports/              # Historical analytics, saved snapshots & CSV/PDF exports
│       │   ├── config/               # AppConfigModule & AppConfigService (Zod validation)
│       │   ├── database/             # PrismaModule & PrismaService (PostgreSQL ping)
│       │   ├── redis/                # RedisModule & RedisService (Redis ping)
│       │   ├── applications/         # Application heartbeat & background job APIs + ingestion
│       │   ├── network-devices/      # Authorized SNMPv3 device & interface monitoring
│       │   ├── security-monitoring/  # Normalized security events, detection rules & alerts
│       │   ├── iot-devices/          # Read-only IoT, IP camera health & equipment telemetry
│       │   ├── integrations/         # Pluggable vendor adapters & encrypted secrets
│       │   ├── events/               # EventsGateway (WebSocket namespace /ws/telemetry)
│       │   ├── health/               # HealthController & HealthService (liveness/readiness)
│       │   ├── app.module.ts         # Root NestJS module
│       │   └── main.ts               # Application bootstrap, Swagger, CORS, pipes
│       ├── test/                     # Supertest end-to-end integration tests
│       ├── jest.config.js            # Jest configuration with ts-jest
│       ├── nest-cli.json             # NestJS CLI configuration
│       ├── package.json
│       └── tsconfig.json
│
│   └── worker/                       # Standalone BullMQ Monitoring Worker Process
│       ├── src/
│       │   ├── queues/               # BullMQ queue config, notification queue & Redis health snapshot
│       │   ├── schedulers/           # Startup/periodic DB-to-BullMQ reconciliation
│       │   ├── processors/           # Monitor checks, network polls & notification/escalation worker
│       │   ├── services/             # Worker HTTP liveness/readiness probe server
│       │   └── main.ts               # Graceful lifecycle & signal handling
│       ├── package.json
│       └── tsconfig.json
│
│   └── agent/                        # Cross-Platform Local Monitoring Agent (Win/Linux/macOS)
│       ├── src/
│       │   ├── authentication/       # OS-protected credential store (DPAPI/Keychain/SecretService)
│       │   ├── cli/                  # CLI entrypoint (enroll, start, status, diagnostics, rotate)
│       │   ├── collectors/           # Read-only CPU, RAM, Disk, Network, Process, Service, Hardware
│       │   ├── config/               # Config loader & HTTPS endpoint policy validation
│       │   ├── core/                 # Runner timers, backoff, signal handling
│       │   ├── enrollment/           # Bounded enrollment handshake
│       │   ├── heartbeat/            # Liveness heartbeat & recovery flag reporter
│       │   ├── logging/              # Structured logger with secret/token redaction
│       │   ├── platform/             # OS capability adapters (win32, linux, darwin)
│       │   ├── services/             # Telemetry aggregator & offline queue drainer
│       │   ├── storage/              # Bounded local JSONL offline queue
│       │   └── transport/            # TLS-verified outbound HTTPS client
│       ├── packaging/                # systemd unit & launchd plist definitions
│       └── scripts/                  # Windows, Linux, and macOS installers/uninstallers
│
├── packages/
│   ├── monitoring/                   # Node-only SSRF Validator, Probes & State Engine
│   │   ├── src/
│   │   │   ├── checks/               # HTTP/HTTPS/API, SSL, DNS, TCP check runners
│   │   │   ├── target-validator.ts   # Dual-stack IP/CIDR blocklist & pinned lookup
│   │   │   ├── health-state.engine.ts# Consecutive threshold & atomic incident engine
│   │   │   ├── encryption.util.ts    # AES-256-GCM secret protection
│   │   │   ├── application-health.engine.ts # App heartbeats & job timeout/miss evaluator
│   │   │   ├── snmp.poller.ts        # net-snmp SNMPv3/v2c IF-MIB & sysDescr poller
│   │   │   ├── security-detection.engine.ts # Event redaction, sliding window & cooldown rules
│   │   │   ├── integrations.engine.ts# Vendor HTTP probe & test-fixture adapter contract
│   │   │   ├── notification.dispatcher.ts # SSRF-guarded signed Webhooks & Telegram Bot dispatcher
│   │   │   └── analytics.engine.ts   # Non-SLA sample uptime, MTTA/MTTR, CSV & %PDF-1.4 exporter
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── shared/                       # Common Domain Types, Enums & Constants
│   │   ├── src/
│   │   │   ├── enums/                # UserRole, SubscriptionTier, MonitorType, IncidentStatus, etc.
│   │   │   ├── types/                # ApiResponse<T>, ApiErrorResponse, HealthCheckResult, DTOs
│   │   │   ├── constants/            # API_PREFIX, check intervals, quotas, ErrorCodes
│   │   │   └── index.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── validators/                   # Shared Zod Validation Schemas
│   │   ├── src/
│   │   │   ├── env.validator.ts      # Environment variable schema validation
│   │   │   ├── pagination.validator.ts# Pagination query params schema
│   │   │   ├── auth.validator.ts     # User login & registration schemas
│   │   │   ├── monitor.validator.ts  # Synthetic monitor creation & update schemas
│   │   │   ├── agent.validator.ts    # Agent enrollment & telemetry payload schemas
│   │   │   ├── advanced.validator.ts # Phase 5 application, SNMPv3, security & IoT schemas
│   │   │   ├── saas.validator.ts     # Alerts, notifications, billing, reports & admin schemas
│   │   │   └── index.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── database/                     # Prisma ORM Schema & Tenant-Scoped Client
│   │   ├── prisma/
│   │   │   └── schema.prisma         # Complete multi-tenant relational schema
│   │   ├── src/
│   │   │   ├── client.ts             # Prisma singleton & createTenantPrismaClient()
│   │   │   ├── seed.ts               # Development seed script for subscription plans
│   │   │   └── index.ts              # Exports PrismaClient and tenant helper
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── config/                       # Shared Tooling Configurations
│       ├── src/
│       │   └── index.ts
│       └── package.json
│
├── infrastructure/                   # Docker & Orchestration
│   ├── caddy/
│   │   └── Caddyfile                 # Configurable domain TLS & security headers reverse proxy
│   ├── docker/
│   │   ├── Dockerfile.web            # Multi-stage production Dockerfile for Next.js (standalone + HEALTHCHECK)
│   │   ├── Dockerfile.api            # Multi-stage production Dockerfile for NestJS (HEALTHCHECK)
│   │   └── Dockerfile.worker         # Multi-stage production Dockerfile for BullMQ Worker (HEALTHCHECK)
│   └── compose/
│       ├── docker-compose.yml        # Hardened production stack (Caddy, Web, API, Worker, DB, Redis)
│       └── docker-compose.dev.yml    # Development stack (PostgreSQL 16 + Redis 7)

├── .github/workflows/                # CI & Gated Release Pipelines
│   ├── ci.yml                        # Lint, typecheck, build, SBOM, audit, unit & E2E checks
│   └── release.yml                   # Versioned Docker builds, Trivy scan, staging & approval gate
│
├── docs/                             # Complete Technical Architecture Documentation
│   ├── PROJECT_OVERVIEW.md
│   ├── REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_DESIGN.md
│   ├── API_DESIGN.md
│   ├── SECURITY_ARCHITECTURE.md
│   ├── AGENT_ARCHITECTURE.md
│   ├── DEPLOYMENT_ARCHITECTURE.md
│   ├── DEVELOPMENT_ROADMAP.md
│   ├── TECHNICAL_DECISIONS.md
│   ├── PROJECT_STATUS.md
│   ├── DEVELOPMENT_SETUP.md
│   ├── PROJECT_STRUCTURE.md
│   ├── ENVIRONMENT_VARIABLES.md
│   ├── PHASE_1_REPORT.md
│   ├── PHASE_6_REPORT.md
│   ├── PHASE_7_INITIAL_AUDIT.md
│   ├── SECURITY_AUDIT.md
│   ├── PENETRATION_TESTING.md
│   ├── PERFORMANCE_TESTING.md
│   ├── PRODUCTION_ARCHITECTURE.md
│   ├── PRODUCTION_DEPLOYMENT.md
│   ├── DOMAIN_AND_HTTPS.md
│   ├── CICD.md
│   ├── DATABASE_BACKUP_AND_RECOVERY.md
│   ├── DISASTER_RECOVERY.md
│   ├── OBSERVABILITY.md
│   ├── OPERATIONS_RUNBOOK.md
│   ├── PRIVACY_AND_DATA_RETENTION.md
│   ├── PRODUCTION_READINESS_CHECKLIST.md
│   └── PHASE_7_REPORT.md
│
├── scripts/                          # Verification and Operational Utilities
│   ├── start-dev-services.js         # Docker dev launcher
│   ├── verify-phase1-database.js     # Embedded PostgreSQL & Prisma push test
│   ├── verify-redis.js               # Redis client operations test
│   ├── verify-apps-live.js           # Live API and Web server integration test
│   ├── generate-sbom.js              # CycloneDX-Lite SBOM & license generator
│   ├── load-benchmark.js             # Multi-concurrency API/DB load benchmark
│   ├── db-backup-restore.js          # Encrypted PostgreSQL backup/restore & retention verifier
│   ├── backup-postgres.sh            # Production encrypted pg_dump script
│   ├── restore-postgres.sh           # Production checksum & pg_restore script
│   ├── self-monitor-check.js         # External health probe for Web/API/Worker/Metrics
│   └── staging-smoke-check.js        # Local simulated full-stack staging smoke verifier
│
├── .env.example                      # Environment variables template
├── .env                              # Local development environment configuration
├── .gitignore                        # Git exclusion rules
├── .prettierrc                       # Prettier configuration
├── .prettierignore                   # Prettier exclusions
├── eslint.config.mjs                 # Flat ESLint 9 configuration
├── package.json                      # Monorepo root package definition
├── pnpm-workspace.yaml               # pnpm workspace definition & allowed builds
├── tsconfig.base.json                # Shared root TypeScript compiler options
└── turbo.json                        # Turborepo task pipeline orchestration
```

---

## 2. Package Dependency Graph

```mermaid
graph TD
    Shared["@watchtower/shared"]
    Validators["@watchtower/validators"]
    Database["@watchtower/database"]
    Config["@watchtower/config"]
    API["@watchtower/api"]
    Web["@watchtower/web"]

    Validators --> Shared
    API --> Database
    API --> Shared
    API --> Validators
    Web --> Shared
    Web --> Validators
    Database --> Config
```
