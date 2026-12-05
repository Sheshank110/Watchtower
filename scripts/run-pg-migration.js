const EmbeddedPostgres = require('embedded-postgres').default;
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

async function main() {
  const dbDir = path.join(__dirname, '..', '.local-data', 'embedded-pg-migrate');
  if (fs.existsSync(dbDir)) {
    fs.rmSync(dbDir, { recursive: true, force: true });
  }

  const port = 5433;
  const user = 'watchtower';
  const password = 'watchtower_dev_secret';
  const database = 'watchtower';

  const pg = new EmbeddedPostgres({
    databaseDir: dbDir,
    port,
    user,
    password,
    database,
  });

  await pg.initialise();
  await pg.start();
  await pg.createDatabase(database);

  const dbUrl = `postgresql://${user}:${password}@localhost:${port}/${database}?schema=public`;

  try {
    console.log('Running Prisma migrate dev...');
    execSync(
      'pnpm --filter @watchtower/database exec prisma migrate dev --name init_phase2_auth_multitenancy --skip-seed',
      {
        stdio: 'inherit',
        env: { ...process.env, DATABASE_URL: dbUrl },
      },
    );

    console.log('Running database seed...');
    execSync('pnpm --filter @watchtower/database db:seed', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: dbUrl },
    });

    console.log('Migration and seed completed successfully!');
  } finally {
    await pg.stop();
    fs.rmSync(dbDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
