import * as THREE from '../vendor/three.module.js';

// DebrisSystem: ballistic rigid bodies that bounce on terrain (skis, poles).
export class DebrisSystem {
  constructor(scene, heightAt) {
    this.scene = scene;
    this.heightAt = heightAt;
    this.items = [];
  }

  spawn(opts) {
    const it = {
      mesh: opts.mesh,
      vel: opts.vel.clone(),
      angVel: opts.angVel ? opts.angVel.clone() : new THREE.Vector3(),
      radius: opts.radius ?? 0.4,
      halfY: opts.halfY ?? 0.1,
      rest: opts.rest ?? 0.35,
      age: 0,
      settled: false,
    };
    it.mesh.position.copy(opts.pos);
    this.scene.add(it.mesh);
    this.items.push(it);
    return it;
  }

  update(dt) {
    const g = -22;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (!it.settled) {
        it.vel.y += g * dt;
        it.mesh.position.addScaledVector(it.vel, dt);
        const w = it.angVel;
        if (w.lengthSq() > 1e-6) {
          const axis = w.clone().normalize();
          const ang = w.length() * dt;
          const q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
          it.mesh.quaternion.premultiply(q);
          w.multiplyScalar(1 - 0.6 * dt);
        }
        const p = it.mesh.position;
        const h = this.heightAt(p.x, p.z) + it.halfY;
        if (p.y < h) {
          p.y = h;
          if (it.vel.y < -1.5) {
            it.vel.y = -it.vel.y * it.rest;
            it.vel.x *= 0.72; it.vel.z *= 0.72;
            it.angVel.multiplyScalar(0.6);
          } else {
            it.vel.y = 0;
            it.vel.x *= 1 - 3 * dt; it.vel.z *= 1 - 3 * dt;
            it.angVel.multiplyScalar(1 - 4 * dt);
            if (it.vel.lengthSq() < 0.05 && it.angVel.lengthSq() < 0.05) it.settled = true;
          }
        }
      }
      if (it.age > 14) {
        this.scene.remove(it.mesh);
        this.items.splice(i, 1);
      }
    }
  }
}

export function makeSkiMesh(color = 0xd83428) {
  const g = new THREE.Group();
  const skiMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.024, 1.66), skiMat);
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.24), tipMat);
  tip.position.z = 0.94; tip.rotation.x = -0.45;
  const tail = tip.clone(); tail.position.z = -0.9; tail.rotation.x = 0.35;
  g.add(body, tip, tail);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function makePoleMesh() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.35, metalness: 0.7 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 1.35, 6), mat);
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.018, 8), mat);
  basket.position.y = -0.65;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6),
    new THREE.MeshStandardMaterial({ color: 0x222831 }));
  grip.position.y = 0.65;
  g.add(shaft, basket, grip);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function makeSnowPuffTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(240,248,255,0.65)');
  grad.addColorStop(1, 'rgba(230,242,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

// SnowSpray: soft radial-textured particles for carving roostertails & landings
export class SnowSpray {
  constructor(scene, max = 650) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: makeSnowPuffTexture(),
      size: 0.42,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
  }

  emit(x, y, z, count, spread = 1.5, up = 2.5, dirX = 0, dirZ = 0) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      this.pos[i * 3] = x + (Math.random() - 0.5) * 0.45;
      this.pos[i * 3 + 1] = y + Math.random() * 0.25;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.45;
      this.vel[i * 3] = dirX + (Math.random() - 0.5) * spread * 2;
      this.vel[i * 3 + 1] = (0.35 + Math.random() * 0.85) * up;
      this.vel[i * 3 + 2] = dirZ + (Math.random() - 0.5) * spread * 2;
      this.life[i] = 0.45 + Math.random() * 0.45;
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; continue; }
      this.vel[i * 3 + 1] -= 9.5 * dt;
      this.vel[i * 3] *= 1 - 1.2 * dt;
      this.vel[i * 3 + 2] *= 1 - 1.2 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// SkiTracks: ring buffer of carved track quads left in snow behind left & right skis
export class SkiTracks {
  constructor(scene, maxPairs = 260) {
    this.maxQuads = maxPairs * 2;
    this.positions = new Float32Array(this.maxQuads * 4 * 3);
    this.colors = new Float32Array(this.maxQuads * 4 * 3);
    const indices = new Uint16Array(this.maxQuads * 6);
    for (let q = 0; q < this.maxQuads; q++) {
      const v = q * 4;
      const idx = q * 6;
      indices[idx] = v; indices[idx + 1] = v + 1; indices[idx + 2] = v + 2;
      indices[idx + 3] = v + 1; indices[idx + 4] = v + 3; indices[idx + 5] = v + 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.cursor = 0;
    this.hasPrev = false;
    this.prevL = new THREE.Vector3();
    this.prevR = new THREE.Vector3();
    this.prevRight = new THREE.Vector3(1, 0, 0);
  }

  breakTrail() {
    this.hasPrev = false;
  }

  addSample(centerPos, heading, heightAtFn) {
    const cos = Math.cos(heading), sin = Math.sin(heading);
    // right-hand lateral vector perpendicular to ski forward (sin, 0, cos)
    const rx = cos, rz = -sin;
    const halfStance = 0.16;

    const lx = centerPos.x - rx * halfStance;
    const lz = centerPos.z - rz * halfStance;
    const ly = heightAtFn(lx, lz) + 0.03;

    const rxp = centerPos.x + rx * halfStance;
    const rzp = centerPos.z + rz * halfStance;
    const ryp = heightAtFn(rxp, rzp) + 0.03;

    if (!this.hasPrev) {
      this.prevL.set(lx, ly, lz);
      this.prevR.set(rxp, ryp, rzp);
      this.prevRight.set(rx, 0, rz);
      this.hasPrev = true;
      return;
    }

    if (this.prevL.distanceToSquared(new THREE.Vector3(lx, ly, lz)) < 0.25) return;

    this._writeQuad(this.prevL, lx, ly, lz, this.prevRight.x, this.prevRight.z, rx, rz);
    this._writeQuad(this.prevR, rxp, ryp, rzp, this.prevRight.x, this.prevRight.z, rx, rz);

    this.prevL.set(lx, ly, lz);
    this.prevR.set(rxp, ryp, rzp);
    this.prevRight.set(rx, 0, rz);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  _writeQuad(p0, x1, y1, z1, r0x, r0z, r1x, r1z) {
    const w = 0.075;
    const q = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxQuads;
    const v = q * 12;

    this.positions[v]     = p0.x - r0x * w; this.positions[v + 1]  = p0.y; this.positions[v + 2]  = p0.z - r0z * w;
    this.positions[v + 3] = p0.x + r0x * w; this.positions[v + 4]  = p0.y; this.positions[v + 5]  = p0.z + r0z * w;
    this.positions[v + 6] = x1 - r1x * w;   this.positions[v + 7]  = y1;   this.positions[v + 8]  = z1 - r1z * w;
    this.positions[v + 9] = x1 + r1x * w;   this.positions[v + 10] = y1;   this.positions[v + 11] = z1 + r1z * w;

    for (let k = 0; k < 4; k++) {
      const c = q * 12 + k * 3;
      this.colors[c] = 0.52;
      this.colors[c + 1] = 0.66;
      this.colors[c + 2] = 0.84;
    }
  }
}
