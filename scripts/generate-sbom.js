#!/usr/bin/env node
/**
 * Generates a CycloneDX-compatible Software Bill of Materials & License Inventory
 * from workspace package.json manifests and installed packages in node_modules.
 */
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const outputPath = path.join(repoRoot, 'docs', 'SBOM_INVENTORY.json');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const workspaceGroups = ['apps', 'packages'];
const components = [];
const licenseCounts = {};

for (const group of workspaceGroups) {
  const groupDir = path.join(repoRoot, group);
  if (!fs.existsSync(groupDir)) continue;
  for (const dir of fs.readdirSync(groupDir)) {
    const pkgPath = path.join(groupDir, dir, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = readJson(pkgPath);
    const nmDir = path.join(groupDir, dir, 'node_modules');

    const allDeps = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
    };

    for (const [depName, declaredRange] of Object.entries(allDeps)) {
      if (String(declaredRange).startsWith('workspace:')) continue;
      let resolvedVersion = String(declaredRange);
      let license = 'UNKNOWN';

      const directPkgJson = path.join(nmDir, depName, 'package.json');
      if (fs.existsSync(directPkgJson)) {
        try {
          const installed = readJson(directPkgJson);
          resolvedVersion = installed.version || resolvedVersion;
          license =
            typeof installed.license === 'string'
              ? installed.license
              : installed.license?.type || 'UNKNOWN';
        } catch {
          // keep fallback
        }
      }

      licenseCounts[license] = (licenseCounts[license] || 0) + 1;
      components.push({
        workspace: pkg.name,
        name: depName,
        version: resolvedVersion,
        scope: pkg.dependencies?.[depName] ? 'required' : 'dev',
        license,
      });
    }
  }
}

const sbom = {
  bomFormat: 'CycloneDX-Lite',
  specVersion: '1.5',
  generatedAt: new Date().toISOString(),
  project: 'watchtower-monorepo',
  componentCount: components.length,
  licenseSummary: licenseCounts,
  components,
};

fs.writeFileSync(outputPath, JSON.stringify(sbom, null, 2) + '\n', 'utf8');
console.log(`Generated SBOM inventory (${components.length} workspace dependencies) -> ${outputPath}`);
