import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApiKeyDto,
  CreatedApiKeyDto,
  ErrorCodes,
  PermissionCode,
} from '@watchtower/shared';
import { CreateApiKeyDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../auth/auth.service';
import { generateApiKeyPair } from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async createApiKey(params: {
    organizationId: string;
    userId: string;
    callerPermissions: readonly PermissionCode[];
    dto: CreateApiKeyDto;
    meta: RequestMeta;
  }): Promise<CreatedApiKeyDto> {
    const { organizationId, userId, callerPermissions, dto, meta } = params;

    const unauthorizedScopes = dto.scopes.filter(
      (s) => !callerPermissions.includes(s as PermissionCode),
    );
    if (unauthorizedScopes.length > 0) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: `Cannot assign scopes exceeding your permissions: ${unauthorizedScopes.join(', ')}`,
      });
    }

    let expiresAt: Date | null = null;
    if (dto.expiresAt) {
      expiresAt = new Date(dto.expiresAt);
      if (expiresAt <= new Date()) {
        throw new BadRequestException({
          error: ErrorCodes.BAD_REQUEST,
          message: 'API key expiration date must be in the future.',
        });
      }
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKeyPair();

    const created = await this.prisma.apiKey.create({
      data: {
        organizationId,
        createdById: userId,
        name: dto.name,
        keyPrefix,
        keyHash,
        scopes: dto.scopes,
        expiresAt,
      },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'api_key.created',
      entity: 'ApiKey',
      entityId: created.id,
      metadata: {
        name: created.name,
        keyPrefix: created.keyPrefix,
        scopes: created.scopes,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      apiKey: this.toApiKeyDto(created),
      rawKey,
    };
  }

  async listApiKeys(organizationId: string): Promise<ApiKeyDto[]> {
    const keys = await this.prisma.apiKey.findMany({
      where: { organizationId },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return keys.map((k) => this.toApiKeyDto(k));
  }

  async rotateApiKey(params: {
    organizationId: string;
    keyId: string;
    userId: string;
    meta: RequestMeta;
  }): Promise<CreatedApiKeyDto> {
    const { organizationId, keyId, userId, meta } = params;

    const existing = await this.prisma.apiKey.findFirst({
      where: { id: keyId, organizationId },
    });

    if (!existing) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'API key not found.',
      });
    }

    if (existing.revokedAt) {
      throw new BadRequestException({
        error: ErrorCodes.BAD_REQUEST,
        message: 'Cannot rotate a revoked API key.',
      });
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKeyPair();

    const rotated = await this.prisma.$transaction(async (tx) => {
      await tx.apiKey.update({
        where: { id: existing.id },
        data: {
          revokedAt: new Date(),
          revokedById: userId,
        },
      });

      const nextKey = await tx.apiKey.create({
        data: {
          organizationId,
          createdById: userId,
          name: existing.name,
          keyPrefix,
          keyHash,
          scopes: existing.scopes,
          expiresAt: existing.expiresAt,
          rotatedFromId: existing.id,
        },
        include: {
          createdBy: {
            select: { id: true, fullName: true, email: true },
          },
        },
      });

      await this.auditService.log(
        {
          organizationId,
          userId,
          action: 'api_key.rotated',
          entity: 'ApiKey',
          entityId: nextKey.id,
          metadata: {
            rotatedFromId: existing.id,
            previousPrefix: existing.keyPrefix,
            newPrefix: nextKey.keyPrefix,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return nextKey;
    });

    return {
      apiKey: this.toApiKeyDto(rotated),
      rawKey,
    };
  }

  async revokeApiKey(params: {
    organizationId: string;
    keyId: string;
    userId: string;
    meta: RequestMeta;
  }) {
    const { organizationId, keyId, userId, meta } = params;

    const existing = await this.prisma.apiKey.findFirst({
      where: { id: keyId, organizationId },
    });

    if (!existing) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'API key not found.',
      });
    }

    if (existing.revokedAt) {
      return { revoked: true, keyId: existing.id };
    }

    await this.prisma.apiKey.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        revokedById: userId,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'api_key.revoked',
      entity: 'ApiKey',
      entityId: existing.id,
      metadata: { name: existing.name, keyPrefix: existing.keyPrefix },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { revoked: true, keyId: existing.id };
  }

  private toApiKeyDto(record: {
    id: string;
    organizationId: string;
    name: string;
    keyPrefix: string;
    scopes: string[];
    lastUsedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    createdBy: { id: string; fullName: string; email: string };
  }): ApiKeyDto {
    return {
      id: record.id,
      organizationId: record.organizationId,
      name: record.name,
      keyPrefix: record.keyPrefix,
      scopes: record.scopes,
      lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
      expiresAt: record.expiresAt?.toISOString() ?? null,
      revokedAt: record.revokedAt?.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      createdBy: record.createdBy,
    };
  }
}
