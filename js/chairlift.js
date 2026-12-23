import * as THREE from '../vendor/three.module.js';
import { heightAt, gridHeightAt, solidBoxes } from './terrain.js';
import { buildSkier } from './actors.js';

const CHAIR_SPACING = 24;
const LIFT_SPEED = 6.5; // m/s upward
const RETURN_X = 4.6;
const Z_BOTTOM = 748;
const Z_TOP = -728;

function buildCableHeights(samples) {
  const ys = new Float64Array(samples + 1);
  const minYs = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const z = Z_BOTTOM + t * (Z_TOP - Z_BOTTOM);
    const endClear = Math.min(t / 0.055, (1 - t) / 0.075, 1);
    const smoothEnd = endClear * endClear * (3 - 2 * endClear);
    const clearance = 3.9 + (12.5 - 3.9) * smoothEnd;
    const ground = Math.max(gridHeightAt(0, z), gridHeightAt(RETURN_X, z), gridHeightAt(RETURN_X * 0.5, z));
    minYs[i] = ground + clearance;
    ys[i] = minYs[i];
  }
  // Upward-only smoothing passes create a natural catenary envelope over valleys
  // while strictly guaranteeing minimum ground clearance over every crest/curve.
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 1; i < samples; i++) {
      const avg = 0.5 * (ys[i - 1] + ys[i + 1]) - 0.04;
      if (avg > ys[i]) ys[i] = avg;
      if (ys[i] < minYs[i]) ys[i] = minYs[i];
    }
  }
  return ys;
}

// seated-skier prototype for lift passengers: real skier model, posed on the chair
function makeSeatedSkierProto(jacket, skiColor) {
  const sk = buildSkier({ jacket, pants: 0x1c2733, helmet: 0xf5f5f5, skiColor });
  const P = sk.parts;
  // thighs forward, shins folded down — classic chairlift seat
  P.legL.rotation.x = -1.32; P.legR.rotation.x = -1.32;
  P.kneeL.rotation.x = 1.95; P.kneeR.rotation.x = 1.95;
  sk.upperBody.rotation.x = 0.16;
  // arms forward holding poles across the lap
  P.armL.rotation.set(0.95, 0, -0.28);
  P.armR.rotation.set(0.95, 0, 0.28);
  return sk.group;
}

// extract one material's faces from a multi-material geometry (e.g. ski topsheet box)
function extractGroup(geo, matIndex) {
  const g = geo.clone();
  const grp = geo.groups[matIndex];
  const src = geo.index;
  const arr = new (src.array.constructor)(grp.count);
  for (let i = 0; i < grp.count; i++) arr[i] = src.getX(grp.start + i);
  g.setIndex(new THREE.BufferAttribute(arr, 1));
  g.clearGroups();
  return g;
}

// turn a posed skier prototype into per-part InstancedMeshes (one per source mesh)
function instanceSkierParts(root, capacity, scene) {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const entries = [];
  const tmp = new THREE.Matrix4();
  root.traverse(o => {
    if (!o.isMesh) return;
    const isArr = Array.isArray(o.material);
    const mats = isArr ? o.material : [o.material];
    const geos = isArr ? mats.map((_, mi) => extractGroup(o.geometry, mi)) : [o.geometry];
    tmp.multiplyMatrices(rootInv, o.matrixWorld);
    for (let mi = 0; mi < mats.length; mi++) {
      const im = new THREE.InstancedMesh(geos[mi], mats[mi], capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true;
      im.receiveShadow = true;
      im.count = 0;
      scene.add(im);
      entries.push({ im, local: tmp.clone() });
    }
  });
  return entries;
}

export class Chairlift {
  constructor(scene) {
    this.scene = scene;
    this.t = 0.5;
    this.length = Math.abs(Z_TOP - Z_BOTTOM);
    this.towers = [];
    this.cableRails = [];

    // Build shared high-res CatmullRom curves for uphill (x=0) & return (x=RETURN_X) cables
    // with uniformly spaced z points so curve.getPoint(t) maps directly to z!
    const SAMPLES = 148;
    const cableYs = buildCableHeights(SAMPLES);
    const curves = [];
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x323b46, roughness: 0.4, metalness: 0.7 });
    for (const cx of [0, RETURN_X]) {
      const pts = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const t = i / SAMPLES;
        const z = Z_BOTTOM + t * (Z_TOP - Z_BOTTOM);
        pts.push(new THREE.Vector3(cx, cableYs[i], z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      curves.push(curve);
      const cableGeo = new THREE.TubeGeometry(curve, 180, 0.085, 6, false);
      scene.add(new THREE.Mesh(cableGeo, cableMat));

      // Export dense polyline for cable grinding (ordered downhill from Z_TOP -> Z_BOTTOM)
      const railPts = [];
      for (let i = SAMPLES; i >= 0; i--) {
        const p = curve.getPoint(i / SAMPLES);
        railPts.push({ x: p.x, y: p.y + 0.08, z: p.z });
      }
      const cum = [0];
      for (let i = 0; i < railPts.length - 1; i++) {
        cum.push(cum[i] + Math.hypot(
          railPts[i + 1].x - railPts[i].x,
          railPts[i + 1].z - railPts[i].z,
          railPts[i + 1].y - railPts[i].y
        ));
      }
      this.cableRails.push({
        pts: railPts,
        cum,
        total: cum[cum.length - 1],
        isLiftCable: true,
        cx,
      });
    }
    this.uphillCurve = curves[0];
    this.returnCurve = curves[1];

    // Towers placed strictly along the exact curve height at each z
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5c6672, roughness: 0.65, metalness: 0.35 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.5, metalness: 0.5 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0xf0b429, roughness: 0.5 });
    const sheaveGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.14, 10);
    sheaveGeo.rotateZ(Math.PI * 0.5);

    for (let z = -620; z <= 650; z += 160) {
      const tz = (z - Z_BOTTOM) / (Z_TOP - Z_BOTTOM);
      const cablePt = this.uphillCurve.getPoint(tz);
      const groundY = heightAt(RETURN_X * 0.5, z);
      const armY = cablePt.y - 0.85;
      const colH = Math.max(4, armY - groundY + 0.4);

      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.82, colH, 8), towerMat);
      tw.position.set(RETURN_X * 0.5, groundY + colH * 0.5 - 0.2, z);
      tw.castShadow = true;
      tw.receiveShadow = true;
      scene.add(tw);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(RETURN_X + 1.4, 0.34, 0.44), towerMat);
      arm.position.set(RETURN_X * 0.5, armY, z);
      arm.castShadow = true;
      scene.add(arm);

      // Sheave wheel assemblies aligned directly beneath each cable + visible jump-over hood
      for (const cx of [0, RETURN_X]) {
        const riser = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.55, 0.36), towerMat);
        riser.position.set(cx, cablePt.y - 0.58, z);
        scene.add(riser);

        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, 2.8), wheelMat);
        beam.position.set(cx, cablePt.y - 0.36, z);
        scene.add(beam);

        for (const dz of [-1.0, 0, 1.0]) {
          const wheel = new THREE.Mesh(sheaveGeo, wheelMat);
          wheel.position.set(cx, cablePt.y - 0.34, z + dz);
          scene.add(wheel);
        }

        // Yellow safety bracket rising slightly above cable at tower z — player must jump over it!
        const hood = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.46, 0.55), hoodMat);
        hood.position.set(cx, cablePt.y + 0.26, z);
        hood.castShadow = true;
        scene.add(hood);
      }

      this.towers.push({
        x: RETURN_X * 0.5,
        z,
        cableY: cablePt.y,
        armTopY: cablePt.y + 0.52,
      });
    }

    // Stations + spinning bullwheels aligned directly with cable height at terminals
    this.bullwheels = [];
    const botCable = this.uphillCurve.getPoint(0);
    const topCable = this.uphillCurve.getPoint(1);
    const botGroundY = heightAt(RETURN_X * 0.5, Z_BOTTOM);
    const topGroundY = heightAt(RETURN_X * 0.5, Z_TOP);
    this._buildStation(scene, new THREE.Vector3(RETURN_X * 0.5, botGroundY, Z_BOTTOM), 0, botCable.y - botGroundY);
    this._buildStation(scene, new THREE.Vector3(RETURN_X * 0.5, topGroundY, Z_TOP), Math.PI, topCable.y - topGroundY);

    // Chairs (uphill + downhill return)
    const n = Math.floor(this.length / CHAIR_SPACING);
    this.count = n;
    const totalChairs = n * 2;
    const seatGeo = new THREE.BoxGeometry(2.5, 0.16, 1.45);
    seatGeo.translate(0, -2.4, 0);
    const backGeo = new THREE.BoxGeometry(2.5, 0.95, 0.14);
    backGeo.translate(0, -1.62, -0.72);
    const mastGeo = new THREE.BoxGeometry(0.14, 2.55, 0.14);
    mastGeo.translate(0, -1.28, 0);
    const barGeo = new THREE.BoxGeometry(2.3, 0.07, 0.07);
    barGeo.translate(0, -1.2, 0.55);

    const chairMat = new THREE.MeshStandardMaterial({ color: 0xc83e2b, roughness: 0.55 });
    const barMat = new THREE.MeshStandardMaterial({ color: 0x222a35, roughness: 0.5 });

    this.seatIM = new THREE.InstancedMesh(seatGeo, chairMat, totalChairs);
    this.backIM = new THREE.InstancedMesh(backGeo, chairMat, totalChairs);
    this.mastIM = new THREE.InstancedMesh(mastGeo, chairMat, totalChairs);
    this.barIM = new THREE.InstancedMesh(barGeo, barMat, totalChairs);
    for (const im of [this.seatIM, this.backIM, this.mastIM, this.barIM]) {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true;
      scene.add(im);
    }

    // Passengers: real seated skier models (skis + poles included), instanced per body part.
    // paxFlags[i] = 0 empty, else 1-based index into paxProtos colorways.
    const PAX_COLORS = [
      { jacket: 0x2e86c1, skiColor: 0x2e86c1 },
      { jacket: 0xf39c12, skiColor: 0xf39c12 },
      { jacket: 0x27ae60, skiColor: 0x27ae60 },
      { jacket: 0x8e44ad, skiColor: 0x8e44ad },
      { jacket: 0xe74c3c, skiColor: 0xe74c3c },
      { jacket: 0x16a085, skiColor: 0x16a085 },
    ];
    this.paxProtos = PAX_COLORS.map(c => makeSeatedSkierProto(c.jacket, c.skiColor));
    this.paxParts = this.paxProtos.map(p => instanceSkierParts(p, n, scene));
    this._allPaxIMs = this.paxParts.flat().map(b => b.im);
    this.paxFlags = new Array(n).fill(0).map((_, i) => ((i * 7 + 3) % 5 < 3) ? 1 + (i % PAX_COLORS.length) : 0);
    this.emptyChair = -1;
    this._paxSaved = 0;
    this._paxCount = new Array(PAX_COLORS.length).fill(0);
    this._paxTouched = new Array(PAX_COLORS.length).fill(false);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._qUphill = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
    this._qReturn = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  _buildStation(scene, pos, rotY, localCableY) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6c7785, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(16, 0.8, 14), mat);
    base.position.y = 0.2;
    base.castShadow = true;
    base.receiveShadow = true;

    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    // platform slab: solid — skiers bump/crash into the station deck
    solidBoxes.push({
      x: pos.x, z: pos.z,
      hx: 8, hz: 7, cos, sin,
      topY: pos.y + 0.6,
      name: 'lift station',
    });

    const roofY = Math.max(7.4, localCableY + 3.2);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(18, 0.45, 16), roofMat);
    roof.position.y = roofY;
    for (const [px, pz] of [[-7, -6], [7, -6], [-7, 6], [7, 6]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, roofY, 6), mat);
      post.position.set(px, roofY * 0.5, pz);
      g.add(post);
      // Register solid post collision
      solidBoxes.push({
        x: pos.x + px * cos + pz * sin,
        z: pos.z - px * sin + pz * cos,
        hx: 0.4, hz: 0.4, cos, sin,
        topY: pos.y + roofY,
        name: 'station post',
      });
    }
    g.add(base, roof);

    // Bullwheel centered at exact cable height, radius = RETURN_X * 0.5 so rim meets x=0 and x=RETURN_X
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(RETURN_X * 0.5, RETURN_X * 0.5, 0.28, 22),
      new THREE.MeshStandardMaterial({ color: 0xd93226, roughness: 0.45, metalness: 0.45 })
    );
    wheel.position.set(0, localCableY, 0);
    g.add(wheel);
    this.bullwheels.push(wheel);

    // Terminal mast supporting the bullwheel & roof
    const mastH = roofY;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, mastH, 8), mat);
    mast.position.set(0, mastH * 0.5, 0);
    g.add(mast);

    solidBoxes.push({
      x: pos.x, z: pos.z,
      hx: 0.9, hz: 0.9, cos, sin,
      topY: pos.y + mastH,
      name: 'station mast',
    });

    // Queue rails
    const railMat = new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.5 });
    for (let i = 0; i < 4; i++) {
      const rx = -6 + i * 4;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1, 8), railMat);
      rail.position.set(rx, 0.9, 11);
      rail.castShadow = true;
      g.add(rail);
      solidBoxes.push({
        x: pos.x + rx * cos + 11 * sin,
        z: pos.z - rx * sin + 11 * cos,
        hx: 0.3, hz: 4.0, cos, sin,
        topY: pos.y + 1.4,
        name: 'queue rail',
      });
    }

    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.copy(pos);
    g.rotation.y = rotY;
    scene.add(g);
  }

  chairTransform(i, out) {
    const spacingT = CHAIR_SPACING / this.length;
    const t = (this.t + i * spacingT) % 1;
    this.uphillCurve.getPoint(t, out.position);
    out.quaternion.copy(this._qUphill);
    return out;
  }

  update(dt) {
    const speedT = (LIFT_SPEED * dt) / this.length;
    this.t = (this.t + speedT) % 1;
    for (const bw of this.bullwheels) bw.rotation.y += (LIFT_SPEED / (RETURN_X * 0.5)) * dt;

    const m = this._m, p = this._p, s = this._s;
    const _pm = this._pm || (this._pm = new THREE.Matrix4());
    const _pp = this._pp || (this._pp = new THREE.Vector3());
    const _cm = this._cm || (this._cm = new THREE.Matrix4());
    this._paxCount.fill(0);
    this._paxTouched.fill(false);
    const spacingT = CHAIR_SPACING / this.length;

    for (let i = 0; i < this.count; i++) {
      this.chairTransform(i, { position: _cpos, quaternion: _cq });
      p.copy(_cpos);
      m.compose(p, this._qUphill, s);
      this.seatIM.setMatrixAt(i, m);
      this.backIM.setMatrixAt(i, m);
      this.mastIM.setMatrixAt(i, m);
      this.barIM.setMatrixAt(i, m);

      const pv = this.paxFlags[i];
      if (pv) {
        this._paxTouched[pv - 1] = true;
        const slot = this._paxCount[pv - 1]++;
        _pp.set(p.x, p.y + PAX_SEAT_DY, p.z);
        _cm.compose(_pp, this._qUphill, s);
        for (const part of this.paxParts[pv - 1]) {
          _pm.multiplyMatrices(_cm, part.local);
          part.im.setMatrixAt(slot, _pm);
        }
      }

      const tRet = (1 - this.t + i * spacingT) % 1;
      this.returnCurve.getPoint(tRet, _cp);
      m.compose(_cp, this._qReturn, s);
      const ri = this.count + i;
      this.seatIM.setMatrixAt(ri, m);
      this.backIM.setMatrixAt(ri, m);
      this.mastIM.setMatrixAt(ri, m);
      this.barIM.setMatrixAt(ri, m);
    }
    for (const im of [this.seatIM, this.backIM, this.mastIM, this.barIM]) {
      im.instanceMatrix.needsUpdate = true;
    }
    // only upload instance buffers for colorways that actually have passengers this frame
    for (let pi = 0; pi < this.paxParts.length; pi++) {
      const used = this._paxTouched[pi] ? this._paxCount[pi] : 0;
      for (const part of this.paxParts[pi]) {
        if (used === 0) {
          if (part.im.count !== 0) { part.im.count = 0; part.im.instanceMatrix.needsUpdate = true; }
        } else {
          if (part.im.count !== used) part.im.count = used;
          part.im.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }

  // mark a chair as carrying the player (hides its passenger); restores the previous empty chair
  setEmptyChair(i) {
    this.clearEmptyChair();
    this._paxSaved = this.paxFlags[i];
    this.paxFlags[i] = 0;
    this.emptyChair = i;
  }

  clearEmptyChair() {
    if (this.emptyChair >= 0) {
      this.paxFlags[this.emptyChair] = this._paxSaved;
      this.emptyChair = -1;
    }
  }
}

const PAX_SEAT_DY = -2.3; // skier origin (ski plane) sits just above the seat deck
const _cp = new THREE.Vector3(), _cpos = new THREE.Vector3(), _cq = new THREE.Quaternion();
