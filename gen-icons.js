// Generates the PWA icons (sky gradient + mountain + sun) as PNGs.
// Run: node icons/gen.js
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = buf => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size, maskable) {
  const px = Buffer.alloc(size * size * 4);
  const lerp = (a, b, t) => a + (b - a) * t;
  // palette
  const top = [0x16, 0x68, 0xb8], mid = [0x7a, 0xb4, 0xe4], bot = [0xe8, 0xf2, 0xfa];
  const mtn = [0x2b, 0x3a, 0x55], snow = [0xf4, 0xf8, 0xff], sun = [0xff, 0xd3, 0x4d];
  const cx = size / 2, cy = size / 2;
  const R = maskable ? size * 0.30 : size * 0.36; // maskable keeps art inside safe zone
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const t = y / size;
      let r, g, b;
      if (t < 0.55) { const u = t / 0.55; r = lerp(top[0], mid[0], u); g = lerp(top[1], mid[1], u); b = lerp(top[2], mid[2], u); }
      else { const u = (t - 0.55) / 0.45; r = lerp(mid[0], bot[0], u); g = lerp(mid[1], bot[1], u); b = lerp(mid[2], bot[2], u); }
      // sun disc
      const sd = Math.hypot(x - size * 0.68, y - size * 0.30);
      if (sd < R * 0.28) { r = sun[0]; g = sun[1]; b = sun[2]; }
      // mountain: two triangles
      const m1 = triangle(x, y, size * 0.08, size * 0.98, size * 0.52, size * 0.34, size * 0.95, size * 0.98);
      const m2 = triangle(x, y, size * 0.45, size * 0.98, size * 0.82, size * 0.42, size * 1.0, size * 0.98);
      if (m2) { r = mtn[0]; g = mtn[1]; b = mtn[2]; }
      else if (m1) {
        // snow cap near peak
        const cap = triangle(x, y, size * 0.36, size * 0.52, size * 0.52, size * 0.34, size * 0.68, size * 0.52);
        if (cap) { r = snow[0]; g = snow[1]; b = snow[2]; }
        else { r = mtn[0]; g = mtn[1]; b = mtn[2]; }
      }
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  function triangle(x, y, x1, y1, x2, y2, x3, y3) {
    const d = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(d) < 1e-9) return false;
    const l1 = ((x2 - x) * (y3 - y) - (x3 - x) * (y2 - y)) / d;
    const l2 = ((x3 - x) * (y1 - y) - (x1 - x) * (y3 - y)) / d;
    const l3 = 1 - l1 - l2;
    return l1 >= 0 && l2 >= 0 && l3 >= 0;
  }
  // PNG encode
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname);
for (const [name, size, mask] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, false],
]) {
  fs.writeFileSync(path.join(out, name), png(size, mask));
  console.log('wrote', name);
}
