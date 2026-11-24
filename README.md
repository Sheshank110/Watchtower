# WATCHTOWER — Commercial Monitoring SaaS Platform

> **Status: Phase 0 Completed — Ready for Stakeholder Sign-Off**

WATCHTOWER is a commercial-grade, multi-tenant monitoring Software-as-a-Service (SaaS) platform engineered to provide 360-degree observability across websites, APIs, bare-metal servers, cloud VMs, background cron jobs, network hardware, security events, and industrial IoT equipment.

---

## Technical Documentation Index

All architectural specifications, designs, and roadmaps are finalized and documented:

1. [PROJECT_OVERVIEW.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PROJECT_OVERVIEW.md) — Product vision, 6 monitoring pillars, target personas, and scope boundaries.
2. [REQUIREMENTS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/REQUIREMENTS.md) — Complete functional (FR-1 through FR-11) and non-functional (NFR-1 through NFR-5) specifications.
3. [ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/ARCHITECTURE.md) — Monorepo topology, distributed worker engine, BullMQ message flows, and Mermaid diagrams.
4. [DATABASE_DESIGN.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DATABASE_DESIGN.md) — Complete PostgreSQL + Prisma schema, multi-tenant isolation, declarative table partitioning, and ERD.
5. [API_DESIGN.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/API_DESIGN.md) — REST endpoint catalog, DTO contracts, WebSocket telemetry gateway, and rate limiting.
6. [SECURITY_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SECURITY_ARCHITECTURE.md) — STRIDE threat modeling, 4-tier SSRF mitigation pipeline, zero-RCE agent policy, and AES-256-GCM encryption.
7. [AGENT_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_ARCHITECTURE.md) — Cross-platform daemon, systeminformation telemetry, offline disk WAL buffer, and packaging.
8. [DEPLOYMENT_ARCHITECTURE.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DEPLOYMENT_ARCHITECTURE.md) — Production Docker Compose, Caddy ingress with auto-TLS, network isolation, and backup plans.
9. [DEVELOPMENT_ROADMAP.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/DEVELOPMENT_ROADMAP.md) — Detailed 10-phase development plan (Phase 0 through Phase 9) with acceptance criteria.
10. [TECHNICAL_DECISIONS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/TECHNICAL_DECISIONS.md) — Architectural Decision Records (ADR-001 through ADR-010).
11. [PROJECT_STATUS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/PROJECT_STATUS.md) — Phase status matrix, gate checklist, and execution hold notice.

---

## Workspace Monorepo Layout

```
watchtower/
├── apps/
│   ├── web/                     # Next.js 15+ frontend (React, Tailwind CSS, shadcn/ui, Recharts)
│   ├── api/                     # NestJS backend (REST API, WebSocket Gateway, Auth, RBAC)
│   ├── worker/                  # BullMQ background workers (Synthetic probes, metrics, alerts, notifications)
│   └── agent/                   # Cross-platform monitoring daemon (systeminformation, outbound TLS)
├── packages/
│   ├── database/                # Prisma ORM schema, migrations, and tenant-scoped client
│   ├── shared/                  # Common TypeScript types, enums, and constants
│   ├── validators/              # Zod validation schemas shared across web, api, and agent
│   └── config/                  # Shared ESLint, Prettier, and TypeScript configurations
├── infrastructure/              # Docker, Caddyfile, and deployment orchestration
└── docs/                        # Complete technical architecture documentation
```
