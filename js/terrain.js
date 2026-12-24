import * as THREE from '../vendor/three.module.js';
import { parkMask, jumpDelta, pipeInfo, pipeChannelMask, pipeGapAt, PIPE, slalomMask } from './parkdef.js';

// World bounds: x in [-600,600], z in [-800,800]. Downhill is +z.
// Camera looks +z, so the player's LEFT is world +x.
export const BOUNDS = { minX: -600, maxX: 600, minZ: -800, maxZ: 800 };
export const LIFT = {
  bottom: new THREE.Vector3(0, 0, 748),
  top: new THREE.Vector3(0, 0, -728),
};

// ---------- deterministic noise ----------
function hash2(x, y) {
  let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let v = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += amp * vnoise(x * f, y * f); amp *= 0.5; f *= 2.03; }
  return v;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- mountain peaks ----------
const PEAKS = [
  { x: -380, z: -620, a: 185, r: 290 },
  { x: 400, z: -560, a: 165, r: 270 },
  { x: -560, z: -80, a: 145, r: 310 },
  { x: 540, z: 60, a: 155, r: 295 },
  { x: -340, z: 1150, a: 95, r: 470 },
  { x: 360, z: 1200, a: 100, r: 490 },
  { x: -80, z: -980, a: 210, r: 410 }, // high backdrop behind top station
];

function gauss(x, z, p) {
  const dx = x - p.x, dz = z - p.z;
  return p.a * Math.exp(-(dx * dx + dz * dz) / (p.r * p.r));
}

export function baseHeight(x, z, detail = 1) {
  const t = clamp((z + 800) / 1600, 0, 1);
  let h = 400 * Math.pow(1 - t, 1.02) + 12;
  for (const p of PEAKS) h += gauss(x, z, p);
  h += (fbm(x * 0.006 + 7.3, z * 0.006 - 2.1, 4) - 0.5) * 44 * (0.4 + 0.6 * Math.sin(t * Math.PI)) * detail;
  h += (vnoise(x * 0.022, z * 0.022) - 0.5) * 8 * detail;
  return h;
}

// ---------- THE race course: realistic alpine GS track ----------
export const COURSE_HALF_WIDTH = 4.2; // realistic gate opening half-width (8.4m gap)
export const COURSE_WIDTH = 52;       // groomed piste corridor

const COURSE_XZ = (() => {
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const z = -640 + t * 1422;
    const taper = Math.pow(Math.sin(Math.PI * t), 0.7);
    let x = -(70 + 34 * Math.sin(i * 0.72) * taper);
    x = Math.min(x, -56); // stay well clear of the lift corridor & its terrain bench
    pts.push([x, z]);
  }
  return pts;
})();

export const COURSE = (() => {
  const n = COURSE_XZ.length;
  const base = baseHeight(COURSE_XZ[0][0], COURSE_XZ[0][1]) - 10;
  const end = baseHeight(COURSE_XZ[n - 1][0], COURSE_XZ[n - 1][1]) + 15;
  const pts = [];
  let len = 0;
  for (let i = 0; i < n; i++) {
    const [x, z] = COURSE_XZ[i];
    const t = i / (n - 1);
    const y = base - (base - end) * (t * t * (3 - 2 * t) * 0.35 + t * 0.65);
    pts.push(new THREE.Vector3(x, y, z));
    if (i > 0) len += pts[i].distanceTo(pts[i - 1]);
  }
  return { pts, length: len, width: COURSE_WIDTH };
})();

const SEGS = [];
for (let i = 0; i < COURSE.pts.length - 1; i++) {
  const a = COURSE.pts[i], b = COURSE.pts[i + 1];
  SEGS.push({ a, b, len: a.distanceTo(b) });
}

const _ci = { d: 1e9, y: 0, mask: 0, seg: -1, u: 0 };
export function courseInfoAt(x, z) {
  const r = _ci;
  r.d = 1e9; r.mask = 0; r.seg = -1;
  for (let i = 0; i < SEGS.length; i++) {
    const s = SEGS[i];
    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
    const l2 = dx * dx + dz * dz || 1e-6;
    let u = ((x - s.a.x) * dx + (z - s.a.z) * dz) / l2;
    u = clamp(u, 0, 1);
    const px = s.a.x + dx * u, pz = s.a.z + dz * u;
    const ddx = x - px, ddz = z - pz;
    const d = Math.sqrt(ddx * ddx + ddz * ddz);
    if (d < r.d) {
      r.d = d; r.seg = i; r.u = u;
      r.y = s.a.y + (s.b.y - s.a.y) * u;
      r.mask = 1 - smooth(COURSE.width * 0.55, COURSE.width * 1.35, d);
    }
  }
  return r;
}

function courseBumps(x, z) {
  return (vnoise(x * 0.11 + 3.7, z * 0.11 - 1.2) - 0.5) * 1.5 *
         (0.5 + 0.5 * Math.sin(x * 0.04 + z * 0.025));
}

function connectorMask(x, z) {
  const ax = 0, az = -685;
  const bx = COURSE.pts[2].x, bz = COURSE.pts[2].z;
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
  const px = ax + dx * u, pz = az + dz * u;
  const d = Math.hypot(x - px, z - pz);
  return 1 - smooth(12, 26, d);
}

// Smooth lift-corridor terrain height at z so sides of the lift aren't steep cliffs
export function liftCorridorY(z) {
  return baseHeight(2.3, z, 0.10);
}

// Terrain height WITHOUT jump kickers (jump kickers are rendered as crisp 3D park meshes + added in heightAt)
export function carvedBaseHeight(x, z) {
  let h = baseHeight(x, z);

  const ci = courseInfoAt(x, z);
  if (ci.mask > 0) {
    const edge = Math.min(ci.d / COURSE.width, 1) * 1.6 * smooth(COURSE.width * 0.55, COURSE.width, ci.d);
    const ch = ci.y + edge + courseBumps(x, z) * 0.45 * ci.mask;
    h = h * (1 - ci.mask) + ch * ci.mask;
  }

  // natural ski rollers on the outer freeride side (x > 350)
  if (x > 350 && z > -500 && z < 650) {
    const roller = Math.max(0, Math.sin(z * 0.032) - 0.65) * 2.8;
    h += roller * smooth(350, 390, x);
  }

  // terrain park: smooth groomed floor (the half-pipe channel is a separate
  // segmented mesh in park.js; physics samples it analytically in heightAt)
  const pm = parkMask(x, z);
  if (pm > 0.001) {
    const k = pm * 0.94;
    h = h * (1 - k) + baseHeight(x, z, 0.10) * k;
  }
  // bed the terrain under the pipe channel so the wall mesh isn't buried —
  // sits ~1m below the pipe floor, hidden inside the solid wall segments
  const pcm = pipeChannelMask(x, z);
  if (pcm > 0.001) {
    const rimY = baseHeight(PIPE.xc, z, 0.10) + 1.0;
    const bedY = rimY - PIPE.depth - 1.0;
    h = h * (1 - pcm) + bedY * pcm;
  }

  // Wide, gently graded corridor along the chairlift (x around 2.3) — applied after course/park
  // so neither the race course ridge nor hillside noise creates steep side drops or bumps under the lift
  if (z > -755 && z < 775) {
    const ld = Math.abs(x - 2.3);
    if (ld < 30) {
      const lm = 1 - smooth(12, 30, ld);
      const ly = liftCorridorY(z);
      h = h * (1 - lm) + ly * lm;
    }
  }

  // bottom lift station wide smooth apron
  const ed = Math.hypot(x / 125, (z - 752) / 115);
  if (ed < 1) {
    const m = 1 - smooth(0.45, 1.0, ed);
    let apronY = baseHeight(x, z, 0.10);
    if (ci.mask > 0 && x < -12) apronY = apronY * (1 - ci.mask) + ci.y * ci.mask;
    h = h * (1 - m) + apronY * m;
  }
  const sd = Math.hypot((x - 2.3) / 16, (z - 752) / 14);
  if (sd < 1) {
    const m = 1 - smooth(0.55, 1.0, sd);
    h = h * (1 - m) + liftCorridorY(752) * m;
  }
  const ts = Math.hypot((x - 2.3) / 48, (z + 728) / 42);
  if (ts < 1) {
    const m = 1 - smooth(0.42, 1.0, ts);
    h = h * (1 - m) + liftCorridorY(-728) * m;
  }
  return h;
}

export function carvedHeight(x, z) {
  return carvedBaseHeight(x, z) + jumpDelta(x, z);
}

// ---------- procedural snow micro-texture ----------
function makeSnowTextures() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  const img = ctx.getImageData(0, 0, 256, 256);
  const d = img.data;
  let s = 918273;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < d.length; i += 4) {
    const n = 238 + Math.floor(r() * 18);
    d[i] = n;
    d[i + 1] = Math.min(255, n + 2);
    d[i + 2] = 255;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  ctx.strokeStyle = 'rgba(210, 225, 242, 0.25)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 256; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(95, 130);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- grid ----------
const NX = 301, NZ = 441;
const X0 = BOUNDS.minX, X1 = BOUNDS.maxX, Z0 = BOUNDS.minZ, Z1 = BOUNDS.maxZ;
const DX = (X1 - X0) / (NX - 1), DZ = (Z1 - Z0) / (NZ - 1);

let heightGrid = null;

export function buildTerrain(scene) {
  heightGrid = new Float32Array(NX * NZ);
  const positions = new Float32Array(NX * NZ * 3);
  const colors = new Float32Array(NX * NZ * 3);
  const uvs = new Float32Array(NX * NZ * 2);

  for (let iz = 0; iz < NZ; iz++) {
    for (let ix = 0; ix < NX; ix++) {
      const x = X0 + ix * DX, z = Z0 + iz * DZ;
      const h = carvedBaseHeight(x, z);
      const idx = iz * NX + ix;
      heightGrid[idx] = h;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = h;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = ix / (NX - 1);
      uvs[idx * 2 + 1] = iz / (NZ - 1);
    }
  }

  const snowCol = new THREE.Color(0xf6faff);
  const shadeCol = new THREE.Color(0xd5e3f4);
  const courseCol = new THREE.Color(0xe3edf8);
  const dyeBlueCol = new THREE.Color(0x88b4e3);
  const parkCol = new THREE.Color(0xd3e4f6);

  const rockCol = new THREE.Color(0x4b5563);
  const c = new THREE.Color();

  for (let iz = 0; iz < NZ; iz++) {
    for (let ix = 0; ix < NX; ix++) {
      const x = X0 + ix * DX, z = Z0 + iz * DZ;
      const idx = iz * NX + ix;

      const iL = iz * NX + Math.max(0, ix - 1);
      const iR = iz * NX + Math.min(NX - 1, ix + 1);
      const iD = Math.max(0, iz - 1) * NX + ix;
      const iU = Math.min(NZ - 1, iz + 1) * NX + ix;
      const gx = (heightGrid[iR] - heightGrid[iL]) / (2 * DX);
      const gz = (heightGrid[iU] - heightGrid[iD]) / (2 * DZ);
      const slope = Math.hypot(gx, gz);

      const ci = courseInfoAt(x, z);
      const conn = connectorMask(x, z);
      const n = fbm(x * 0.012, z * 0.012, 3);

      c.copy(snowCol).lerp(shadeCol, n * 0.65);

      const pisteMask = Math.max(ci.mask, conn * 0.8);
      if (pisteMask > 0.04) {
        c.lerp(courseCol, pisteMask * 0.65);
      }

      const pm = parkMask(x, z);
      if (pm > 0.05) c.lerp(parkCol, pm * 0.4);

      if (ci.seg >= 2 && ci.seg <= SEGS.length - 2) {
        const edgeBand = Math.exp(-Math.pow((ci.d - COURSE.width * 0.56) / 1.8, 2));
        if (edgeBand > 0.08) c.lerp(dyeBlueCol, edgeBand * 0.45);
      }

      const rockMask = smooth(0.68, 1.05, slope) * (1 - pisteMask * 0.9) * (1 - pm * 0.95);
      if (rockMask > 0.01) {
        c.lerp(rockCol, rockMask * 0.82);
      }

      c.offsetHSL(0, 0, (n - 0.5) * 0.03);
      colors[idx * 3] = c.r;
      colors[idx * 3 + 1] = c.g;
      colors[idx * 3 + 2] = c.b;
    }
  }

  const indices = new Uint32Array((NX - 1) * (NZ - 1) * 6);
  let k = 0;
  for (let iz = 0; iz < NZ - 1; iz++) {
    for (let ix = 0; ix < NX - 1; ix++) {
      const a = iz * NX + ix, b = a + 1, cc = a + NX, d = cc + 1;
      indices[k++] = a; indices[k++] = cc; indices[k++] = b;
      indices[k++] = b; indices[k++] = cc; indices[k++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const snowTex = makeSnowTextures();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: snowTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);

  buildTrees(scene);
  buildRocks(scene);
  buildBaseChalet(scene);
  return mesh;
}

export function gridHeightAt(x, z) {
  const fx = clamp((x - X0) / DX, 0, NX - 1.001);
  const fz = clamp((z - Z0) / DZ, 0, NZ - 1.001);
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const ux = fx - ix, uz = fz - iz;
  const i00 = iz * NX + ix, i10 = i00 + 1, i01 = i00 + NX, i11 = i01 + 1;
  const h00 = heightGrid[i00], h10 = heightGrid[i10];
  const h01 = heightGrid[i01], h11 = heightGrid[i11];
  return (h00 * (1 - ux) + h10 * ux) * (1 - uz) + (h01 * (1 - ux) + h11 * ux) * uz;
}

export function heightAt(x, z) {
  let base = gridHeightAt(x, z);
  // Analytic half-pipe surface — the channel is a separate mesh in park.js,
  // but physics samples the exact profile here (smooth, no grid interpolation)
  if (x > PIPE.xc - PIPE.halfW * 1.7 && x < PIPE.xc + PIPE.halfW * 1.7 &&
      z > PIPE.z0 - 50 && z < PIPE.z1 + 50) {
    const pi = pipeInfo(x, z);
    // inside a segment gap there is no wall — fall through to the bedded terrain
    if (pi.mask > 0.001 && !pipeGapAt(z)) {
      // rim from the raw base height — gridHeightAt returns the bed inside the channel
      const rimY = baseHeight(PIPE.xc, z, 0.10) + 1.0;
      const surf = rimY + pi.offset;
      base = base * (1 - pi.mask) + surf * pi.mask;
    }
  }
  // Fast analytical jump height evaluation so kicker lips are razor-sharp
  if (x > -2 && x < 355 && z > -705 && z < 560) {
    return base + jumpDelta(x, z);
  }
  return base;
}

export function normalAt(x, z) {
  const e = 1.2;
  const hl = heightAt(x - e, z), hr = heightAt(x + e, z);
  const hd = heightAt(x, z - e), hu = heightAt(x, z + e);
  const n = new THREE.Vector3(hl - hr, 2 * e, hd - hu);
  return n.normalize();
}

export function onCourse(x, z) {
  const ci = courseInfoAt(x, z);
  return ci.mask > 0.35;
}

// ---------- trees, rocks, and solid building boxes ----------
export const trees = [];
export const solidBoxes = [];

function buildTrees(scene) {
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 3.2, 6);
  trunkGeo.translate(0, 1.6, 0);
  // three silhouette variants: classic spruce, full pine, slim larch
  const VARIANTS = [
    { // classic tiered spruce
      leaf: [2.1, 6.0, 5.5], leaf2: [1.55, 4.6, 8.2], cap: [1.0, 2.8, 9.7],
      hue: 0.35, sat: 0.34, lit: 0.23,
    },
    { // broad full pine
      leaf: [2.7, 5.2, 5.0], leaf2: [2.05, 4.4, 7.7], cap: [1.35, 2.6, 9.4],
      hue: 0.33, sat: 0.38, lit: 0.21,
    },
    { // slim tall larch
      leaf: [1.7, 6.8, 5.9], leaf2: [1.2, 5.2, 8.8], cap: [0.8, 2.4, 10.4],
      hue: 0.29, sat: 0.30, lit: 0.26,
    },
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3829, roughness: 1 });
  const leafMats = VARIANTS.map(v => new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(v.hue, v.sat, v.lit), roughness: 0.95,
  }));
  const leaf2Mats = leafMats.map(m => m.clone());
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xeaf2fb, roughness: 0.85 });

  const spots = [];
  let seed = 12345;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 7500 && spots.length < 1300; i++) {
    const x = X0 + 15 + rnd() * (X1 - X0 - 30);
    const z = Z0 + 20 + rnd() * (Z1 - Z0 - 90);
    if (z > 755) continue;
    const ci = courseInfoAt(x, z);
    if (ci.mask > 0 && ci.d < COURSE.width * 0.72 + 10) continue;
    if (connectorMask(x, z) > 0.15) continue;
    if (parkMask(x, z) > 0.35) continue;
    if (slalomMask(x, z) > 0.3) continue; // slalom course is clear
    if (Math.abs(x - 2.3) < 20 && z > -735 && z < 755) continue; // lift corridor
    if (Math.hypot(x, z + 728) < 55 || Math.hypot(x / 125, (z - 752) / 115) < 1.05) continue;
    const h = heightAt(x, z);
    if (h < 28) continue;
    const dist = ci.d;
    const density = dist > COURSE.width + 25 ? 0.88 : 0.35;
    if (rnd() > density * (0.5 + h / 700)) continue;
    const s = 0.7 + rnd() * 0.95;
    spots.push({ x, z, y: h - 0.35, s, rot: rnd() * Math.PI * 2, v: (rnd() * 3) | 0, tx: (rnd() - 0.5) * 0.1, tz: (rnd() - 0.5) * 0.1 });
    // collision = trunk only: thin cylinder up to the bottom of the canopy.
    // The green is skiiable — weave under branches, just don't hit the trunk.
    trees.push({ x, z, r: 0.45 * s, top: h - 0.35 + 3.3 * s });
  }

  const n = spots.length;
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
  trunk.castShadow = true; trunk.receiveShadow = true;

  // per-variant canopy meshes
  const groups = VARIANTS.map(() => []);
  spots.forEach((p, i) => groups[p.v].push(i));
  const variantMeshes = VARIANTS.map((v, vi) => {
    const cnt = groups[vi].length;
    const leafGeo = new THREE.ConeGeometry(v.leaf[0], v.leaf[1], 7);
    leafGeo.translate(0, v.leaf[2], 0);
    const leaf2Geo = new THREE.ConeGeometry(v.leaf2[0], v.leaf2[1], 7);
    leaf2Geo.translate(0, v.leaf2[2], 0);
    const capGeo = new THREE.ConeGeometry(v.cap[0], v.cap[1], 7);
    capGeo.translate(0, v.cap[2], 0);
    const leaf = new THREE.InstancedMesh(leafGeo, leafMats[vi], cnt);
    const leaf2 = new THREE.InstancedMesh(leaf2Geo, leaf2Mats[vi], cnt);
    const snowCap = new THREE.InstancedMesh(capGeo, snowCapMat, cnt);
    for (const im of [leaf, leaf2, snowCap]) { im.castShadow = true; im.receiveShadow = true; }
    return { leaf, leaf2, snowCap, cnt };
  });

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  const col = new THREE.Color();
  const counters = VARIANTS.map(() => 0);
  for (let i = 0; i < n; i++) {
    const p = spots[i];
    e.set(p.tx, p.rot, p.tz); q.setFromEuler(e);
    v.set(p.x, p.y, p.z); sc.set(p.s, p.s * (0.9 + (i % 5) * 0.08), p.s);
    m.compose(v, q, sc);
    trunk.setMatrixAt(i, m);
    const vm = variantMeshes[p.v];
    const slot = counters[p.v]++;
    vm.leaf.setMatrixAt(slot, m);
    vm.leaf2.setMatrixAt(slot, m);
    vm.snowCap.setMatrixAt(slot, m);
    col.setHSL(VARIANTS[p.v].hue + ((i % 7) - 3) * 0.012, VARIANTS[p.v].sat, VARIANTS[p.v].lit + (i % 4) * 0.02);
    vm.leaf.setColorAt(slot, col);
    vm.leaf2.setColorAt(slot, col.clone().offsetHSL(0, 0, 0.04));
  }
  trunk.instanceMatrix.needsUpdate = true;
  scene.add(trunk);
  for (const vm of variantMeshes) {
    for (const im of [vm.leaf, vm.leaf2, vm.snowCap]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      scene.add(im);
    }
  }

}

function buildRocks(scene) {
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
  const capGeo = new THREE.SphereGeometry(1.15, 8, 6);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xeaf2fb, roughness: 0.9, flatShading: true });
  const spots = [];
  let seed = 98765;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 900 && spots.length < 180; i++) {
    const x = X0 + 25 + rnd() * (X1 - X0 - 50);
    const z = Z0 + 30 + rnd() * (Z1 - Z0 - 110);
    const ci = courseInfoAt(x, z);
    if (ci.mask > 0.01 || ci.d < COURSE.width + 12) continue;
    if (connectorMask(x, z) > 0.05) continue;
    if (Math.abs(x - 2.3) < 22) continue;
    if (parkMask(x, z) > 0.35) continue;
    if (slalomMask(x, z) > 0.3) continue;
    if (Math.hypot(x / 125, (z - 752) / 115) < 1.05) continue;
    const h = heightAt(x, z);
    const s = 0.7 + rnd() * 1.9;
    spots.push({ x, z, y: h - 0.3 * s, s, rx: rnd() * Math.PI, ry: rnd() * Math.PI });
    trees.push({ x, z, r: 1.15 * s, top: h + 0.9 * s });
  }
  const n = spots.length;
  const im = new THREE.InstancedMesh(rockGeo, rockMat, n);
  const caps = new THREE.InstancedMesh(capGeo, capMat, n);
  im.castShadow = true;
  im.receiveShadow = true;
  caps.castShadow = true;
  caps.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  const col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const p = spots[i];
    e.set(p.rx, p.ry, 0); q.setFromEuler(e);
    v.set(p.x, p.y, p.z);
    sc.set(p.s * 1.2, p.s * 0.75, p.s);
    m.compose(v, q, sc);
    im.setMatrixAt(i, m);
    // gray-brown rock color variation
    col.setHSL(0.58 + (rnd() - 0.5) * 0.05, 0.06 + rnd() * 0.1, 0.32 + rnd() * 0.18);
    im.setColorAt(i, col);
    // snow cap perched on the upper face
    e.set(p.rx * 0.6, p.ry, (rnd() - 0.5) * 0.4); q.setFromEuler(e);
    v.set(p.x, p.y + p.s * 0.72, p.z);
    sc.set(p.s * 0.85, p.s * 0.4, p.s * 0.85);
    m.compose(v, q, sc);
    caps.setMatrixAt(i, m);
  }
  im.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  scene.add(im, caps);
}

function buildBaseChalet(scene) {
  const g = new THREE.Group();
  const x = 36, z = 758;
  const rotY = -0.35;
  const y = heightAt(x, z);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6d472c, roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c3642, roughness: 0.75 });
  const snowRoofMat = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.85 });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xffd584, emissive: 0xffa834, emissiveIntensity: 0.75, roughness: 0.3,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(18, 2.2, 13), stoneMat);
  base.position.y = 1.1;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(17.4, 4.4, 12.4), woodMat);
  cabin.position.y = 4.4;

  const roofL = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.35, 8.2), roofMat);
  roofL.position.set(0, 8.1, -3.1);
  roofL.rotation.x = -0.46;
  const snowL = new THREE.Mesh(new THREE.BoxGeometry(19.8, 0.35, 8.3), snowRoofMat);
  snowL.position.set(0, 8.4, -3.1);
  snowL.rotation.x = -0.46;

  const roofR = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.35, 8.2), roofMat);
  roofR.position.set(0, 8.1, 3.1);
  roofR.rotation.x = 0.46;
  const snowR = new THREE.Mesh(new THREE.BoxGeometry(19.8, 0.35, 8.3), snowRoofMat);
  snowR.position.set(0, 8.4, 3.1);
  snowR.rotation.x = 0.46;

  for (const wx of [-5.2, 0, 5.2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.8, 0.2), winMat);
    win.position.set(wx, 4.6, -6.25);
    g.add(win);
  }
  const chim = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.0, 1.3), stoneMat);
  chim.position.set(-5.5, 9.2, 1.2);

  g.add(base, cabin, roofL, snowL, roofR, snowR, chim);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, y - 0.3, z);
  g.rotation.y = rotY;
  scene.add(g);

  // Register solid collision box so skier cannot pass through the building
  solidBoxes.push({
    x, z,
    hx: 9.0, hz: 6.5,
    cos: Math.cos(rotY), sin: Math.sin(rotY),
    topY: y + 9.2,
    name: 'chalet',
  });
}
