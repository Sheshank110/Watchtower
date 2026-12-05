import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ErrorCodes,
  OrganizationMemberDto,
  UserRole,
} from '@watchtower/shared';
import { UpdateMemberRoleDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listMembers(organizationId: string): Promise<OrganizationMemberDto[]> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const members = await tenantDb.organizationMember.findMany({
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            isEmailVerified: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((m) => ({
      id: m.id,
      organizationId: m.organizationId,
      userId: m.userId,
      role: m.role as UserRole,
      fullName: m.user.fullName,
      email: m.user.email,
      isEmailVerified: m.user.isEmailVerified,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));
  }

  async updateMemberRole(params: {
    organizationId: string;
    memberId: string;
    actorUserId: string;
    actorRole: UserRole;
    dto: UpdateMemberRoleDto;
    meta: RequestMeta;
  }): Promise<OrganizationMemberDto> {
    const { organizationId, memberId, actorUserId, actorRole, dto, meta } = params;

    const target = await this.prisma.organizationMember.findFirst({
      where: { id: memberId, organizationId },
      include: {
        user: {
          select: { fullName: true, email: true, isEmailVerified: true },
        },
      },
    });

    if (!target) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Organization member not found.',
      });
    }

    const targetRole = target.role as UserRole;

    // Only OWNER can promote someone to OWNER or change an existing OWNER's role
    if (
      (dto.role === UserRole.OWNER || targetRole === UserRole.OWNER) &&
      actorRole !== UserRole.OWNER
    ) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'Only an organization owner can modify owner roles.',
      });
    }

    if (target.userId === actorUserId && targetRole === UserRole.OWNER && dto.role !== UserRole.OWNER) {
      // Ensure at least one other OWNER remains
      const ownerCount = await this.prisma.organizationMember.count({
        where: { organizationId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException({
          error: ErrorCodes.LAST_OWNER_PROTECTED,
          message:
            'Organization must have at least one owner. Assign another owner before stepping down.',
        });
      }
    }

    if (targetRole === UserRole.OWNER && dto.role !== UserRole.OWNER) {
      const ownerCount = await this.prisma.organizationMember.count({
        where: { organizationId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException({
          error: ErrorCodes.LAST_OWNER_PROTECTED,
          message: 'Cannot demote the last remaining owner of the organization.',
        });
      }
    }

    const updated = await this.prisma.organizationMember.update({
      where: { id: target.id },
      data: { role: dto.role },
      include: {
        user: {
          select: { fullName: true, email: true, isEmailVerified: true },
        },
      },
    });

    await this.auditService.log({
      organizationId,
      userId: actorUserId,
      action: 'member.role_updated',
      entity: 'OrganizationMember',
      entityId: target.id,
      metadata: {
        targetUserId: target.userId,
        previousRole: targetRole,
        newRole: dto.role,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      userId: updated.userId,
      role: updated.role as UserRole,
      fullName: updated.user.fullName,
      email: updated.user.email,
      isEmailVerified: updated.user.isEmailVerified,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async removeMember(params: {
    organizationId: string;
    memberId: string;
    actorUserId: string;
    actorRole: UserRole;
    meta: RequestMeta;
  }) {
    const { organizationId, memberId, actorUserId, actorRole, meta } = params;

    const target = await this.prisma.organizationMember.findFirst({
      where: { id: memberId, organizationId },
    });

    if (!target) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Organization member not found.',
      });
    }

    if (target.role === 'OWNER' && actorRole !== UserRole.OWNER) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'Only an organization owner can remove another owner.',
      });
    }

    if (target.role === 'OWNER') {
      const ownerCount = await this.prisma.organizationMember.count({
        where: { organizationId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException({
          error: ErrorCodes.LAST_OWNER_PROTECTED,
          message: 'Cannot remove the last remaining owner of the organization.',
        });
      }
    }

    await this.prisma.organizationMember.delete({
      where: { id: target.id },
    });

    await this.auditService.log({
      organizationId,
      userId: actorUserId,
      action: 'member.removed',
      entity: 'OrganizationMember',
      entityId: target.id,
      metadata: {
        removedUserId: target.userId,
        removedRole: target.role,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { removed: true, memberId: target.id };
  }
}
