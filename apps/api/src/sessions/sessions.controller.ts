import {
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@watchtower/shared';
import { AuditService } from '../audit/audit.service';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { SessionsService } from './sessions.service';

@ApiTags('Sessions')
@ApiBearerAuth('JWT-auth')
@Controller('sessions')
@UseGuards(AuthGuard)
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List active sessions for the authenticated user' })
  async listMySessions(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.sessionsService.listActiveSessions(user.id, user.sessionId);
  }

  @Delete(':sessionId')
  @ApiOperation({ summary: 'Revoke a specific active session' })
  async revokeMySession(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    const revoked = await this.sessionsService.revokeSession(sessionId, user.id);
    if (!revoked) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Active session not found.',
      });
    }

    await this.auditService.log({
      userId: user.id,
      action: 'session.revoked',
      entity: 'UserSession',
      entityId: sessionId,
    });

    return { revoked: true, sessionId };
  }
}
