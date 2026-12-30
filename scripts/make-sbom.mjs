// SBOM banao: package-lock.json se har component ka naam/version/license/
// integrity, hash-sealed. Output: src/lib/sbom.json (app Settings mein
// lazy load) + docs/sbom.json (release ke saath repo mein).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const seen = new Map();
for (const [path, info] of Object.entries(lock.packages ?? {})) {
  if (!path.startsWith('node_modules/') || !info.version) continue;
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const key = `${name}@${info.version}`;
  if (!seen.has(key)) {
    seen.set(key, {
      name, version: info.version,
      license: info.license ?? 'Unknown',
      ...(info.integrity ? { integrity: info.integrity } : {}),
    });
  }
}
const components = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const canonical = components
  .map(c => `${c.name}@${c.version}|${c.license}|${c.integrity ?? ''}`).join('\n');
const hash = createHash('sha256').update(canonical).digest('hex');
const sbom = {
  app: 'Theke Daar Khata', version: pkg.version,
  generatedAt: new Date().toISOString(), components, hash,
};
writeFileSync('src/lib/sbom.json', JSON.stringify(sbom));
writeFileSync('docs/sbom.json', JSON.stringify(sbom, null, 2) + '\n');
console.log(`SBOM: ${components.length} components, version ${pkg.version}, hash ${hash.slice(0, 16)}…`);
