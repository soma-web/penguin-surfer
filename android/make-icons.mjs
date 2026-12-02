// Generates the TV banner (320x180) and app icon (192x192) as PNG, without dependencies.
// Usage: node android/make-icons.mjs <outdir>
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

function png(w, h, draw) {
  const px = new Uint8Array(w * h * 4);
  const set = (x, y, [r, g, b], a = 1) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    px[i] = px[i] * (1 - a) + r * a; px[i + 1] = px[i + 1] * (1 - a) + g * a; px[i + 2] = px[i + 2] * (1 - a) + b * a; px[i + 3] = 255;
  };
  draw({ w, h, set });
  // PNG: filter byte 0 per row
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function ellipse(set, cx, cy, rx, ry, col) {
  for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++)
    for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      const a = Math.max(0, Math.min(1, (1 - d) * Math.min(rx, ry) + 0.5)); // anti-aliased edge
      if (a > 0) set(x, y, col, a);
    }
}

function scene({ w, h, set }, s, ox, oy, seaY, sun = [0.82, 0.22]) {
  const sky1 = hex('#3fa9f5'), sky2 = hex('#bfe9ff'), sea1 = hex('#2bc4d8'), sea2 = hex('#0a5f8f');
  for (let y = 0; y < h; y++) {
    const wave = Math.sin(y * 0) * 0;
    for (let x = 0; x < w; x++) {
      const sy = seaY + Math.sin(x / (14 * s)) * 3 * s + wave;
      set(x, y, y < sy ? mix(sky1, sky2, y / sy) : mix(sea1, sea2, (y - sy) / (h - sy)));
    }
  }
  ellipse(set, w * sun[0], h * sun[1], 16 * s, 16 * s, hex('#fff6c8'));
  // foam line
  for (let x = 0; x < w; x++) for (let k = 0; k < 2 * s; k++) set(x, seaY + Math.sin(x / (14 * s)) * 3 * s + k, [244, 255, 255], 0.8);
  // surfboard
  ellipse(set, ox, oy + 44 * s, 46 * s, 7 * s, hex('#ffd23f'));
  ellipse(set, ox, oy + 43 * s, 40 * s, 2 * s, hex('#ff5d5d'));
  // penguin
  ellipse(set, ox - 12 * s, oy + 36 * s, 9 * s, 4 * s, hex('#ff9a1f'));
  ellipse(set, ox + 12 * s, oy + 36 * s, 9 * s, 4 * s, hex('#ff9a1f'));
  ellipse(set, ox - 26 * s, oy + 2 * s, 7 * s, 22 * s, hex('#1d2433')); // wings
  ellipse(set, ox + 26 * s, oy + 2 * s, 7 * s, 22 * s, hex('#1d2433'));
  ellipse(set, ox, oy + 8 * s, 24 * s, 30 * s, hex('#1d2433'));
  ellipse(set, ox, oy + 12 * s, 16 * s, 24 * s, hex('#f7f9fb'));
  ellipse(set, ox, oy - 26 * s, 19 * s, 17 * s, hex('#1d2433'));
  ellipse(set, ox, oy - 23 * s, 14 * s, 11 * s, hex('#f7f9fb'));
  for (const sx of [-1, 1]) {
    ellipse(set, ox + sx * 6 * s, oy - 27 * s, 3.4 * s, 4 * s, hex('#111111'));
    ellipse(set, ox + sx * 6 * s + 1 * s, oy - 28.5 * s, 1.2 * s, 1.2 * s, [255, 255, 255]);
    ellipse(set, ox + sx * 11 * s, oy - 20 * s, 3 * s, 2 * s, hex('#ff8fa8'));
  }
  ellipse(set, ox, oy - 20 * s, 5 * s, 3 * s, hex('#ff9a1f'));
  ellipse(set, ox, oy - 38 * s, 18 * s, 9 * s, hex('#e63946')); // hat
  ellipse(set, ox, oy - 47 * s, 5 * s, 5 * s, hex('#f7f9fb'));
}

// 5x7 pixel font for the label
const FONT = {
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
function text(set, str, x0, y0, size, col) {
  let x = x0;
  for (const ch of str) {
    const g = FONT[ch];
    g.forEach((row, ry) => [...row].forEach((b, rx) => {
      if (b !== '1') return;
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        set(x + rx * size + dx + 2, y0 + ry * size + dy + 2, [0, 40, 70], 0.5); // shadow
        set(x + rx * size + dx, y0 + ry * size + dy, col);
      }
    }));
    x += 6 * size;
  }
}

const out = process.argv[2] ?? 'android/res/drawable-nodpi';
fs.mkdirSync(out, { recursive: true });

fs.writeFileSync(path.join(out, 'banner.png'), png(320, 180, (c) => {
  scene(c, 1.35, 78, 95, 122, [0.96, 0.08]);
  text(c.set, 'PINGUIN', 165, 50, 3, [255, 255, 255]);
  text(c.set, 'SURFEN', 174, 82, 3, hex('#ffd23f'));
}));
fs.writeFileSync(path.join(out, 'icon.png'), png(192, 192, (c) => scene(c, 1.7, 96, 100, 128)));
console.log('icons written to', out);
