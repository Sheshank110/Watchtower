const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const agentDir = path.resolve(__dirname, '..', 'apps', 'agent');
const pkg = JSON.parse(fs.readFileSync(path.join(agentDir, 'package.json'), 'utf8'));
const distDir = path.join(agentDir, 'dist');
const releaseDir = path.join(agentDir, 'release', `v${pkg.version}`);

if (!fs.existsSync(distDir)) {
  throw new Error('Build apps/agent first (pnpm --filter @watchtower/agent build)');
}

fs.mkdirSync(releaseDir, { recursive: true });
const checksums = [];

function walk(dir, relBase = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walk(full, rel);
    } else if (entry.name.endsWith('.js')) {
      const hash = crypto
        .createHash('sha256')
        .update(fs.readFileSync(full))
        .digest('hex');
      checksums.push(`${hash}  dist/${rel}`);
    }
  }
}

walk(distDir);
fs.writeFileSync(path.join(releaseDir, 'CHECKSUMS.txt'), `${checksums.join('\n')}\n`, 'utf8');
fs.writeFileSync(
  path.join(releaseDir, 'MANIFEST.json'),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      generatedAt: new Date().toISOString(),
      fileCount: checksums.length,
    },
    null,
    2,
  ),
  'utf8',
);

console.log(`Generated Watchtower Agent v${pkg.version} release checksums (${checksums.length} files) at ${releaseDir}`);
