import * as THREE from '../vendor/three.module.js';
import { heightAt, gridHeightAt, baseHeight } from './terrain.js';
import { RAILS, JUMPS, PIPE, jumpDelta } from './parkdef.js';

const RAIL_W = 0.42;
const RAIL_T = 0.10;
const STEP = 9;

// Builds grindable rails, crisp 3D jump kickers with lip markers/flags,
// and half-pipe coping rails & transition stripes.
export class Park {
  constructor(scene, lift = null) {
    this.rails = [];
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xd7dee8, roughness: 0.28, metalness: 0.85 });

    // 1. Box rails
    for (const r of RAILS) {
      const pts = [];
      let z = r.z0;
      for (let i = 0; i < r.segs.length; i++) {
        const n = Math.max(1, Math.round(r.segs[i] / STEP));
        for (let j = 0; j < n; j++) {
          pts.push({ x: r.x, y: heightAt(r.x, z) + r.h, z });
          z += r.segs[i] / n;
        }
      }
      pts.push({ x: r.x, y: heightAt(r.x, z) + r.h, z });

      const cum = [0];
      for (let i = 0; i < pts.length - 1; i++) {
        cum.push(cum[i] + Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z, pts[i + 1].y - pts[i].y));
      }
      this.rails.push({ pts, cum, total: cum[cum.length - 1], isLiftCable: false });

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const dy = b.y - a.y;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(RAIL_W, RAIL_T, len + RAIL_W * 0.5), beamMat);
        beam.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 - RAIL_T * 0.4, (a.z + b.z) / 2);
        beam.rotation.order = 'YXZ';
        beam.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        beam.rotation.x = Math.atan2(-dy, len);
        beam.castShadow = true;
        beam.receiveShadow = true;
        scene.add(beam);
      }
    }

    // 2. Chairlift cables (grindable, with towers to jump over!)
    if (lift && lift.cableRails) {
      for (const cr of lift.cableRails) {
        this.rails.push(cr);
      }
    }

    this._buildJumps(scene);
    this._buildHalfPipeVisuals(scene);
  }

  _buildJumps(scene) {
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f9ff, roughness: 0.78 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.6 });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xff6b22, roughness: 0.6, side: THREE.DoubleSide });
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6);
    const flagGeo = new THREE.PlaneGeometry(0.55, 0.36);

    for (const j of JUMPS) {
      // High-res snow kicker mesh matching gridHeightAt + jumpDelta analytically
      const nx = 8, nz = 12;
      const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
      const zStart = j.z0;
      const zEnd = j.z0 + j.len + 2.2;
      const xStart = j.x - j.w * 0.5;
      const xEnd = j.x + j.w * 0.5;

      let p = 0;
      for (let iz = 0; iz <= nz; iz++) {
        const z = zStart + (zEnd - zStart) * (iz / nz);
        for (let ix = 0; ix <= nx; ix++) {
          const x = xStart + (xEnd - xStart) * (ix / nx);
          const y = gridHeightAt(x, z) + jumpDelta(x, z) + 0.03;
          positions[p++] = x;
          positions[p++] = y;
          positions[p++] = z;
        }
      }
      const indices = [];
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const a = iz * (nx + 1) + ix;
          const b = a + 1;
          const c = a + (nx + 1);
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, snowMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      // Kicker flags mark the lip so jumps stand out clearly
      const lipZ = j.z0 + j.len;
      for (const side of [-1, 1]) {
        const fx = j.x + side * (j.w * 0.44);
        const fy = heightAt(fx, lipZ);
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(fx, fy + 0.75, lipZ);
        pole.castShadow = true;
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.position.set(fx + side * 0.28, fy + 1.32, lipZ);
        scene.add(pole, flag);
      }
    }
  }

  _buildHalfPipeVisuals(scene) {
    // Coping pipes along both top rims of the half-pipe (also grindable!) + blue wall transition lines
    const copingMat = new THREE.MeshStandardMaterial({ color: 0x2b7de9, roughness: 0.35, metalness: 0.75 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1e60b8, roughness: 0.85 });
    const copingGeo = new THREE.CylinderGeometry(0.11, 0.11, 1, 8);
    copingGeo.rotateX(Math.PI * 0.5);

    const segs = 28;
    const z0 = PIPE.z0, z1 = PIPE.z1;
    const dz = (z1 - z0) / segs;

    for (const side of [-1, 1]) {
      const rx = PIPE.xc + side * PIPE.halfW;
      const railPts = [];
      for (let i = 0; i <= segs; i++) {
        const z = z0 + i * dz;
        const rimY = baseHeight(PIPE.xc, z, 0.10) + 1.05;
        railPts.push({ x: rx, y: rimY, z });
      }
      const cum = [0];
      for (let i = 0; i < railPts.length - 1; i++) {
        cum.push(cum[i] + Math.hypot(
          railPts[i + 1].x - railPts[i].x,
          railPts[i + 1].z - railPts[i].z,
          railPts[i + 1].y - railPts[i].y
        ));
      }
      this.rails.push({ pts: railPts, cum, total: cum[cum.length - 1], isLiftCable: false });

      // Visual coping pipe + lower transition blue stripe
      for (let i = 0; i < railPts.length - 1; i++) {
        const a = railPts[i], b = railPts[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const dy = b.y - a.y;
        const pipe = new THREE.Mesh(copingGeo, copingMat);
        pipe.scale.z = len + 0.15;
        pipe.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
        pipe.rotation.x = Math.atan2(-dy, len);
        pipe.castShadow = true;
        scene.add(pipe);

        // Mid-wall painted stripe for clear depth perception inside the half-pipe
        const sx = PIPE.xc + side * (PIPE.halfW * 0.62);
        const ya = heightAt(sx, a.z) + 0.05;
        const yb = heightAt(sx, b.z) + 0.05;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, len + 0.2), stripeMat);
        stripe.position.set(sx, (ya + yb) * 0.5, (a.z + b.z) * 0.5);
        stripe.rotation.x = Math.atan2(-(yb - ya), len);
        scene.add(stripe);
      }
    }
  }

}
