import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ErrorCodes,
  OrganizationDto,
  ROLE_PERMISSIONS,
  SubscriptionTier,
  UserRole,
} from '@watchtower/shared';
import {
  CreateOrganizationDto,
  UpdateOrganizationDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { AuthService, RequestMeta } from '../auth/auth.service';
import {
  generateSecureToken,
  slugifyOrganizationName,
} from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
  ) {}

  async createOrganization(
    userId: string,
    dto: CreateOrganizationDto,
    meta: RequestMeta,
  ): Promise<OrganizationDto> {
    let slug = dto.slug;
    if (!slug) {
      const base = slugifyOrganizationName(dto.name);
      const suffix = generateSecureToken(3)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 5);
      slug = `${base}-${suffix || 'wt'}`;
    } else {
      const existing = await this.prisma.organization.findUnique({
        where: { slug },
      });
      if (existing) {
        throw new ConflictException({
          error: ErrorCodes.CONFLICT,
          message: 'An organization with this slug already exists.',
        });
      }
    }

    const organization = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.name,
          slug,
        },
      });

      await tx.organizationMember.create({
        data: {
          organizationId: org.id,
          userId,
          role: 'OWNER',
        },
      });

      await this.auditService.log(
        {
          organizationId: org.id,
          userId,
          action: 'organization.created',
          entity: 'Organization',
          entityId: org.id,
          metadata: { name: org.name, slug: org.slug },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return org;
    });

    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role: UserRole.OWNER,
      permissions: ROLE_PERMISSIONS[UserRole.OWNER],
      subscriptionTier: SubscriptionTier.FREE,
      memberCount: 1,
      createdAt: organization.createdAt.toISOString(),
      updatedAt: organization.updatedAt.toISOString(),
    };
  }

  async listUserOrganizations(
    userId: string,
    apiKeyOrgId?: string,
  ): Promise<OrganizationDto[]> {
    if (apiKeyOrgId) {
      const org = await this.prisma.organization.findFirst({
        where: { id: apiKeyOrgId, deletedAt: null },
        include: {
          subscription: { include: { plan: true } },
          _count: { select: { members: true } },
        },
      });
      if (!org) return [];
      return [
        {
          id: org.id,
          name: org.name,
          slug: org.slug,
          role: UserRole.ADMIN,
          permissions: ROLE_PERMISSIONS[UserRole.ADMIN],
          subscriptionTier:
            (org.subscription?.plan.tier as SubscriptionTier) ??
            SubscriptionTier.FREE,
          memberCount: org._count.members,
          createdAt: org.createdAt.toISOString(),
          updatedAt: org.updatedAt.toISOString(),
        },
      ];
    }

    return this.authService.getUserOrganizations(userId);
  }

  async getOrganizationById(
    organizationId: string,
    role: UserRole,
  ): Promise<OrganizationDto> {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      include: {
        subscription: { include: { plan: true } },
        _count: { select: { members: true } },
      },
    });

    if (!org) {
      throw new NotFoundException({
        error: ErrorCodes.NOT_FOUND,
        message: 'Organization not found.',
      });
    }

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      role,
      permissions: ROLE_PERMISSIONS[role] ?? [],
      subscriptionTier:
        (org.subscription?.plan.tier as SubscriptionTier) ??
        SubscriptionTier.FREE,
      memberCount: org._count.members,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    };
  }

  async updateOrganization(params: {
    organizationId: string;
    userId: string;
    role: UserRole;
    dto: UpdateOrganizationDto;
    meta: RequestMeta;
  }): Promise<OrganizationDto> {
    const { organizationId, userId, role, dto, meta } = params;

    if (dto.slug) {
      const existingSlug = await this.prisma.organization.findFirst({
        where: { slug: dto.slug, id: { not: organizationId } },
      });
      if (existingSlug) {
        throw new ConflictException({
          error: ErrorCodes.CONFLICT,
          message: 'An organization with this slug already exists.',
        });
      }
    }

    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
      },
      include: {
        subscription: { include: { plan: true } },
        _count: { select: { members: true } },
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'organization.updated',
      entity: 'Organization',
      entityId: organizationId,
      metadata: { name: dto.name, slug: dto.slug },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      role,
      permissions: ROLE_PERMISSIONS[role] ?? [],
      subscriptionTier:
        (updated.subscription?.plan.tier as SubscriptionTier) ??
        SubscriptionTier.FREE,
      memberCount: updated._count.members,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }
}
