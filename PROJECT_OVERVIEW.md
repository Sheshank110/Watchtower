# WATCHTOWER — Project Overview & Vision

## 1. Executive Summary

**WATCHTOWER** is a commercial-grade, multi-tenant monitoring Software-as-a-Service (SaaS) platform engineered to provide 360-degree observability across modern digital and physical infrastructure. By combining active cloud-based synthetic probing with lightweight, outbound-only customer-installed local monitoring agents, WATCHTOWER delivers unified observability across websites, APIs, bare-metal servers, cloud VMs, background cron jobs, network hardware, security events, and industrial IoT equipment.

Built on an enterprise-grade TypeScript/Node.js ecosystem using a pnpm monorepo architecture, WATCHTOWER is architected for strict tenant isolation, high-throughput metric ingestion via BullMQ and Redis, rock-solid data integrity with PostgreSQL and Prisma, and a lightning-fast responsive user experience powered by Next.js, Tailwind CSS, shadcn/ui, and Recharts.

---

## 2. Product Vision & Monitoring Pillars

Modern infrastructure is fragmented: teams maintain one tool for synthetic uptime (e.g., BetterStack, Pingdom), another for server metrics (Datadog, Netdata), another for cron/job monitoring (Cronitor), another for network devices (PRTG), and another for security event logs. 

WATCHTOWER unifies these six core disciplines into a single, cohesive, multi-tenant SaaS platform:

```mermaid
mindmap
  root((WATCHTOWER))
    Website & API Monitoring
      HTTP/HTTPS Availability & Status
      Response Time & Latency Trends
      SSL/TLS Expiration & Chain Validation
      DNS Resolution & Propagation
      TCP & ICMP Ping Port Checks
    Server & OS Monitoring
      CPU, Memory, Disk Space & I/O
      Network Bandwidth & Interfaces
      Top Processes by CPU/RAM
      Critical OS Services (systemd/WinService)
      Cross-Platform (Linux, Windows, macOS)
    Application & Job Monitoring
      Passive Dead-Man's Snitches
      Cron & Background Job Heartbeats
      Payload Metadata & Execution Time
      Grace Period & Missed Job Detection
    Network & Device Monitoring
      Authorized Device Discovery
      Network Switch, Router, Firewall & NAS
      SNMP v2c / v3 Polling
      Interface Traffic & Port Errors
    Security Event Monitoring
      Authentication & Failed Login Auditing
      Syslog & Auth Log Ingestion
      Privilege Escalation (sudo) Tracking
      Rule-based Anomaly Detection
    IoT & Physical Equipment
      Environmental Sensors (Temp, Humidity)
      Power & UPS Battery Telemetry
      MQTT / HTTP Ingestion Bridge
      Strictly Read-Only Operational Telemetry
```

### 2.1 The Six Monitoring Pillars in Detail

1. **Website & API Monitoring (Active Synthetic Engine)**
   - Proactive distributed polling engine executing configurable checks (10s to 60m intervals).
   - Multi-assertion HTTP checks (HTTP status, JSON body match, response headers, max latency threshold).
   - SSL/TLS certificate tracking with progressive escalation alerts (30, 14, 7, and 1 day before expiration).
   - DNS record change detection and TCP socket connectivity verification.

2. **Server & Operating System Monitoring (Local Agent)**
   - Outbound-only, lightweight cross-platform daemon powered by Node.js, TypeScript, and `systeminformation`.
   - Real-time and downsampled metric collection: CPU usage per core, physical/swap RAM, per-partition disk utilization and disk I/O, network throughput per interface.
   - Process list inspection (top 15 consumers) and critical daemon/service status monitoring (`systemd` units on Linux, Windows Services).
   - Zero incoming open ports required on customer machines; communication occurs exclusively via secure outbound HTTPS.

3. **Application & Background Job Monitoring (Heartbeats & Snitches)**
   - Passive monitoring for cron jobs, ETL pipelines, worker tasks, and scheduled functions.
   - Provides unique heartbeat endpoints (e.g., `https://api.watchtower.io/v1/heartbeat/:token`).
   - Supports execution duration reporting, exit codes, and payload logging with configurable grace periods.

4. **Network & Device Monitoring**
   - Active probe sweeps and SNMP (Simple Network Management Protocol v2c / v3) query capabilities.
   - Designed for internal networks via the on-premise agent functioning as a local probe bridge, transmitting aggregated network telemetry securely back to the SaaS cloud.
   - Monitored devices: managed switches, routers, firewalls, and Network Attached Storage (NAS).

5. **Security Event Monitoring**
   - Ingestion of auth logs, security events, and audit logs from monitored servers.
   - Detection of brute-force SSH attacks, unauthorized sudo escalations, and critical system file modifications.
   - Outbound audit trail streaming to external SIEMs or security webhooks.

6. **IoT & Physical Equipment Monitoring**
   - Read-only operational and environmental metrics ingestion (data center rack temperature, server room humidity, power distribution units [PDUs], uninterruptible power supplies [UPS]).
   - Flexible REST and webhook ingestion endpoints with strict threshold-based alerting.
   - Absolute security boundary: strictly no remote actuator control or physical writes.

---

## 3. Target Audience & Personas

WATCHTOWER is purpose-built to scale from solo developers to enterprise infrastructure teams:

| Persona | Primary Needs | Key Watchtower Features Leveraged |
| :--- | :--- | :--- |
| **Solo Developers & Freelancers** | Simple, reliable, zero-maintenance uptime checks for client sites and personal VPS instances. | Synthetic HTTP checks, SSL alerts, simple email/Slack notifications, free/starter pricing tier. |
| **Managed Service Providers (MSPs) & IT Agencies** | Multi-client tenancy, white-label client dashboards, unified status pages, aggregated alerting. | Multi-tenant organization boundaries, granular RBAC, public/private status pages, agent grouping. |
| **Small & Medium Businesses (SMBs)** | Full-stack monitoring without enterprise cost; internal server health and critical cron job alerts. | Server monitoring agent, heartbeat snitches, Discord/Slack/Telegram integrations, automated incident routing. |
| **Enterprise IT & DevOps Teams** | Rigid security, compliance, audit trails, API key automation, high-frequency checks, SNMP network monitoring. | SSO/MFA, granular role-based access control, immutable audit logs, high-scale partition storage, custom alert escalation chains. |

---

## 4. Core Value Propositions & Architectural Philosophy

1. **Unified Observability in One Pane of Glass**: Eliminates vendor sprawl by consolidating synthetic, server, application, network, security, and IoT monitoring into one clean, responsive dashboard.
2. **Security-First Agent Design**:
   - Zero listening ports on monitored machines.
   - Outbound-only TLS 1.3 transport.
   - Cryptographically enforced enrollment tokens.
   - Absolute ban on Remote Command Execution (RCE) — agents run only audited, pre-compiled system collectors.
3. **Strict Multi-Tenant Isolation**: Enforced at the architectural, API gateway, and database levels. Every database query is tenant-scoped via Prisma middleware, preventing cross-tenant data leakage.
4. **Resilient Asynchronous Ingestion**: Built on Redis and BullMQ, decoupling telemetry intake from processing and database storage. The system easily absorbs traffic spikes and intermittent network bursts.
5. **Offline Agent Buffering**: When internet connectivity drops, local agents store metrics in an append-only write-ahead log buffer and backfill when the connection is restored, ensuring zero data loss.
6. **Pure TypeScript Ecosystem**: A unified language and type definition system across frontend, backend, workers, agent, and shared packages (`packages/shared`, `packages/validators`).

---

## 5. System Scope & Operational Boundaries

To maintain exceptional commercial stability and security, WATCHTOWER defines explicit operational boundaries:

### In-Scope
- Cloud-based active synthetic probes across global or regional nodes.
- Lightweight customer-installed monitoring daemon for Linux, Windows, and macOS.
- Real-time telemetry streaming via WebSockets and Server-Sent Events (SSE).
- Escalation policies, multi-tier on-call alerts, and incident post-mortems.
- Multi-tenant billing, quotas, rate limiting, and subscription tiers.

### Explicitly Out-of-Scope (Forbidden Anti-Patterns)
- **No Arbitrary Remote Command Execution (RCE)**: The agent will *never* accept or execute arbitrary shell commands from the central server. All diagnostic data collection is pre-defined and statically verified.
- **No Direct Inbound Connectivity to Monitored Machines**: Customers do not open firewall ports, modify NAT rules, or expose listening sockets for the agent.
- **No Heavy Distributed Tracing Agents**: WATCHTOWER does not inject byte-code or hook into application runtime memory (unlike APM tools like New Relic or Dynatrace), preserving zero-impact agent overhead (< 1% CPU, < 30 MB RAM).

---

## 6. Success Metrics & Key Performance Indicators (KPIs)

| Metric | Target SLA / Objective | Rationale |
| :--- | :--- | :--- |
| **Synthetic Probe Accuracy** | 99.99% without false positives | Multi-region double-check before firing outage incidents. |
| **Agent Resource Footprint** | < 1.0% CPU, < 35 MB RAM | Agent must remain imperceptible on low-spec customer servers. |
| **Telemetry Ingestion Latency** | P95 < 150ms, P99 < 350ms | Time from agent HTTP POST to queue ingestion. |
| **Alert Dispatch Time** | < 15 seconds from failure trigger | Rapid incident notification to customer channels (Slack, SMS, etc.). |
| **Dashboard Query Latency** | P95 < 200ms for 24-hour metric graphs | Responsive UI rendering powered by partitioned indices and downsampling. |
| **Platform Availability** | 99.95% monthly uptime | Production cloud SaaS availability SLA. |
