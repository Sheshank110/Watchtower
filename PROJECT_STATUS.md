# WATCHTOWER — Project Status & Phase Gates

## 1. Project Health & Current Phase

- **Project Name**: WATCHTOWER
- **Architecture Role**: Principal Software Architect, Senior NestJS Developer, Distributed Systems Engineer & Full-Stack TypeScript Engineer
- **Current Active Phase**: **PHASE 3 — Core Monitoring Engine Implementation**
- **Phase 3 Status**: **COMPLETED (Pending Stakeholder Sign-Off)**
- **Next Phase**: **Phase 4 — Cross-Platform Local Monitoring Agent** (BLOCKED until explicit approval)

---

## 2. Phase Execution Matrix

| Phase | Phase Name | Status | Completion Target | Gate Verification |
| :---: | :--- | :---: | :---: | :--- |
| **0** | **Architecture, Requirements & Technical Planning** | **COMPLETED** | **Day 0** | **All 11 architecture blueprints authored & consistent** |
| **1** | **Foundation & Monorepo Tooling** | **COMPLETED** | **Sprint 1** | **Monorepo builds, Prisma generates, live apps verified** |
| **2** | **Authentication, Multi-Tenancy & Access Control** | **COMPLETED** | **Sprint 2** | **Auth, Argon2id, sessions, RBAC, invitations, API keys & UI verified** |
| **3** | **Core Monitoring Engine Implementation** | **COMPLETED** | **Sprint 3** | **HTTP/HTTPS/API/SSL/DNS/TCP probes, SSRF guards, BullMQ worker, incidents & UI verified** |
| 4 | Cross-Platform Local Monitoring Agent | PENDING APPROVAL | Sprint 4 | Agent daemon, <1% CPU / <35MB RAM, offline WAL |
| 5 | Advanced Monitoring (Heartbeats, SNMP, Security, IoT) | PLANNED | Sprint 5 | Cron snitches, SNMP bridge, auth log ingestion |
| 6 | Frontend Dashboard & Real-Time Visualization | PLANNED | Sprint 6 | Next.js 15, shadcn/ui, Recharts, live WebSockets |
| 7 | Notifications, Escalation Policies & Integrations | PLANNED | Sprint 7 | Multi-channel dispatch (Slack, Discord, Email, SMS) |
| 8 | Billing, Metering & Quota Enforcement | PLANNED | Sprint 8 | Stripe subscription tiers, checkout, quota guards |
| 9 | Production Hardening, Infrastructure & Release | PLANNED | Sprint 9 | Docker production stack, Caddy SSL, load tested |

---

## 3. Phase 3 Acceptance Checklist

- [x] **1. Customers can create monitors** (`POST /api/v1/organizations/:organizationId/monitors` + `/monitors/new`)
- [x] **2. Customer organizations remain isolated** (Enforced via `TenantGuard` + `PrismaService.forTenant` + E2E cross-tenant suite)
- [x] **3. Website monitoring works** (`HTTP` / `HTTPS` probes verified in unit & local test server fixtures)
- [x] **4. HTTP and HTTPS checks work** (Configurable expected status codes, timeout handling, size caps)
- [x] **5. API endpoint checks work** (`API` GET checks verified)
- [x] **6. SSL certificate checks work** (Chain trust, expiration, days remaining, hostname verification verified via OpenSSL/TLS fixtures)
- [x] **7. DNS checks work** (`A`, `AAAA`, `CNAME`, `MX`, `TXT` resolution & expected record validation)
- [x] **8. Authorized TCP checks work** (Explicit host/port TCP checks, refusal/timeout/port bounds verified)
- [x] **9. BullMQ scheduling works** (Stable `upsertJobScheduler`/`removeJobScheduler` key deduplication & API sync)
- [x] **10. Background workers operate independently** (`apps/worker` standalone process with startup/periodic DB reconciliation & HTTP liveness/readiness probes)
- [x] **11. Results stored in PostgreSQL** (`MonitorCheckResult` & `SslCertificate` persisted transactionally)
- [x] **12. Monitor health state updates correctly** (`PENDING` / `UP` / `DOWN` / `PAUSED` / `UNKNOWN` / `MAINTENANCE`)
- [x] **13. Failure thresholds work** (Consecutive failure counter evaluated before marking `DOWN`)
- [x] **14. Recovery thresholds work** (Consecutive successes required before transitioning back to `UP`)
- [x] **15. Incidents are created correctly** (`OPEN` incident opened atomically with `triggerCheckId` & timeline event)
- [x] **16. Duplicate incident creation prevented** (`FOR UPDATE` row lock + partial unique index `incidents_monitor_open_unique_idx`)
- [x] **17. Incident resolution works** (Automatically transitions to `RESOLVED` on recovery threshold)
- [x] **18. Customers can view check history** (`GET /monitors/:monitorId/checks` + `/monitors/:monitorId/history` page)
- [x] **19. Monitor pause and resume work** (`POST /pause`, `POST /resume`, BullMQ sync & DB state verified)
- [x] **20. Target validation and SSRF protections work** (Blocks loopback/private/IMDS/IPv6 ULA/embedded creds + pinned IP lookup)
- [x] **21. RBAC and tenant isolation tests pass** (`VIEWER` blocked on mutations; cross-tenant isolated)
- [x] **22. Existing Phase 1 & 2 functionality remains operational** (`app.e2e-spec.ts` and `phase2-auth-tenancy.e2e-spec.ts` pass)
- [x] **23. Database migrations work** (`20261210101524_phase3_core_monitoring` & `20261210101525_phase3_tables_indexes` verified)
- [x] **24. Automated tests pass** (Unit suites across monitoring/worker/api/web + all 3 PostgreSQL E2E suites pass)
- [x] **25. Documentation is updated** (8 Phase 3 docs + updated architecture/database/API/security/status blueprints)

---

## 4. Phase Boundary & Stop Notice

**EXECUTION HALTED**: Per Phase 3 rules, development stops here. Phase 4 (cross-platform local monitoring agents) and later phases await explicit user approval.
