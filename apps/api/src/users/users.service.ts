import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ErrorCodes } from '@watchtower/shared';
import { ChangePasswordDto, UpdateProfileDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { AuthService, RequestMeta } from '../auth/auth.service';
import { hashPassword, verifyPassword } from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { SessionsService } from '../sessions/sessions.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly sessionsService: SessionsService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'User account not found.',
      });
    }

    const organizations = await this.authService.getUserOrganizations(userId);
    return {
      user: this.authService.toUserDto(user),
      organizations,
    };
  }

  async updateMe(userId: string, dto: UpdateProfileDto, meta: RequestMeta) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { fullName: dto.fullName },
    });

    await this.auditService.log({
      userId,
      action: 'user.profile_updated',
      entity: 'User',
      entityId: userId,
      metadata: { fullName: dto.fullName },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.authService.toUserDto(updated);
  }

  async changePassword(
    userId: string,
    currentSessionId: string | undefined,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'User not found.',
      });
    }

    const currentValid = await verifyPassword(
      user.passwordHash,
      dto.currentPassword,
    );
    if (!currentValid) {
      throw new UnauthorizedException({
        error: ErrorCodes.INVALID_CREDENTIALS,
        message: 'Current password is incorrect.',
      });
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException({
        error: ErrorCodes.BAD_REQUEST,
        message: 'New password must be different from your current password.',
      });
    }

    const newPasswordHash = await hashPassword(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: newPasswordHash,
          passwordChangedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          userId,
          action: 'user.password_changed',
          entity: 'User',
          entityId: userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    // Revoke all other sessions
    const revokedOthers = await this.sessionsService.revokeAllUserSessions(
      userId,
      currentSessionId,
      'PASSWORD_CHANGED',
    );

    await this.emailService.sendSecurityAlertEmail({
      to: user.email,
      fullName: user.fullName,
      eventTitle: 'Password Updated',
      details: `Your Watchtower password was changed. ${revokedOthers} other active session(s) were signed out.`,
    });

    return { updated: true, revokedOtherSessions: revokedOthers };
  }
}
