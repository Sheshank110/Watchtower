-- DropIndex
DROP INDEX "monitor_check_results_organization_id_created_at_idx";

-- AlterTable
ALTER TABLE "incidents" ADD COLUMN     "last_observed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "trigger_check_id" UUID,
ALTER COLUMN "status" SET DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "monitor_check_results" ADD COLUMN     "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "error_code" VARCHAR(100),
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "outcome" "CheckOutcome" NOT NULL DEFAULT 'SUCCESS';

-- AlterTable
ALTER TABLE "monitors" ADD COLUMN     "authorized_target_confirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "consecutive_successes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "created_by_user_id" UUID,
ADD COLUMN     "dns_record_type" "DnsRecordType",
ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "expected_dns_values" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "expected_status_codes" INTEGER[] DEFAULT ARRAY[200]::INTEGER[],
ADD COLUMN     "failure_threshold" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "follow_redirects" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "next_run_at" TIMESTAMP(3),
ADD COLUMN     "recovery_threshold" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "ssl_expiry_warning_days" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "timeout_ms" INTEGER NOT NULL DEFAULT 10000;

-- AlterTable
ALTER TABLE "ssl_certificates" ADD COLUMN     "hostname_valid" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "verified_domains" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "domain" VARCHAR(255) NOT NULL,
    "txt_record_name" VARCHAR(255) NOT NULL,
    "verification_token" VARCHAR(128) NOT NULL,
    "status" "DomainVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_at" TIMESTAMP(3),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verified_domains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "verified_domains_organization_id_status_idx" ON "verified_domains"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "verified_domains_organization_id_domain_key" ON "verified_domains"("organization_id", "domain");

-- CreateIndex
CREATE INDEX "incidents_monitor_id_status_idx" ON "incidents"("monitor_id", "status");

-- Partial unique index: guarantee at most one active incident per monitor atomically
CREATE UNIQUE INDEX "incidents_monitor_open_unique_idx"
ON "incidents"("monitor_id")
WHERE ("monitor_id" IS NOT NULL AND "status" IN ('OPEN', 'TRIGGERED', 'ACKNOWLEDGED'));

-- CreateIndex
CREATE INDEX "monitor_check_results_monitor_id_checked_at_idx" ON "monitor_check_results"("monitor_id", "checked_at" DESC);

-- CreateIndex
CREATE INDEX "monitor_check_results_organization_id_checked_at_idx" ON "monitor_check_results"("organization_id", "checked_at" DESC);

-- CreateIndex
CREATE INDEX "monitors_enabled_deleted_at_idx" ON "monitors"("enabled", "deleted_at");

-- AddForeignKey
ALTER TABLE "verified_domains" ADD CONSTRAINT "verified_domains_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
