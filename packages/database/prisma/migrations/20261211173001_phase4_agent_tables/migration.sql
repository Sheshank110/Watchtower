-- DropIndex
DROP INDEX "agent_enrollment_tokens_organization_id_idx";

-- AlterTable
ALTER TABLE "agent_enrollment_tokens" ADD COLUMN     "created_by_user_id" UUID,
ADD COLUMN     "max_uses" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "name" VARCHAR(100) NOT NULL DEFAULT 'Agent Enrollment Token',
ADD COLUMN     "revoked_at" TIMESTAMP(3),
ADD COLUMN     "token_prefix" VARCHAR(24) NOT NULL DEFAULT 'wt_enr_',
ADD COLUMN     "used_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "agent_metrics" ADD COLUMN     "capabilities_json" JSONB,
ADD COLUMN     "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "cpu_logical_cores" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "cpu_physical_cores" INTEGER,
ADD COLUMN     "idempotency_key" VARCHAR(128),
ADD COLUMN     "memory_total_bytes" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "memory_usage_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "swap_total_bytes" BIGINT,
ALTER COLUMN "cpu_usage_percent" DROP NOT NULL,
ALTER COLUMN "load_avg_1m" DROP NOT NULL,
ALTER COLUMN "load_avg_5m" DROP NOT NULL,
ALTER COLUMN "load_avg_15m" DROP NOT NULL;

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "device_model" VARCHAR(128),
ADD COLUMN     "disk_summary_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "enrolled_at" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "heartbeat_interval_seconds" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "last_successful_communication_at" TIMESTAMP(3),
ADD COLUMN     "manufacturer" VARCHAR(128),
ADD COLUMN     "metrics_interval_seconds" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "missed_heartbeat_threshold" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "monitored_processes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "monitored_services" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "revoked_at" TIMESTAMP(3),
ADD COLUMN     "revoked_by_user_id" UUID,
ALTER COLUMN "status" SET DEFAULT 'PENDING',
ALTER COLUMN "hmac_secret_hash" DROP NOT NULL;

-- AlterTable
ALTER TABLE "server_processes" ADD COLUMN     "state" VARCHAR(40) NOT NULL DEFAULT 'running',
ALTER COLUMN "cpu_percent" DROP NOT NULL,
ALTER COLUMN "memory_percent" DROP NOT NULL,
ALTER COLUMN "memory_bytes" DROP NOT NULL,
ALTER COLUMN "user" SET DEFAULT 'redacted';

-- AlterTable
ALTER TABLE "server_services" ADD COLUMN     "active_state" VARCHAR(50),
ADD COLUMN     "display_name" VARCHAR(200),
ADD COLUMN     "supported" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "unsupported_reason" VARCHAR(255);

-- CreateTable
CREATE TABLE "agent_credentials" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "key_prefix" VARCHAR(24) NOT NULL,
    "credential_hash" VARCHAR(255) NOT NULL,
    "status" "AgentCredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_used_at" TIMESTAMP(3),
    "rotated_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_heartbeats" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "status" "AgentStatus" NOT NULL,
    "agent_version" VARCHAR(30) NOT NULL,
    "uptime_seconds" DOUBLE PRECISION,
    "queue_depth" INTEGER NOT NULL DEFAULT 0,
    "recovered_from_offline" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "reported_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_credentials_credential_hash_key" ON "agent_credentials"("credential_hash");

-- CreateIndex
CREATE INDEX "agent_credentials_agent_id_status_idx" ON "agent_credentials"("agent_id", "status");

-- CreateIndex
CREATE INDEX "agent_credentials_organization_id_status_idx" ON "agent_credentials"("organization_id", "status");

-- CreateIndex
CREATE INDEX "agent_heartbeats_agent_id_reported_at_idx" ON "agent_heartbeats"("agent_id", "reported_at" DESC);

-- CreateIndex
CREATE INDEX "agent_heartbeats_organization_id_reported_at_idx" ON "agent_heartbeats"("organization_id", "reported_at" DESC);

-- CreateIndex
CREATE INDEX "agent_enrollment_tokens_organization_id_created_at_idx" ON "agent_enrollment_tokens"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "agent_metrics_agent_id_collected_at_idx" ON "agent_metrics"("agent_id", "collected_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "agent_metrics_agent_id_idempotency_key_key" ON "agent_metrics"("agent_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "agents_status_last_heartbeat_at_idx" ON "agents"("status", "last_heartbeat_at");

-- Partial unique index: guarantee at most one active offline incident per agent atomically
CREATE UNIQUE INDEX "incidents_agent_open_unique_idx"
ON "incidents"("agent_id")
WHERE ("agent_id" IS NOT NULL AND "status" IN ('OPEN', 'TRIGGERED', 'ACKNOWLEDGED'));

-- AddForeignKey
ALTER TABLE "agent_enrollment_tokens" ADD CONSTRAINT "agent_enrollment_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_credentials" ADD CONSTRAINT "agent_credentials_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_credentials" ADD CONSTRAINT "agent_credentials_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_heartbeats" ADD CONSTRAINT "agent_heartbeats_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_heartbeats" ADD CONSTRAINT "agent_heartbeats_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
