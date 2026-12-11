import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuthSessionResponseDto,
  EMAIL_VERIFICATION_TTL_HOURS,
  ErrorCodes,
  OrganizationDto,
  PASSWORD_RESET_TTL_MINUTES,
  PlatformRole,
  ROLE_PERMISSIONS,
  SubscriptionTier,
  UserDto,
  UserRole,
} from '@watchtower/shared';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from '@watchtower/validators';
import * as jwt from 'jsonwebtoken';
import { AuditService } from '../audit/audit.service';
import {
  generateSecureToken,
  hashPassword,
  sha256Hash,
  slugifyOrganizationName,
  verifyPassword,
} from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { SessionsService } from '../sessions/sessions.service';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly sessionsService: SessionsService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
  ) {}

  signAccessToken(params: {
    userId: string;
    sessionId: string;
    email: string;
  }): string {
    return jwt.sign(
      {
        sub: params.userId,
        sid: params.sessionId,
        email: params.email,
        type: 'access',
      },
      this.config.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: this.config.accessTokenTtlSeconds,
      },
    );
  }

  async register(
    dto: RegisterDto,
    meta: RequestMeta,
  ): Promise<{
    response: AuthSessionResponseDto;
    accessToken: string;
    rawRefreshToken: string;
  }> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existing) {
      throw new ConflictException({
        error: ErrorCodes.RESOURCE_EXISTS,
        message: 'An account with this email address already exists.',
      });
    }

    const passwordHash = await hashPassword(dto.password);
    const rawVerificationToken = generateSecureToken(32);
    const verificationTokenHash = sha256Hash(rawVerificationToken);
    const verificationExpiresAt = new Date(
      Date.now() + EMAIL_VERIFICATION_TTL_HOURS * 60 * 60 * 1000,
    );

    const { user, createdOrg } = await this.prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          fullName: dto.fullName,
          isEmailVerified: false,
        },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: newUser.id,
          tokenHash: verificationTokenHash,
          expiresAt: verificationExpiresAt,
        },
      });

      let orgRecord: {
        id: string;
        name: string;
        slug: string;
        createdAt: Date;
        updatedAt: Date;
      } | null = null;

      if (dto.organizationName) {
        const baseSlug = slugifyOrganizationName(dto.organizationName);
        const uniqueSuffix = generateSecureToken(3)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 5);
        const slug = `${baseSlug}-${uniqueSuffix || 'wt'}`;

        orgRecord = await tx.organization.create({
          data: {
            name: dto.organizationName,
            slug,
          },
        });

        await tx.organizationMember.create({
          data: {
            organizationId: orgRecord.id,
            userId: newUser.id,
            role: 'OWNER',
          },
        });

        await this.auditService.log(
          {
            organizationId: orgRecord.id,
            userId: newUser.id,
            action: 'organization.created',
            entity: 'Organization',
            entityId: orgRecord.id,
            metadata: { name: orgRecord.name, slug: orgRecord.slug },
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      }

      await this.auditService.log(
        {
          organizationId: orgRecord?.id ?? null,
          userId: newUser.id,
          action: 'auth.registered',
          entity: 'User',
          entityId: newUser.id,
          metadata: { email: newUser.email },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return { user: newUser, createdOrg: orgRecord };
    });

    await this.emailService.sendVerificationEmail({
      to: user.email,
      fullName: user.fullName,
      rawToken: rawVerificationToken,
    });

    const { session, rawRefreshToken } = await this.sessionsService.createSession({
      userId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const accessToken = this.signAccessToken({
      userId: user.id,
      sessionId: session.id,
      email: user.email,
    });

    const organizations: OrganizationDto[] = createdOrg
      ? [
          {
            id: createdOrg.id,
            name: createdOrg.name,
            slug: createdOrg.slug,
            role: UserRole.OWNER,
            permissions: ROLE_PERMISSIONS[UserRole.OWNER],
            subscriptionTier: SubscriptionTier.FREE,
            memberCount: 1,
            createdAt: createdOrg.createdAt.toISOString(),
            updatedAt: createdOrg.updatedAt.toISOString(),
          },
        ]
      : [];

    return {
      response: {
        user: this.toUserDto(user),
        organizations,
        activeOrganizationId: createdOrg?.id ?? null,
        accessToken,
      },
      accessToken,
      rawRefreshToken,
    };
  }

  async login(
    dto: LoginDto,
    meta: RequestMeta,
  ): Promise<{
    response: AuthSessionResponseDto;
    accessToken: string;
    rawRefreshToken: string;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || user.deletedAt) {
      await this.auditService.log({
        action: 'auth.login_failed',
        entity: 'User',
        metadata: { email: dto.email, reason: 'user_not_found' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        error: ErrorCodes.INVALID_CREDENTIALS,
        message: 'Invalid email or password.',
      });
    }

    if (!user.isActive) {
      throw new UnauthorizedException({
        error: ErrorCodes.ACCOUNT_DISABLED,
        message: 'This account has been disabled.',
      });
    }

    const passwordValid = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordValid) {
      await this.auditService.log({
        userId: user.id,
        action: 'auth.login_failed',
        entity: 'User',
        entityId: user.id,
        metadata: { reason: 'invalid_password' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        error: ErrorCodes.INVALID_CREDENTIALS,
        message: 'Invalid email or password.',
      });
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const { session, rawRefreshToken } = await this.sessionsService.createSession({
      userId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const accessToken = this.signAccessToken({
      userId: user.id,
      sessionId: session.id,
      email: user.email,
    });

    const organizations = await this.getUserOrganizations(user.id);

    await this.auditService.log({
      organizationId: organizations[0]?.id ?? null,
      userId: user.id,
      action: 'auth.logged_in',
      entity: 'UserSession',
      entityId: session.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      response: {
        user: this.toUserDto({ ...user, lastLoginAt: new Date() }),
        organizations,
        activeOrganizationId: organizations[0]?.id ?? null,
        accessToken,
      },
      accessToken,
      rawRefreshToken,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<{
    response: AuthSessionResponseDto;
    accessToken: string;
    rawRefreshToken: string;
  }> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        error: ErrorCodes.UNAUTHORIZED,
        message: 'Refresh token is missing.',
      });
    }

    const rotated = await this.sessionsService.rotateRefreshToken({
      rawRefreshToken,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const accessToken = this.signAccessToken({
      userId: rotated.user.id,
      sessionId: rotated.session.id,
      email: rotated.user.email,
    });

    const fullUser = await this.prisma.user.findUniqueOrThrow({
      where: { id: rotated.user.id },
    });
    const organizations = await this.getUserOrganizations(fullUser.id);

    return {
      response: {
        user: this.toUserDto(fullUser),
        organizations,
        activeOrganizationId: organizations[0]?.id ?? null,
        accessToken,
      },
      accessToken,
      rawRefreshToken: rotated.rawRefreshToken,
    };
  }

  async logout(sessionId: string | undefined, userId: string, meta: RequestMeta) {
    if (sessionId) {
      await this.sessionsService.revokeSession(sessionId, userId, 'USER_LOGOUT');
    }

    await this.auditService.log({
      userId,
      action: 'auth.logged_out',
      entity: 'UserSession',
      entityId: sessionId ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { loggedOut: true };
  }

  async logoutAll(userId: string, meta: RequestMeta) {
    const count = await this.sessionsService.revokeAllUserSessions(
      userId,
      undefined,
      'USER_LOGOUT_ALL',
    );

    await this.auditService.log({
      userId,
      action: 'auth.logged_out_all',
      entity: 'User',
      entityId: userId,
      metadata: { revokedSessions: count },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { loggedOut: true, revokedSessions: count };
  }

  async verifyEmail(rawToken: string, meta: RequestMeta) {
    const tokenHash = sha256Hash(rawToken);
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt !== null) {
      throw new BadRequestException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Verification token is invalid or has already been used.',
      });
    }

    if (record.expiresAt <= new Date()) {
      throw new BadRequestException({
        error: ErrorCodes.TOKEN_EXPIRED,
        message: 'Verification token has expired. Please request a new one.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new BadRequestException({
          error: ErrorCodes.INVALID_TOKEN,
          message: 'Verification token has already been used.',
        });
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          isEmailVerified: true,
          emailVerifiedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          userId: record.userId,
          action: 'auth.email_verified',
          entity: 'User',
          entityId: record.userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    return { verified: true };
  }

  async resendVerification(email: string, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    // Always return generic success to prevent account enumeration
    if (!user || user.deletedAt || !user.isActive || user.isEmailVerified) {
      return {
        message:
          'If an unverified account exists for that email, a verification link has been sent.',
      };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hash(rawToken);
    const expiresAt = new Date(
      Date.now() + EMAIL_VERIFICATION_TTL_HOURS * 60 * 60 * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      await this.auditService.log(
        {
          userId: user.id,
          action: 'auth.verification_resent',
          entity: 'User',
          entityId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    await this.emailService.sendVerificationEmail({
      to: user.email,
      fullName: user.fullName,
      rawToken,
    });

    return {
      message:
        'If an unverified account exists for that email, a verification link has been sent.',
    };
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    // Always return generic response to prevent account enumeration
    if (!user || user.deletedAt || !user.isActive) {
      return {
        message:
          'If an account exists for that email address, password recovery instructions have been sent.',
      };
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hash(rawToken);
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          ipAddress: meta.ipAddress ?? null,
        },
      });

      await this.auditService.log(
        {
          userId: user.id,
          action: 'auth.password_reset_requested',
          entity: 'User',
          entityId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    await this.emailService.sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      rawToken,
    });

    return {
      message:
        'If an account exists for that email address, password recovery instructions have been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta) {
    const tokenHash = sha256Hash(dto.token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt !== null) {
      throw new BadRequestException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Password reset token is invalid or has already been used.',
      });
    }

    if (record.expiresAt <= new Date()) {
      throw new BadRequestException({
        error: ErrorCodes.TOKEN_EXPIRED,
        message: 'Password reset token has expired.',
      });
    }

    const newPasswordHash = await hashPassword(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) {
        throw new BadRequestException({
          error: ErrorCodes.INVALID_TOKEN,
          message: 'Password reset token has already been used.',
        });
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          passwordChangedAt: new Date(),
        },
      });

      // Revoke all existing sessions for security
      await tx.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: {
          revokedAt: new Date(),
          revokedReason: 'PASSWORD_RESET',
        },
      });

      await this.auditService.log(
        {
          userId: record.userId,
          action: 'auth.password_reset_completed',
          entity: 'User',
          entityId: record.userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    await this.emailService.sendSecurityAlertEmail({
      to: record.user.email,
      fullName: record.user.fullName,
      eventTitle: 'Password Changed Successfully',
      details:
        'Your Watchtower password was reset and all previously active sessions were signed out.',
    });

    return { reset: true };
  }

  async getUserOrganizations(userId: string): Promise<OrganizationDto[]> {
    const memberships = await this.prisma.organizationMember.findMany({
      where: {
        userId,
        organization: { deletedAt: null },
      },
      include: {
        organization: {
          include: {
            subscription: {
              include: { plan: true },
            },
            _count: {
              select: { members: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => {
      const role = m.role as UserRole;
      return {
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
        role,
        permissions: ROLE_PERMISSIONS[role] ?? [],
        subscriptionTier:
          (m.organization.subscription?.plan.tier as SubscriptionTier) ??
          SubscriptionTier.FREE,
        memberCount: m.organization._count.members,
        createdAt: m.organization.createdAt.toISOString(),
        updatedAt: m.organization.updatedAt.toISOString(),
      };
    });
  }

  toUserDto(user: {
    id: string;
    email: string;
    fullName: string;
    platformRole?: string | null;
    isEmailVerified: boolean;
    emailVerifiedAt: Date | null;
    mfaEnabled: boolean;
    lastLoginAt: Date | null;
    createdAt: Date;
  }): UserDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: (user.platformRole as PlatformRole) ?? PlatformRole.USER,
      isEmailVerified: user.isEmailVerified,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      mfaEnabled: user.mfaEnabled,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
