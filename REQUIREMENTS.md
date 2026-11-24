# WATCHTOWER — Requirements Specification

## 1. Introduction

This document specifies the complete functional and non-functional requirements for the WATCHTOWER SaaS platform. It serves as the definitive reference for platform behavior, technical limits, security criteria, and acceptance testing across all phases of implementation.

---

## 2. Functional Requirements (FR)

### 2.1 FR-1: Multi-Tenancy & Organization Management
- **FR-1.1 (Organization Workspaces)**: The platform must support multi-tenant organizations. All resources (monitors, agents, incidents, channels, metrics) must belong strictly to one Organization.
- **FR-1.2 (Role-Based Access Control - RBAC)**: The system must enforce hierarchical and granular roles per organization:
  - `Owner`: Full access including organization deletion, transfer, and billing.
  - `Admin`: Full configuration access (monitors, agents, alert policies, user invites, API keys), excluding billing and org deletion.
  - `Member`: Create and edit monitors, view metrics, acknowledge and resolve incidents.
  - `Viewer / Read-Only`: Read-only access to dashboards, reports, and incident logs.
  - `Billing`: Restricted access to invoices, payment methods, and subscription management.
- **FR-1.3 (Team Invitations)**: Admins/Owners can invite members via signed, time-limited cryptographic email tokens (7-day validity).
- **FR-1.4 (Multiple Organization Memberships)**: A single user account can belong to multiple organizations and switch active context seamlessly without re-authenticating.

### 2.2 FR-2: Customer Authentication, Sessions & Security
- **FR-2.1 (Credential Authentication)**: User registration and login using email/password. Passwords must be hashed using `Argon2id` (memory-hard, resistant to GPU attacks).
- **FR-2.2 (Session Management)**: Support secure session tokens stored in `HttpOnly`, `SameSite=Lax` (or `Strict`), `Secure` cookies with configurable expiry and sliding expiration.
- **FR-2.3 (Multi-Factor Authentication - MFA)**: Native support for Time-Based One-Time Passwords (TOTP RFC 6238) using authenticator apps (Google Authenticator, 1Password, etc.) with backup recovery codes.
- **FR-2.4 (API Key Management)**:
  - Users can generate cryptographically random API keys prefixed with `wt_live_` or `wt_test_`.
  - API keys must be hashed using SHA-256 before storage; the raw key is displayed to the user only once upon generation.
  - API keys support scoped permissions (e.g., `monitors:read`, `metrics:ingest`, `admin`) and expiration dates.
  - Immediate revocation and rotation capabilities.
- **FR-2.5 (Audit Logging)**: All sensitive actions (login, role change, API key creation, monitor deletion, billing change) must generate an immutable audit log entry containing `userId`, `orgId`, `action`, `ipAddress`, `userAgent`, and `timestamp`.

### 2.3 FR-3: Website & Synthetic API Monitoring
- **FR-3.1 (Protocol Support)**:
  - **HTTP/HTTPS**: Support GET, POST, PUT, HEAD with custom headers, query params, body payloads (JSON/text), and basic/bearer authentication.
  - **SSL/TLS Certificates**: Track certificate validity, issuer, subject, expiration date, and cipher suite. Progressive alerts triggered at 30, 14, 7, and 1 day remaining.
  - **DNS Resolution**: Monitor A, AAAA, CNAME, MX, TXT records with propagation checks and IP mismatch alerts.
  - **TCP & Port Connectivity**: TCP three-way handshake verification on arbitrary ports (e.g., 22, 5432, 6379, 8080).
  - **ICMP Ping**: Round-trip latency and packet loss tracking (where network permissions allow).
- **FR-3.2 (Assertions & Validation Rules)**:
  - Expected HTTP status codes (exact match or range, e.g., `200-299`).
  - Response time threshold (e.g., alert if latency > 1500ms).
  - Response body assertions (contains string, regex match, or JSON path expression, e.g., `$.status === "HEALTHY"`).
  - Header assertions (e.g., presence of `Content-Type: application/json`).
- **FR-3.3 (Scheduling & Execution Intervals)**: Configurable check frequencies from 10 seconds (Enterprise) to 60 minutes (Free).
- **FR-3.4 (False-Positive Protection & Double-Check)**:
  - An outage incident is never triggered on a single failed request.
  - When a probe fails, an immediate secondary retry is scheduled via an alternate worker/node. An incident is only declared if both consecutive probes fail.
- **FR-3.5 (Server-Side Request Forgery - SSRF Defense)**:
  - The synthetic monitoring worker must validate and deny any targets resolving to private/internal IPs (RFC 1918, RFC 3927, loopback `127.0.0.1`, AWS metadata `169.254.169.254`, IPv6 `::1`, link-local).
  - Redirects must be intercepted and re-validated against the IP blacklist prior to following.

### 2.4 FR-4: Server & OS Monitoring (Local Agent)
- **FR-4.1 (Cross-Platform Support)**: The agent must execute consistently on Linux (systemd), Windows (Windows Service), and macOS (launchd).
- **FR-4.2 (Secure Agent Enrollment)**:
  - Central server generates a short-lived (15-minute) one-time enrollment token.
  - Agent uses token to authenticate during initial setup and receives a permanent, unique `agentId` and an HMAC signing secret.
- **FR-4.3 (Outbound-Only Communication)**:
  - Agent communicates with the central API via outbound HTTPS POST requests (`/api/v1/ingest/metrics`).
  - Zero listening TCP/UDP ports are opened on the host machine.
- **FR-4.4 (Hardware & OS Metric Collection)**:
  - **CPU**: Utilization per core, average load (1m, 5m, 15m), context switches.
  - **Memory**: Total, used, free, active, buff/cache, and swap utilization.
  - **Disk**: Filesystem mount points, total/used/free bytes, inode usage, read/write I/O operations per second (IOPS), disk latency.
  - **Network**: Bytes received/transmitted per interface, packet drops, socket errors.
  - **Processes**: Top 15 processes by CPU and memory consumption (PID, name, user, CPU %, RAM %).
  - **Services**: Status (running, stopped, crashed) for specified critical system services (e.g., `nginx`, `docker`, `postgresql`).
- **FR-4.5 (Agent Offline Buffering & Resiliency)**:
  - If the central server is unreachable, the agent must store metrics locally in an append-only embedded buffer (SQLite or disk write-ahead log).
  - Upon network recovery, buffered records are flushed using exponential backoff and batching. Maximum local buffer limit (e.g., 50MB / 24 hours of data) with FIFO roll-over.
- **FR-4.6 (Strict Prohibition of Remote Code Execution)**:
  - The agent protocol must not implement shell execution, script invocation, or arbitrary remote command endpoints. The agent only executes hardcoded, statically compiled telemetry functions.

### 2.5 FR-5: Application & Background Job Monitoring (Heartbeats)
- **FR-5.1 (Dead-Man's Snitch Mechanism)**:
  - Server provides unique webhook URLs (e.g., `https://api.watchtower.io/v1/heartbeats/:token`).
  - Monitored job sends an HTTP request upon start, completion, or failure.
- **FR-5.2 (Execution Telemetry)**:
  - Supports reporting runtime duration, exit code (0 for success, non-zero for error), and optional JSON metadata payload (e.g., `{"records_processed": 4500}`).
- **FR-5.3 (Configurable Grace Period & Cron Schedules)**:
  - Supports Cron syntax (e.g., `0 * * * *`) or fixed interval expectation (e.g., every 60 minutes).
  - Configurable grace period (e.g., allow 10 minutes of drift before declaring the job missing and firing an incident).

### 2.6 FR-6: Network & Device Monitoring
- **FR-6.1 (On-Premises Agent as Network Probe)**:
  - A designated on-premises agent can act as a local probe bridge for internal subnet monitoring.
- **FR-6.2 (SNMP v2c & SNMP v3 Ingestion)**:
  - Polls managed switches, routers, firewalls, and NAS devices.
  - Standard MIB polling: `sysUpTime`, interface inbound/outbound octets, interface errors, packet discards.
  - SNMP v3 encryption (SHA authentication, AES privacy).
- **FR-6.3 (Subnet ICMP Sweeps)**:
  - Authorized periodic ping sweeps to identify alive/dead internal IP addresses within specified customer CIDR blocks.

### 2.7 FR-7: Security Event Monitoring
- **FR-7.1 (Log Ingestion & Stream Processing)**:
  - Agent can stream security events from standard Linux log streams (`/var/log/auth.log`, `journalctl _COMM=sshd`) or Windows Security Event Logs.
- **FR-7.2 (Detection Rules & Alerts)**:
  - Threshold alert for repeated SSH authentication failures (> 5 failed logins within 2 minutes from single IP).
  - Alerts on unauthorized or unexpected `sudo` command executions.
  - Monitoring changes to critical configuration files (e.g., `/etc/passwd`, `/etc/shadow`, `/etc/ssh/sshd_config`).
- **FR-7.3 (External Webhook Ingestion)**:
  - Endpoint to receive security webhooks from cloud providers (AWS CloudTrail, Cloudflare Security, GitHub audit logs).

### 2.8 FR-8: IoT & Physical Equipment Monitoring
- **FR-8.1 (Read-Only Telemetry Ingestion)**:
  - Specialized ingestion endpoint for environmental metrics: temperature (°C/°F), humidity (%RH), power draw (Watts, Amps, Volts), UPS battery state, rack airflow.
- **FR-8.2 (Protocol Bridges)**:
  - MQTT topic subscription bridge or HTTP push endpoint accepting standardized sensor JSON payloads.
- **FR-8.3 (Safety Boundary)**:
  - Absolutely read-only. No bidirectional write controls, relay triggering, or actuator control interfaces exist in WATCHTOWER.

### 2.9 FR-9: Incident Management & Escalation
- **FR-9.1 (Incident Lifecycle State Machine)**:
  - `TRIGGERED`: Alert condition met and confirmed.
  - `ACKNOWLEDGED`: On-call operator has claimed the incident; alert notifications pause or suppress escalations.
  - `RESOLVED`: Target returned to healthy state (automated resolution) or operator manually closed incident.
- **FR-9.2 (Incident Deduplication & Flapping Protection)**:
  - Multiple failures of the same monitor within an active incident window do not spawn duplicate incidents.
  - "Flapping" detection: if a monitor cycles between up and down more than 3 times in 15 minutes, it is marked as `FLAPPING` and alerts are throttled with a distinct warning.
- **FR-9.3 (Escalation Policies)**:
  - Step 1: Immediately notify Tier 1 channel (e.g., Slack `#alerts`).
  - Step 2: If unacknowledged after $N$ minutes, notify Tier 2 (e.g., SMS/Email to On-Call Engineer).
  - Step 3: If unacknowledged after $M$ minutes, notify Tier 3 (e.g., Team Lead or PagerDuty).

### 2.10 FR-10: Notification Channels & Integrations
- **FR-10.1 (Native Integration Endpoints)**:
  - **Email (SMTP / Resend / SendGrid)**: Clean HTML incident alerts with recovery timestamps and direct action links.
  - **Webhooks**: Custom JSON POST payloads with HMAC-SHA256 signature verification headers.
  - **Slack**: Interactive webhook and Slack App messages with "Acknowledge" button.
  - **Discord**: Formatted Discord embeds with color-coded severity.
  - **Telegram**: Bot notifications to dedicated group or channel chats.
  - **PagerDuty & Opsgenie**: Standard Events API v2 integration.
- **FR-10.2 (Notification Rate Limiting)**:
  - Prevent alert storms during catastrophic cascading outages (e.g., maximum 50 messages per organization per hour, followed by automated alert digest).

### 2.11 FR-11: Usage Metering, Quotas & Subscription Management
- **FR-11.1 (Tiered Quotas)**:
  - Free Tier: 5 synthetic monitors, 1-minute minimum check interval, 1 server agent, 7-day data retention.
  - Pro Tier: 50 synthetic monitors, 30-second interval, 10 server agents, 30-day retention, SMS/Slack channels.
  - Enterprise Tier: 500+ monitors, 10-second interval, unlimited agents, 365-day retention, custom SLA, dedicated IPs.
- **FR-11.2 (Billing Provider Integration)**:
  - Stripe integration (Subscriptions, Checkout, Customer Portal, Webhook processing for invoice events).
- **FR-11.3 (Automated Quota Enforcement)**:
  - Block creation of new monitors or agent enrollments when organization limits are reached.

---

## 3. Non-Functional Requirements (NFR)

### 3.1 NFR-1: Performance & Throughput
- **Synthetic Worker Throughput**: The worker cluster must support at least 10,000 scheduled checks per minute on base VPS specs with linear horizontal scalability.
- **Metric Ingestion Latency**: The agent telemetry ingestion endpoint must acknowledge valid payloads in under 150ms (P95) and under 300ms (P99).
- **Dashboard Response Time**: API metric queries for time-series charts (24 hours of data points) must return in under 200ms.
- **Local Agent Overhead**: The monitoring daemon must consume less than 1.0% CPU on a standard modern single core and less than 35MB of resident memory (RSS).

### 3.2 NFR-2: Scalability & High Availability
- **Stateless Application Layer**: Both `apps/api` (NestJS) and `apps/worker` (BullMQ workers) must be completely stateless, allowing horizontal scaling behind load balancers without shared memory dependencies.
- **Database Scalability**:
  - PostgreSQL schema designed for high-volume time-series storage.
  - Declarative table partitioning or TimescaleDB hypertables partitioned by month/week and `organizationId` for `AgentMetric` and `MonitorCheckResult` tables.
  - Automated downsampling and data retention pruning jobs.

### 3.3 NFR-3: Security & Compliance
- **Tenant Isolation**: Row-level tenancy enforced on every query. Direct object references without tenant scoping are strictly prohibited.
- **SSRF Immunity**: Complete network and IP-level isolation for outbound probe workers. Strict denial of private, internal, link-local, and cloud metadata addresses.
- **Data Protection at Rest & in Transit**:
  - All communication over public networks must use TLS 1.3 (minimum TLS 1.2).
  - Sensitive stored credentials (SNMP secrets, webhook auth tokens, integration API keys) encrypted at rest using AES-256-GCM.
- **Rate Limiting**: Tiered token-bucket rate limiting applied per IP address, per authenticated user, and per API key.

### 3.4 NFR-4: Reliability & Fault Tolerance
- **Agent Offline Buffering**: Local agents must buffer telemetry on disk for up to 24 hours during network partition events, seamlessly replaying metrics upon reconnection without backpressure crashes.
- **Queue Durability**: BullMQ queues backed by Redis with persistence (AOF/RDB) enabled to prevent job loss during restarts.
- **Graceful Degradation**: If downstream notification integrations fail (e.g., Slack rate-limiting or timeout), failures are isolated to BullMQ retry queues with exponential backoff without affecting core monitoring.

### 3.5 NFR-5: Maintainability & Code Quality
- **Strict TypeScript**: `noImplicitAny: true`, `strictNullChecks: true`, zero `any` types permitted in domain logic.
- **Shared Validation Schemas**: Zod validation schemas shared between frontend (`apps/web`), backend (`apps/api`), and agent (`apps/agent`) via `packages/validators` and `packages/shared`.
- **Automated Testing Suite**: Unit testing (Jest), API integration testing (Supertest), and End-to-End smoke testing (Playwright) integrated into CI/CD.
