// Build one self-contained HTML file (inline JS+CSS) that opens directly
// in a browser with no server/install: node scripts/make-single-file.mjs [out.html]
// Run `npm run build` first. Font links stay external with graceful fallback.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const assets = readdirSync(join(dist, 'assets'));
const jsFile = assets.find(f => f.endsWith('.js'));
const cssFile = assets.find(f => f.endsWith('.css'));
if (!jsFile || !cssFile) { console.error('dist assets missing — run npm run build first'); process.exit(1); }

const js = readFileSync(join(dist, 'assets', jsFile), 'utf8').replace(/<\/script/g, '<\\/script');
const css = readFileSync(join(dist, 'assets', cssFile), 'utf8');
let html = readFileSync(join(dist, 'index.html'), 'utf8');

// Single-file mein JS inline hai: CSP script-src 'self' ki jagah usi
// script ka SHA-256 hash lagao — sirf yahi script chalegi, aur koi nahi.
const scriptHash = createHash('sha256').update(`\n${js}\n`).digest('base64');
html = html
  .replace("script-src 'self'", () => `script-src 'sha256-${scriptHash}'`)
  .replace(/<link rel="manifest"[^>]*>\s*/g, '')
  .replace(/<link rel="icon"[^>]*>\s*/g, '')
  .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
  .replace(/<script type="module"[^>]*><\/script>\s*/g, '')
  // Function replacers: bundle text contains $ patterns that String.replace would expand.
  .replace('</head>', () => `<style>\n${css}\n</style>\n</head>`)
  .replace('</body>', () => `<script type="module">\n${js}\n</script>\n</body>`);

const out = process.argv[2] || join(root, 'Theke-Daar-Khata-Test.html');
writeFileSync(out, html);
console.log(`single-file written: ${out} (${(html.length / 1024).toFixed(0)} KB)`);
