// Generate PNG app icons from public/icon.svg (text source, so the binary
// icons never need to be committed). Used by CI for Electron + Capacitor.
//   node scripts/make-icon.mjs            -> build/icon.png + resources/icon.png (1024)
//   node scripts/make-icon.mjs <out> <px> -> single PNG at <out>
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const src = path.join(process.cwd(), 'public', 'icon.svg');

async function render(out, size) {
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(src, { density: 300 }).resize(size, size).png().toFile(out);
  console.log(`icon: ${out} (${size}x${size})`);
}

const [outArg, sizeArg] = process.argv.slice(2);
if (outArg) {
  await render(path.resolve(outArg), Number(sizeArg || 1024));
} else {
  await render(path.join(process.cwd(), 'build', 'icon.png'), 1024);
  await render(path.join(process.cwd(), 'resources', 'icon.png'), 1024);
}
