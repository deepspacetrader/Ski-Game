import * as THREE from '../vendor/three.module.js';
import { heightAt, gridHeightAt } from './terrain.js';
import { RAILS, JUMPS, PIPE, PIPE_SEGS, jumpDelta } from './parkdef.js';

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

  // The pipe channel as long solid segmented wall meshes (shared PIPE_SEGS
  // layout, same gaps physics uses). Every vertex samples heightAt so the
  // visual surface IS the collision surface, including along-z terrain slope.
  _buildPipeWalls(scene) {
    const COLS = 96;          // samples across the channel + berm approach
    const ROW = 10;           // samples along z — must be dense: rim height follows terrain
    const { n: NSEG, gap: GAP, inset } = PIPE_SEGS;
    const THICK = 2.4;        // solid depth below the riding surface
    const HALF = PIPE.halfW * 1.68; // cover the full mask fade (az → 1.6)
    const positions = [], indices = [];

    const zBot = PIPE.z0 + inset, zTop = PIPE.z1 - inset;
    const SEG = (zTop - zBot - GAP * (NSEG - 1)) / NSEG;

    for (let s = 0; s < NSEG; s++) {
      const zA = zBot + s * (SEG + GAP);
      const zB = Math.min(zA + SEG, zTop);
      const rows = [];
      for (let zz = zA; zz < zB - 0.01; zz += ROW) rows.push(zz);
      rows.push(zB);
      const base = positions.length / 3;
      const nR = rows.length;
      // rows × COLS columns; each column = top + bottom vertex
      for (const zz of rows) {
        for (let i = 0; i < COLS; i++) {
          const x = PIPE.xc - HALF + (i / (COLS - 1)) * HALF * 2;
          const y = heightAt(x, zz) + 0.02;
          positions.push(x, y, zz, x, y - THICK, zz);
        }
      }
      const at = (row, i, top) => base + (row * COLS + i) * 2 + (top ? 0 : 1);
      const quad = (a, b, c, d) => indices.push(a, b, c, b, d, c);
      for (let r = 0; r < nR - 1; r++) {
        for (let i = 0; i < COLS - 1; i++) {
          quad(at(r, i, 1), at(r + 1, i, 1), at(r, i + 1, 1), at(r + 1, i + 1, 1)); // top
          quad(at(r, i, 0), at(r + 1, i, 0), at(r, i + 1, 0), at(r + 1, i + 1, 0)); // bottom
        }
        for (const i of [0, COLS - 1]) {
          quad(at(r, i, 1), at(r, i, 0), at(r + 1, i, 1), at(r + 1, i, 0)); // x-edge skirts
        }
      }
      for (const r of [0, nR - 1]) {
        for (let i = 0; i < COLS - 1; i++) {
          quad(at(r, i, 1), at(r, i, 0), at(r, i + 1, 1), at(r, i + 1, 0)); // end curtains
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xeef4fc, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
  }

  _buildHalfPipeVisuals(scene) {
    this._buildPipeWalls(scene);
    // Coping pipes along both top rims of the half-pipe (visual only — not grindable) + blue wall transition lines
    const copingMat = new THREE.MeshStandardMaterial({ color: 0x2b7de9, roughness: 0.35, metalness: 0.75 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1e60b8, roughness: 0.85 });
    const copingGeo = new THREE.CylinderGeometry(0.11, 0.11, 1, 8);
    copingGeo.rotateX(Math.PI * 0.5);

    const segs = 28;
    const z0 = PIPE.z0, z1 = PIPE.z1;
    const dz = (z1 - z0) / segs;

    for (const side of [-1, 1]) {
      // sit on the lip crest (~az 0.95, where the physics surface peaks)
      const rx = PIPE.xc + side * PIPE.halfW * 0.95;
      const railPts = [];
      for (let i = 0; i <= segs; i++) {
        const z = z0 + i * dz;
        railPts.push({ x: rx, y: heightAt(rx, z) + 0.08, z });
      }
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
