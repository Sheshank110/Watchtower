import { prisma } from './client';

async function main() {
  console.log('Seeding database with default subscription plans...');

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

  console.log('Default plans seeded successfully.');
}

main()
  .catch((e) => {
    console.error('Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
