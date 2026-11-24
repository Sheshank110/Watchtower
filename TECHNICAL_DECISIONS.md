# WATCHTOWER — Architectural Decision Records (ADRs)

## 1. Overview

This document records the foundational architectural decisions made for the WATCHTOWER platform, detailing the context, evaluation criteria, selected options, and consequences for each major architectural choice.

---

### ADR-001: Monorepo Management Tooling
- **Status**: Accepted
- **Context**: WATCHTOWER comprises four distinct applications (`web`, `api`, `worker`, `agent`) and four shared packages (`database`, `shared`, `validators`, `config`). We need fast, deterministic dependency resolution, workspace symlinking, and intelligent incremental caching.
- **Decision**: Adopt **pnpm workspaces** combined with **Turborepo**.
- **Consequences**:
  - *Positive*: Hard-linked package store saves gigabytes of disk space; strict dependency isolation prevents phantom dependencies; Turborepo delivers rapid parallel pipeline builds and local/remote artifact caching.
  - *Negative*: Developers unfamiliar with pnpm must adapt to strict non-hoisted `node_modules` semantics.

---

### ADR-002: Backend Framework Selection (NestJS)
- **Status**: Accepted
- **Context**: The backend API requires high maintainability, standard dependency injection, built-in support for guards/interceptors (for tenancy and auth), native TypeScript, and hybrid REST/WebSocket support.
- **Decision**: Use **NestJS** (with Fastify or Express adapter).
- **Consequences**:
  - *Positive*: Opinionated modular architecture prevents architectural decay; dependency injection makes unit and integration testing straightforward; extensive enterprise ecosystem for authentication, validation, and microservices.
  - *Negative*: Higher initial abstraction learning curve compared to lightweight Express or Fastify bare bones.

---

### ADR-003: Database Engine & ORM (PostgreSQL + Prisma)
- **Status**: Accepted
- **Context**: The platform stores relational tenant data (users, organizations, monitors, incidents) alongside high-frequency time-series telemetry. We need strong relational consistency, type-safe query generation, migrations, and support for high-volume time-series storage.
- **Decision**: Use **PostgreSQL 16+** with **Prisma ORM**, augmented by PostgreSQL Declarative Partitioning for time-series tables.
- **Consequences**:
  - *Positive*: Fully end-to-end type safety from schema to API handlers; automatic SQL migration generation; rock-solid ACID transactions; declarative range partitioning allows dropping aged telemetry with zero row-by-row WAL bloat.
  - *Negative*: Prisma does not natively generate partition DDL in `schema.prisma` syntax; partition creation is managed via raw SQL migration files (`migrations/*.sql`).

---

### ADR-004: Background Queueing & Worker Architecture (Redis + BullMQ)
- **Status**: Accepted
- **Context**: Synthetic checks execute on precise repeating schedules (10s to 60m), and telemetry metrics are ingested continuously. A resilient message queue is required to decouple ingestion from persistence and alerting.
- **Decision**: Use **Redis 7** with **BullMQ**.
- **Consequences**:
  - *Positive*: In-memory speed with sub-millisecond job enqueue latency; robust support for delayed, repeatable (cron), priority, and rate-limited jobs; automatic retry mechanisms with exponential backoff; seamless TypeScript support.
  - *Negative*: Requires careful Redis memory provisioning, maxmemory-policy configuration, and persistence (AOF/RDB) management.

---

### ADR-005: Frontend Architecture (Next.js App Router + shadcn/ui + Recharts)
- **Status**: Accepted
- **Context**: The web application requires high dashboard responsiveness, fast initial page loads, dark/light theme capability, and interactive time-series charts.
- **Decision**: Use **Next.js 15+ (App Router)**, **React 19**, **Tailwind CSS**, **shadcn/ui**, and **Recharts**.
- **Consequences**:
  - *Positive*: Server Components reduce client JavaScript bundle sizes; Tailwind CSS and shadcn/ui provide fully accessible, copy-paste headless UI components with complete styling freedom; Recharts provides composable SVG charts for telemetry visualization.
  - *Negative*: Next.js App Router server/client boundary paradigms require careful state management.

---

### ADR-006: Local Agent Runtime & Technology Stack
- **Status**: Accepted
- **Context**: The monitoring agent must be cross-platform (Linux, Windows, macOS), reliable, and low-overhead (< 1% CPU, < 35 MB RAM). The requirement explicitly mandates TypeScript/Node.js as the primary ecosystem without introducing Python.
- **Decision**: Build the agent using **Node.js, TypeScript, and `systeminformation`**, packaged into single-binary executables via `pkg` or Node.js Single Executable Applications (SEA).
- **Evaluation vs Rust/Go**: While Rust and Go compile to smaller binaries with lower baseline memory (~10 MB), building in Node.js/TypeScript allows 100% code sharing of validation schemas (`packages/validators`) and domain types (`packages/shared`). By disabling unnecessary V8 features and tuning garbage collection (`--max-old-space-size=64`), the TypeScript agent comfortably operates within the < 35 MB RAM envelope.
- **Consequences**:
  - *Positive*: Unified language across the entire codebase; shared types and validators; zero context switching for maintainers.
  - *Negative*: Binary size (~40–50 MB) is larger than a compiled Go or Rust binary, though acceptable for modern servers.

---

### ADR-007: SSRF Mitigation Architecture
- **Status**: Accepted
- **Context**: Allowing users to configure synthetic HTTP/TCP probes introduces critical Server-Side Request Forgery risks (probing internal cloud metadata or LAN services).
- **Decision**: Implement a **4-tier defense**: (1) Isolated Docker egress network, (2) Pre-flight DNS resolution with strict CIDR blacklisting, (3) Direct socket-level IP connection pinning (anti-DNS rebinding), and (4) Manual redirect re-validation.
- **Consequences**:
  - *Positive*: Complete structural immunity to SSRF, DNS rebinding, and metadata exfiltration attacks.
  - *Negative*: Requires custom HTTP agent logic rather than off-the-shelf high-level HTTP client libraries.

---

### ADR-008: Multi-Tenant Data Isolation Strategy
- **Status**: Accepted
- **Context**: Cross-tenant data leakage is a fatal vulnerability for SaaS platforms. We must ensure every database operation is strictly scoped to the active organization.
- **Decision**: Implement **Row-Level Tenancy with Prisma Client Extensions** as the primary application barrier, backed by **PostgreSQL Row Level Security (RLS)** in migrations as defense-in-depth.
- **Consequences**:
  - *Positive*: Automatic injection of `organizationId` in all queries prevents developer error; queries cannot omit tenant boundaries even if a developer forgets a `where` clause.
  - *Negative*: Slight overhead in wrapping Prisma client instances per request context.

---

### ADR-009: Reverse Proxy & Ingress Gateway Selection (Caddy vs Nginx)
- **Status**: Accepted
- **Context**: The production VPS requires an edge reverse proxy to terminate TLS, manage Let's Encrypt certificates, reverse-proxy HTTP/API traffic, and handle WebSocket upgrades.
- **Decision**: Adopt **Caddy Server**.
- **Consequences**:
  - *Positive*: Automatic HTTPS out of the box with zero certbot cron maintenance; memory-safe Go architecture; simple, readable Caddyfile syntax; native HTTP/2, HTTP/3, and WebSocket proxying.
  - *Negative*: Smaller legacy enterprise footprint compared to traditional Nginx.

---

### ADR-010: Metric Ingestion Downsampling & Data Retention Lifecycle
- **Status**: Accepted
- **Context**: Millions of telemetry rows accumulate monthly. Retaining high-resolution data indefinitely causes storage exhaustion and sluggish query performance.
- **Decision**: Adopt a **3-tier lifecycle**: Raw data (30 days) $\to$ 5-minute rollups (90 days) $\to$ 1-hour rollups (365 days), managed by a scheduled BullMQ retention worker dropping monthly table partitions.
- **Consequences**:
  - *Positive*: Predictable, bounded storage growth; instant partition drop operations without CPU-intensive row-by-row `DELETE` statements; high-speed historical queries.
  - *Negative*: Requires background aggregation jobs to compute rollups prior to partition deletion.
