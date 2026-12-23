import * as THREE from '../vendor/three.module.js';
import { heightAt } from './terrain.js';

const CHAIR_SPACING = 24;
const LIFT_SPEED = 6.5; // m/s upward
const RETURN_X = 4.6;

function cablePoint(t, out, x = 0) {
  // t: 0 at bottom station -> 1 at top station
  const z = 748 + t * (-728 - 748);
  // Dip cable smoothly near bottom & top terminals so chairs reach unload/load ramp height
  const endClear = Math.min(t / 0.045, (1 - t) / 0.045, 1);
  const smoothEnd = endClear * endClear * (3 - 2 * endClear);
  const clearance = 3.4 + (14.0 - 3.4) * smoothEnd;
  const y = heightAt(0, z) + clearance;
  out.set(x, y, z);
  return out;
}

export class Chairlift {
  constructor(scene) {
    this.scene = scene;
    this.t = 0.5;
    this.length = new THREE.Vector3(0, 0, -728 - 748).length();

    // uphill & downhill haul cables
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x323b46, roughness: 0.45, metalness: 0.65 });
    for (const cx of [0, RETURN_X]) {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const p = new THREE.Vector3();
        cablePoint(i / 40, p, cx);
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const cableGeo = new THREE.TubeGeometry(curve, 64, 0.08, 6, false);
      scene.add(new THREE.Mesh(cableGeo, cableMat));
    }

    // towers placed between the two cable lines with horizontal cross-arms & sheave wheels
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5c6672, roughness: 0.65, metalness: 0.35 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.5, metalness: 0.5 });
    const towerGeo = new THREE.CylinderGeometry(0.45, 0.85, 16.5, 8);
    const sheaveGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.14, 10);
    sheaveGeo.rotateZ(Math.PI * 0.5);

    for (let z = -650; z <= 700; z += 160) {
      const y = heightAt(0, z);
      const tw = new THREE.Mesh(towerGeo, towerMat);
      tw.position.set(RETURN_X * 0.5, y + 8.0, z);
      tw.castShadow = true;
      tw.receiveShadow = true;
      scene.add(tw);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(RETURN_X + 1.4, 0.35, 0.45), towerMat);
      arm.position.set(RETURN_X * 0.5, y + 14.5, z);
      arm.castShadow = true;
      scene.add(arm);

      // sheave wheel assemblies under both cables
      for (const cx of [0, RETURN_X]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 2.8), wheelMat);
        beam.position.set(cx, y + 14.1, z);
        scene.add(beam);
        for (const dz of [-1.0, 0, 1.0]) {
          const wheel = new THREE.Mesh(sheaveGeo, wheelMat);
          wheel.position.set(cx, y + 13.95, z + dz);
          scene.add(wheel);
        }
      }
    }

    // stations + spinning bullwheels
    this.bullwheels = [];
    this._buildStation(scene, new THREE.Vector3(RETURN_X * 0.5, heightAt(0, 748) + 0.5, 748), 0);
    this._buildStation(scene, new THREE.Vector3(RETURN_X * 0.5, heightAt(0, -728) + 0.5, -728), Math.PI);

    // chairs (uphill + downhill return)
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

    // passengers on uphill chairs
    const bodyGeo = new THREE.CapsuleGeometry(0.22, 0.56, 4, 8);
    bodyGeo.translate(0, -1.38, 0);
    const headGeo = new THREE.SphereGeometry(0.15, 8, 8);
    headGeo.translate(0, -0.88, 0);
    const pMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const pMat2 = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
    this.paxBody = new THREE.InstancedMesh(bodyGeo, pMat, n);
    this.paxHead = new THREE.InstancedMesh(headGeo, pMat2, n);
    for (const im of [this.paxBody, this.paxHead]) {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true;
      scene.add(im);
    }
    const palette = [0x2e86c1, 0xf39c12, 0x27ae60, 0x8e44ad, 0xe74c3c, 0x16a085];
    const col = new THREE.Color();
    this.paxFlags = [];
    for (let i = 0; i < n; i++) {
      const has = (i * 7 + 3) % 5 < 3;
      this.paxFlags.push(has);
      col.setHex(has ? palette[(i * 13) % palette.length] : 0x000000);
      this.paxBody.setColorAt(i, col);
    }
    if (this.paxBody.instanceColor) this.paxBody.instanceColor.needsUpdate = true;

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    // Local chair geometry faces +z (backrest at -z). Uphill is -z, downhill is +z.
    this._qUphill = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
    this._qReturn = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  _buildStation(scene, pos, rotY) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6c7785, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 14), mat);
    base.position.y = 0.6;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(18, 0.45, 16), roofMat);
    roof.position.y = 6.8;
    for (const [px, pz] of [[-7, -6], [7, -6], [-7, 6], [7, 6]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 6.2, 6), mat);
      post.position.set(px, 3.7, pz);
      g.add(post);
    }
    g.add(base, roof);

    // spinning bullwheel at cable height
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(RETURN_X * 0.52, RETURN_X * 0.52, 0.35, 18),
      new THREE.MeshStandardMaterial({ color: 0xd93226, roughness: 0.5, metalness: 0.4 })
    );
    wheel.position.set(0, 4.4, 0);
    g.add(wheel);
    this.bullwheels.push(wheel);

    // terminal mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 6.5, 8), mat);
    mast.position.set(0, 3.25, 0);
    g.add(mast);

    // queue rails
    const railMat = new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.5 });
    for (let i = 0; i < 4; i++) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1, 8), railMat);
      rail.position.set(-6 + i * 4, 0.9, 11);
      g.add(rail);
    }

    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.copy(pos);
    g.rotation.y = rotY;
    scene.add(g);
  }

  // world transform of uphill chair i (origin = cable attach point; faces uphill -z)
  chairTransform(i, out) {
    const spacingT = CHAIR_SPACING / this.length;
    const t = (this.t + i * spacingT) % 1;
    const p = cablePoint(t, _cp, 0);
    out.position.copy(p);
    out.quaternion.copy(this._qUphill);
    return out;
  }

  update(dt) {
    const speedT = (LIFT_SPEED * dt) / this.length;
    this.t = (this.t + speedT) % 1;
    for (const bw of this.bullwheels) bw.rotation.y += (LIFT_SPEED / (RETURN_X * 0.52)) * dt;

    const m = this._m, p = this._p, s = this._s;
    const _pm = this._pm || (this._pm = new THREE.Matrix4());
    const _pp = this._pp || (this._pp = new THREE.Vector3());
    const spacingT = CHAIR_SPACING / this.length;

    for (let i = 0; i < this.count; i++) {
      // uphill chair (x = 0, facing uphill -z)
      this.chairTransform(i, { position: _cpos, quaternion: _cq });
      p.copy(_cpos);
      m.compose(p, this._qUphill, s);
      this.seatIM.setMatrixAt(i, m);
      this.backIM.setMatrixAt(i, m);
      this.mastIM.setMatrixAt(i, m);
      this.barIM.setMatrixAt(i, m);

      if (this.paxFlags[i]) {
        _pp.set(p.x, p.y - 0.58, p.z);
        _pm.compose(_pp, this._qUphill, s);
        this.paxBody.setMatrixAt(i, _pm);
        this.paxHead.setMatrixAt(i, _pm);
      } else {
        m.makeScale(0, 0, 0);
        this.paxBody.setMatrixAt(i, m);
        this.paxHead.setMatrixAt(i, m);
      }

      // downhill return chair (x = RETURN_X, facing downhill +z)
      const tRet = (1 - this.t + i * spacingT) % 1;
      cablePoint(tRet, _cp, RETURN_X);
      m.compose(_cp, this._qReturn, s);
      const ri = this.count + i;
      this.seatIM.setMatrixAt(ri, m);
      this.backIM.setMatrixAt(ri, m);
      this.mastIM.setMatrixAt(ri, m);
      this.barIM.setMatrixAt(ri, m);
    }
    for (const im of [this.seatIM, this.backIM, this.mastIM, this.barIM, this.paxBody, this.paxHead]) {
      im.instanceMatrix.needsUpdate = true;
    }
  }
}

const _cp = new THREE.Vector3(), _cpos = new THREE.Vector3(), _cq = new THREE.Quaternion();
