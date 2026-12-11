import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateNotificationChannelDto,
  createNotificationChannelSchema,
  PaginationQueryDto,
  paginationQuerySchema,
  UpdateNotificationPreferenceDto,
  updateNotificationPreferenceSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimit } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications & Channels')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('notifications')
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'List in-app notifications and unread count for active user in organization' })
  async listInApp(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const res = await this.notificationsService.listInAppNotifications(
      organizationId,
      user.id,
      query.page,
      query.limit,
    );
    return {
      success: true,
      data: { notifications: res.notifications, unreadCount: res.unreadCount },
      meta: res.meta,
    };
  }

  @Post('notifications/:notificationId/read')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'Mark an in-app notification as read' })
  async markRead(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('notificationId', ParseUUIDPipe) notificationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ) {
    return this.notificationsService.markNotificationRead(
      organizationId,
      user.id,
      notificationId,
    );
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'Mark all unread in-app notifications read' })
  async markAllRead(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ) {
    return this.notificationsService.markAllRead(organizationId, user.id);
  }

  @Get('notification-preferences')
  @RequirePermissions(Permissions.ORG_READ)
  @ApiOperation({ summary: 'Get notification channel preferences for user in organization' })
  async getPreferences(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ) {
    return this.notificationsService.getPreferences(organizationId, user.id);
  }

  @Patch('notification-preferences')
  @RequirePermissions(Permissions.ORG_READ)
  @ApiOperation({ summary: 'Update notification channel and severity preferences' })
  async updatePreferences(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateNotificationPreferenceSchema))
    dto: UpdateNotificationPreferenceDto,
  ) {
    return this.notificationsService.updatePreferences(organizationId, user.id, dto);
  }

  @Get('notification-channels')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List notification destinations (credentials and secrets redacted)' })
  async listChannels(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.notificationsService.listChannels(organizationId);
  }

  @Post('notification-channels')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Create Email, Telegram, or signed Webhook notification channel' })
  async createChannel(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createNotificationChannelSchema))
    dto: CreateNotificationChannelDto,
    @Req() req: Request,
  ) {
    return this.notificationsService.createChannel({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('notification-channels/:channelId/test')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Send a live or fixture test message through a notification channel' })
  async testChannel(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ) {
    return this.notificationsService.testChannel({
      organizationId,
      channelId,
      userId: user.id,
    });
  }

  @Post('notification-channels/:channelId/rotate-secret')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Rotate HMAC signing secret for a Webhook notification channel' })
  async rotateWebhookSecret(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.notificationsService.rotateWebhookSecret({
      organizationId,
      channelId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete('notification-channels/:channelId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Delete a notification channel' })
  async deleteChannel(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.notificationsService.deleteChannel({
      organizationId,
      channelId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('notification-deliveries')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List notification delivery attempts and HTTP status logs' })
  async listDeliveries(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const res = await this.notificationsService.listDeliveries(
      organizationId,
      query.page,
      query.limit,
    );
    return { success: true, data: res.deliveries, meta: res.meta };
  }
}
