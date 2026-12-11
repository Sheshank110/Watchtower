import { PrismaClient } from '@prisma/client';

declare global {
  var __prisma: PrismaClient | undefined;
}

export const prisma =
  globalThis.__prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['error', 'warn']
        : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma;
}

const TENANT_SCOPED_MODELS = new Set<string>([
  'OrganizationMember',
  'OrganizationInvitation',
  'ApiKey',
  'AuditLog',
  'MonitorGroup',
  'Monitor',
  'MonitorCheckResult',
  'VerifiedDomain',
  'Agent',
  'AgentEnrollmentToken',
  'AgentCredential',
  'AgentHeartbeat',
  'AgentMetric',
  'HeartbeatCheck',
  'Application',
  'ApplicationHeartbeat',
  'ApplicationJob',
  'ApplicationJobExecution',
  'NetworkDevice',
  'NetworkInterface',
  'NetworkMetricSample',
  'IoTDevice',
  'IoTTelemetry',
  'SecurityEvent',
  'SecurityDetectionRule',
  'SecurityDetection',
  'Integration',
  'IntegrationExecution',
  'AlertPolicy',
  'OrgAlertRule',
  'AlertEscalationState',
  'NotificationChannel',
  'InAppNotification',
  'NotificationPreference',
  'NotificationDelivery',
  'Incident',
  'IncidentNote',
  'MaintenanceWindow',
  'Report',
  'BillingProfile',
  'Payment',
  'Invoice',
  'UsageRecord',
  'Subscription',
]);

/**
 * Creates a tenant-isolated Prisma client extension.
 * Automatically scopes queries on tenant-owned models to the given organizationId.
 */
export function createTenantPrismaClient(
  organizationId: string,
  baseClient: PrismaClient = prisma,
) {
  return baseClient.$extends({
    query: {
      $allModels: {
        async findMany({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async findFirst({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async findFirstOrThrow({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async findUnique({ model, args, query }) {
          const result = await query(args);
          if (
            result &&
            TENANT_SCOPED_MODELS.has(model) &&
            'organizationId' in result &&
            (result as { organizationId?: string | null }).organizationId !== organizationId
          ) {
            return null;
          }
          return result;
        },
        async count({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async create({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            args.data = { ...(args.data as any), organizationId };
          }
          return query(args);
        },
        async update({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            args.where = { ...(args.where as any), organizationId };
          }
          return query(args);
        },
        async updateMany({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
        async delete({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            args.where = { ...(args.where as any), organizationId };
          }
          return query(args);
        },
        async deleteMany({ model, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            args.where = { ...args.where, organizationId };
          }
          return query(args);
        },
      },
    },
  });
}

export type TenantPrismaClient = ReturnType<typeof createTenantPrismaClient>;
