const { spawn, execSync } = require('child_process');

console.log('--- Watchtower Local Development Services Launcher ---');

function isCommandAvailable(cmd) {
  try {
    execSync(`${cmd} --version`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

if (isCommandAvailable('docker')) {
  console.log('Docker is available. Starting containers via docker-compose.dev.yml...');
  const compose = spawn('docker', ['compose', '-f', 'infrastructure/compose/docker-compose.dev.yml', 'up', '-d'], {
    stdio: 'inherit',
    shell: true,
  });

  compose.on('close', (code) => {
    if (code === 0) {
      console.log('Development database and Redis containers started successfully.');
    } else {
      console.error(`docker compose exited with status code ${code}`);
    }
  });
} else {
  console.log('Notice: Docker is not installed or running in the current environment.');
  console.log('For local database and cache testing, you can:');
  console.log('  1. Start Docker Desktop and run: docker compose -f infrastructure/compose/docker-compose.dev.yml up -d');
  console.log('  2. Or configure DATABASE_URL and REDIS_URL in .env pointing to an external PostgreSQL / Redis instance.');
}
