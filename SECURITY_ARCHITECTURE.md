# WATCHTOWER — Security Architecture & Hardening Guide

## 1. STRIDE Threat Model

To ensure enterprise-grade security across the entire surface of the platform, WATCHTOWER is engineered against the **STRIDE** threat model:

| Threat Category | Potential Attack Vector in Monitoring SaaS | WATCHTOWER Defense Mechanism |
| :--- | :--- | :--- |
| **Spoofing Identity** | Malicious actor spoofing agent telemetry or user session | Cryptographic HMAC-SHA256 agent signatures, Argon2id passwords, TOTP MFA, signed JWT session cookies. |
| **Tampering with Data** | Attacker tampering with telemetry payloads or database metrics | Outbound TLS 1.3 encryption, HMAC request signatures, immutable write-ahead telemetry storage. |
| **Repudiation** | Operator denies deleting a monitor or disabling alert policies | Append-only, tamper-evident `AuditLog` capturing user ID, org ID, IP address, user agent, and timestamp. |
| **Information Disclosure** | Cross-tenant data leakage or exposed credentials | Prisma Client Extensions enforcing `organizationId`, AES-256-GCM encrypted secrets, strictly no raw keys stored. |
| **Denial of Service (DoS)** | Telemetry flooding, alert storms, or abusive check frequencies | Redis token-bucket rate limiters, BullMQ asynchronous queues, flapping circuit breakers, tier-based quotas. |
| **Elevation of Privilege** | Member elevating to Owner or agent executing arbitrary commands | Granular RBAC middleware, strict zero-RCE agent policy with no remote shell execution capability. |

---

## 2. Authentication & Credential Security

```mermaid
sequenceDiagram
    autonumber
    participant User as User / Browser
    participant API as NestJS Auth Module
    participant Redis as Redis Session Cache
    participant DB as PostgreSQL Database

    User->>API: POST /api/v1/auth/login { email, password }
    API->>DB: Query User by email
    DB-->>API: Return User with Argon2id passwordHash
    API->>API: Verify Password with Argon2id (m=65536, t=3, p=4)
    API->>DB: Create UserSession (SHA-256 refreshTokenHash, tokenFamily)
    API->>API: Sign short-lived HS256 JWT (15m) + generate CSRF token
    API-->>User: Set-Cookie: wt_access_token (HttpOnly), wt_refresh_token (HttpOnly), wt_csrf_token
```

> **Phase 2 Implementation Note**: Server-side sessions and refresh token families are persisted in PostgreSQL (`user_sessions`) so revocation and refresh token reuse detection remain strongly consistent even if Redis cache restarts. See [SECURITY_IMPLEMENTATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SECURITY_IMPLEMENTATION.md) for full Phase 2 control details.

### 2.1 Password Hashing Specification
- **Algorithm**: `Argon2id` (RFC 9106)
- **Parameters**:
  - Memory Cost ($m$): $65,536\text{ KiB}$ (64 MB)
  - Time Cost ($t$): $3\text{ iterations}$
  - Parallelism ($p$): $4\text{ threads}$
  - Salt Length: $16\text{ bytes}$ cryptographically random
- Argon2id provides state-of-the-art resistance against both GPU-accelerated brute forcing and side-channel timing attacks.

### 2.2 API Key Cryptographic Security
- API keys are issued with a human-readable prefix: `wt_live_` (production) or `wt_test_` (sandbox), followed by 32 cryptographically random bytes encoded in Base62.
- **Storage**: The platform *never* stores raw API keys. The incoming key is hashed using `SHA-256` before persistence.
- **Verification**: Incoming `X-Api-Key` headers are hashed with SHA-256 and matched in constant time using `crypto.timingSafeEqual` to avoid timing side channels.

---

## 3. Server-Side Request Forgery (SSRF) Defense Architecture

Synthetic monitoring platforms are inherently vulnerable to SSRF because users can configure probes pointing to arbitrary hostnames and URLs. If unchecked, malicious users could target internal cloud metadata services (`http://169.254.169.254`), internal Docker networks (`http://postgres:5432`, `http://redis:6379`), or loopback interfaces (`http://127.0.0.1`).

WATCHTOWER implements a **4-Tier Defense-in-Depth SSRF Mitigation Pipeline**:

```mermaid
flowchart TD
    Start([Check Job Initiated]) --> ParseURL[Parse Target URL & Protocol]
    ParseURL --> ProtocolCheck{Allowed Protocol?<br>http / https / tcp}
    ProtocolCheck -- No --> Reject[Reject Probe Execution]
    ProtocolCheck -- Yes --> ResolveDNS[Pre-Resolve DNS to IP List via Safe Resolver]
    
    ResolveDNS --> CIDRCheck{Is IP in Denied CIDR Block?<br>RFC1918, 127.0.0.0/8, 169.254.0.0/16, IPv6 ::1}
    CIDRCheck -- Yes --> AlertSec[Block & Log SSRF Attempt in AuditLog]
    
    CIDRCheck -- No --> SocketPin[Establish Direct TCP Socket to Verified IP]
    SocketPin --> SetHostHeader[Send HTTP Request with original Host header]
    SetHostHeader --> ReceiveResp[Receive Response Headers]
    
    ReceiveResp --> IsRedirect{Is 3xx Redirect?}
    IsRedirect -- No --> ReturnData[Process Successful Probe Result]
    IsRedirect -- Yes --> ValidateRedirect[Extract Location Header & Re-run Full Pipeline]
    ValidateRedirect --> ParseURL
```

### 3.1 Prohibited IP Blocks (Blacklist)
The synthetic probe worker blocks resolution to:
- `127.0.0.0/8` (IPv4 Loopback)
- `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` (RFC 1918 Private Networks)
- `169.254.0.0/16` (Link-Local & Cloud Metadata / AWS IMDSv1/v2)
- `0.0.0.0/8` (Current network)
- `100.64.0.0/10` (Shared Address Space / CGNAT)
- `198.18.0.0/15` (Benchmark testing)
- `224.0.0.0/4` (Multicast)
- `240.0.0.0/4` (Reserved)
- `::1/128` (IPv6 Loopback)
- `fc00::/7` (IPv6 Unique Local)
- `fe80::/10` (IPv6 Link-Local)

### 3.2 DNS Rebinding Defense (Socket Pinning)
To eliminate Time-of-Check to Time-of-Use (TOCTOU) DNS rebinding attacks, the worker does *not* pass the URL hostname to standard HTTP client libraries. Instead, it:
1. Resolves the hostname to an IP address.
2. Validates that the resolved IP does not fall in any restricted CIDR block.
3. Pins the connection by opening a direct socket to that verified IP address.
4. Supplies the original hostname strictly in the `Host` request header and SNI TLS extension.

### 3.3 Redirect Interception
Probe workers disable automated redirect following (`maxRedirects: 0`). When a `301`, `302`, `307`, or `308` status code is received, the `Location` header is extracted and passed through the complete DNS and IP verification pipeline before executing the secondary request (up to a hard limit of 5 hops).

---

## 4. Agent Security & Hardening

The local monitoring agent (`apps/agent`) runs inside customer infrastructure and requires uncompromising security hardening:

### 4.1 Strict Outbound-Only Architecture
- The agent functions exclusively as an outbound HTTPS client.
- The agent binds **zero** listening sockets (no open TCP or UDP ports on the host).
- There is zero inbound attack surface; network firewalls do not require ingress port forwarding or NAT modifications.

### 4.2 Absolute Prohibition of Remote Command Execution (RCE)
- **Zero Shell Execution**: The agent codebase contains no mechanism to execute arbitrary bash, powershell, or shell scripts received from the central server.
- **Statically Compiled Collectors**: All metric collectors are hardcoded TypeScript routines executing audited system information functions (`systeminformation`).
- **Configuration Immutability**: Any operational parameter changes (e.g., metric polling frequency) require verified administrative authorization and are strictly bounded by hardcoded minimum thresholds.

### 4.3 Agent Enrollment & Payload Signing

```mermaid
sequenceDiagram
    autonumber
    participant Admin as Organization Admin
    participant Cloud as WATCHTOWER SaaS API
    participant Agent as Customer Server Agent

    Admin->>Cloud: POST /api/v1/agents/tokens
    Cloud-->>Admin: Returns 15-minute one-time token: "enroll_token_xyz"
    Admin->>Agent: Runs `watchtower-agent enroll enroll_token_xyz`
    Agent->>Cloud: POST /api/v1/agents/enroll { enrollmentToken, hostname, os, arch }
    Cloud->>Cloud: Verify Token, Create Agent Record
    Cloud-->>Agent: Returns { agentId: "uuid", hmacSecret: "secret_hex_256" }
    Agent->>Agent: Store secret securely (chmod 600)
    
    loop Every 30 Seconds
        Agent->>Agent: Collect hardware metrics
        Agent->>Agent: Compute signature: HMAC-SHA256(timestamp + payload, hmacSecret)
        Agent->>Cloud: POST /api/v1/ingest/metrics with X-Agent-Signature & X-Agent-Timestamp
        Cloud->>Cloud: Verify Timestamp (<60s drift) & HMAC Signature
        Cloud-->>Agent: HTTP 202 Accepted
    end
```

### 4.4 Local Host Security Hardening
- **Least Privilege Execution**: The agent runs under a dedicated, unprivileged system user (`watchtower`). Root/Administrator access is not required for standard CPU, RAM, Disk, and Network metric collection.
- **File Permissions**: The configuration and secret file (`/etc/watchtower/agent.json` on Linux or `%ProgramData%\Watchtower\agent.json` on Windows) is created with permissions restricted strictly to the agent user (`chmod 600` / Windows ACL restricting SYSTEM and Watchtower).

---

## 5. Tenant Isolation & Defense-in-Depth

Tenant boundary enforcement operates on three independent layers:

```
[Layer 1: Edge / Gateway Layer]
  - NestJS TenantContextInterceptor validates that X-Organization-Id matches the user's active membership.

[Layer 2: ORM / Application Layer]
  - Prisma Client Extensions intercept all read/write queries and automatically inject `where: { organizationId }`.

[Layer 3: Database Engine Layer]
  - PostgreSQL Row Level Security (RLS) policies enforce that queries can only access rows matching the session variable `app.current_organization_id`.
```

---

## 6. Secrets Management & Data Encryption at Rest

Sensitive configuration elements (such as SNMP v2/v3 community strings, Slack webhook tokens, PagerDuty integration keys, and custom HTTP request authorization headers) are encrypted at rest using **AES-256-GCM**:

- **Key Management**: Primary encryption key derived from environment secrets via PBKDF2 with 100,000 iterations.
- **Cipher**: AES-256-GCM provides both confidentiality and data integrity authentication.
- **Initialization Vector (IV)**: A cryptographically random 12-byte IV is generated uniquely for every encryption operation and prepended to the ciphertext.
- **Authentication Tag**: A 16-byte GCM authentication tag is stored alongside the ciphertext to prevent ciphertext tampering.

---

## 7. Audit Logging & Compliance

All security-sensitive operations generate an immutable log record stored in the `AuditLog` table:
- User login, logout, and failed authentication attempts.
- Password and MFA changes.
- Member invitation, role elevation, or removal.
- API key generation, revocation, and scope modification.
- Creation, editing, or deletion of synthetic monitors and agents.
- Modification of alert policies, escalation chains, and billing tiers.

Audit log entries are append-only; application database credentials are restricted from executing `UPDATE` or `DELETE` statements on the `audit_logs` table.

---

## 8. Phase 3 Implementation Reference

- All monitoring SSRF controls, dual-stack IPv4/IPv6 CIDR filters, pinned IP lookup enforcement, redirect hop re-validation, response byte limits, and domain ownership verification rules are implemented in `packages/monitoring/src/target-validator.ts` and documented in [docs/TARGET_VALIDATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/TARGET_VALIDATION.md).

---

## 9. Phase 4 Agent Security Controls

- Machine agent enrollment, independent SHA-256 credential hashing (`AgentCredential` + `AgentAuthGuard`), DPAPI / Keychain / Secret Service local protection, strict read-only process/service allowlisting, log redaction, bounded offline buffering, and zero-RCE boundaries are documented in [docs/AGENT_SECURITY.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_SECURITY.md) and [docs/AGENT_AUTHENTICATION.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_AUTHENTICATION.md).

---

## 10. Phase 5 Advanced Monitoring & Integration Security Controls

- **At-Rest AES-256-GCM Secret Encryption**: SNMPv3 usernames/passphrases (`snmpUsernameEnc`, `snmpAuthPassEnc`, `snmpPrivPassEnc`), legacy SNMPv2c community strings, and third-party integration credentials (`credentialEnc`) are encrypted via `packages/monitoring/src/encryption.util.ts` using unique 96-bit IVs and authentication tags, and never returned in API responses or logs.
- **SNMPv3-First Posture**: SNMPv2c is blocked unless `allowLegacySnmp: true` is explicitly confirmed; target IPs obey Watchtower SSRF protection by default.
- **Independent Hashed Device/Application Keys**: Applications (`wt_app_...` / `X-Application-Key`) and IoT devices (`wt_iot_...` / `X-Device-Key`) authenticate with SHA-256 hashed credentials checked in constant time; MQTT topics and 128 KiB payload caps are enforced server-side.
- **Read-Only Physical & Security Guarantees**: IP camera and physical equipment adapters collect health metadata only (zero video footage streams, zero actuator/lock/alarm commands), and detection rules generate auditable alerts without destructive auto-remediation.

---

## 11. Phase 6 SaaS Product, Notification & Billing Controls

- **Platform Admin Isolation**: `PlatformAdminGuard` separates platform operators (`PlatformRole`) from customer organization `OWNER` roles and logs administrative views/suspensions cleanly without revealing encrypted customer secrets.
- **WebSocket Tenant Guard**: `/ws/telemetry` requires valid JWT session handshake and verifies `OrganizationMember` before permitting subscriptions to `org:<uuid>` rooms.
- **Signed Outbound Webhooks & Telegram Tokens**: Channel credentials are AES-256-GCM encrypted; outbound webhooks enforce HTTPS/SSRF rules in production and sign payloads with timestamped HMAC-SHA256 headers (`X-Watchtower-Signature`).
- **Signed Idempotent Payment Webhooks & Backend Quotas**: `POST /api/v1/webhooks/payments/:provider` verifies raw-body HMAC signatures (`Stripe`/`Razorpay`/`Sandbox`), deduplicates via `PaymentWebhookEvent`, never stores raw card/CVV fields, and enforces plan quotas server-side in `EntitlementsService`.

---

## 12. Phase 7 Security Audit Hardening & Supply-Chain Controls

- **Production Secret & Config Enforcement (`validateEnv`)**: Rejects default development `JWT_SECRET`/`ENCRYPTION_KEY`/webhook secrets, insecure `http://` `APP_URL`, `COOKIE_SECURE=false`, and `PAYMENT_PROVIDER=sandbox` (without `ALLOW_SANDBOX_PAYMENTS=true`) in `NODE_ENV=production`.
- **API-Key Tenant & Privilege Boundaries**: `DashboardService` enforces `apiKeyOrganizationId` + `apiKeyScopes`, and `UsersController` / `POST /organizations` block `authType === 'api_key'` callers from accessing or mutating user profiles or creating new tenants.
- **Production Billing Lock & Webhook DNS Pinning**: `BillingService` rejects `SANDBOX` checkouts/webhooks in production; `notification.dispatcher.ts` pins validated DNS resolutions via `createPinnedLookup` to prevent outbound webhook DNS rebinding.
- **Supply-Chain & Runtime Controls**: `pnpm-workspace.yaml` patched `cross-spawn` (eliminating the lone `CRITICAL` prod advisory) alongside `js-yaml`, `qs`, `body-parser`, `lodash`, `engine.io`, `ws`, `postcss`, `tmp`, and `picomatch`; [docs/SBOM_INVENTORY.json](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/SBOM_INVENTORY.json) inventories workspace dependencies.




