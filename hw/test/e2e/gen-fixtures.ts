// Run: node --experimental-strip-types tests/e2e/gen-fixtures.ts
// Synthetic mock fixtures only. Never use these as training or evaluation data.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'fixtures-out');
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  let c = 0xffffffff;
  for (const b of body) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  const length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length); crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, crc]);
}
function png(w: number, h: number, whiteRows = 0): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = 2;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) raw.fill(y < whiteRows ? 255 : 128, y * (1 + w * 3) + 1, (y + 1) * (1 + w * 3));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const gray = png(128, 128);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
function put(name: string, data = gray) { writeFileSync(join(out, name), data); }
function numbered(prefix: string, n: number, pad = 2) {
  for (let i = 1; i <= n; i++) put(`${prefix}${String(i).padStart(pad, '0')}.png`);
}
for (const n of [0, 10, 34, 35, 36, 39, 40, 41, 45, 65, 66, 69, 70, 71, 72, 90]) put(`p${n}.png`);
for (const n of [59, 60, 61]) put(`p10_white${n}.png`, png(100, 100, n));
put('p90_white61.png', png(100, 100, 61));
for (const w of [99, 100, 101]) put(`p10_${w}x128.png`, png(w, 128));
put('p90_99x128.png', png(99, 128));
for (const n of [1, 2]) put(`p10_99x128_x${n}.png`, png(99, 128));
for (const name of ['house', 'p10_ok', 'p10_fail2', 'p10_poison', 'p10_a', 'p10_b', 'p80_a', 'p80_b', 'p80_c', 'p80_d']) put(`${name}.png`);
numbered('p10_', 31); numbered('p10_u', 10, 1); numbered('p10_u', 10); numbered('p10_n', 10);
numbered('p10_lb', 30); numbered('p10_fo', 20);
for (let b = 1; b <= 10; b++) numbered(`p10_b${b}_`, 30);
// These ranges provide independent names for the 335-item report tests.
numbered('p10_report', 168, 3); numbered('p45_report', 168, 3);
for (const [name, size] of [['house_max5mb.png', 5 * 1024 * 1024], ['house_over5mb.png', 5 * 1024 * 1024 + 1]] as const)
  put(name, Buffer.concat([gray, Buffer.alloc(size - gray.length)]));
put('p10_fake.png', Buffer.from('not an image'));
// The repository's web dependency supplies the JPEG encoder.
const require = createRequire(join(here, '../../app/web/package.json'));
const jpeg = require('jpeg-js');
const pixels = Buffer.alloc(128 * 128 * 4, 255);
put('p10_white.jpg', Buffer.from(jpeg.encode({ data: pixels, width: 128, height: 128 }, 85).data));
console.log(`Fixtures generated in ${out}`);
