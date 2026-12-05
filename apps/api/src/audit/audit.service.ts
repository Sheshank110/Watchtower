import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@watchtower/database';
import { AuditLogDto } from '@watchtower/shared';
import { PrismaService } from '../database/prisma.service';

export interface AuditLogInput {
  organizationId?: string | null;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordHash',
  'newPassword',
  'currentPassword',
  'token',
  'refreshToken',
  'accessToken',
  'rawKey',
  'keyHash',
  'secret',
]);

function sanitizeMetadata(
  metadata?: Record<string, unknown> | null,
): Prisma.InputJsonValue | undefined {
  if (!metadata) return undefined;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (REDACTED_KEYS.has(key)) {
      cleaned[key] = '[REDACTED]';
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned as Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(
    input: AuditLogInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          organizationId: input.organizationId ?? null,
          userId: input.userId ?? null,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          metadata: sanitizeMetadata(input.metadata),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to persist audit log (${input.action}): ${(error as Error).message}`,
      );
    }
  }

  async findOrganizationLogs(params: {
    organizationId: string;
    page: number;
    limit: number;
  }): Promise<{ logs: AuditLogDto[]; total: number }> {
    const skip = (params.page - 1) * params.limit;
    const [records, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { organizationId: params.organizationId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.limit,
        include: {
          user: {
            select: {
              fullName: true,
              email: true,
            },
          },
        },
      }),
      this.prisma.auditLog.count({
        where: { organizationId: params.organizationId },
      }),
    ]);

    return {
      logs: records.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        userId: row.userId,
        actorName: row.user?.fullName ?? null,
        actorEmail: row.user?.email ?? null,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        metadata: (row.metadata as Record<string, unknown> | null) ?? null,
        ipAddress: row.ipAddress,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
    };
  }
}
