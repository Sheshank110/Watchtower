# WATCHTOWER — Commercial Monitoring SaaS Platform

> **Status: Phase 2 Completed — Ready for Stakeholder Sign-Off**

WATCHTOWER is a commercial-grade, multi-tenant monitoring Software-as-a-Service (SaaS) platform engineered to provide 360-degree observability across websites, APIs, bare-metal servers, cloud VMs, background cron jobs, network hardware, security events, and industrial IoT equipment.

---

## Technical Documentation Index

### Foundational Architecture Blueprints (Phase 0)
1. [PROJECT_OVERVIEW.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PROJECT_OVERVIEW.md) — Product vision, 6 monitoring pillars, target personas, and scope boundaries.
2. [REQUIREMENTS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/REQUIREMENTS.md) — Complete functional (FR-1 to FR-11) and non-functional (NFR-1 to NFR-5) specifications.
3. [ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/ARCHITECTURE.md) — Monorepo topology, distributed worker engine, BullMQ message flows, and Mermaid diagrams.
4. [DATABASE_DESIGN.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DATABASE_DESIGN.md) — Complete PostgreSQL + Prisma schema, multi-tenant isolation, declarative table partitioning, and ERD.
5. [API_DESIGN.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/API_DESIGN.md) — REST endpoint catalog, DTO contracts, WebSocket telemetry gateway, and rate limiting.
6. [SECURITY_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SECURITY_ARCHITECTURE.md) — STRIDE threat modeling, 4-tier SSRF mitigation pipeline, zero-RCE agent policy, and AES-256-GCM encryption.
7. [AGENT_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_ARCHITECTURE.md) — Cross-platform daemon, systeminformation telemetry, offline disk WAL buffer, and packaging.
8. [DEPLOYMENT_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DEPLOYMENT_ARCHITECTURE.md) — Production Docker Compose, Caddy ingress with auto-TLS, network isolation, and backup plans.
9. [DEVELOPMENT_ROADMAP.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DEVELOPMENT_ROADMAP.md) — Detailed 10-phase development plan (Phase 0 through Phase 9) with acceptance criteria.
10. [TECHNICAL_DECISIONS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/TECHNICAL_DECISIONS.md) — Architectural Decision Records (ADR-001 through ADR-010).
11. [PROJECT_STATUS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PROJECT_STATUS.md) — Phase status matrix, gate checklist, and execution hold notice.

### Implementation & Setup Documentation (Phase 1)
12. [DEVELOPMENT_SETUP.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DEVELOPMENT_SETUP.md) — Local development guide, prerequisites, step-by-step setup, and testing commands.
13. [PROJECT_STRUCTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PROJECT_STRUCTURE.md) — Monorepo directory map and package dependency graph.
14. [ENVIRONMENT_VARIABLES.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/ENVIRONMENT_VARIABLES.md) — Environment variables dictionary and security guidelines.
15. [PHASE_1_REPORT.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PHASE_1_REPORT.md) — Formal Phase 1 technical completion report and acceptance verification.

### Authentication, Multi-Tenancy & RBAC Documentation (Phase 2)
16. [AUTHENTICATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AUTHENTICATION.md) — Argon2id hashing, JWT + rotating refresh tokens, reuse detection, email verification, password recovery.
17. [SAAS_MULTI_TENANCY.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SAAS_MULTI_TENANCY.md) — Multi-tenant isolation (`TenantGuard`, `createTenantPrismaClient`, PostgreSQL RLS analysis).
18. [RBAC.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/RBAC.md) — Role-based permission matrix (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`, `BILLING`).
19. [INVITATIONS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/INVITATIONS.md) — Team invitation lifecycle and security guarantees.
20. [API_KEY_MANAGEMENT.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/API_KEY_MANAGEMENT.md) — Scoped API key generation, SHA-256 hashing, rotation, and revocation.
21. [EMAIL_CONFIGURATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/EMAIL_CONFIGURATION.md) — SMTP email abstraction and Mailpit local setup.
22. [SECURITY_IMPLEMENTATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SECURITY_IMPLEMENTATION.md) — Phase 2 implemented controls and documented limitations.
23. [PHASE_2_REPORT.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PHASE_2_REPORT.md) — Formal Phase 2 completion report.
24. [CHANGELOG.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/CHANGELOG.md) — Release history.

---

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment
cp .env.example .env

# 3. Generate Prisma client & sync schema
pnpm db:generate
pnpm db:push

# 4. Verify code quality & tests
pnpm typecheck
pnpm lint
pnpm test

# 5. Build all packages
pnpm build

# 6. Start development servers
pnpm dev
```

- Web Dashboard: `http://localhost:3000`
- REST API Gateway: `http://localhost:4000/api/v1`
- OpenAPI Swagger Docs: `http://localhost:4000/api/docs`
- Health Liveness Probe: `http://localhost:4000/api/v1/health/liveness`
- Health Readiness Probe: `http://localhost:4000/api/v1/health/readiness`
