import * as THREE from '../vendor/three.module.js';

// Camera-following snowfall: flakes wrap inside a box around the camera.
export class Snowfall {
  constructor(scene, count = 1800) {
    this.count = count;
    this.box = { x: 70, y: 45, z: 70 }; // half-extents
    const pos = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    this.phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.box.x * 2;
      pos[i * 3 + 1] = Math.random() * this.box.y * 2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.box.z * 2;
      this.speed[i] = 2.2 + Math.random() * 3.4;
      this.phase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.16, transparent: true, opacity: 0.85,
      sizeAttenuation: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this._p = pos;
    this.time = 0;
  }

  update(dt, camPos) {
    this.time += dt;
    if (!this._init) {
      // flakes were generated around the origin — shift the whole field to the camera
      for (let j = 0; j < this._p.length; j += 3) {
        this._p[j] += camPos.x; this._p[j + 1] += camPos.y - 10; this._p[j + 2] += camPos.z;
      }
      this._init = true;
    }
    const bx = this.box.x * 2, by = this.box.y * 2, bz = this.box.z * 2;
    const wind = Math.sin(this.time * 0.35) * 0.9 + 0.7; // gentle crosswind
    const p = this._p;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      p[j] += (wind + Math.sin(this.time * 0.9 + this.phase[i]) * 0.5) * dt;
      p[j + 1] -= this.speed[i] * dt;
      p[j + 2] += Math.cos(this.time * 0.7 + this.phase[i] * 1.3) * 0.35 * dt;
      // wrap inside the box centered on the camera
      if (p[j] < camPos.x - this.box.x) p[j] += bx; else if (p[j] > camPos.x + this.box.x) p[j] -= bx;
      if (p[j + 1] < camPos.y - this.box.y) p[j + 1] += by; else if (p[j + 1] > camPos.y + this.box.y) p[j + 1] -= by;
      if (p[j + 2] < camPos.z - this.box.z) p[j + 2] += bz; else if (p[j + 2] > camPos.z + this.box.z) p[j + 2] -= bz;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
