import { OrganizationRole } from '@prisma/client';
import { prisma } from './client';

const SEEDED_PERMISSIONS: Array<{
  code: string;
  name: string;
  description: string;
  category: string;
}> = [
  { code: 'organization:read', name: 'View Organization', description: 'View organization profile and settings', category: 'organization' },
  { code: 'organization:update', name: 'Update Organization', description: 'Modify organization name and slug', category: 'organization' },
  { code: 'organization:delete', name: 'Delete Organization', description: 'Soft-delete or transfer organization', category: 'organization' },
  { code: 'member:read', name: 'View Members', description: 'List organization members', category: 'membership' },
  { code: 'member:update_role', name: 'Manage Member Roles', description: 'Change member roles within the organization', category: 'membership' },
  { code: 'member:remove', name: 'Remove Members', description: 'Remove members from the organization', category: 'membership' },
  { code: 'invitation:read', name: 'View Invitations', description: 'View pending and historical invitations', category: 'invitation' },
  { code: 'invitation:create', name: 'Invite Members', description: 'Send team invitations by email', category: 'invitation' },
  { code: 'invitation:revoke', name: 'Revoke Invitations', description: 'Revoke pending team invitations', category: 'invitation' },
  { code: 'api_key:read', name: 'View API Keys', description: 'List organization API keys', category: 'api_key' },
  { code: 'api_key:create', name: 'Create API Keys', description: 'Generate new scoped API keys', category: 'api_key' },
  { code: 'api_key:rotate', name: 'Rotate API Keys', description: 'Rotate existing API keys', category: 'api_key' },
  { code: 'api_key:revoke', name: 'Revoke API Keys', description: 'Revoke active API keys', category: 'api_key' },
  { code: 'audit:read', name: 'View Audit Logs', description: 'Inspect organization security audit logs', category: 'audit' },
  { code: 'monitor:read', name: 'View Monitors', description: 'View monitoring resources', category: 'monitoring' },
  { code: 'monitor:write', name: 'Manage Monitors', description: 'Create and update monitoring resources', category: 'monitoring' },
  { code: 'incident:read', name: 'View Incidents', description: 'View incidents and timelines', category: 'incident' },
  { code: 'incident:manage', name: 'Manage Incidents', description: 'Acknowledge and resolve incidents', category: 'incident' },
  { code: 'billing:read', name: 'View Billing', description: 'View subscriptions and invoices', category: 'billing' },
  { code: 'billing:manage', name: 'Manage Billing', description: 'Manage payment methods and subscriptions', category: 'billing' },
];

const ROLE_PERMISSION_MAP: Record<OrganizationRole, string[]> = {
  OWNER: SEEDED_PERMISSIONS.map((p) => p.code),
  ADMIN: [
    'organization:read',
    'organization:update',
    'member:read',
    'member:update_role',
    'member:remove',
    'invitation:read',
    'invitation:create',
    'invitation:revoke',
    'api_key:read',
    'api_key:create',
    'api_key:rotate',
    'api_key:revoke',
    'audit:read',
    'monitor:read',
    'monitor:write',
    'incident:read',
    'incident:manage',
  ],
  MEMBER: [
    'organization:read',
    'member:read',
    'monitor:read',
    'monitor:write',
    'incident:read',
    'incident:manage',
  ],
  VIEWER: [
    'organization:read',
    'member:read',
    'monitor:read',
    'incident:read',
  ],
  BILLING: [
    'organization:read',
    'billing:read',
    'billing:manage',
  ],
};

async function main() {
  console.log('Seeding database with default plans, permissions, and role mappings...');

  const plans = [
    {
      name: 'Free Community',
      tier: 'FREE' as const,
      maxMonitors: 5,
      minCheckIntervalSec: 60,
      maxAgents: 1,
      retentionDays: 7,
      allowSnmp: false,
      allowSecurityEvents: false,
    },
    {
      name: 'Starter Developer',
      tier: 'STARTER' as const,
      maxMonitors: 20,
      minCheckIntervalSec: 30,
      maxAgents: 5,
      retentionDays: 30,
      allowSnmp: false,
      allowSecurityEvents: false,
    },
    {
      name: 'Professional Team',
      tier: 'PRO' as const,
      maxMonitors: 100,
      minCheckIntervalSec: 15,
      maxAgents: 25,
      retentionDays: 90,
      allowSnmp: true,
      allowSecurityEvents: true,
    },
    {
      name: 'Enterprise Mission Critical',
      tier: 'ENTERPRISE' as const,
      maxMonitors: 1000,
      minCheckIntervalSec: 10,
      maxAgents: 500,
      retentionDays: 365,
      allowSnmp: true,
      allowSecurityEvents: true,
    },
  ];

  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { tier: plan.tier },
      update: plan,
      create: plan,
    });
  }

  const permissionIdByCode = new Map<string, string>();
  for (const perm of SEEDED_PERMISSIONS) {
    const upserted = await prisma.permission.upsert({
      where: { code: perm.code },
      update: {
        name: perm.name,
        description: perm.description,
        category: perm.category,
      },
      create: perm,
    });
    permissionIdByCode.set(perm.code, upserted.id);
  }

  for (const [role, codes] of Object.entries(ROLE_PERMISSION_MAP) as Array<
    [OrganizationRole, string[]]
  >) {
    for (const code of codes) {
      const permissionId = permissionIdByCode.get(code);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: {
          role_permissionId: {
            role,
            permissionId,
          },
        },
        update: {},
        create: {
          role,
          permissionId,
        },
      });
    }
  }

  console.log('Default plans, permissions, and RBAC role mappings seeded successfully.');
}

main()
  .catch((e) => {
    console.error('Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
