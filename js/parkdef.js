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

// long symmetric half-pipe running downhill (+z) through the middle of the park
export const PIPE = { xc: 205, halfW: 12.6, depth: 9.0, z0: -220, z1: 340 };

// Returns { mask, delta } where delta is relative to the level pipe rim at baseHeight(PIPE.xc, z)
export function pipeInfo(x, z) {
  const pu = (x - PIPE.xc) / PIPE.halfW;
  const az = Math.abs(pu);
  if (az >= 1.7) return { mask: 0, offset: 0 };
  const pz = smooth(PIPE.z0 - 45, PIPE.z0 + 35, z) * (1 - smooth(PIPE.z1 - 35, PIPE.z1 + 45, z));
  if (pz <= 0) return { mask: 0, offset: 0 };
  const eu = Math.min(az, 1);
  // Segmented pipe wall: smooth arc up the bottom, a steep near-vertical
  // section, then the lip curls back over the coping ("almost inverted").
  // wall > 1 lifts the surface above the rim — a formed coping roll.
  const flat = 0.15; // flat-bottom half-width as a fraction of PIPE.halfW
  const t = eu <= flat ? 0 : Math.min(1, (eu - flat) / (1 - flat));
  // smooth convex wall: flat at the bottom, steepening toward a near-vertical
  // lip, plus a gaussian overshoot bump that forms the coping roll
  let wall = Math.pow(t, 1.9);
  wall += 0.22 * Math.exp(-Math.pow((t - 0.93) / 0.055, 2));
  const offset = -PIPE.depth * (1 - wall);
  // mask stays 1 inside the channel, fades out over a wide berm approach (az 1.0→1.6)
  const mask = pz * (1 - smooth(1.0, 1.6, az));
  return { mask, offset };
}

// Segment layout for the wall meshes — shared by park.js (geometry) and
// terrain.js heightAt (physics must skip the pipe surface inside the gaps)
export const PIPE_SEGS = { n: 4, gap: 0, inset: -45 };
export function pipeGapAt(z) {
  const { n, gap, inset } = PIPE_SEGS;
  const zBot = PIPE.z0 + inset, zTop = PIPE.z1 - inset;
  const seg = (zTop - zBot - gap * (n - 1)) / n;
  for (let s = 0; s < n - 1; s++) {
    const g0 = zBot + s * (seg + gap) + seg;
    if (z >= g0 && z <= g0 + gap) return true;
  }
  return false;
}

// generous "inside the half-pipe" zone — used to relax landing checks there
export function inPipeArea(x, z) {
  return Math.abs(x - PIPE.xc) < PIPE.halfW * 1.8 &&
    z > PIPE.z0 - 50 && z < PIPE.z1 + 50;
}

// Narrower mask covering just the channel footprint — used to bed the terrain
// underneath the pipe so the wall mesh isn't buried by the flat park floor.
export function pipeChannelMask(x, z) {
  const az = Math.abs((x - PIPE.xc) / PIPE.halfW);
  const pz = smooth(PIPE.z0 - 45, PIPE.z0 + 35, z) * (1 - smooth(PIPE.z1 - 35, PIPE.z1 + 45, z));
  return pz * (1 - smooth(1.0, 1.15, az));
}

// kickers: ramp starts at z0, lip at z0+len, h = lip height, w = width, len = ramp length
export const JUMPS = [
  { x: 110, z0: -200, h: 2.1, w: 10, len: 12 },
  { x: 150, z0: -80,  h: 2.8, w: 12, len: 15 },
  { x: 95,  z0: 60,   h: 1.8, w: 9,  len: 10 },
  { x: 170, z0: 180,  h: 3.4, w: 14, len: 17 },
  { x: 120, z0: 320,  h: 2.2, w: 10, len: 13 },
  { x: 80,  z0: 460,  h: 2.6, w: 11, len: 14 },
  { x: 260, z0: -160, h: 2.0, w: 10, len: 11 },
  { x: 300, z0: 0,    h: 2.5, w: 12, len: 14 },
  { x: 240, z0: 140,  h: 1.7, w: 9,  len: 9 },
  { x: 290, z0: 280,  h: 3.2, w: 15, len: 17 },
  { x: 250, z0: 420,  h: 2.1, w: 10, len: 12 },
  { x: 310, z0: 520,  h: 2.8, w: 12, len: 15 },
  // second wave
  { x: 130, z0: -330, h: 2.3, w: 10, len: 13 },
  { x: 60,  z0: -60,  h: 2.1, w: 10, len: 12 },
  { x: 70,  z0: 170,  h: 2.9, w: 12, len: 16 },
  { x: 180, z0: -20,  h: 1.9, w: 9,  len: 10 },
  { x: 230, z0: -70,  h: 2.2, w: 10, len: 12 },
  { x: 280, z0: 110,  h: 1.8, w: 9,  len: 10 },
  { x: 320, z0: 210,  h: 2.6, w: 11, len: 14 },
  { x: 140, z0: 490,  h: 2.0, w: 10, len: 11 },
  { x: 270, z0: 490,  h: 2.3, w: 10, len: 12 },
  // lift-cable step-up kicker near top unload so players can launch directly onto the return cable (x=4.6)
  { x: 4.6, z0: -696, h: 5.25, w: 6.5, len: 15, isLiftKicker: true },
];

// additive height contribution of all jump kickers at (x, z)
export function jumpDelta(x, z) {
  let d = 0;
  for (const j of JUMPS) {
    const lx = (x - j.x) / (j.w * 0.5);
    if (Math.abs(lx) > 1) continue;
    const dz = z - j.z0;
    if (dz < 0 || dz > j.len + 2.2) continue;
    const lat = 1 - smooth(0.72, 1, Math.abs(lx));
    const prof = dz <= j.len
      ? j.h * Math.pow(dz / j.len, 2.0)
      : j.h * (1 - (dz - j.len) / 2.2);
    d += prof * lat;
  }
  return d;
}

// slalom course: single-flag gates on the right (+x) side near the top of the lift,
// before the main downhill race start. Pure math, no three.js.
export const SLALOM_PTS = [
  [72, -668], [90, -655], [80, -625], [90, -595],
  [80, -565], [90, -535], [80, -505], [90, -475],
  [80, -445], [90, -415], [80, -385], [90, -355],
  [80, -325], [90, -295], [80, -265], [90, -235],
];

// 1 inside the slalom corridor, 0 outside — used to clear trees/rocks
export function slalomMask(x, z) {
  let d = 1e9;
  for (let i = 0; i < SLALOM_PTS.length - 1; i++) {
    const ax = SLALOM_PTS[i][0], az = SLALOM_PTS[i][1];
    const dx = SLALOM_PTS[i + 1][0] - ax, dz = SLALOM_PTS[i + 1][1] - az;
    const l2 = dx * dx + dz * dz || 1e-6;
    let u = ((x - ax) * dx + (z - az) * dz) / l2;
    u = Math.max(0, Math.min(1, u));
    const dd = Math.hypot(x - (ax + dx * u), z - (az + dz * u));
    if (dd < d) d = dd;
  }
  return 1 - smooth(9, 15, d);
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
