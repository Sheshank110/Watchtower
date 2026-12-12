# WATCHTOWER — Database Architecture & Schema Design

## 1. Overview & Principles

The WATCHTOWER database layer is built on **PostgreSQL 16+** using **Prisma ORM**. It is architected for strict multi-tenant isolation, high-volume time-series metric ingestion, relational integrity, and rapid operational querying.

### Architectural Principles
1. **Strict Multi-Tenancy**: Every operational entity contains a non-nullable `organizationId` foreign key with composite indices `[organizationId, createdAt]`.
2. **Partitioned Time-Series Tables**: Ultra-high-write tables (`AgentMetric`, `MonitorCheckResult`, `IoTTelemetry`, `SecurityEvent`) use PostgreSQL range partitioning to prevent table bloat and enable instant dropping of aged partitions.
3. **Immutability of Telemetry & Audit Logs**: Metrics, check results, and audit logs are write-once, append-only records.
4. **Soft Deletion for Configured Entities**: Monitors, agents, and notification channels use `deletedAt` timestamps for safe recovery and historical incident linkage.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    Organization ||--o{ OrganizationMember : has
    Organization ||--o{ ApiKey : owns
    Organization ||--o{ AuditLog : records
    Organization ||--o{ Monitor : configures
    Organization ||--o{ Agent : enrolls
    Organization ||--o{ HeartbeatCheck : tracks
    Organization ||--o{ NetworkDevice : manages
    Organization ||--o{ IoTDevice : manages
    Organization ||--o{ AlertPolicy : defines
    Organization ||--o{ NotificationChannel : configures
    Organization ||--o{ Incident : logs
    Organization ||--o{ Subscription : maintains

    User ||--o{ OrganizationMember : participates
    User ||--o{ Session : maintains
    User ||--o{ AuditLog : triggers
    User ||--o{ ApiKey : creates

    Monitor ||--o{ MonitorCheckResult : produces
    Monitor ||--o| SslCertificate : inspects
    Monitor ||--o{ Incident : triggers

    Agent ||--o{ AgentMetric : reports
    Agent ||--o{ ServerProcess : snapshots
    Agent ||--o{ ServerService : monitors
    Agent ||--o{ SecurityEvent : ingests
    Agent ||--o{ Incident : triggers

    HeartbeatCheck ||--o{ HeartbeatPing : receives
    HeartbeatCheck ||--o{ Incident : triggers

    AlertPolicy ||--o{ AlertRule : contains
    AlertPolicy ||--o{ EscalationPolicy : initiates
    EscalationPolicy ||--o{ NotificationChannel : routes

    Incident ||--o{ IncidentEvent : logs
```

---

## 3. Complete Prisma Schema Specification

Below is the definitive Prisma schema (`packages/database/prisma/schema.prisma`):

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["fullTextSearch", "metrics"]
}

// ==========================================
// 1. TENANCY & ACCESS CONTROL
// ==========================================

enum OrganizationRole {
  OWNER
  ADMIN
  MEMBER
  VIEWER
  BILLING
}

enum SubscriptionTier {
  FREE
  STARTER
  PRO
  ENTERPRISE
}

enum SubscriptionStatus {
  TRIALING
  ACTIVE
  PAST_DUE
  CANCELED
  UNPAID
}

model Organization {
  id                    String                 @id @default(uuid()) @db.Uuid
  name                  String                 @db.VarChar(100)
  slug                  String                 @unique @db.VarChar(100)
  createdAt             DateTime               @default(now()) @map("created_at")
  updatedAt             DateTime               @updatedAt @map("updated_at")
  deletedAt             DateTime?              @map("deleted_at")

  members               OrganizationMember[]
  invitations           OrganizationInvitation[]
  apiKeys               ApiKey[]
  auditLogs             AuditLog[]
  monitors              Monitor[]
  monitorGroups         MonitorGroup[]
  agents                Agent[]
  heartbeats            HeartbeatCheck[]
  networkDevices        NetworkDevice[]
  iotDevices            IoTDevice[]
  alertPolicies         AlertPolicy[]
  notificationChannels  NotificationChannel[]
  incidents             Incident[]
  subscription          Subscription?

  @@index([slug])
  @@index([createdAt])
  @@map("organizations")
}

model User {
  id                      String                   @id @default(uuid()) @db.Uuid
  email                   String                   @unique @db.VarChar(255)
  passwordHash            String                   @map("password_hash") @db.VarChar(255)
  fullName                String                   @map("full_name") @db.VarChar(100)
  isEmailVerified         Boolean                  @default(false) @map("is_email_verified")
  emailVerifiedAt         DateTime?                @map("email_verified_at")
  isActive                Boolean                  @default(true) @map("is_active")
  lastLoginAt             DateTime?                @map("last_login_at")
  passwordChangedAt       DateTime?                @map("password_changed_at")
  mfaEnabled              Boolean                  @default(false) @map("mfa_enabled")
  mfaSecret               String?                  @map("mfa_secret") @db.VarChar(255)
  mfaBackupCodes          String[]                 @default([]) @map("mfa_backup_codes")
  createdAt               DateTime                 @default(now()) @map("created_at")
  updatedAt               DateTime                 @updatedAt @map("updated_at")
  deletedAt               DateTime?                @map("deleted_at")

  memberships             OrganizationMember[]
  sessions                UserSession[]
  emailVerificationTokens EmailVerificationToken[]
  passwordResetTokens     PasswordResetToken[]
  sentInvitations         OrganizationInvitation[] @relation("InvitedByUser")
  auditLogs               AuditLog[]
  createdApiKeys          ApiKey[]                 @relation("CreatedApiKeys")
  revokedApiKeys          ApiKey[]                 @relation("RevokedApiKeys")

  @@index([email])
  @@map("users")
}

model Permission {
  id          String           @id @default(uuid()) @db.Uuid
  code        String           @unique @db.VarChar(100)
  name        String           @db.VarChar(100)
  description String?          @db.VarChar(255)
  category    String           @db.VarChar(50)
  createdAt   DateTime         @default(now()) @map("created_at")

  roles       RolePermission[]

  @@index([category])
  @@map("permissions")
}

model RolePermission {
  id           String           @id @default(uuid()) @db.Uuid
  role         OrganizationRole
  permissionId String           @map("permission_id") @db.Uuid
  createdAt    DateTime         @default(now()) @map("created_at")

  permission   Permission       @relation(fields: [permissionId], references: [id], onDelete: Cascade)

  @@unique([role, permissionId])
  @@index([role])
  @@map("role_permissions")
}

model OrganizationMember {
  id              String            @id @default(uuid()) @db.Uuid
  organizationId  String            @map("organization_id") @db.Uuid
  userId          String            @map("user_id") @db.Uuid
  role            OrganizationRole  @default(MEMBER)
  createdAt       DateTime          @default(now()) @map("created_at")
  updatedAt       DateTime          @updatedAt @map("updated_at")

  organization    Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user            User              @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([organizationId, userId])
  @@index([userId])
  @@index([organizationId, role])
  @@map("organization_members")
}

enum InvitationStatus {
  PENDING
  ACCEPTED
  REJECTED
  REVOKED
  EXPIRED
}

model OrganizationInvitation {
  id             String           @id @default(uuid()) @db.Uuid
  organizationId String           @map("organization_id") @db.Uuid
  invitedById    String           @map("invited_by_id") @db.Uuid
  email          String           @db.VarChar(255)
  role           OrganizationRole @default(MEMBER)
  tokenHash      String           @unique @map("token_hash") @db.VarChar(255)
  status         InvitationStatus @default(PENDING)
  expiresAt      DateTime         @map("expires_at")
  acceptedAt     DateTime?        @map("accepted_at")
  rejectedAt     DateTime?        @map("rejected_at")
  revokedAt      DateTime?        @map("revoked_at")
  createdAt      DateTime         @default(now()) @map("created_at")
  updatedAt      DateTime         @updatedAt @map("updated_at")

  organization   Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  invitedBy      User             @relation("InvitedByUser", fields: [invitedById], references: [id], onDelete: Cascade)

  @@index([organizationId, status])
  @@index([email])
  @@index([tokenHash])
  @@map("organization_invitations")
}

model UserSession {
  id               String    @id @default(uuid()) @db.Uuid
  userId           String    @map("user_id") @db.Uuid
  refreshTokenHash String    @unique @map("refresh_token_hash") @db.VarChar(255)
  tokenFamily      String    @map("token_family") @db.Uuid
  generation       Int       @default(1)
  ipAddress        String?   @map("ip_address") @db.VarChar(45)
  userAgent        String?   @map("user_agent") @db.Text
  lastActivityAt   DateTime  @default(now()) @map("last_activity_at")
  expiresAt        DateTime  @map("expires_at")
  revokedAt        DateTime? @map("revoked_at")
  revokedReason    String?   @map("revoked_reason") @db.VarChar(100)
  createdAt        DateTime  @default(now()) @map("created_at")

  user             User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
  @@index([tokenFamily])
  @@index([refreshTokenHash])
  @@map("user_sessions")
}

model EmailVerificationToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  tokenHash String    @unique @map("token_hash") @db.VarChar(255)
  expiresAt DateTime  @map("expires_at")
  usedAt    DateTime? @map("used_at")
  createdAt DateTime  @default(now()) @map("created_at")

  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([tokenHash])
  @@map("email_verification_tokens")
}

model PasswordResetToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  tokenHash String    @unique @map("token_hash") @db.VarChar(255)
  ipAddress String?   @map("ip_address") @db.VarChar(45)
  expiresAt DateTime  @map("expires_at")
  usedAt    DateTime? @map("used_at")
  createdAt DateTime  @default(now()) @map("created_at")

  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([tokenHash])
  @@map("password_reset_tokens")
}

model ApiKey {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @map("organization_id") @db.Uuid
  createdById    String       @map("created_by_id") @db.Uuid
  revokedById    String?      @map("revoked_by_id") @db.Uuid
  name           String       @db.VarChar(100)
  keyPrefix      String       @map("key_prefix") @db.VarChar(24)
  keyHash        String       @unique @map("key_hash") @db.VarChar(255)
  scopes         String[]     @default(["organization:read"])
  lastUsedAt     DateTime?    @map("last_used_at")
  expiresAt      DateTime?    @map("expires_at")
  revokedAt      DateTime?    @map("revoked_at")
  rotatedFromId  String?      @map("rotated_from_id") @db.Uuid
  createdAt      DateTime     @default(now()) @map("created_at")

  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  createdBy      User         @relation("CreatedApiKeys", fields: [createdById], references: [id], onDelete: Cascade)
  revokedBy      User?        @relation("RevokedApiKeys", fields: [revokedById], references: [id], onDelete: SetNull)

  @@index([organizationId, revokedAt])
  @@index([keyHash])
  @@map("api_keys")
}

model AuditLog {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String?       @map("organization_id") @db.Uuid
  userId         String?       @map("user_id") @db.Uuid
  action         String        @db.VarChar(100)
  entity         String        @db.VarChar(50)
  entityId       String?       @map("entity_id") @db.VarChar(100)
  metadata       Json?         @db.JsonB
  ipAddress      String?       @map("ip_address") @db.VarChar(45)
  userAgent      String?       @map("user_agent") @db.Text
  createdAt      DateTime      @default(now()) @map("created_at")

  organization   Organization? @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user           User?         @relation(fields: [userId], references: [id], onDelete: SetNull)

  @@index([organizationId, createdAt(sort: Desc)])
  @@index([userId, createdAt(sort: Desc)])
  @@index([entity, entityId])
  @@map("audit_logs")
}

// ==========================================
// 2. SYNTHETIC MONITORING
// ==========================================

enum MonitorType {
  HTTP
  HTTPS
  SSL_CERTIFICATE
  DNS
  TCP_PORT
  ICMP_PING
}

enum MonitorStatus {
  UP
  DOWN
  DEGRADED
  FLAPPING
  PAUSED
  PENDING
}

enum HttpMethod {
  GET
  POST
  PUT
  PATCH
  DELETE
  HEAD
}

model MonitorGroup {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  name            String        @db.VarChar(100)
  description     String?       @db.VarChar(255)
  createdAt       DateTime      @default(now()) @map("created_at")

  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  monitors        Monitor[]

  @@unique([organizationId, name])
  @@map("monitor_groups")
}

model Monitor {
  id              String              @id @default(uuid()) @db.Uuid
  organizationId  String              @map("organization_id") @db.Uuid
  groupId         String?             @map("group_id") @db.Uuid
  name            String              @db.VarChar(150)
  type            MonitorType
  status          MonitorStatus       @default(PENDING)
  target          String              @db.Text
  port            Int?
  intervalSeconds Int                 @default(60) @map("interval_seconds")
  timeoutSeconds  Int                 @default(10) @map("timeout_seconds")
  httpMethod      HttpMethod          @default(GET) @map("http_method")
  requestHeaders  Json?               @map("request_headers") @db.JsonB
  requestBody     String?             @map("request_body") @db.Text
  assertions      Json?               @db.JsonB
  activeAlertPolicyId String?         @map("active_alert_policy_id") @db.Uuid
  isPaused        Boolean             @default(false) @map("is_paused")
  lastCheckedAt   DateTime?           @map("last_checked_at")
  lastStatusChange DateTime?          @map("last_status_change")
  uptime24h       Float               @default(100.0) @map("uptime_24h")
  uptime7d        Float               @default(100.0) @map("uptime_7d")
  uptime30d       Float               @default(100.0) @map("uptime_30d")
  avgLatency24h   Float               @default(0.0) @map("avg_latency_24h")
  createdAt       DateTime            @default(now()) @map("created_at")
  updatedAt       DateTime            @updatedAt @map("updated_at")
  deletedAt       DateTime?           @map("deleted_at")

  organization    Organization        @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  group           MonitorGroup?       @relation(fields: [groupId], references: [id], onDelete: SetNull)
  alertPolicy     AlertPolicy?        @relation(fields: [activeAlertPolicyId], references: [id], onDelete: SetNull)
  checkResults    MonitorCheckResult[]
  sslCertificate  SslCertificate?
  incidents       Incident[]

  @@index([organizationId, status])
  @@index([organizationId, type])
  @@index([isPaused, nextCheckAt: lastCheckedAt])
  @@map("monitors")
}

model SslCertificate {
  id              String        @id @default(uuid()) @db.Uuid
  monitorId       String        @unique @map("monitor_id") @db.Uuid
  issuer          String        @db.VarChar(255)
  subject         String        @db.VarChar(255)
  validFrom       DateTime      @map("valid_from")
  validTo         DateTime      @map("valid_to")
  daysRemaining   Int           @map("days_remaining")
  isExpired       Boolean       @default(false) @map("is_expired")
  serialNumber    String?       @map("serial_number") @db.VarChar(128)
  fingerprintSha256 String?     @map("fingerprint_sha256") @db.VarChar(64)
  lastCheckedAt   DateTime      @default(now()) @map("last_checked_at")

  monitor         Monitor       @relation(fields: [monitorId], references: [id], onDelete: Cascade)

  @@index([validTo])
  @@map("ssl_certificates")
}

// Partitioned Table (Range Partition on created_at)
model MonitorCheckResult {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  monitorId       String        @map("monitor_id") @db.Uuid
  isUp            Boolean       @map("is_up")
  statusCode      Int?          @map("status_code")
  responseTimeMs  Int           @map("response_time_ms")
  errorMessage    String?       @map("error_message") @db.Text
  dnsLookupMs     Int?          @map("dns_lookup_ms")
  tcpConnectMs    Int?          @map("tcp_connect_ms")
  tlsHandshakeMs  Int?          @map("tls_handshake_ms")
  probeRegion     String        @default("us-east") @map("probe_region") @db.VarChar(32)
  createdAt       DateTime      @default(now()) @map("created_at")

  monitor         Monitor       @relation(fields: [monitorId], references: [id], onDelete: Cascade)

  @@index([monitorId, createdAt(sort: Desc)])
  @@index([organizationId, createdAt(sort: Desc)])
  @@map("monitor_check_results")
}

// ==========================================
// 3. SERVER AGENTS & TELEMETRY
// ==========================================

enum AgentStatus {
  ONLINE
  OFFLINE
  DEGRADED
  SUSPENDED
}

model Agent {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  hostname        String        @db.VarChar(255)
  platform        String        @db.VarChar(50)  // linux, win32, darwin
  osDistro        String        @map("os_distro") @db.VarChar(100)
  osRelease       String        @map("os_release") @db.VarChar(100)
  architecture    String        @db.VarChar(20)  // x64, arm64
  cpuModel        String?       @map("cpu_model") @db.VarChar(255)
  cpuCores        Int           @map("cpu_cores")
  totalMemoryBytes BigInt       @map("total_memory_bytes")
  agentVersion    String        @map("agent_version") @db.VarChar(30)
  status          AgentStatus   @default(OFFLINE)
  hmacSecretHash  String        @map("hmac_secret_hash") @db.VarChar(255)
  lastHeartbeatAt DateTime?     @map("last_heartbeat_at")
  ipAddress       String?       @map("ip_address") @db.VarChar(45)
  activeAlertPolicyId String?   @map("active_alert_policy_id") @db.Uuid
  createdAt       DateTime      @default(now()) @map("created_at")
  updatedAt       DateTime      @updatedAt @map("updated_at")
  deletedAt       DateTime?     @map("deleted_at")

  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  alertPolicy     AlertPolicy?  @relation(fields: [activeAlertPolicyId], references: [id], onDelete: SetNull)
  metrics         AgentMetric[]
  processes       ServerProcess[]
  services        ServerService[]
  securityEvents  SecurityEvent[]
  incidents       Incident[]

  @@index([organizationId, status])
  @@index([organizationId, hostname])
  @@map("agents")
}

model AgentEnrollmentToken {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  tokenHash       String        @unique @map("token_hash") @db.VarChar(255)
  expiresAt       DateTime      @map("expires_at")
  isUsed          Boolean       @default(false) @map("is_used")
  createdAt       DateTime      @default(now()) @map("created_at")

  @@index([organizationId])
  @@index([tokenHash])
  @@map("agent_enrollment_tokens")
}

// Partitioned Table (Range Partition on created_at)
model AgentMetric {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  agentId         String        @map("agent_id") @db.Uuid
  cpuUsagePercent Float         @map("cpu_usage_percent")
  cpuTempCelsius  Float?        @map("cpu_temp_celsius")
  memoryUsedBytes BigInt        @map("memory_used_bytes")
  memoryFreeBytes BigInt        @map("memory_free_bytes")
  swapUsedBytes   BigInt?       @map("swap_used_bytes")
  diskUsageJson   Json          @map("disk_usage_json") @db.JsonB
  networkIoJson   Json          @map("network_io_json") @db.JsonB
  loadAvg1m       Float         @map("load_avg_1m")
  loadAvg5m       Float         @map("load_avg_5m")
  loadAvg15m      Float         @map("load_avg_15m")
  createdAt       DateTime      @default(now()) @map("created_at")

  agent           Agent         @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@index([agentId, createdAt(sort: Desc)])
  @@index([organizationId, createdAt(sort: Desc)])
  @@map("agent_metrics")
}

model ServerProcess {
  id              String        @id @default(uuid()) @db.Uuid
  agentId         String        @map("agent_id") @db.Uuid
  pid             Int
  name            String        @db.VarChar(255)
  cpuPercent      Float         @map("cpu_percent")
  memoryPercent   Float         @map("memory_percent")
  memoryBytes     BigInt        @map("memory_bytes")
  user            String        @db.VarChar(100)
  createdAt       DateTime      @default(now()) @map("created_at")

  agent           Agent         @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@index([agentId, createdAt(sort: Desc)])
  @@map("server_processes")
}

model ServerService {
  id              String        @id @default(uuid()) @db.Uuid
  agentId         String        @map("agent_id") @db.Uuid
  name            String        @db.VarChar(150)
  status          String        @db.VarChar(50)  // running, stopped, failed
  isMonitored     Boolean       @default(true) @map("is_monitored")
  updatedAt       DateTime      @updatedAt @map("updated_at")

  agent           Agent         @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@unique([agentId, name])
  @@map("server_services")
}

// ==========================================
// 4. HEARTBEATS (CRON MONITORING)
// ==========================================

enum HeartbeatStatus {
  HEALTHY
  LATE
  MISSED
  FAILED
  PAUSED
}

model HeartbeatCheck {
  id              String           @id @default(uuid()) @db.Uuid
  organizationId  String           @map("organization_id") @db.Uuid
  name            String           @db.VarChar(150)
  token           String           @unique @db.VarChar(64)
  expectedIntervalSeconds Int      @map("expected_interval_seconds")
  gracePeriodSeconds      Int      @default(300) @map("grace_period_seconds")
  status          HeartbeatStatus  @default(HEALTHY)
  lastPingAt      DateTime?        @map("last_ping_at")
  lastDurationMs  Int?             @map("last_duration_ms")
  activeAlertPolicyId String?      @map("active_alert_policy_id") @db.Uuid
  createdAt       DateTime         @default(now()) @map("created_at")
  updatedAt       DateTime         @updatedAt @map("updated_at")

  organization    Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  alertPolicy     AlertPolicy?     @relation(fields: [activeAlertPolicyId], references: [id], onDelete: SetNull)
  pings           HeartbeatPing[]
  incidents       Incident[]

  @@index([organizationId, status])
  @@index([token])
  @@map("heartbeat_checks")
}

model HeartbeatPing {
  id              String          @id @default(uuid()) @db.Uuid
  heartbeatId     String          @map("heartbeat_id") @db.Uuid
  durationMs      Int?            @map("duration_ms")
  exitCode        Int?            @map("exit_code")
  payloadMetadata Json?           @map("payload_metadata") @db.JsonB
  ipAddress       String?         @map("ip_address") @db.VarChar(45)
  createdAt       DateTime        @default(now()) @map("created_at")

  heartbeat       HeartbeatCheck  @relation(fields: [heartbeatId], references: [id], onDelete: Cascade)

  @@index([heartbeatId, createdAt(sort: Desc)])
  @@map("heartbeat_pings")
}

// ==========================================
// 5. NETWORK & IOT MONITORING
// ==========================================

model NetworkDevice {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  name            String        @db.VarChar(100)
  ipAddress       String        @map("ip_address") @db.VarChar(45)
  snmpVersion     String        @default("v2c") @map("snmp_version") @db.VarChar(10)
  snmpCommunityEnc String?      @map("snmp_community_enc") @db.Text
  snmpPort        Int           @default(161) @map("snmp_port")
  isOnline        Boolean       @default(true) @map("is_online")
  lastCheckedAt   DateTime?     @map("last_checked_at")
  createdAt       DateTime      @default(now()) @map("created_at")

  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("network_devices")
}

model IoTDevice {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  name            String        @db.VarChar(100)
  deviceKey       String        @unique @map("device_key") @db.VarChar(64)
  deviceType      String        @map("device_type") @db.VarChar(50) // ups, pdu, sensor
  isOnline        Boolean       @default(true) @map("is_online")
  lastPingAt      DateTime?     @map("last_ping_at")
  createdAt       DateTime      @default(now()) @map("created_at")

  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  telemetry       IoTTelemetry[]

  @@index([organizationId])
  @@map("iot_devices")
}

// Partitioned Table (Range Partition on created_at)
model IoTTelemetry {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  deviceId        String        @map("device_id") @db.Uuid
  metricsJson     Json          @map("metrics_json") @db.JsonB
  createdAt       DateTime      @default(now()) @map("created_at")

  device          IoTDevice     @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@index([deviceId, createdAt(sort: Desc)])
  @@map("iot_telemetry")
}

// Partitioned Table (Range Partition on created_at)
model SecurityEvent {
  id              String        @id @default(uuid()) @db.Uuid
  organizationId  String        @map("organization_id") @db.Uuid
  agentId         String?       @map("agent_id") @db.Uuid
  eventType       String        @map("event_type") @db.VarChar(100)
  severity        String        @db.VarChar(20) // low, medium, high, critical
  rawMessage      String        @map("raw_message") @db.Text
  sourceIp        String?       @map("source_ip") @db.VarChar(45)
  metadata        Json?         @db.JsonB
  createdAt       DateTime      @default(now()) @map("created_at")

  agent           Agent?        @relation(fields: [agentId], references: [id], onDelete: SetNull)

  @@index([organizationId, createdAt(sort: Desc)])
  @@index([eventType])
  @@map("security_events")
}

// ==========================================
// 6. INCIDENTS, POLICIES & NOTIFICATIONS
// ==========================================

enum IncidentStatus {
  TRIGGERED
  ACKNOWLEDGED
  RESOLVED
}

enum IncidentSeverity {
  INFO
  WARNING
  ERROR
  CRITICAL
}

model AlertPolicy {
  id              String              @id @default(uuid()) @db.Uuid
  organizationId  String              @map("organization_id") @db.Uuid
  name            String              @db.VarChar(100)
  description     String?             @db.VarChar(255)
  rules           AlertRule[]
  escalations     EscalationPolicy[]
  monitors        Monitor[]
  agents          Agent[]
  heartbeats      HeartbeatCheck[]
  createdAt       DateTime            @default(now()) @map("created_at")
  updatedAt       DateTime            @updatedAt @map("updated_at")

  organization    Organization        @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("alert_policies")
}

model AlertRule {
  id              String        @id @default(uuid()) @db.Uuid
  alertPolicyId   String        @map("alert_policy_id") @db.Uuid
  metricName      String        @map("metric_name") @db.VarChar(50) // cpu, memory, latency, status
  operator        String        @db.VarChar(10) // gt, lt, eq, gte, lte
  threshold       Float
  durationSeconds Int           @default(60) @map("duration_seconds")
  severity        IncidentSeverity @default(ERROR)

  alertPolicy     AlertPolicy   @relation(fields: [alertPolicyId], references: [id], onDelete: Cascade)

  @@index([alertPolicyId])
  @@map("alert_rules")
}

model EscalationPolicy {
  id              String        @id @default(uuid()) @db.Uuid
  alertPolicyId   String        @map("alert_policy_id") @db.Uuid
  stepNumber      Int           @map("step_number")
  delayMinutes    Int           @default(0) @map("delay_minutes")
  channelId       String        @map("channel_id") @db.Uuid

  alertPolicy     AlertPolicy   @relation(fields: [alertPolicyId], references: [id], onDelete: Cascade)
  channel         NotificationChannel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([alertPolicyId, stepNumber, channelId])
  @@map("escalation_policies")
}

enum NotificationChannelType {
  EMAIL
  WEBHOOK
  SLACK
  DISCORD
  TELEGRAM
  PAGERDUTY
}

model NotificationChannel {
  id              String                  @id @default(uuid()) @db.Uuid
  organizationId  String                  @map("organization_id") @db.Uuid
  name            String                  @db.VarChar(100)
  type            NotificationChannelType
  configEnc       String                  @map("config_enc") @db.Text // Encrypted JSON (AES-256-GCM)
  isEnabled       Boolean                 @default(true) @map("is_enabled")
  createdAt       DateTime                @default(now()) @map("created_at")
  updatedAt       DateTime                @updatedAt @map("updated_at")

  organization    Organization            @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  escalations     EscalationPolicy[]

  @@index([organizationId])
  @@map("notification_channels")
}

model Incident {
  id              String            @id @default(uuid()) @db.Uuid
  organizationId  String            @map("organization_id") @db.Uuid
  monitorId       String?           @map("monitor_id") @db.Uuid
  agentId         String?           @map("agent_id") @db.Uuid
  heartbeatId     String?           @map("heartbeat_id") @db.Uuid
  title           String            @db.VarChar(255)
  severity        IncidentSeverity  @default(ERROR)
  status          IncidentStatus    @default(TRIGGERED)
  rootCauseSummary String?          @map("root_cause_summary") @db.Text
  acknowledgedAt  DateTime?         @map("acknowledged_at")
  acknowledgedById String?          @map("acknowledged_by_id") @db.Uuid
  resolvedAt      DateTime?         @map("resolved_at")
  resolvedById    String?           @map("resolved_by_id") @db.Uuid
  createdAt       DateTime          @default(now()) @map("created_at")
  updatedAt       DateTime          @updatedAt @map("updated_at")

  organization    Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  monitor         Monitor?          @relation(fields: [monitorId], references: [id], onDelete: SetNull)
  agent           Agent?            @relation(fields: [agentId], references: [id], onDelete: SetNull)
  heartbeat       HeartbeatCheck?   @relation(fields: [heartbeatId], references: [id], onDelete: SetNull)
  events          IncidentEvent[]

  @@index([organizationId, status])
  @@index([monitorId, createdAt(sort: Desc)])
  @@index([agentId, createdAt(sort: Desc)])
  @@map("incidents")
}

model IncidentEvent {
  id              String        @id @default(uuid()) @db.Uuid
  incidentId      String        @map("incident_id") @db.Uuid
  eventType       String        @map("event_type") @db.VarChar(50) // TRIGGERED, ESCALATED, ACKNOWLEDGED, RESOLVED, NOTE
  message         String        @db.Text
  userId          String?       @map("user_id") @db.Uuid
  createdAt       DateTime      @default(now()) @map("created_at")

  incident        Incident      @relation(fields: [incidentId], references: [id], onDelete: Cascade)

  @@index([incidentId, createdAt])
  @@map("incident_events")
}

// ==========================================
// 7. SUBSCRIPTION & BILLING
// ==========================================

model Plan {
  id                    String            @id @default(uuid()) @db.Uuid
  name                  String            @unique @db.VarChar(50)
  tier                  SubscriptionTier  @unique
  stripePriceIdMonthly  String?           @map("stripe_price_id_monthly") @db.VarChar(100)
  stripePriceIdYearly   String?           @map("stripe_price_id_yearly") @db.VarChar(100)
  maxMonitors           Int               @map("max_monitors")
  minCheckIntervalSec   Int               @map("min_check_interval_sec")
  maxAgents             Int               @map("max_agents")
  retentionDays         Int               @map("retention_days")
  allowSnmp             Boolean           @default(false) @map("allow_snmp")
  allowSecurityEvents   Boolean           @default(false) @map("allow_security_events")
  subscriptions         Subscription[]

  @@map("plans")
}

model Subscription {
  id                    String              @id @default(uuid()) @db.Uuid
  organizationId        String              @unique @map("organization_id") @db.Uuid
  planId                String              @map("plan_id") @db.Uuid
  stripeCustomerId      String?             @unique @map("stripe_customer_id") @db.VarChar(100)
  stripeSubscriptionId  String?             @unique @map("stripe_subscription_id") @db.VarChar(100)
  status                SubscriptionStatus  @default(TRIALING)
  currentPeriodStart    DateTime            @map("current_period_start")
  currentPeriodEnd      DateTime            @map("current_period_end")
  cancelAtPeriodEnd     Boolean             @default(false) @map("cancel_at_period_end")
  createdAt             DateTime            @default(now()) @map("created_at")
  updatedAt             DateTime            @updatedAt @map("updated_at")

  organization          Organization        @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  plan                  Plan                @relation(fields: [planId], references: [id], onDelete: Restrict)

  @@index([organizationId])
  @@map("subscriptions")
}
```

---

## 4. Multi-Tenant Isolation Implementation

To guarantee zero cross-tenant data leakage, WATCHTOWER enforces isolation using **Prisma Client Extensions**:

```typescript
// packages/database/src/client.ts
import { PrismaClient } from '@prisma/client';

export function createTenantPrismaClient(organizationId: string) {
  const basePrisma = new PrismaClient();

  return basePrisma.$extends({
    query: {
      $allModels: {
        async findMany({ model, operation, args, query }) {
          if ('organizationId' in (basePrisma[model]?.fields || {})) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async findFirst({ model, operation, args, query }) {
          if ('organizationId' in (basePrisma[model]?.fields || {})) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async create({ model, operation, args, query }) {
          if ('organizationId' in (basePrisma[model]?.fields || {})) {
            args.data = { ...args.data, organizationId };
          }
          return query(args);
        },
      },
    },
  });
}
```

In addition, PostgreSQL Row Level Security (RLS) policies are applied in migrations as an optional infrastructure-level safety net:
```sql
ALTER TABLE monitors ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON monitors
  FOR ALL
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
```

---

## 5. Phase 3 Schema Extensions (`20261210101524_phase3_core_monitoring` & `20261210101525_phase3_tables_indexes`)

- **Monitor**: Added `timeoutMs`, `enabled`, `expectedStatusCodes`, `followRedirects`, `dnsRecordType`, `expectedDnsValues`, `sslExpiryWarningDays`, `failureThreshold`, `recoveryThreshold`, `consecutiveFailures`, `consecutiveSuccesses`, `authorizedTargetConfirmed`, `nextRunAt`, `createdByUserId`, plus `MonitorType.API` and `MonitorStatus.UNKNOWN` / `MAINTENANCE`.
- **MonitorCheckResult**: Added `outcome` (`CheckOutcome`), `errorCode`, `metadata` JSONB, and `checkedAt` descending index on `(monitorId, checkedAt)` and `(organizationId, checkedAt)`.
- **SslCertificate**: Added `hostnameValid` flag.
- **Incident**: Added `IncidentStatus.OPEN` (default for monitor incidents), `triggerCheckId`, `startedAt`, `lastObservedAt`, and PostgreSQL partial unique index `incidents_monitor_open_unique_idx` enforcing at most one active (`OPEN`, `TRIGGERED`, `ACKNOWLEDGED`) incident per monitor.
- **VerifiedDomain**: Added organization-scoped DNS TXT verification table (`_watchtower.<domain>`).

---

## 6. Phase 4 Schema Extensions (`20261211173000_phase4_agent_enums` & `20261211173001_phase4_agent_tables`)

- **Agent**: Added `AgentStatus` (`PENDING`, `ERROR`, `REVOKED`), hardware metadata (`manufacturer`, `deviceModel`, `diskSummaryJson`), intervals (`heartbeatIntervalSeconds`, `metricsIntervalSeconds`, `missedHeartbeatThreshold`), allowlists (`monitoredProcesses`, `monitoredServices`), `enrolledAt`, `revokedAt`, and `(status, lastHeartbeatAt)` offline scan index.
- **AgentEnrollmentToken**: Added `name`, `tokenPrefix`, `maxUses`, `usedCount`, `revokedAt`, `createdByUserId`, and `Organization` FK.
- **AgentCredential**: Added dedicated credential lifecycle table (`ACTIVE`, `ROTATED`, `REVOKED`) storing SHA-256 `credentialHash` and `keyPrefix`.
- **AgentHeartbeat**: Added agent heartbeat audit table tracking `status`, `uptimeSeconds`, `queueDepth`, and `recoveredFromOffline`.
- **AgentMetric / ServerProcess / ServerService**: Added `(agentId, idempotencyKey)` deduplication index, nullable POSIX load averages for Windows compatibility, `capabilitiesJson`, read-only process states, and OS service capability flags, plus partial unique index `incidents_agent_open_unique_idx`.

---

## 7. Phase 5 Schema Extensions (`20261211190000_phase5_advanced_monitoring`)

- **Application / ApplicationHeartbeat / ApplicationJob / ApplicationJobExecution**: Added push-monitored application registry (`apiKeyPrefix`, `apiKeyHash`, `environment`, `healthStatus`, `heartbeatIntervalSeconds`, `failureThreshold`), heartbeat audit stream, and background job execution tracking (`TIMED_OUT`, `MISSED`, `FAILED`, `COMPLETED`).
- **NetworkDevice / NetworkInterface / NetworkMetricSample**: Upgraded `NetworkDevice` with `snmpPort`, `snmpSecurityLevel`, encrypted SNMPv3 credential columns (`snmpUsernameEnc`, `snmpAuthProtocol`, `snmpAuthPassEnc`, `snmpPrivProtocol`, `snmpPrivPassEnc`), `snmpCommunityEnc` for opt-in legacy v2c, normalized `NetworkInterface` IF-MIB table, and SNMP telemetry sample history.
- **SecurityEvent / SecurityDetectionRule / SecurityDetection**: Extended `SecurityEvent` with `source`, `category` (`SecurityEventCategory`), `processingStatus`, `dedupeKey`, and added per-organization configurable threshold/window/cooldown detection rules and deduplicated detection alerts.
- **IoTDevice / IoTTelemetry / Integration / IntegrationExecution**: Added `IoTDevice` (`deviceKeyPrefix`, `deviceSecretHash`, `category`, `protocol`, `mqttTopic`, `endpointUrl`, read-only enforcement), `IoTTelemetry`, external `Integration` (`credentialEnc`, `isTestFixture`, `healthStatus`), and `IntegrationExecution` sync/test history.
- **Incident**: Extended nullable foreign keys (`applicationId`, `networkDeviceId`, `iotDeviceId`, `integrationId`, `securityDetectionId`) so all Phase 5 health transitions feed cleanly into the single unified multi-tenant incident lifecycle.

---

## 8. Phase 6 Schema Extensions (`20261212010000_phase6_saas_product`)

- **Platform Role & Org Suspension**: Added `PlatformRole` enum (`USER`, `PLATFORM_SUPPORT`, `PLATFORM_ADMIN`, `SUPER_ADMIN`) on `User` (`platform_role`), plus `isSuspended`, `suspendedAt`, and `suspensionReason` on `Organization`.
- **Incidents & Notes**: Added `IncidentSource`, `IncidentStatus.INVESTIGATING`, `IncidentSeverity` (`LOW`, `MEDIUM`, `HIGH`), `assignedToUserId`, `description`, `resolutionNotes`, and `IncidentNote`.
- **Notifications & Escalation**: Extended `NotificationChannel` (`secretHash`, `secretPrefix`, `secretEnc`, `eventsJson`, `lastTestedAt`, `lastTestStatus`) and added `InAppNotification`, `NotificationPreference`, `NotificationDelivery`, `OrgAlertRule`, `AlertEscalationState`, and `MaintenanceWindow`.
- **Analytics, Subscriptions & Billing**: Added `SubscriptionTier.BUSINESS`, expanded `Plan` pricing & resource limits, added `BillingInterval`, `PaymentProvider`, `PaymentStatus`, `InvoiceStatus`, `Report`, `BillingProfile`, `Payment`, `Invoice`, `PaymentWebhookEvent` (`@@unique([provider, externalEventId])`), and `UsageRecord` (`@@unique([organizationId, idempotencyKey])`).

---

## 9. Phase 7 Database Reliability, Backups & Retention Governance

- **Backup & Restore Automation (`scripts/backup-postgres.sh`, `scripts/restore-postgres.sh`)**: Encrypted `pg_dump --format=custom --compress=9` archives with `.sha256` verification and transactional `pg_restore` into isolated targets.
- **Data Retention Boundaries**: Configurable telemetry check pruning (`DATA_RETENTION_CHECK_DAYS`, default `90` days) explicitly exempts `Invoice`, `Payment`, and `AuditLog` (`DATA_RETENTION_AUDIT_DAYS`, default `365` days), verified via [scripts/db-backup-restore.js](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/scripts/db-backup-restore.js).




