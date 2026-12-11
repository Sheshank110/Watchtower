-- CreateEnum
CREATE TYPE "ApplicationEnvironment" AS ENUM ('DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "ApplicationHealthStatus" AS ENUM ('PENDING', 'HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "JobRunStatus" AS ENUM ('STARTED', 'COMPLETED', 'FAILED', 'MISSED', 'TIMED_OUT');

-- CreateEnum
CREATE TYPE "NetworkDeviceType" AS ENUM ('ROUTER', 'SWITCH', 'FIREWALL', 'ACCESS_POINT', 'SERVER', 'OTHER');

-- CreateEnum
CREATE TYPE "SnmpSecurityLevel" AS ENUM ('NO_AUTH_NO_PRIV', 'AUTH_NO_PRIV', 'AUTH_PRIV');

-- CreateEnum
CREATE TYPE "SnmpAuthProtocol" AS ENUM ('MD5', 'SHA', 'SHA256', 'SHA512');

-- CreateEnum
CREATE TYPE "SnmpPrivProtocol" AS ENUM ('DES', 'AES');

-- CreateEnum
CREATE TYPE "SecuritySeverity" AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SecurityEventCategory" AS ENUM ('AUTHENTICATION', 'AGENT', 'APPLICATION', 'INTEGRATION', 'ORGANIZATION', 'SERVICE', 'NETWORK');

-- CreateEnum
CREATE TYPE "SecurityEventStatus" AS ENUM ('NEW', 'PROCESSED', 'ALERTED', 'IGNORED');

-- CreateEnum
CREATE TYPE "IoTProtocol" AS ENUM ('HTTPS_PUSH', 'MQTT', 'HTTP_POLL', 'MODBUS_TCP');

-- CreateEnum
CREATE TYPE "EquipmentCategory" AS ENUM ('IP_CAMERA', 'UPS_POWER', 'ENV_SENSOR', 'INDUSTRIAL', 'SMART_DEVICE', 'OTHER');

-- CreateEnum
CREATE TYPE "IntegrationCategory" AS ENUM ('CLOUD', 'SECURITY', 'NETWORK', 'CAMERA', 'EQUIPMENT', 'IOT', 'WEBHOOK_FIXTURE');

-- CreateEnum
CREATE TYPE "IntegrationHealthStatus" AS ENUM ('UNVERIFIED', 'HEALTHY', 'DEGRADED', 'ERROR', 'DISABLED');

-- DropIndex
DROP INDEX "iot_devices_organization_id_idx";

-- DropIndex
DROP INDEX "iot_telemetry_device_id_created_at_idx";

-- DropIndex
DROP INDEX "network_devices_organization_id_idx";

-- DropIndex
DROP INDEX "security_events_organization_id_created_at_idx";

-- AlterTable
ALTER TABLE "incidents" ADD COLUMN     "application_id" UUID,
ADD COLUMN     "integration_id" UUID,
ADD COLUMN     "iot_device_id" UUID,
ADD COLUMN     "network_device_id" UUID,
ADD COLUMN     "security_detection_id" UUID;

-- AlterTable
ALTER TABLE "iot_devices" ADD COLUMN     "category" "EquipmentCategory" NOT NULL DEFAULT 'ENV_SENSOR',
ADD COLUMN     "credential_enc" TEXT,
ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "device_key_prefix" VARCHAR(24) NOT NULL DEFAULT 'wt_iot_',
ADD COLUMN     "device_secret_hash" VARCHAR(255),
ADD COLUMN     "endpoint_url" TEXT,
ADD COLUMN     "metadata_json" JSONB,
ADD COLUMN     "mqtt_topic" VARCHAR(255),
ADD COLUMN     "protocol" "IoTProtocol" NOT NULL DEFAULT 'HTTPS_PUSH',
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "is_online" SET DEFAULT false;

-- AlterTable
ALTER TABLE "iot_telemetry" ADD COLUMN     "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "network_devices" ADD COLUMN     "authorized_device_confirmed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "device_type" "NetworkDeviceType" NOT NULL DEFAULT 'SWITCH',
ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "model" VARCHAR(80),
ADD COLUMN     "poll_interval_seconds" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "snmp_auth_pass_enc" TEXT,
ADD COLUMN     "snmp_auth_protocol" "SnmpAuthProtocol",
ADD COLUMN     "snmp_priv_pass_enc" TEXT,
ADD COLUMN     "snmp_priv_protocol" "SnmpPrivProtocol",
ADD COLUMN     "snmp_security_level" "SnmpSecurityLevel",
ADD COLUMN     "snmp_username_enc" TEXT,
ADD COLUMN     "sys_object_id" VARCHAR(150),
ADD COLUMN     "sys_uptime_seconds" INTEGER,
ADD COLUMN     "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "vendor" VARCHAR(80),
ALTER COLUMN "ip_address" SET DATA TYPE VARCHAR(253),
ALTER COLUMN "snmp_version" SET DEFAULT 'v3';

-- AlterTable
ALTER TABLE "security_events" ADD COLUMN     "category" "SecurityEventCategory" NOT NULL DEFAULT 'AUTHENTICATION',
ADD COLUMN     "dedupe_key" VARCHAR(128),
ADD COLUMN     "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "processing_status" "SecurityEventStatus" NOT NULL DEFAULT 'PROCESSED',
ADD COLUMN     "related_user_id" UUID,
ADD COLUMN     "source" VARCHAR(80) NOT NULL DEFAULT 'watchtower';

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "environment" "ApplicationEnvironment" NOT NULL DEFAULT 'PRODUCTION',
    "version" VARCHAR(50),
    "health_status" "ApplicationHealthStatus" NOT NULL DEFAULT 'PENDING',
    "api_key_prefix" VARCHAR(24) NOT NULL,
    "api_key_hash" VARCHAR(255) NOT NULL,
    "heartbeat_interval_seconds" INTEGER NOT NULL DEFAULT 60,
    "failure_threshold" INTEGER NOT NULL DEFAULT 3,
    "missed_heartbeat_count" INTEGER NOT NULL DEFAULT 0,
    "uptime_percent" DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    "last_heartbeat_at" TIMESTAMP(3),
    "metadata_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_heartbeats" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "status" "ApplicationHealthStatus" NOT NULL,
    "version" VARCHAR(50),
    "metadata_json" JSONB,
    "ip_address" VARCHAR(45),
    "reported_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "job_key" VARCHAR(120) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "category" VARCHAR(60) NOT NULL DEFAULT 'background-job',
    "expected_interval_seconds" INTEGER,
    "max_duration_ms" INTEGER,
    "failure_threshold" INTEGER NOT NULL DEFAULT 2,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "status" "JobRunStatus" NOT NULL DEFAULT 'COMPLETED',
    "last_started_at" TIMESTAMP(3),
    "last_completed_at" TIMESTAMP(3),
    "last_failed_at" TIMESTAMP(3),
    "last_duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_job_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "status" "JobRunStatus" NOT NULL,
    "duration_ms" INTEGER,
    "error_message" TEXT,
    "metadata_json" JSONB,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "application_job_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_interfaces" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "if_index" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "admin_status" VARCHAR(20) NOT NULL DEFAULT 'up',
    "oper_status" VARCHAR(20) NOT NULL DEFAULT 'up',
    "speed_mbps" INTEGER,
    "in_octets" BIGINT NOT NULL DEFAULT 0,
    "out_octets" BIGINT NOT NULL DEFAULT 0,
    "in_errors" INTEGER NOT NULL DEFAULT 0,
    "out_errors" INTEGER NOT NULL DEFAULT 0,
    "in_discards" INTEGER NOT NULL DEFAULT 0,
    "out_discards" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "network_interfaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_metric_samples" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "is_available" BOOLEAN NOT NULL,
    "uptime_seconds" INTEGER,
    "cpu_percent" DOUBLE PRECISION,
    "memory_percent" DOUBLE PRECISION,
    "response_time_ms" INTEGER NOT NULL,
    "interfaces_summary_json" JSONB NOT NULL DEFAULT '[]',
    "error_message" TEXT,
    "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "network_metric_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_detection_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "rule_key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "category" "SecurityEventCategory" NOT NULL,
    "severity" "SecuritySeverity" NOT NULL DEFAULT 'HIGH',
    "threshold" INTEGER NOT NULL DEFAULT 5,
    "window_seconds" INTEGER NOT NULL DEFAULT 300,
    "cooldown_seconds" INTEGER NOT NULL DEFAULT 900,
    "conditions_json" JSONB NOT NULL DEFAULT '{}',
    "last_triggered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_detection_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_detections" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "severity" "SecuritySeverity" NOT NULL DEFAULT 'HIGH',
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "event_count" INTEGER NOT NULL DEFAULT 1,
    "last_event_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cooldown_until" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "metadata_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_detections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "vendor" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" "IntegrationCategory" NOT NULL,
    "auth_method" VARCHAR(32) NOT NULL DEFAULT 'NONE',
    "config_json" JSONB NOT NULL DEFAULT '{}',
    "credential_enc" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_test_fixture" BOOLEAN NOT NULL DEFAULT false,
    "health_status" "IntegrationHealthStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "last_sync_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "status" VARCHAR(30) NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "summary" TEXT,
    "error_message" TEXT,
    "executed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "applications_api_key_hash_key" ON "applications"("api_key_hash");

-- CreateIndex
CREATE INDEX "applications_organization_id_health_status_idx" ON "applications"("organization_id", "health_status");

-- CreateIndex
CREATE INDEX "applications_health_status_last_heartbeat_at_idx" ON "applications"("health_status", "last_heartbeat_at");

-- CreateIndex
CREATE INDEX "application_heartbeats_application_id_reported_at_idx" ON "application_heartbeats"("application_id", "reported_at" DESC);

-- CreateIndex
CREATE INDEX "application_heartbeats_organization_id_reported_at_idx" ON "application_heartbeats"("organization_id", "reported_at" DESC);

-- CreateIndex
CREATE INDEX "application_jobs_organization_id_status_idx" ON "application_jobs"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "application_jobs_application_id_job_key_key" ON "application_jobs"("application_id", "job_key");

-- CreateIndex
CREATE INDEX "application_job_executions_job_id_started_at_idx" ON "application_job_executions"("job_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "application_job_executions_organization_id_started_at_idx" ON "application_job_executions"("organization_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "network_interfaces_organization_id_device_id_idx" ON "network_interfaces"("organization_id", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "network_interfaces_device_id_if_index_key" ON "network_interfaces"("device_id", "if_index");

-- CreateIndex
CREATE INDEX "network_metric_samples_device_id_collected_at_idx" ON "network_metric_samples"("device_id", "collected_at" DESC);

-- CreateIndex
CREATE INDEX "network_metric_samples_organization_id_collected_at_idx" ON "network_metric_samples"("organization_id", "collected_at" DESC);

-- CreateIndex
CREATE INDEX "security_detection_rules_organization_id_enabled_idx" ON "security_detection_rules"("organization_id", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "security_detection_rules_organization_id_rule_key_key" ON "security_detection_rules"("organization_id", "rule_key");

-- CreateIndex
CREATE INDEX "security_detections_organization_id_status_idx" ON "security_detections"("organization_id", "status");

-- CreateIndex
CREATE INDEX "security_detections_rule_id_status_idx" ON "security_detections"("rule_id", "status");

-- CreateIndex
CREATE INDEX "integrations_organization_id_category_idx" ON "integrations"("organization_id", "category");

-- CreateIndex
CREATE INDEX "integration_executions_integration_id_executed_at_idx" ON "integration_executions"("integration_id", "executed_at" DESC);

-- CreateIndex
CREATE INDEX "incidents_application_id_status_idx" ON "incidents"("application_id", "status");

-- CreateIndex
CREATE INDEX "incidents_network_device_id_status_idx" ON "incidents"("network_device_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "iot_devices_device_secret_hash_key" ON "iot_devices"("device_secret_hash");

-- CreateIndex
CREATE INDEX "iot_devices_organization_id_category_idx" ON "iot_devices"("organization_id", "category");

-- CreateIndex
CREATE INDEX "iot_telemetry_device_id_collected_at_idx" ON "iot_telemetry"("device_id", "collected_at" DESC);

-- CreateIndex
CREATE INDEX "iot_telemetry_organization_id_collected_at_idx" ON "iot_telemetry"("organization_id", "collected_at" DESC);

-- CreateIndex
CREATE INDEX "network_devices_organization_id_enabled_idx" ON "network_devices"("organization_id", "enabled");

-- CreateIndex
CREATE INDEX "security_events_organization_id_occurred_at_idx" ON "security_events"("organization_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "security_events_organization_id_category_occurred_at_idx" ON "security_events"("organization_id", "category", "occurred_at" DESC);

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_heartbeats" ADD CONSTRAINT "application_heartbeats_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_jobs" ADD CONSTRAINT "application_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_jobs" ADD CONSTRAINT "application_jobs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_job_executions" ADD CONSTRAINT "application_job_executions_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "application_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_interfaces" ADD CONSTRAINT "network_interfaces_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "network_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_metric_samples" ADD CONSTRAINT "network_metric_samples_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_metric_samples" ADD CONSTRAINT "network_metric_samples_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "network_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_detection_rules" ADD CONSTRAINT "security_detection_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_detections" ADD CONSTRAINT "security_detections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_detections" ADD CONSTRAINT "security_detections_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "security_detection_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_executions" ADD CONSTRAINT "integration_executions_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_network_device_id_fkey" FOREIGN KEY ("network_device_id") REFERENCES "network_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_iot_device_id_fkey" FOREIGN KEY ("iot_device_id") REFERENCES "iot_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_security_detection_id_fkey" FOREIGN KEY ("security_detection_id") REFERENCES "security_detections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

