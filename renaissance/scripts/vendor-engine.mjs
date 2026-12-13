// Copies the parts of StarNet's engine that 2nd Renaissance reuses (model providers, agent loop, cost)
// from the fork's sidecar into renaissance/engine, keeping their relative paths so their require() calls work.
// Re-run after pulling upstream StarNet changes: node renaissance/scripts/vendor-engine.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '..');
const repo = path.resolve(app, '..');
const out = path.join(app, 'engine');
const roots = ['sidecar/loop.js', 'sidecar/providers/factory.js', 'sidecar/cost.js'];

const seen = new Set();
const external = new Set();
function walk(rel) {
  const abs = path.join(repo, rel);
  if (seen.has(rel)) return;
  seen.add(rel);
  const src = fs.readFileSync(abs, 'utf8');
  for (const m of src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const r = m[1];
    if (!r.startsWith('.')) { external.add(r); continue; }
    let p = path.resolve(path.dirname(abs), r);
    if (!/\.(js|json)$/.test(p)) p = fs.existsSync(p + '.js') ? p + '.js' : path.join(p, 'index.js');
    if (fs.existsSync(p)) walk(path.relative(repo, p));
  }
}
roots.forEach(walk);

const builtins = new Set(['crypto', 'fs', 'os', 'path', 'url', 'util', 'events', 'stream', 'http', 'https', 'zlib', 'child_process']);
const foreign = [...external].filter(x => !builtins.has(x.replace(/^node:/, '')));
if (foreign.length) { console.error('Engine needs npm packages, refusing:', foreign.join(', ')); process.exit(1); }

fs.rmSync(out, { recursive: true, force: true });
for (const rel of [...seen].sort()) {
  const dest = path.join(out, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(repo, rel), dest);
}
fs.copyFileSync(path.join(repo, 'LICENSE'), path.join(out, 'LICENSE-StarNet'));
fs.writeFileSync(path.join(out, 'README.md'),
  '# Vendored engine\n\nThese files are copied unchanged from StarNet (MIT licence, see LICENSE-StarNet) by\n' +
  '`scripts/vendor-engine.mjs`. Do not edit them here; change the adapter in `core/engine.js` instead.\n\n' +
  'Files: ' + seen.size + '\n');
console.log('Vendored', seen.size, 'files into', path.relative(repo, out));
