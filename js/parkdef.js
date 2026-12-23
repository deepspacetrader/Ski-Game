// Terrain park layout — left side (+x) of the mountain. Pure math, no three.js.

const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// elliptical park footprint
export const PARK = { cx: 195, cz: 100, rx: 150, rz: 545 };

export function parkMask(x, z) {
  const ed = Math.hypot((x - PARK.cx) / PARK.rx, (z - PARK.cz) / PARK.rz);
  return 1 - smooth(0.8, 1.0, ed);
}

// long half-pipe running downhill (+z) through the middle of the park
export const PIPE = { xc: 205, halfW: 12, depth: 3.0, z0: -300, z1: 540 };

// kickers: ramp starts at z0, lip at z0+len, h = lip height, w = width, len = ramp length
export const JUMPS = [
  { x: 110, z0: -200, h: 1.6, w: 10, len: 12 },
  { x: 150, z0: -80,  h: 2.4, w: 12, len: 15 },
  { x: 95,  z0: 60,   h: 1.3, w: 8,  len: 10 },
  { x: 170, z0: 180,  h: 3.0, w: 14, len: 18 },
  { x: 120, z0: 320,  h: 1.8, w: 10, len: 13 },
  { x: 80,  z0: 460,  h: 2.2, w: 11, len: 14 },
  { x: 260, z0: -160, h: 1.5, w: 9,  len: 11 },
  { x: 300, z0: 0,    h: 2.0, w: 12, len: 14 },
  { x: 240, z0: 140,  h: 1.2, w: 8,  len: 9 },
  { x: 290, z0: 280,  h: 2.8, w: 15, len: 17 },
  { x: 250, z0: 420,  h: 1.6, w: 10, len: 12 },
  { x: 310, z0: 520,  h: 2.4, w: 12, len: 15 },
  // second wave
  { x: 130, z0: -330, h: 2.0, w: 10, len: 13 },
  { x: 60,  z0: -60,  h: 1.7, w: 9,  len: 12 },
  { x: 70,  z0: 170,  h: 2.6, w: 12, len: 16 },
  { x: 180, z0: -20,  h: 1.4, w: 8,  len: 10 },
  { x: 230, z0: -70,  h: 1.8, w: 10, len: 12 },
  { x: 280, z0: 110,  h: 1.3, w: 8,  len: 9 },
  { x: 320, z0: 210,  h: 2.2, w: 11, len: 14 },
  { x: 140, z0: 490,  h: 1.5, w: 9,  len: 11 },
  { x: 270, z0: 490,  h: 1.9, w: 10, len: 12 },
];

// additive height contribution of all jump kickers at (x, z)
export function jumpDelta(x, z) {
  let d = 0;
  for (const j of JUMPS) {
    const lx = (x - j.x) / (j.w * 0.5);
    if (Math.abs(lx) > 1) continue;
    const dz = z - j.z0;
    if (dz < 0 || dz > j.len + 3) continue;
    const lat = 1 - smooth(0.65, 1, Math.abs(lx));
    const prof = dz <= j.len
      ? j.h * Math.pow(dz / j.len, 2.3)
      : j.h * (1 - (dz - j.len) / 3);
    d += prof * lat;
  }
  return d;
}

// grindable rails: straight boxes running downhill (+z) at fixed x.
// segs = section lengths along z; joints sit h above local ground so
// multi-section rails angle with the slope curvature. Width is ski-width.
export const RAILS = [
  { x: 120, z0: -60,  segs: [55, 45],         h: 0.45 },
  { x: 160, z0: 220,  segs: [120],            h: 0.45 },
  { x: 270, z0: -240, segs: [40, 45, 35],     h: 0.45 },
  { x: 250, z0: 220,  segs: [70, 50],         h: 0.45 },
  { x: 90,  z0: 480,  segs: [45, 45, 40],     h: 0.45 },
  { x: 300, z0: 380,  segs: [90],             h: 0.45 },
  { x: 140, z0: -300, segs: [60, 60],         h: 0.45 },
];
