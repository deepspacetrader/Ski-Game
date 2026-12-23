import * as THREE from '../vendor/three.module.js';
import { heightAt, normalAt } from './terrain.js';

const M = (c, r = 0.8, m = 0.0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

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
  const baseMat = M(0x181c22, 0.4, 0.2);
  const accentMat = M(0xf5f5f5, 0.4);
  const bootMat = M(0x14181f, 0.5, 0.1);
  const buckleMat = M(0xd0d6de, 0.3, 0.7);

  function skiWithBoot(x) {
    const g = new THREE.Group();
    // main camber body
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.022, 1.66), skiMat);
    plank.position.y = 0.025;
    // racing stripe down center
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 1.56), accentMat);
    stripe.position.y = 0.026;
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

    g.add(plank, stripe, tip1, tip2, tail, toeBind, heelBind, bootLower, bootCuff, strap);
    g.position.set(x, 0, 0);
    return g;
  }

  const skiL = skiWithBoot(-0.16);
  const skiR = skiWithBoot(0.16);
  rig.add(skiL, skiR);

  // Articulated legs (thigh + knee + shin) attached to body so crouch & chairlift bend naturally
  const legMat = M(pants, 0.88);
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
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.185, 0.42, 6, 10), jacketMat);
  torso.position.y = 0.28;
  upperBody.add(torso);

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

    const defs = [
      ['head', 0, 1.58, 0.1], ['chest', 0, 1.15, 0], ['pelvis', 0, 0.82, -0.05],
      ['handL', -0.42, 1.0, 0.45], ['handR', 0.42, 1.0, 0.45],
      ['kneeL', -0.15, 0.45, 0.05], ['kneeR', 0.15, 0.45, 0.05],
      ['footL', -0.16, 0.14, 0.1], ['footR', 0.16, 0.14, 0.1],
    ];
    for (const [name, lx, ly, lz] of defs) {
      const p = xf(lx, ly, lz);
      this.particles.push({ name, pos: p, prev: p.clone(), r: name === 'head' ? 0.16 : 0.12 });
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
    this.scene.add(this.headMesh);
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
    this.bones = [];
    this.particles = [];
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
    this.speed = opts.speed0 ?? 6;
    this.maxSpeed = opts.maxSpeed ?? 22;
    this.lat = 0; this.latVel = 0;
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
    this.s += this.speed * dt;

    this.phase += dt * (0.6 + this.speed * 0.05);
    const targetLat = Math.sin(this.phase) * 2.1;
    this.latVel += (targetLat - this.lat) * 4 * dt;
    this.latVel *= 1 - 3 * dt;
    this.lat += this.latVel * dt;

    const pos = this.pointAt(this.s, _pos, _tan);
    const px = -_tan.z, pz = _tan.x;
    const wx = pos.x + px * this.lat;
    const wz = pos.z + pz * this.lat;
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

    if (this.s >= this.length - 1) this.finished = true;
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
