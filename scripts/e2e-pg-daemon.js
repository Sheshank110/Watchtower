const EmbeddedPostgres = require('embedded-postgres').default;
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

async function main() {
  const port = Number(process.argv[2] || 5434);
  const dbDir = path.resolve(
    process.argv[3] || path.join(__dirname, '..', '.local-data', `e2e-pg-${port}`),
  );
  const dbName = process.argv[4] || 'watchtower_e2e';
  const dbUser = 'watchtower';
  const dbPass = 'watchtower_test_secret';

  if (fs.existsSync(dbDir)) {
    fs.rmSync(dbDir, { recursive: true, force: true });
  }

  const pg = new EmbeddedPostgres({
    databaseDir: dbDir,
    port,
    user: dbUser,
    password: dbPass,
    database: dbName,
  });

  await pg.initialise();
  await pg.start();
  await pg.createDatabase(dbName);

  const dbUrl = `postgresql://${dbUser}:${dbPass}@localhost:${port}/${dbName}?schema=public`;
  const repoRoot = path.resolve(__dirname, '..');

  execSync('pnpm --filter @watchtower/database exec prisma migrate deploy', {
    cwd: repoRoot,
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: dbUrl },
  });

  console.log(`PG_READY:${dbUrl}`);

  const shutdown = async () => {
    try {
      await pg.stop();
    } catch {
      // ignore stop errors
    }
    try {
      if (fs.existsSync(dbDir)) {
        fs.rmSync(dbDir, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup errors
    }
    process.exit(0);
  };

  process.stdin.resume();
  process.stdin.on('data', (chunk) => {
    if (chunk.toString().includes('STOP')) {
      void shutdown();
    }
  });
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((err) => {
  console.error('PG_ERROR:', err);
  process.exit(1);
});
