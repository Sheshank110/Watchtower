import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import { CreateApiKeyDto, createApiKeySchema } from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentTenant,
  CurrentUser,
  TenantContext,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { ApiKeysService } from './api-keys.service';

@ApiTags('API Keys')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/api-keys')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Post()
  @RequirePermissions(Permissions.API_KEY_CREATE)
  @ApiOperation({ summary: 'Generate a new organization API key (raw key shown once)' })
  async createApiKey(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createApiKeySchema)) dto: CreateApiKeyDto,
    @Req() req: Request,
  ) {
    return this.apiKeysService.createApiKey({
      organizationId,
      userId: user.id,
      callerPermissions: tenant.permissions,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get()
  @RequirePermissions(Permissions.API_KEY_READ)
  @ApiOperation({ summary: 'List organization API keys (secrets redacted)' })
  async listApiKeys(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.apiKeysService.listApiKeys(organizationId);
  }

  @Post(':keyId/rotate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.API_KEY_ROTATE)
  @ApiOperation({ summary: 'Rotate an API key and revoke the previous version' })
  async rotateApiKey(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.apiKeysService.rotateApiKey({
      organizationId,
      keyId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete(':keyId')
  @RequirePermissions(Permissions.API_KEY_REVOKE)
  @ApiOperation({ summary: 'Revoke an API key immediately' })
  async revokeApiKey(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.apiKeysService.revokeApiKey({
      organizationId,
      keyId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
