import * as THREE from '../vendor/three.module.js';
import { COURSE, COURSE_HALF_WIDTH, heightAt } from './terrain.js';

const _v = new THREE.Vector3();

const POLE_HEIGHT = 2.05;
const FLAG_WIDTH = 0.85;
const FLAG_HEIGHT = 0.60;

const poleGeo = new THREE.CylinderGeometry(0.026, 0.030, POLE_HEIGHT, 8);
poleGeo.translate(0, POLE_HEIGHT * 0.5, 0);
const hingeGeo = new THREE.CylinderGeometry(0.044, 0.05, 0.16, 8);
hingeGeo.translate(0, 0.08, 0);
const flagGeo = new THREE.PlaneGeometry(FLAG_WIDTH, FLAG_HEIGHT);

const hingeMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.7 });
const redPoleMat = new THREE.MeshStandardMaterial({ color: 0xd92620, roughness: 0.42 });
const bluePoleMat = new THREE.MeshStandardMaterial({ color: 0x1b5ec8, roughness: 0.42 });

function makeGateFlagTexture(colorHex, accentHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, 256, 192);

  // crisp white diagonal alpine racing stripe & border
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 176);

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(0, 145);
  ctx.lineTo(145, 0);
  ctx.lineTo(195, 0);
  ctx.lineTo(0, 192);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const redFlagMat = new THREE.MeshStandardMaterial({
  map: makeGateFlagTexture('#d92620', 'rgba(255,255,255,0.88)'),
  side: THREE.DoubleSide,
  roughness: 0.75,
});
const blueFlagMat = new THREE.MeshStandardMaterial({
  map: makeGateFlagTexture('#1b5ec8', 'rgba(255,255,255,0.88)'),
  side: THREE.DoubleSide,
  roughness: 0.75,
});

function makeBannerTexture(title, bgHex, accentHex, checkered = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);

  if (checkered) {
    const sz = 24;
    for (let y = 0; y < 128; y += sz) {
      for (let x = 0; x < 64; x += sz) {
        if (((x / sz + y / sz) | 0) % 2 === 0) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, y, sz, sz);
          ctx.fillRect(512 - 64 + x, y, sz, sz);
        }
      }
    }
  } else {
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 32, 128);
    ctx.fillRect(480, 0, 32, 128);
  }

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 72px system-ui, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Build one realistic two-pole GS gate flag unit (inner pole + outer pole + cloth banner).
function makeGateFlag(scene, centerPos, perp, dirSign, isRed) {
  const group = new THREE.Group();
  const pMat = isRed ? redPoleMat : bluePoleMat;
  const fMat = isRed ? redFlagMat : blueFlagMat;

  // Inner pole is closer to the gate opening; outer pole sits FLAG_WIDTH further out
  const innerOffset = 0;
  const outerOffset = dirSign * FLAG_WIDTH;

  const pIn = centerPos.clone().addScaledVector(perp, innerOffset);
  const pOut = centerPos.clone().addScaledVector(perp, outerOffset);
  pIn.y = heightAt(pIn.x, pIn.z);
  pOut.y = heightAt(pOut.x, pOut.z);

  const baseY = pIn.y;
  group.position.set(pIn.x, baseY, pIn.z);

  const relOut = new THREE.Vector3(pOut.x - pIn.x, pOut.y - pIn.y, pOut.z - pIn.z);

  const poleA = new THREE.Mesh(poleGeo, pMat);
  const hingeA = new THREE.Mesh(hingeGeo, hingeMat);
  poleA.castShadow = true;

  const poleB = new THREE.Mesh(poleGeo, pMat);
  poleB.position.copy(relOut);
  const hingeB = new THREE.Mesh(hingeGeo, hingeMat);
  hingeB.position.copy(relOut);
  poleB.castShadow = true;

  // cloth panel stretched between poleA and poleB at y = 1.52m
  const flag = new THREE.Mesh(flagGeo, fMat);
  flag.position.set(relOut.x * 0.5, 1.52 + relOut.y * 0.5, relOut.z * 0.5);
  flag.rotation.y = Math.atan2(-relOut.z, relOut.x);
  flag.castShadow = true;

  group.add(poleA, hingeA, poleB, hingeB, flag);
  scene.add(group);
  return { group, polePos: pIn, tangent: new THREE.Vector3(-perp.z, 0, perp.x), flex: 0, flexVel: 0 };
}

// Build two-sided readable banner (uphill face + downhill face so text is never mirrored)
function makeTwoSidedBanner(width, height, title, bgHex, accentHex, checkered = false) {
  const tex = makeBannerTexture(title, bgHex, accentHex, checkered);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, side: THREE.FrontSide });
  const backingMat = new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.7 });
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.14), backingMat);
  const frontUphill = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  frontUphill.position.z = -0.08;
  frontUphill.rotation.y = Math.PI; // faces -z (uphill toward approaching skiers!)
  const backDownhill = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  backDownhill.position.z = 0.08;    // faces +z (downhill)
  g.add(board, frontUphill, backDownhill);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// Build alpine start arch + timing hut + starting wand
function buildStartArch(scene, pos, tangent, perp) {
  const g = new THREE.Group();
  const halfSpan = 5.8;
  const pL = pos.clone().addScaledVector(perp, -halfSpan);
  const pR = pos.clone().addScaledVector(perp, halfSpan);
  pL.y = heightAt(pL.x, pL.z);
  pR.y = heightAt(pR.x, pR.z);
  const groundY = Math.max(pL.y, pR.y);

  const trussMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.45, metalness: 0.4 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0xd92620, roughness: 0.7 });
  const archH = 4.6;

  for (const side of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, archH, 0.45), trussMat);
    col.position.set(side * halfSpan, archH * 0.5, 0);
    col.castShadow = true;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.9, 8), padMat);
    pad.position.set(side * halfSpan, 0.95, 0);
    pad.castShadow = true;
    g.add(col, pad);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.8, 0.35, 0.45), trussMat);
  beam.position.set(0, archH, 0);
  beam.castShadow = true;

  const banner = makeTwoSidedBanner(halfSpan * 1.85, 1.25, 'START', '#1b4a8e', '#d92620', false);
  banner.position.set(0, archH - 0.75, 0);

  // hinged starting wand bar at knee height (swings downhill +z when triggered)
  const wandPivot = new THREE.Group();
  wandPivot.position.set(-1.3, 0.72, 0);
  const wandBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 2.6, 8),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
  );
  wandBar.rotation.z = Math.PI * 0.5;
  wandBar.position.x = 1.3;
  wandPivot.add(wandBar);

  // small alpine start timing booth to the side
  const booth = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.6, 2.4),
    new THREE.MeshStandardMaterial({ color: 0x6d472c, roughness: 0.9 })
  );
  booth.position.set(-halfSpan - 2.2, 1.3, -0.4);
  booth.castShadow = true;
  const boothRoof = new THREE.Mesh(
    new THREE.ConeGeometry(2.3, 1.1, 4),
    new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.8 })
  );
  boothRoof.position.set(-halfSpan - 2.2, 3.15, -0.4);
  boothRoof.rotation.y = Math.PI * 0.25;
  boothRoof.castShadow = true;

  g.add(beam, banner, wandPivot, booth, boothRoof);
  g.position.set(pos.x, groundY - 0.1, pos.z);
  g.rotation.y = Math.atan2(tangent.x, tangent.z);
  scene.add(g);

  return { group: g, wandPivot, wandOpen: false, wandAngle: 0 };
}

// Build alpine finish arch + B-net corral funnel
function buildFinishArch(scene, pos, tangent, perp) {
  const g = new THREE.Group();
  const halfSpan = 10.5;
  const archH = 5.2;

  const trussMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.45, metalness: 0.4 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x1b5ec8, roughness: 0.7 });

  for (const side of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, archH, 0.55), trussMat);
    col.position.set(side * halfSpan, archH * 0.5, 0);
    col.castShadow = true;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 2.0, 8), padMat);
    pad.position.set(side * halfSpan, 1.0, 0);
    pad.castShadow = true;
    g.add(col, pad);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 1.0, 0.45, 0.55), trussMat);
  beam.position.set(0, archH, 0);
  beam.castShadow = true;

  const banner = makeTwoSidedBanner(halfSpan * 1.9, 1.45, 'FINISH', '#d92620', '#1b4a8e', true);
  banner.position.set(0, archH - 0.9, 0);

  // B-net safety fencing funneling into the finish arch
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xe84b2c, roughness: 0.85, transparent: true, opacity: 0.78, side: THREE.DoubleSide,
  });
  const netPostMat = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6 });
  for (const side of [-1, 1]) {
    const startX = side * halfSpan;
    const endX = side * (halfSpan + 16);
    const startZ = 0;
    const endZ = -28;
    const dx = endX - startX, dz = endZ - startZ;
    const len = Math.hypot(dx, dz);
    const fence = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.25), netMat);
    fence.position.set((startX + endX) * 0.5, 0.65, (startZ + endZ) * 0.5);
    fence.rotation.y = Math.atan2(-dz, dx);
    g.add(fence);

    for (let k = 1; k <= 4; k++) {
      const u = k / 4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), netPostMat);
      post.position.set(startX + dx * u, 0.7, startZ + dz * u);
      post.castShadow = true;
      g.add(post);
    }
  }

  g.position.set(pos.x, pos.y - 0.1, pos.z);
  g.rotation.y = Math.atan2(tangent.x, tangent.z);
  scene.add(g);
}

// Build subtle alpine guide pennants from lift unload toward Start Arch
function buildRunInMarkers(scene, startPos) {
  const from = new THREE.Vector3(-3, 0, -685);
  for (let k = 1; k <= 4; k++) {
    const u = k / 5;
    const p = new THREE.Vector3().lerpVectors(from, startPos, u);
    p.y = heightAt(p.x, p.z);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6 })
    );
    post.position.set(p.x - 6, p.y + 0.75, p.z);
    post.castShadow = true;
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.4),
      blueFlagMat
    );
    flag.position.set(p.x - 6.32, p.y + 1.3, p.z);
    scene.add(post, flag);
  }
}

// A GS gate = two flags straddling the course at a turn apex.
// The player must pass between the inner poles (|lateral offset| <= COURSE_HALF_WIDTH).
export class Gates {
  constructor(scene) {
    this.gates = [];
    this.flags = [];

    const n = COURSE.pts.length;
    const startIdx = 2;

    // START arch at COURSE.pts[2] (ahead of the lift unload zone)
    {
      const sPrev = COURSE.pts[startIdx - 1], sNext = COURSE.pts[startIdx + 1];
      const sTan = sNext.clone().sub(sPrev); sTan.y = 0; sTan.normalize();
      const sPerp = new THREE.Vector3(-sTan.z, 0, sTan.x);
      const sPos = COURSE.pts[startIdx].clone();
      sPos.y = heightAt(sPos.x, sPos.z);
      this.startGate = {
        pos: sPos, tangent: sTan, perp: sPerp,
        halfWidth: 6.2, state: 'pending', lastD: null, wide: false,
      };
      this.startArch = buildStartArch(scene, sPos, sTan, sPerp);
      buildRunInMarkers(scene, sPos);
    }

    // Turn gates strictly AFTER the Start Arch (i = 3 .. n - 2)
    let gateNum = 0;
    for (let i = startIdx + 1; i < n - 1; i++) {
      gateNum++;
      const P = COURSE.pts[i].clone();
      P.y = heightAt(P.x, P.z);
      const prev = COURSE.pts[i - 1], next = COURSE.pts[i + 1];
      const tan = next.clone().sub(prev); tan.y = 0; tan.normalize();
      const perp = new THREE.Vector3(-tan.z, 0, tan.x);
      const isRed = gateNum % 2 === 1;

      const leftPos = P.clone().addScaledVector(perp, -COURSE_HALF_WIDTH);
      const rightPos = P.clone().addScaledVector(perp, COURSE_HALF_WIDTH);
      const flagL = makeGateFlag(scene, leftPos, perp, -1, isRed);
      const flagR = makeGateFlag(scene, rightPos, perp, 1, isRed);
      this.flags.push(flagL, flagR);

      this.gates.push({
        index: gateNum, pos: P, tangent: tan, perp,
        halfWidth: COURSE_HALF_WIDTH,
        state: 'pending', lastD: null, wide: false,
      });
    }

    // FINISH arch & corral at bottom of the course
    const fPos = new THREE.Vector3(-30, 0, 768);
    fPos.y = heightAt(fPos.x, fPos.z);
    const fTan = new THREE.Vector3(0, 0, 1);
    const fPerp = new THREE.Vector3(1, 0, 0);
    this.finishGate = {
      pos: fPos, tangent: fTan, perp: fPerp,
      halfWidth: 26, state: 'pending', lastD: null, wide: true,
    };
    buildFinishArch(scene, fPos, fTan, fPerp);
  }

  _cross(g, playerPos) {
    _v.subVectors(playerPos, g.pos);
    const d = _v.dot(g.tangent);
    if (g.lastD === null) { g.lastD = d; return null; }
    if (g.lastD < 0 && d >= 0) {
      g.lastD = d;
      const lat = _v.dot(g.perp);
      return Math.abs(lat) <= g.halfWidth;
    }
    g.lastD = d;
    return null;
  }

  // Update gate crossing detection + pole flex / wand swing animations
  update(playerPos, racing, dt = 0.016) {
    let nextIndex = -1, cleared = 0, missed = 0;
    const events = [];

    // Animate start wand opening
    if (this.startArch) {
      const target = this.startArch.wandOpen ? -1.45 : 0;
      this.startArch.wandAngle += (target - this.startArch.wandAngle) * Math.min(1, dt * 14);
      this.startArch.wandPivot.rotation.y = this.startArch.wandAngle;
    }

    // Animate pole flex if skier clips close to a pole
    for (const f of this.flags) {
      const dx = playerPos.x - f.polePos.x;
      const dz = playerPos.z - f.polePos.z;
      if (dx * dx + dz * dz < 0.72 * 0.72 && Math.abs(playerPos.y - f.polePos.y) < 1.8) {
        f.flexVel = Math.max(f.flexVel, 16);
      }
      f.flexVel += (-f.flex * 65 - f.flexVel * 7) * dt;
      f.flex += f.flexVel * dt;
      f.flex = THREE.MathUtils.clamp(f.flex, -0.3, 1.1);
      f.group.rotation.x = f.flex;
    }

    // Start arch crossing
    const sRes = this._cross(this.startGate, playerPos);
    if (sRes === true && this.startGate.state === 'pending') {
      this.startGate.state = 'done';
      if (this.startArch) this.startArch.wandOpen = true;
      events.push({ type: 'start' });
    }

    // Finish arch crossing
    const fRes = this._cross(this.finishGate, playerPos);
    if (fRes !== null && this.finishGate.state === 'pending') {
      this.finishGate.state = 'done';
      events.push({ type: 'finish' });
    }

    if (racing) {
      for (const g of this.gates) {
        if (g.state === 'cleared') { cleared++; continue; }
        if (g.state === 'missed') { missed++; continue; }
        if (nextIndex === -1) nextIndex = g.index;
        const res = this._cross(g, playerPos);
        if (res === null) continue;
        if (res) {
          g.state = 'cleared'; cleared++;
          events.push({ type: 'clear', index: g.index });
        } else {
          g.state = 'missed'; missed++;
          events.push({ type: 'miss', index: g.index });
        }
      }
    } else {
      for (const g of this.gates) {
        if (g.state === 'cleared') cleared++;
        else if (g.state === 'missed') missed++;
        else if (nextIndex === -1) nextIndex = g.index;
      }
    }
    return { nextIndex, cleared, missed, total: this.gates.length, events, racing };
  }

  reset() {
    for (const g of this.gates) { g.state = 'pending'; g.lastD = null; }
    this.startGate.state = 'pending'; this.startGate.lastD = null;
    if (this.startArch) this.startArch.wandOpen = false;
    this.finishGate.state = 'pending'; this.finishGate.lastD = null;
  }
}
