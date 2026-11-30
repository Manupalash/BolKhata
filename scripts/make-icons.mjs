// Renders the app icon (a microphone) to PNG using only Node's zlib.
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const BG = [122, 31, 61], WHITE = [255, 255, 255], GOLD = [244, 201, 93];
const segment = (x, y, ax, ay, bx, by) => {
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
};
function colour(x, y) {
  if (segment(x, y, 256, 160, 256, 240) <= 60) return WHITE;
  const r = Math.hypot(x - 256, y - 240);
  if (y >= 240 && Math.abs(r - 106) <= 14) return GOLD;
  if (segment(x, y, 256, 346, 256, 412) <= 14 || segment(x, y, 196, 412, 316, 412) <= 14) return GOLD;
  return BG;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
for (const size of [192, 512]) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      raw.set(colour(((px + 0.5) * 512) / size, ((py + 0.5) * 512) / size), py * (size * 3 + 1) + 1 + px * 3);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(`web/public/icon-${size}.png`, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}
