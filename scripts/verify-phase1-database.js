const EmbeddedPostgres = require('embedded-postgres').default;
const path = require('path');
const { execSync } = require('child_process');

async function verifyDatabase() {
  console.log('=== WATCHTOWER PHASE 1: DATABASE & MIGRATION VERIFICATION ===');
  
  const dbDir = path.join(__dirname, '..', '.local-data', 'embedded-pg');
  const port = 5432;
  const user = 'watchtower';
  const password = 'watchtower_dev_secret';
  const database = 'watchtower';

  console.log(`1. Initializing PostgreSQL in ${dbDir} on port ${port}...`);
  const pg = new EmbeddedPostgres({
    databaseDir: dbDir,
    port: port,
    user: user,
    password: password,
    database: database,
  });

  try {
    await pg.initialise();
    console.log('   [SUCCESS] PostgreSQL cluster initialized.');
  } catch (err) {
    console.log('   [INFO] Cluster already initialized:', err.message);
  }

  console.log('2. Starting PostgreSQL server...');
  try {
    await pg.start();
    console.log('   [SUCCESS] PostgreSQL server started and accepting TCP connections.');
  } catch (err) {
    console.log('   [INFO] Server already running or start note:', err.message);
  }

  try {
    console.log(`3. Ensuring database "${database}" exists...`);
    await pg.createDatabase(database);
    console.log(`   [SUCCESS] Database "${database}" verified.`);
  } catch (err) {
    console.log(`   [INFO] Database "${database}" already present.`);
  }

  const dbUrl = `postgresql://${user}:${password}@localhost:${port}/${database}?schema=public`;
  process.env.DATABASE_URL = dbUrl;
  console.log(`   Database URL configured: ${dbUrl}`);

  console.log('4. Running Prisma schema push / migration workflow with Prisma 6...');
  execSync('pnpm --filter @watchtower/database exec prisma db push --skip-generate', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: dbUrl },
  });
  console.log('   [SUCCESS] Prisma database push executed successfully. Tables and relations created.');

  console.log('5. Testing Prisma Client connection and data insertion...');
  const { PrismaClient } = require('../packages/database/dist/index.js');
  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrl } },
  });

  await prisma.$connect();
  console.log('   [SUCCESS] Prisma connected to PostgreSQL.');

  // Test insert and query
  const testOrg = await prisma.organization.upsert({
    where: { slug: 'acme-test-org' },
    update: {},
    create: {
      name: 'Acme Test Corp',
      slug: 'acme-test-org',
    },
  });
  console.log(`   [SUCCESS] Organization inserted into DB: id=${testOrg.id}, name=${testOrg.name}`);

  const orgCount = await prisma.organization.count();
  console.log(`   [SUCCESS] Total organizations in database: ${orgCount}`);

  await prisma.$disconnect();
  console.log('   [SUCCESS] Prisma disconnected cleanly.');

  console.log('6. Stopping PostgreSQL server cleanly...');
  try {
    await pg.stop();
    console.log('   [SUCCESS] PostgreSQL server stopped.');
  } catch (err) {
    console.log('   [INFO] PostgreSQL stop note:', err.message);
  }

  console.log('=== DATABASE & MIGRATION VERIFICATION PASSED 100% ===');
}

verifyDatabase().catch((err) => {
  console.error('Database verification failed:', err);
  process.exit(1);
});
