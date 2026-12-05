import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ErrorCodes,
  INVITATION_TTL_DAYS,
  InvitationStatus,
  OrganizationInvitationDto,
  UserRole,
} from '@watchtower/shared';
import { CreateInvitationDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../auth/auth.service';
import {
  generateSecureToken,
  sha256Hash,
} from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  async createInvitation(params: {
    organizationId: string;
    inviterUserId: string;
    inviterRole: UserRole;
    dto: CreateInvitationDto;
    meta: RequestMeta;
  }): Promise<OrganizationInvitationDto> {
    const { organizationId, inviterUserId, inviterRole, dto, meta } = params;

    if (
      inviterRole !== UserRole.OWNER &&
      inviterRole !== UserRole.ADMIN
    ) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'Only owners and administrators can invite team members.',
      });
    }

    const organization = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
    });
    if (!organization) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Organization not found.',
      });
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      const existingMember = await this.prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: existingUser.id,
          },
        },
      });

      if (existingMember) {
        throw new ConflictException({
          error: ErrorCodes.CONFLICT,
          message: 'This user is already a member of the organization.',
        });
      }
    }

    const existingPending = await this.prisma.organizationInvitation.findFirst({
      where: {
        organizationId,
        email: dto.email,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
    });

    if (existingPending) {
      throw new ConflictException({
        error: ErrorCodes.CONFLICT,
        message: 'A pending invitation already exists for this email address.',
      });
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hash(rawToken);
    const expiresAt = new Date(
      Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const inviter = await this.prisma.user.findUniqueOrThrow({
      where: { id: inviterUserId },
      select: { fullName: true },
    });

    const invitation = await this.prisma.organizationInvitation.create({
      data: {
        organizationId,
        invitedById: inviterUserId,
        email: dto.email,
        role: dto.role,
        tokenHash,
        status: 'PENDING',
        expiresAt,
      },
    });

    await this.auditService.log({
      organizationId,
      userId: inviterUserId,
      action: 'invitation.created',
      entity: 'OrganizationInvitation',
      entityId: invitation.id,
      metadata: { email: dto.email, role: dto.role },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.emailService.sendInvitationEmail({
      to: dto.email,
      organizationName: organization.name,
      inviterName: inviter.fullName,
      role: dto.role,
      rawToken,
    });

    return {
      id: invitation.id,
      organizationId: invitation.organizationId,
      organizationName: organization.name,
      email: invitation.email,
      role: invitation.role as UserRole,
      status: invitation.status as InvitationStatus,
      invitedByName: inviter.fullName,
      expiresAt: invitation.expiresAt.toISOString(),
      createdAt: invitation.createdAt.toISOString(),
    };
  }

  async listOrganizationInvitations(
    organizationId: string,
  ): Promise<OrganizationInvitationDto[]> {
    const invitations = await this.prisma.organizationInvitation.findMany({
      where: { organizationId },
      include: {
        organization: { select: { name: true } },
        invitedBy: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    return invitations.map((inv) => {
      const effectiveStatus =
        inv.status === 'PENDING' && inv.expiresAt <= now
          ? InvitationStatus.EXPIRED
          : (inv.status as InvitationStatus);

      return {
        id: inv.id,
        organizationId: inv.organizationId,
        organizationName: inv.organization.name,
        email: inv.email,
        role: inv.role as UserRole,
        status: effectiveStatus,
        invitedByName: inv.invitedBy.fullName,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      };
    });
  }

  async revokeInvitation(params: {
    organizationId: string;
    invitationId: string;
    actorUserId: string;
    meta: RequestMeta;
  }) {
    const { organizationId, invitationId, actorUserId, meta } = params;

    const existing = await this.prisma.organizationInvitation.findFirst({
      where: { id: invitationId, organizationId },
    });

    if (!existing) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Invitation not found.',
      });
    }

    if (existing.status !== 'PENDING') {
      throw new BadRequestException({
        error: ErrorCodes.INVITATION_ALREADY_USED,
        message: `Cannot revoke invitation with status ${existing.status}.`,
      });
    }

    await this.prisma.organizationInvitation.update({
      where: { id: existing.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
      },
    });

    await this.auditService.log({
      organizationId,
      userId: actorUserId,
      action: 'invitation.revoked',
      entity: 'OrganizationInvitation',
      entityId: existing.id,
      metadata: { email: existing.email },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { revoked: true, invitationId: existing.id };
  }

  async acceptInvitation(params: {
    rawToken: string;
    userId: string;
    meta: RequestMeta;
  }) {
    const { rawToken, userId, meta } = params;
    const tokenHash = sha256Hash(rawToken);

    const invitation = await this.prisma.organizationInvitation.findUnique({
      where: { tokenHash },
      include: {
        organization: { select: { id: true, name: true, slug: true, deletedAt: true } },
      },
    });

    if (!invitation || invitation.organization.deletedAt) {
      throw new NotFoundException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Invitation token is invalid or organization no longer exists.',
      });
    }

    if (invitation.status !== 'PENDING') {
      throw new BadRequestException({
        error: ErrorCodes.INVITATION_ALREADY_USED,
        message: `This invitation has already been ${invitation.status.toLowerCase()}.`,
      });
    }

    if (invitation.expiresAt <= new Date()) {
      await this.prisma.organizationInvitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException({
        error: ErrorCodes.INVITATION_EXPIRED,
        message: 'This invitation has expired.',
      });
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, deletedAt: true },
    });

    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message:
          'This invitation was issued to a different email address than your signed-in account.',
      });
    }

    const membership = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organizationInvitation.updateMany({
        where: {
          id: invitation.id,
          status: 'PENDING',
        },
        data: {
          status: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw new BadRequestException({
          error: ErrorCodes.INVITATION_ALREADY_USED,
          message: 'This invitation has already been consumed.',
        });
      }

      const existingMember = await tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: invitation.organizationId,
            userId,
          },
        },
      });

      if (existingMember) {
        throw new ConflictException({
          error: ErrorCodes.CONFLICT,
          message: 'You are already a member of this organization.',
        });
      }

      const member = await tx.organizationMember.create({
        data: {
          organizationId: invitation.organizationId,
          userId,
          role: invitation.role,
        },
      });

      await this.auditService.log(
        {
          organizationId: invitation.organizationId,
          userId,
          action: 'invitation.accepted',
          entity: 'OrganizationInvitation',
          entityId: invitation.id,
          metadata: { role: invitation.role },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return member;
    });

    return {
      accepted: true,
      organizationId: invitation.organizationId,
      organizationName: invitation.organization.name,
      role: membership.role,
    };
  }

  async rejectInvitation(params: {
    rawToken: string;
    userId: string;
    meta: RequestMeta;
  }) {
    const { rawToken, userId, meta } = params;
    const tokenHash = sha256Hash(rawToken);

    const invitation = await this.prisma.organizationInvitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation) {
      throw new NotFoundException({
        error: ErrorCodes.INVALID_TOKEN,
        message: 'Invitation token is invalid.',
      });
    }

    if (invitation.status !== 'PENDING') {
      throw new BadRequestException({
        error: ErrorCodes.INVITATION_ALREADY_USED,
        message: `This invitation has already been ${invitation.status.toLowerCase()}.`,
      });
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });

    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'This invitation belongs to a different email address.',
      });
    }

    await this.prisma.organizationInvitation.update({
      where: { id: invitation.id },
      data: {
        status: 'REJECTED',
        rejectedAt: new Date(),
      },
    });

    await this.auditService.log({
      organizationId: invitation.organizationId,
      userId,
      action: 'invitation.rejected',
      entity: 'OrganizationInvitation',
      entityId: invitation.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { rejected: true };
  }
}
