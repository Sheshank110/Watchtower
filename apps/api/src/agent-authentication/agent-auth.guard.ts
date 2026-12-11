import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AgentCredentialStatus, AgentStatus } from '@watchtower/database';
import {
  AGENT_CREDENTIAL_HEADER_NAME,
  AGENT_ID_HEADER_NAME,
  ErrorCodes,
  AgentStatus as SharedAgentStatus,
} from '@watchtower/shared';
import { Request } from 'express';
import { constantTimeEquals, sha256Hash } from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';
import { RequestWithAgent } from './agent-auth.decorator';

@Injectable()
export class AgentAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithAgent>();
    const agentId = this.extractHeader(req, AGENT_ID_HEADER_NAME);
    const rawCredential = this.extractCredential(req);

    if (!agentId || !rawCredential) {
      throw new UnauthorizedException({
        code: ErrorCodes.AGENT_CREDENTIAL_INVALID,
        message: 'Missing agent ID or credential headers',
      });
    }

    const credentialHash = sha256Hash(rawCredential);

    const credential = await this.prisma.agentCredential.findUnique({
      where: { credentialHash },
      include: {
        agent: true,
      },
    });

    if (
      !credential ||
      credential.agentId !== agentId ||
      !constantTimeEquals(credential.credentialHash, credentialHash)
    ) {
      throw new UnauthorizedException({
        code: ErrorCodes.AGENT_CREDENTIAL_INVALID,
        message: 'Invalid agent credentials',
      });
    }

    if (credential.status === AgentCredentialStatus.REVOKED || credential.revokedAt) {
      throw new UnauthorizedException({
        code: ErrorCodes.AGENT_CREDENTIAL_INVALID,
        message: 'Agent credential has been revoked',
      });
    }

    if (credential.status === AgentCredentialStatus.ROTATED) {
      throw new UnauthorizedException({
        code: ErrorCodes.AGENT_CREDENTIAL_INVALID,
        message: 'Agent credential has been rotated and is no longer active',
      });
    }

    if (credential.expiresAt && credential.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        code: ErrorCodes.TOKEN_EXPIRED,
        message: 'Agent credential has expired',
      });
    }

    const agent = credential.agent;
    if (
      !agent ||
      agent.deletedAt ||
      agent.status === AgentStatus.REVOKED ||
      agent.status === AgentStatus.SUSPENDED
    ) {
      throw new ForbiddenException({
        code: ErrorCodes.AGENT_REVOKED,
        message: 'Agent has been revoked or suspended by its organization',
      });
    }

    if (credential.organizationId !== agent.organizationId) {
      throw new ForbiddenException({
        code: ErrorCodes.TENANT_MISMATCH,
        message: 'Agent organization mismatch',
      });
    }

    // Best-effort update of credential lastUsedAt timestamp without blocking telemetry
    void this.prisma.agentCredential
      .update({
        where: { id: credential.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => undefined);

    req.agent = {
      id: agent.id,
      organizationId: agent.organizationId,
      credentialId: credential.id,
      hostname: agent.hostname,
      platform: agent.platform,
      status: agent.status as SharedAgentStatus,
    };

    return true;
  }

  private extractHeader(req: Request, name: string): string | null {
    const val = req.headers[name];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    return null;
  }

  private extractCredential(req: Request): string | null {
    const direct = this.extractHeader(req, AGENT_CREDENTIAL_HEADER_NAME);
    if (direct) return direct;

    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.startsWith('Agent ')) {
      return authHeader.slice('Agent '.length).trim();
    }
    return null;
  }
}
