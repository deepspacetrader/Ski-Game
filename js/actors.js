import * as THREE from '../vendor/three.module.js';
import { heightAt, normalAt } from './terrain.js';

const M = (c, r = 0.8, m = 0.0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

// subtle woven-fabric texture (near-white so it multiplies the material color)
let _fabricTex = null;
function fabricTexture() {
  if (_fabricTex) return _fabricTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 3200; i++) {
    const v = 225 + ((Math.random() * 30) | 0);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  _fabricTex = t;
  return t;
}

// ski topsheet graphic: gradient base + center stripe + diagonal sweeps
function skiTopTexture(hex) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 512;
  const ctx = c.getContext('2d');
  const base = new THREE.Color(hex);
  const lite = base.clone().offsetHSL(0, 0.06, 0.10);
  const dark = base.clone().offsetHSL(0, -0.05, -0.13);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, '#' + dark.getHexString());
  g.addColorStop(0.5, '#' + lite.getHexString());
  g.addColorStop(1, '#' + dark.getHexString());
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 512);
  // center racing stripe
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(52, 0, 24, 512);
  // diagonal graphic sweeps
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (const off of [26, 96]) {
    ctx.beginPath();
    ctx.moveTo(off, 512); ctx.lineTo(off + 24, 512);
    ctx.lineTo(off - 24, 0); ctx.lineTo(off - 48, 0);
    ctx.closePath(); ctx.fill();
  }
  // subtle top-sheet grain
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(255,255,255,${(Math.random() * 0.05).toFixed(3)})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 512, 2, 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Build a stylized but realistic articulated alpine skier. Faces +z.
// Hierarchy:
//   group (world pos & yaw heading)
//     -> slopeGroup (terrain slope pitch/roll alignment)
//       -> airPivot (at center of mass y=0.85; airYaw/airFlip/airRoll rotate body + skis together!)
//         -> rig (offset y=-0.85)
//           -> body (hips/torso/legs/arms/head)
//           -> skiL, skiR (with bindings + boots attached!)
export function buildSkier(opts = {}) {
  const jacket = opts.jacket ?? 0xd23b2e;
  const pants = opts.pants ?? 0x1c2733;
  const helmet = opts.helmet ?? 0xf5f5f5;
  const skiColor = opts.skiColor ?? 0xd83428;

  const group = new THREE.Group();
  const slopeGroup = new THREE.Group();
  const airPivot = new THREE.Group();
  airPivot.position.y = 0.85;
  airPivot.rotation.order = 'YXZ';
  const rig = new THREE.Group();
  rig.position.y = -0.85;

  group.add(slopeGroup);
  slopeGroup.add(airPivot);
  airPivot.add(rig);

  const body = new THREE.Group(); // torso/hips/arms/head lean & crouch
  rig.add(body);

  const skiMat = M(skiColor, 0.35, 0.15);
  const skiSideMat = M(new THREE.Color(skiColor).offsetHSL(0, -0.06, -0.09).getHex(), 0.42, 0.2);
  const skiTopMat = new THREE.MeshStandardMaterial({
    map: skiTopTexture(skiColor), roughness: 0.28, metalness: 0.18,
  });
  const skiEdgeMat = M(0xb9c2cf, 0.25, 0.85);
  const baseMat = M(0x181c22, 0.4, 0.2);
  const bootMat = M(0x14181f, 0.5, 0.1);
  const buckleMat = M(0xd0d6de, 0.3, 0.7);

  function skiWithBoot(x) {
    const g = new THREE.Group();
    // main camber body — textured topsheet on top, dark base below, tinted sides
    const plank = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.022, 1.66),
      [skiSideMat, skiSideMat, skiTopMat, baseMat, skiSideMat, skiSideMat]
    );
    plank.position.y = 0.025;
    // metal edges along both sides
    for (const sx of [-0.0475, 0.0475]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.028, 1.6), skiEdgeMat);
      edge.position.set(sx, 0.026, 0);
      g.add(edge);
    }
    // upturned shovel tip
    const tip1 = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.02, 0.20), skiMat);
    tip1.position.set(0, 0.048, 0.91);
    tip1.rotation.x = -0.26;
    const tip2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.018, 0.14), baseMat);
    tip2.position.set(0, 0.098, 1.05);
    tip2.rotation.x = -0.68;
    // slight twin-tip tail
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.16), baseMat);
    tail.position.set(0, 0.044, -0.89);
    tail.rotation.x = 0.25;

    // alpine bindings (toe + heel)
    const toeBind = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.11), baseMat);
    toeBind.position.set(0, 0.052, 0.14);
    const heelBind = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.13), baseMat);
    heelBind.position.set(0, 0.056, -0.16);

    // ski boot locked into binding
    const bootLower = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.11, 0.28), bootMat);
    bootLower.position.set(0, 0.115, 0.01);
    const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.055, 0.18, 8), bootMat);
    bootCuff.position.set(0, 0.22, -0.04);
    bootCuff.rotation.x = 0.14; // forward ski boot lean
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.028, 0.09), buckleMat);
    strap.position.set(0, 0.27, -0.03);

    g.add(plank, tip1, tip2, tail, toeBind, heelBind, bootLower, bootCuff, strap);
    g.position.set(x, 0, 0);
    return g;
  }

  const skiL = skiWithBoot(-0.16);
  const skiR = skiWithBoot(0.16);
  rig.add(skiL, skiR);

  // Articulated legs (thigh + knee + shin) attached to body so crouch & chairlift bend naturally
  const legMat = M(pants, 0.88);
  const fabric = fabricTexture();
  legMat.map = fabric; legMat.bumpMap = fabric; legMat.bumpScale = 0.03;
  legMat.needsUpdate = true;
  function makeLeg(x) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.82, -0.02);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.38, 8), legMat);
    thigh.position.y = -0.19;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.38;
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.066, 8, 8), legMat);
    knee.add(kneeCap);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.055, 0.34, 8), legMat);
    shin.position.y = -0.17;
    knee.add(shin);

    hip.add(knee);
    return { hip, knee };
  }
  const legL = makeLeg(-0.15);
  const legR = makeLeg(0.15);
  body.add(legL.hip, legR.hip);

  // Upper body pivot at pelvis so torso can tuck/recline independently from legs
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.82, -0.02);
  body.add(upperBody);

  const jacketMat = M(jacket, 0.82);
  jacketMat.map = fabric; jacketMat.bumpMap = fabric; jacketMat.bumpScale = 0.04;
  jacketMat.needsUpdate = true;

  // tapered jacket silhouette via lathe: flared hem -> chest -> shoulders -> neck
  const torsoGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.145, -0.11), new THREE.Vector2(0.160, -0.04),
    new THREE.Vector2(0.190, 0.06), new THREE.Vector2(0.208, 0.16),
    new THREE.Vector2(0.200, 0.28), new THREE.Vector2(0.182, 0.40),
    new THREE.Vector2(0.152, 0.50), new THREE.Vector2(0.110, 0.58),
    new THREE.Vector2(0.062, 0.645),
  ], 14);
  const torso = new THREE.Mesh(torsoGeo, jacketMat); // profile spans upperBody y -0.11..0.645
  upperBody.add(torso);

  // pelvis block fills the gap between jacket hem and hips
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), legMat);
  pelvis.scale.set(1.15, 0.72, 0.95);
  pelvis.position.y = -0.02;
  upperBody.add(pelvis);

  // shoulder caps blend torso into the arms
  for (const sx of [-0.225, 0.225]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), jacketMat);
    sh.position.set(sx, 0.47, 0);
    upperBody.add(sh);
  }

  // race bib on chest/back
  const bibMat = M(0xf8fafc, 0.7);
  const bib = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.188, 0.26, 10), bibMat);
  bib.position.y = 0.25;
  upperBody.add(bib);

  // neck gaiter + helmet + tinted ski goggles
  const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.10, 8), M(0x1e242c, 0.9));
  gaiter.position.y = 0.62;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.142, 12, 10), M(helmet, 0.35, 0.1));
  head.position.y = 0.76;
  const goggles = new THREE.Mesh(
    new THREE.BoxGeometry(0.21, 0.075, 0.09),
    new THREE.MeshStandardMaterial({ color: 0xff6b2b, roughness: 0.12, metalness: 0.82 })
  );
  goggles.position.set(0, 0.77, 0.115);
  const goggleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.014, 6, 16), M(0x14181f, 0.6));
  goggleStrap.rotation.x = Math.PI * 0.5;
  goggleStrap.position.y = 0.77;
  upperBody.add(gaiter, head, goggles, goggleStrap);

  // Arms + gloves + ski poles
  const gloveMat = M(0x1b2028, 0.7);
  const poleMat = M(0xc8d0da, 0.32, 0.75);
  function makeArm(x) {
    const shoulder = new THREE.Group();
    shoulder.position.set(x, 0.52, 0);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.28, 7), jacketMat);
    upperArm.position.y = -0.14;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    elbow.rotation.x = -0.55; // bent athletic ski-pole stance
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.26, 7), jacketMat);
    forearm.position.y = -0.13;
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), gloveMat);
    glove.position.y = -0.27;
    elbow.add(forearm, glove);

    // ski pole in hand
    const pole = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.010, 1.25, 6), poleMat);
    shaft.position.y = -0.52;
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.016, 8), M(0x1c2128, 0.6));
    basket.position.y = -1.12;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.14, 6), M(0x1c2128, 0.6));
    grip.position.y = 0.04;
    pole.add(shaft, basket, grip);
    pole.position.set(0, -0.28, 0.04);
    pole.rotation.x = 0.75;
    elbow.add(pole);

    shoulder.add(elbow);
    shoulder.rotation.x = 0.35;
    return { shoulder, elbow, pole };
  }
  const armL = makeArm(-0.26);
  const armR = makeArm(0.26);
  upperBody.add(armL.shoulder, armR.shoulder);

  group.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return {
    group, slopeGroup, airPivot, rig, body, upperBody,
    parts: {
      skiL, skiR,
      legL: legL.hip, legR: legR.hip,
      kneeL: legL.knee, kneeR: legR.knee,
      torso,
      armL: armL.shoulder, armR: armR.shoulder,
      elbowL: armL.elbow, elbowR: armR.elbow,
      head,
      poleL: armL.pole, poleR: armR.pole,
    },
  };
}

// ---------- Ragdoll (verlet particles + distance constraints) ----------
export class Ragdoll {
  constructor(scene, pos, heading, opts = {}) {
    this.scene = scene;
    this.particles = [];
    this.constraints = [];
    this.bones = [];
    this.age = 0;
    this.settledTime = 0;
    this.settled = false;

    const jacketCol = opts.jacket ?? 0xd23b2e;
    const pantsCol = opts.pants ?? 0x1c2733;
    const helmetCol = opts.helmet ?? 0xf5f5f5;

    const cos = Math.cos(heading), sin = Math.sin(heading);
    const xf = (lx, ly, lz) => new THREE.Vector3(
      pos.x + lx * cos + lz * sin,
      pos.y + ly,
      pos.z - lx * sin + lz * cos
    );

    // crash dynamics: inherit ski velocity + air angular momentum, plus per-limb flail,
    // so every wreck tumbles differently
    const vel = opts.vel ? opts.vel.clone().multiplyScalar(0.65) : new THREE.Vector3();
    const om = opts.omega || null;
    const defs = [
      ['head', 0, 1.58, 0.1], ['chest', 0, 1.15, 0], ['pelvis', 0, 0.82, -0.05],
      ['handL', -0.42, 1.0, 0.45], ['handR', 0.42, 1.0, 0.45],
      ['kneeL', -0.15, 0.45, 0.05], ['kneeR', 0.15, 0.45, 0.05],
      ['footL', -0.16, 0.14, 0.1], ['footR', 0.16, 0.14, 0.1],
    ];
    for (const [name, lx, ly, lz] of defs) {
      // jitter the starting posture so crashes don't share the same silhouette
      const jx = lx + (Math.random() - 0.5) * 0.14;
      const jy = ly + (Math.random() - 0.5) * 0.1;
      const jz = lz + (Math.random() - 0.5) * 0.14;
      const p = xf(jx, jy, jz);
      let vx = vel.x + (Math.random() - 0.5) * 1.6;
      let vy = THREE.MathUtils.clamp(vel.y + (Math.random() - 0.5) * 1.0, -3, 2.5);
      let vz = vel.z + (Math.random() - 0.5) * 1.6;
      if (om) {
        // rigid-body spin: v = ω × r about the air pivot (local y = 0.85)
        const rx = jx, ry = jy - 0.85, rz = jz;
        const svx = om.y * rz - om.z * ry;
        const svy = om.z * rx - om.x * rz;
        const svz = om.x * ry - om.y * rx;
        vx += svx * cos + svz * sin;
        vy += svy;
        vz += -svx * sin + svz * cos;
      }
      this.particles.push({
        name, pos: p,
        prev: new THREE.Vector3(p.x - vx * 0.016, p.y - vy * 0.016, p.z - vz * 0.016),
        r: name === 'head' ? 0.16 : 0.12,
      });
    }
    const P = n => this.particles.find(q => q.name === n);
    const stick = (a, b, stiff = 1) => {
      const pa = P(a), pb = P(b);
      this.constraints.push({ a: pa, b: pb, rest: pa.pos.distanceTo(pb.pos), stiff });
    };
    stick('head', 'chest'); stick('chest', 'pelvis');
    stick('chest', 'handL'); stick('chest', 'handR');
    stick('chest', 'kneeL', 0.6); stick('chest', 'kneeR', 0.6);
    stick('pelvis', 'kneeL'); stick('pelvis', 'kneeR');
    stick('kneeL', 'footL'); stick('kneeR', 'footR');
    stick('handL', 'handR', 0.3); stick('footL', 'footR', 0.3);
    stick('head', 'pelvis', 0.4);

    const jacketMat = new THREE.MeshStandardMaterial({ color: jacketCol, roughness: 0.85 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: pantsCol, roughness: 0.9 });
    const pairs = [
      ['head', 'chest', jacketMat, 0.09], ['chest', 'pelvis', jacketMat, 0.16],
      ['chest', 'handL', jacketMat, 0.06], ['chest', 'handR', jacketMat, 0.06],
      ['pelvis', 'kneeL', pantsMat, 0.08], ['kneeL', 'footL', pantsMat, 0.07],
      ['pelvis', 'kneeR', pantsMat, 0.08], ['kneeR', 'footR', pantsMat, 0.07],
    ];
    for (const [a, b, mat, rad] of pairs) {
      const geo = new THREE.CylinderGeometry(rad * 0.7, rad, 1, 6);
      geo.translate(0, 0.5, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.bones.push({ mesh, a: P(a), b: P(b) });
    }
    this.headMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 10, 10),
      new THREE.MeshStandardMaterial({ color: helmetCol, roughness: 0.45 })
    );
    this.headMesh.castShadow = true;
    // goggles strapped to the helmet so they tumble with the head
    const goggles = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.07, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xff6b2b, roughness: 0.12, metalness: 0.82 })
    );
    goggles.position.set(0, 0.02, 0.13);
    this.headMesh.add(goggles);
    this.scene.add(this.headMesh);

    // boots + gloves ride their particles so the ragdoll reads as the same skier
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.5, metalness: 0.1 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.7 });
    const bootGeo = new THREE.BoxGeometry(0.11, 0.13, 0.3);
    const gloveGeo = new THREE.SphereGeometry(0.07, 8, 8);
    this.extras = [];
    for (const [fname, geo, mat, dy] of [
      ['footL', bootGeo, bootMat, 0.05], ['footR', bootGeo, bootMat, 0.05],
      ['handL', gloveGeo, gloveMat, 0], ['handR', gloveGeo, gloveMat, 0],
    ]) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      this.scene.add(m);
      this.extras.push({ mesh: m, p: P(fname), dy });
    }
  }

  update(dt, heightAtFn) {
    const g = -20;
    for (const p of this.particles) {
      const nx = p.pos.x + (p.pos.x - p.prev.x) * 0.99;
      const nz = p.pos.z + (p.pos.z - p.prev.z) * 0.99;
      const ny = p.pos.y + (p.pos.y - p.prev.y) * 0.99 + g * dt * dt;
      p.prev.copy(p.pos);
      p.pos.set(nx, ny, nz);
      const h = heightAtFn(p.pos.x, p.pos.z) + p.r * 0.6;
      if (p.pos.y < h) {
        p.pos.y = h;
        p.prev.x += (p.pos.x - p.prev.x) * 0.4;
        p.prev.z += (p.pos.z - p.prev.z) * 0.4;
        p.prev.y = p.pos.y + (p.pos.y - p.prev.y) * 0.3;
      }
    }
    for (let it = 0; it < 4; it++) {
      for (const c of this.constraints) {
        const dx = c.b.pos.x - c.a.pos.x;
        const dy = c.b.pos.y - c.a.pos.y;
        const dz = c.b.pos.z - c.a.pos.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const diff = (d - c.rest) / d * 0.5 * c.stiff;
        const ox = dx * diff, oy = dy * diff, oz = dz * diff;
        c.a.pos.x += ox; c.a.pos.y += oy; c.a.pos.z += oz;
        c.b.pos.x -= ox; c.b.pos.y -= oy; c.b.pos.z -= oz;
      }
    }
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const b of this.bones) {
      dir.subVectors(b.b.pos, b.a.pos);
      const len = dir.length();
      if (len < 1e-4) continue;
      b.mesh.position.copy(b.a.pos);
      q.setFromUnitVectors(up, dir.normalize());
      b.mesh.quaternion.copy(q);
      b.mesh.scale.set(1, len, 1);
    }
    this.headMesh.position.copy(this.particles.find(p => p.name === 'head').pos);
    for (const ex of this.extras) {
      ex.mesh.position.copy(ex.p.pos);
      ex.mesh.position.y += ex.dy;
    }

    let speed = 0;
    for (const p of this.particles) speed += p.pos.distanceToSquared(p.prev);
    speed = Math.sqrt(speed / this.particles.length) / Math.max(dt, 1e-4);
    if (speed < 0.6) this.settledTime += dt; else this.settledTime = 0;
    if (this.settledTime > 0.9) this.settled = true;
    return speed;
  }

  dispose() {
    for (const b of this.bones) this.scene.remove(b.mesh);
    this.scene.remove(this.headMesh);
    for (const ex of this.extras) this.scene.remove(ex.mesh);
    this.bones = [];
    this.particles = [];
    this.extras = [];
  }
}

// ---------- NPC skier ----------
export class NPC {
  constructor(scene, route, opts = {}) {
    this.scene = scene;
    this.pts = route.map(([x, z]) => new THREE.Vector3(x, heightAt(x, z), z));
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) {
      this.cum.push(this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    }
    this.length = this.cum[this.cum.length - 1];
    this.s = opts.s0 ?? 0;
    this.speed0 = opts.speed0 ?? 6;
    this.speed = this.speed0;
    this.maxSpeed = opts.maxSpeed ?? 22;
    // freeriders loiter in the top `sessionTop` meters of their route:
    // slower speed + wider weave so the top station area stays populated
    this.sessionTop = opts.sessionTop ?? 0;
    // per-NPC style: weave amplitude (wide vs tight turns) and rhythm
    this.weave = opts.weave ?? 2.1;
    this.weaveFreq = opts.weaveFreq ?? 1;
    this.lat = 0; this.latVel = 0;
    // persistent lane offset: left / center / right of the route
    this.lane = [-10, 0, 10][Math.floor(Math.random() * 3)] + (Math.random() - 0.5) * 5;
    this.phase = Math.random() * 10;
    this.stumble = 0;
    this.finished = false;
    this.jacket = opts.jacket ?? [0x2e86c1, 0xf39c12, 0x27ae60, 0x8e44ad, 0xd35400][Math.floor(Math.random() * 5)];
    const sk = buildSkier({ jacket: this.jacket, pants: 0x1c2733, helmet: 0xffffff, skiColor: opts.skiColor ?? 0x2e86c1 });
    this.mesh = sk.group;
    this.slopeGroup = sk.slopeGroup;
    this.body = sk.body;
    this.upperBody = sk.upperBody;
    this.parts = sk.parts;
    scene.add(this.mesh);
    this.update(0);
  }

  pointAt(s, out, tangent) {
    s = Math.max(0, Math.min(s, this.length - 0.001));
    let i = 0;
    while (i < this.cum.length - 2 && this.cum[i + 1] < s) i++;
    const t = (s - this.cum[i]) / Math.max(this.cum[i + 1] - this.cum[i], 1e-5);
    out.lerpVectors(this.pts[i], this.pts[i + 1], t);
    if (tangent) tangent.subVectors(this.pts[i + 1], this.pts[i]).normalize();
    return out;
  }

  update(dt) {
    if (this.finished) return;
    const p0 = this.pointAt(this.s, _p0, _t0);
    const p1 = this.pointAt(this.s + 4, _p1, _t1);
    const grade = -(p1.y - p0.y) / Math.max(p1.distanceTo(p0), 0.001);
    let accel = 9.8 * Math.max(grade, -0.05) * 0.75 - 0.35 - this.speed * 0.02;
    if (this.stumble > 0) { this.stumble -= dt; accel = -8; }
    this.speed = Math.max(0, Math.min(this.maxSpeed, this.speed + accel * dt));
    const inSession = this.sessionTop > 0 && this.s < this.sessionTop;
    if (inSession) this.speed = Math.min(this.speed, 7);
    this.s += this.speed * dt;

    this.phase += dt * (0.6 + this.speed * 0.05) * this.weaveFreq;
    const targetLat = Math.sin(this.phase) * (inSession ? this.weave * 2.2 : this.weave);
    this.latVel += (targetLat - this.lat) * 4 * dt;
    this.latVel *= 1 - 3 * dt;
    this.lat += this.latVel * dt;

    const pos = this.pointAt(this.s, _pos, _tan);
    const px = -_tan.z, pz = _tan.x;
    const lane = this.lat + this.lane;
    const wx = pos.x + px * lane;
    const wz = pos.z + pz * lane;
    const wy = heightAt(wx, wz);
    this.mesh.position.set(wx, wy, wz);
    const heading = Math.atan2(_tan.x + px * this.latVel * 0.3, _tan.z + pz * this.latVel * 0.3);
    this.mesh.rotation.y = heading;

    // align NPC skis flush with terrain slope pitch and cross-slope roll
    const n = normalAt(wx, wz);
    const fwdX = Math.sin(heading), fwdZ = Math.cos(heading);
    const rightX = Math.cos(heading), rightZ = -Math.sin(heading);
    const nFwd = n.x * fwdX + n.z * fwdZ;
    const nRight = n.x * rightX + n.z * rightZ;
    this.slopeGroup.rotation.x = Math.atan2(nFwd, n.y);
    this.slopeGroup.rotation.z = -Math.atan2(nRight, n.y);

    const lean = THREE.MathUtils.clamp(-this.latVel * 0.25 - this.speed * 0.004 * Math.sign(this.latVel || 1), -0.5, 0.5);
    this.body.rotation.z = lean;
    this.parts.skiL.rotation.z = lean * 0.5;
    this.parts.skiR.rotation.z = lean * 0.5;

    const tuck = THREE.MathUtils.clamp(this.speed / this.maxSpeed - 0.35, 0, 1) * 0.55;
    this.upperBody.rotation.x = 0.22 + tuck;
    this.parts.legL.rotation.x = -(0.18 + tuck * 0.6);
    this.parts.legR.rotation.x = -(0.18 + tuck * 0.6);
    this.parts.kneeL.rotation.x = 0.34 + tuck * 1.1;
    this.parts.kneeR.rotation.x = 0.34 + tuck * 1.1;

    if (this.s >= this.length - 1) {
      // reached the bottom — respawn near the top on a fresh lane instead of vanishing
      this.s = Math.random() * 50;
      this.speed = this.speed0;
      this.lat = 0; this.latVel = 0;
      this.lane = [-10, 0, 10][Math.floor(Math.random() * 3)] + (Math.random() - 0.5) * 5;
      this.phase = Math.random() * 10;
      this.stumble = 0;
    }
  }

  stumbleHit() {
    this.stumble = 0.9;
    this.speed *= 0.25;
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}

const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _pos = new THREE.Vector3();
const _t0 = new THREE.Vector3(), _t1 = new THREE.Vector3(), _tan = new THREE.Vector3();
