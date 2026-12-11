import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AgentCredentialStatus,
  AgentStatus,
  Prisma,
} from '@watchtower/database';
import {
  AgentEnrolledResponseDto,
  AgentEnrollmentTokenDto,
  CreatedAgentEnrollmentTokenDto,
  DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_AGENT_METRICS_INTERVAL_SECONDS,
  DEFAULT_AGENT_MISSED_HEARTBEAT_THRESHOLD,
  ErrorCodes,
} from '@watchtower/shared';
import {
  AgentEnrollDto,
  CreateAgentEnrollmentTokenDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { generateBase62, sha256Hash } from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';

export interface RequestAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapTokenToDto(record: {
  id: string;
  organizationId: string;
  name: string;
  tokenPrefix: string;
  maxUses: number;
  usedCount: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}): AgentEnrollmentTokenDto {
  const now = new Date();
  return {
    id: record.id,
    organizationId: record.organizationId,
    name: record.name,
    tokenPrefix: record.tokenPrefix,
    maxUses: record.maxUses,
    usedCount: record.usedCount,
    expiresAt: record.expiresAt.toISOString(),
    revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    isExpired: record.expiresAt <= now,
    isRevoked: Boolean(record.revokedAt),
    isExhausted: record.usedCount >= record.maxUses,
  };
}

@Injectable()
export class AgentEnrollmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly entitlements?: EntitlementsService,
  ) {}

  async createEnrollmentToken(params: {
    organizationId: string;
    userId: string;
    dto: CreateAgentEnrollmentTokenDto;
    meta: RequestAuditMeta;
  }): Promise<CreatedAgentEnrollmentTokenDto> {
    const { organizationId, userId, dto, meta } = params;
    const rawToken = `wt_enr_${generateBase62(40)}`;
    const tokenPrefix = rawToken.slice(0, 16);
    const tokenHash = sha256Hash(rawToken);
    const expiresAt = new Date(Date.now() + dto.expiresInMinutes * 60_000);

    const created = await this.prisma.forTenant(organizationId).agentEnrollmentToken.create({
      data: {
        organizationId,
        name: dto.name,
        tokenPrefix,
        tokenHash,
        maxUses: dto.maxUses,
        usedCount: 0,
        expiresAt,
        createdByUserId: userId,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'AGENT_ENROLLMENT_TOKEN_CREATED',
      entity: 'AgentEnrollmentToken',
      entityId: created.id,
      metadata: {
        name: created.name,
        tokenPrefix,
        maxUses: created.maxUses,
        expiresAt: created.expiresAt.toISOString(),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      token: mapTokenToDto(created),
      rawToken,
    };
  }

  async listEnrollmentTokens(organizationId: string): Promise<AgentEnrollmentTokenDto[]> {
    const tokens = await this.prisma.forTenant(organizationId).agentEnrollmentToken.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return tokens.map(mapTokenToDto);
  }

  async revokeEnrollmentToken(params: {
    organizationId: string;
    tokenId: string;
    userId: string;
    meta: RequestAuditMeta;
  }): Promise<AgentEnrollmentTokenDto> {
    const { organizationId, tokenId, userId, meta } = params;
    const existing = await this.prisma.forTenant(organizationId).agentEnrollmentToken.findFirst({
      where: { id: tokenId, organizationId },
    });

    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Enrollment token not found in this organization',
      });
    }

    const updated = await this.prisma.agentEnrollmentToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: existing.revokedAt ?? new Date(),
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'AGENT_ENROLLMENT_TOKEN_REVOKED',
      entity: 'AgentEnrollmentToken',
      entityId: existing.id,
      metadata: { tokenPrefix: existing.tokenPrefix },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return mapTokenToDto(updated);
  }

  async enrollAgent(params: {
    dto: AgentEnrollDto;
    meta: RequestAuditMeta;
  }): Promise<AgentEnrolledResponseDto> {
    const { dto, meta } = params;
    const tokenHash = sha256Hash(dto.enrollmentToken.trim());
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const tokenRecord = await tx.agentEnrollmentToken.findUnique({
        where: { tokenHash },
      });

      if (!tokenRecord) {
        throw new UnauthorizedException({
          code: ErrorCodes.AGENT_ENROLLMENT_INVALID,
          message: 'Invalid agent enrollment token',
        });
      }

      if (tokenRecord.revokedAt) {
        throw new UnauthorizedException({
          code: ErrorCodes.AGENT_ENROLLMENT_INVALID,
          message: 'Agent enrollment token has been revoked',
        });
      }

      if (tokenRecord.expiresAt <= now) {
        throw new UnauthorizedException({
          code: ErrorCodes.AGENT_ENROLLMENT_EXPIRED,
          message: 'Agent enrollment token has expired',
        });
      }

      if (tokenRecord.usedCount >= tokenRecord.maxUses) {
        throw new ConflictException({
          code: ErrorCodes.AGENT_ENROLLMENT_EXHAUSTED,
          message: 'Enrollment token has already reached its usage limit',
        });
      }

      await this.entitlements?.assertQuotaAvailable(
        tokenRecord.organizationId,
        'agent',
      );

      // Atomic compare-and-swap consume via native Prisma eliminates concurrency races and raw SQL timezone drift
      const nextUsedCount = tokenRecord.usedCount + 1;
      const claimed = await tx.agentEnrollmentToken.updateMany({
        where: {
          id: tokenRecord.id,
          revokedAt: null,
          expiresAt: { gt: now },
          usedCount: tokenRecord.usedCount,
        },
        data: {
          usedCount: { increment: 1 },
          isUsed: nextUsedCount >= tokenRecord.maxUses,
        },
      });

      if (claimed.count === 0) {
        throw new ConflictException({
          code: ErrorCodes.AGENT_ENROLLMENT_EXHAUSTED,
          message: 'Enrollment token has already reached its usage limit',
        });
      }

      const rawCredential = `wt_agt_${generateBase62(44)}`;
      const keyPrefix = rawCredential.slice(0, 16);
      const credentialHash = sha256Hash(rawCredential);

      const agent = await tx.agent.create({
        data: {
          organizationId: tokenRecord.organizationId,
          hostname: dto.hostname,
          platform: dto.platform,
          osDistro: dto.osDistro,
          osRelease: dto.osRelease,
          architecture: dto.architecture,
          manufacturer: dto.manufacturer ?? null,
          deviceModel: dto.deviceModel ?? null,
          cpuModel: dto.cpuModel ?? null,
          cpuCores: dto.cpuCores,
          totalMemoryBytes: BigInt(dto.totalMemoryBytes),
          diskSummaryJson: dto.diskSummary as unknown as Prisma.InputJsonValue,
          agentVersion: dto.agentVersion,
          status: AgentStatus.PENDING,
          heartbeatIntervalSeconds: DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS,
          metricsIntervalSeconds: DEFAULT_AGENT_METRICS_INTERVAL_SECONDS,
          missedHeartbeatThreshold: DEFAULT_AGENT_MISSED_HEARTBEAT_THRESHOLD,
          enrolledAt: now,
          lastSuccessfulCommunicationAt: now,
          ipAddress: meta.ipAddress ?? null,
        },
      });

      await tx.agentCredential.create({
        data: {
          organizationId: tokenRecord.organizationId,
          agentId: agent.id,
          keyPrefix,
          credentialHash,
          status: AgentCredentialStatus.ACTIVE,
        },
      });

      await this.auditService.log(
        {
          organizationId: tokenRecord.organizationId,
          userId: null,
          action: 'AGENT_ENROLLED',
          entity: 'Agent',
          entityId: agent.id,
          metadata: {
            hostname: agent.hostname,
            platform: agent.platform,
            agentVersion: agent.agentVersion,
            credentialPrefix: keyPrefix,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return {
        agentId: agent.id,
        organizationId: agent.organizationId,
        agentCredential: rawCredential,
        credentialPrefix: keyPrefix,
        heartbeatIntervalSeconds: agent.heartbeatIntervalSeconds,
        metricsIntervalSeconds: agent.metricsIntervalSeconds,
        missedHeartbeatThreshold: agent.missedHeartbeatThreshold,
      };
    });
  }
}
