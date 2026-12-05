import * as crypto from 'crypto';
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ErrorCodes, UserSessionDto } from '@watchtower/shared';
import { AuditService } from '../audit/audit.service';
import {
  generateSecureToken,
  sha256Hash,
} from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  async createSession(params: {
    userId: string;
    ipAddress?: string;
    userAgent?: string;
    tokenFamily?: string;
    generation?: number;
  }) {
    const rawRefreshToken = generateSecureToken(48);
    const refreshTokenHash = sha256Hash(rawRefreshToken);
    const expiresAt = new Date(
      Date.now() + this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );

    const session = await this.prisma.userSession.create({
      data: {
        userId: params.userId,
        refreshTokenHash,
        tokenFamily: params.tokenFamily ?? crypto.randomUUID(),
        generation: params.generation ?? 1,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
        expiresAt,
      },
    });

    return { session, rawRefreshToken };
  }

  async rotateRefreshToken(params: {
    rawRefreshToken: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const tokenHash = sha256Hash(params.rawRefreshToken);
    const existing = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Invalid refresh token.',
      });
    }

    // Reuse detection: token was already rotated or revoked
    if (existing.revokedAt) {
      if (existing.revokedReason === 'ROTATED') {
        await this.prisma.userSession.updateMany({
          where: {
            tokenFamily: existing.tokenFamily,
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
            revokedReason: 'TOKEN_REUSE_DETECTED',
          },
        });

        await this.auditService.log({
          userId: existing.userId,
          action: 'auth.refresh_token_reuse_detected',
          entity: 'UserSession',
          entityId: existing.id,
          metadata: { tokenFamily: existing.tokenFamily },
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        await this.emailService.sendSecurityAlertEmail({
          to: existing.user.email,
          fullName: existing.user.fullName,
          eventTitle: 'Suspicious Session Activity Detected',
          details:
            'A previously used session refresh token was replayed. For your protection, the associated session family has been terminated.',
        });

        throw new UnauthorizedException({
          error: ErrorCodes.TOKEN_REUSE_DETECTED,
          message:
            'Refresh token reuse detected. Associated sessions have been revoked.',
        });
      }

      throw new UnauthorizedException({
        error: ErrorCodes.SESSION_REVOKED,
        message: 'Session has been revoked.',
      });
    }

    if (existing.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        error: ErrorCodes.TOKEN_EXPIRED,
        message: 'Refresh token has expired. Please sign in again.',
      });
    }

    if (!existing.user.isActive || existing.user.deletedAt) {
      throw new UnauthorizedException({
        error: ErrorCodes.ACCOUNT_DISABLED,
        message: 'User account is disabled.',
      });
    }

    const rawRefreshToken = generateSecureToken(48);
    const nextRefreshTokenHash = sha256Hash(rawRefreshToken);
    const expiresAt = new Date(
      Date.now() + this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );

    const nextSession = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.userSession.updateMany({
        where: {
          id: existing.id,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
          revokedReason: 'ROTATED',
        },
      });

      if (updated.count === 0) {
        throw new UnauthorizedException({
          error: ErrorCodes.TOKEN_REUSE_DETECTED,
          message: 'Refresh token was already consumed.',
        });
      }

      return tx.userSession.create({
        data: {
          userId: existing.userId,
          refreshTokenHash: nextRefreshTokenHash,
          tokenFamily: existing.tokenFamily,
          generation: existing.generation + 1,
          ipAddress: params.ipAddress ?? existing.ipAddress,
          userAgent: params.userAgent ?? existing.userAgent,
          expiresAt,
        },
      });
    });

    return {
      session: nextSession,
      rawRefreshToken,
      user: existing.user,
    };
  }

  async listActiveSessions(
    userId: string,
    currentSessionId?: string,
  ): Promise<UserSessionDto[]> {
    const sessions = await this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastActivityAt: 'desc' },
    });

    return sessions.map((s) => ({
      id: s.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      lastActivityAt: s.lastActivityAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSession(
    sessionId: string,
    userId: string,
    reason = 'USER_REVOKED',
  ): Promise<boolean> {
    const res = await this.prisma.userSession.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
        revokedReason: reason,
      },
    });
    return res.count > 0;
  }

  async revokeAllUserSessions(
    userId: string,
    exceptSessionId?: string,
    reason = 'LOGOUT_ALL',
  ): Promise<number> {
    const res = await this.prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: {
        revokedAt: new Date(),
        revokedReason: reason,
      },
    });
    return res.count;
  }
}
