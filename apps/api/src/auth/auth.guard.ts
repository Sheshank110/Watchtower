import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  API_KEY_HEADER_NAME,
  ErrorCodes,
  PlatformRole,
} from '@watchtower/shared';
import * as jwt from 'jsonwebtoken';
import {
  AuthenticatedPrincipal,
  RequestWithAuth,
} from '../common/decorators/auth-context.decorator';
import { sha256Hash } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';

interface AccessTokenPayload {
  sub: string;
  sid: string;
  email: string;
  type: 'access';
  iat?: number;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly config: AppConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();

    const apiKeyHeader = request.headers[API_KEY_HEADER_NAME];
    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
      request.user = await this.authenticateApiKey(apiKeyHeader.trim());
      return true;
    }

    const token = this.extractBearerOrCookieToken(request);
    if (!token) {
      throw new UnauthorizedException({
        error: ErrorCodes.UNAUTHORIZED,
        message: 'Authentication required.',
      });
    }

    request.user = await this.authenticateJwt(token);
    return true;
  }

  private extractBearerOrCookieToken(request: RequestWithAuth): string | null {
    const authHeader = request.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }

    const cookies = (request.cookies as Record<string, string> | undefined) ?? {};
    if (typeof cookies[ACCESS_TOKEN_COOKIE_NAME] === 'string') {
      return cookies[ACCESS_TOKEN_COOKIE_NAME];
    }

    return null;
  }

  private async authenticateJwt(token: string): Promise<AuthenticatedPrincipal> {
    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(token, this.config.jwtSecret, {
        algorithms: ['HS256'],
      }) as AccessTokenPayload;
    } catch {
      throw new UnauthorizedException({
        error: ErrorCodes.TOKEN_EXPIRED,
        message: 'Access token is invalid or expired.',
      });
    }

    if (payload.type !== 'access' || !payload.sub || !payload.sid) {
      throw new UnauthorizedException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Malformed access token.',
      });
    }

    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            platformRole: true,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date()
    ) {
      throw new UnauthorizedException({
        error: ErrorCodes.SESSION_REVOKED,
        message: 'Session is invalid or has been revoked.',
      });
    }

    if (!session.user.isActive || session.user.deletedAt) {
      throw new UnauthorizedException({
        error: ErrorCodes.ACCOUNT_DISABLED,
        message: 'User account is disabled.',
      });
    }

    // Update lastActivityAt asynchronously without blocking
    if (Date.now() - session.lastActivityAt.getTime() > 60_000) {
      void this.prisma.userSession
        .update({
          where: { id: session.id },
          data: { lastActivityAt: new Date() },
        })
        .catch(() => undefined);
    }

    return {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      platformRole: (session.user.platformRole as PlatformRole) ?? PlatformRole.USER,
      sessionId: session.id,
      authType: 'jwt',
    };
  }

  private async authenticateApiKey(rawKey: string): Promise<AuthenticatedPrincipal> {
    const keyHash = sha256Hash(rawKey);
    const apiKey = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      include: {
        organization: {
          select: { id: true, deletedAt: true },
        },
      },
    });

    if (!apiKey || apiKey.revokedAt !== null || apiKey.organization.deletedAt) {
      throw new UnauthorizedException({
        error: ErrorCodes.UNAUTHORIZED,
        message: 'Invalid or revoked API key.',
      });
    }

    if (apiKey.expiresAt && apiKey.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        error: ErrorCodes.TOKEN_EXPIRED,
        message: 'API key has expired.',
      });
    }

    void this.prisma.apiKey
      .update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => undefined);

    return {
      id: apiKey.createdById,
      authType: 'api_key',
      apiKeyId: apiKey.id,
      apiKeyOrganizationId: apiKey.organizationId,
      apiKeyScopes: apiKey.scopes,
    };
  }
}
