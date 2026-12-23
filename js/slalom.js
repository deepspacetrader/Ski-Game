import * as THREE from '../vendor/three.module.js';
import { heightAt, normalAt } from './terrain.js';
import { SLALOM_PTS } from './parkdef.js';
import { buildStartArch } from './gates.js';

const _v = new THREE.Vector3();

const POLE_H = 2.1;
const poleGeo = new THREE.CylinderGeometry(0.03, 0.036, POLE_H, 8);
poleGeo.translate(0, POLE_H * 0.5, 0);
const flagGeo = new THREE.PlaneGeometry(0.75, 0.48);
flagGeo.translate(0.38, POLE_H - 0.28, 0); // streams downhill (+x local)

const poleMat = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6 });
const blueMat = new THREE.MeshStandardMaterial({ color: 0x1b5ec8, roughness: 0.6, side: THREE.DoubleSide });
const redMat = new THREE.MeshStandardMaterial({ color: 0xd92620, roughness: 0.6, side: THREE.DoubleSide });

// Single-flag slalom gate. Blue = ski around on the LEFT (|<),
// red = ski around on the RIGHT (|>). The flag points to the required side.
function makeFlag(scene, pos, perp, isBlue) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.castShadow = true;
  const flag = new THREE.Mesh(flagGeo, isBlue ? blueMat : redMat);
  flag.castShadow = true;
  // pennant streams toward the side the player must ski around:
  // +perp = skier's left, -perp = skier's right (downhill travel)
  const dir = isBlue ? 1 : -1;
  // +PI flips the pennant so it streams away from the pole on the far side,
  // leaving the ski line tight against the pole
  flag.rotation.y = Math.atan2(-perp.z * dir, perp.x * dir) + Math.PI;
  g.add(pole, flag);
  g.position.copy(pos);
  scene.add(g);
  return g;
}

export class Slalom {
  constructor(scene) {
    this.scene = scene;
    this.gates = [];
    this.flags = [];

    const n = SLALOM_PTS.length;
    const pt = i => new THREE.Vector3(SLALOM_PTS[i][0], 0, SLALOM_PTS[i][1]);

    // start & finish lines at the path ends; the start gate faces the terrain's
    // fall line so the arch looks straight down the slope at the oncoming skier
    const sPos = pt(0); sPos.y = heightAt(sPos.x, sPos.z);
    const sN = normalAt(sPos.x, sPos.z);
    const sTan = new THREE.Vector3(sN.x, 0, sN.z).normalize(); // downhill direction
    this.startGate = {
      pos: sPos, tangent: sTan, perp: new THREE.Vector3(sTan.z, 0, -sTan.x),
      halfWidth: 12, state: 'pending', lastD: null,
    };
    this.startArch = buildStartArch(scene, sPos, sTan, this.startGate.perp, 'SLALOM');
    const fTan = pt(n - 1).sub(pt(n - 2)); fTan.y = 0; fTan.normalize();
    const fPos = pt(n - 1); fPos.y = heightAt(fPos.x, fPos.z);
    this.finishGate = {
      pos: fPos, tangent: fTan, perp: new THREE.Vector3(fTan.z, 0, -fTan.x),
      halfWidth: 16, state: 'pending', lastD: null,
    };

    // single-flag gates at interior points, alternating blue (left) / red (right)
    for (let i = 1; i < n - 1; i++) {
      const P = pt(i);
      const tan = pt(i + 1).sub(pt(i - 1)); tan.y = 0; tan.normalize();
      const perp = new THREE.Vector3(tan.z, 0, -tan.x); // +perp = travel LEFT
      P.y = heightAt(P.x, P.z);
      const isBlue = i % 2 === 1; // blue gates pass left, red gates pass right
      const mesh = makeFlag(scene, P, perp, isBlue);
      this.flags.push(mesh);
      this.gates.push({
        index: i - 1, pos: P, tangent: tan, perp,
        passLeft: isBlue,
        minLat: 0.7, maxLat: 6.5, // invisible side zone beside the flag
        state: 'pending', lastD: null,
      });
    }

    this.active = false;
    this.finished = false;
    this.time = 0;
  }

  _crossLine(g, playerPos) {
    _v.subVectors(playerPos, g.pos);
    const d = _v.dot(g.tangent);
    if (g.lastD === null) { g.lastD = d; return null; }
    if (g.lastD < 0 && d >= 0) {
      g.lastD = d;
      return _v.dot(g.perp); // signed lateral offset at crossing
    }
    g.lastD = d;
    return null;
  }

  // returns { active, finished, time, next, cleared, missed, total, events }
  update(playerPos, onSkis, dt = 0.016) {
    const events = [];

    // animate the hinged starter wand like the downhill start arch
    if (this.startArch) {
      const target = this.active ? -1.45 : 0;
      this.startArch.wandAngle += (target - this.startArch.wandAngle) * Math.min(1, dt * 14);
      this.startArch.wandPivot.rotation.y = this.startArch.wandAngle;
    }

    if (!this.active) {
      // must deliberately pass through the START arch to commit to the run
      const lat = this._crossLine(this.startGate, playerPos);
      if (lat !== null && Math.abs(lat) <= this.startGate.halfWidth && onSkis) {
        if (this.finished) this.reset(); // re-arm for another run
        this.active = true;
        events.push({ type: 'slalom-start' });
      }
    }

    let finishLat = null;
    if (this.active && !this.finished) {
      this.time += dt;
      for (const g of this.gates) {
        const lat = this._crossLine(g, playerPos);
        if (lat === null || g.state !== 'pending') continue;
        const inZone = g.passLeft ? (lat >= g.minLat && lat <= g.maxLat)
                                  : (lat <= -g.minLat && lat >= -g.maxLat);
        g.state = inZone ? 'cleared' : 'missed';
        events.push({ type: inZone ? 'slalom-clear' : 'slalom-miss', index: g.index });
      }
      finishLat = this._crossLine(this.finishGate, playerPos);
      if (finishLat !== null && Math.abs(finishLat) > this.finishGate.halfWidth) finishLat = null;
    }

    let cleared = 0, missed = 0, next = -1;
    for (const g of this.gates) {
      if (g.state === 'cleared') cleared++;
      else if (g.state === 'missed') missed++;
      else if (next === -1) next = g.index + 1;
    }
    if (finishLat !== null) {
      this.finished = true;
      events.push({ type: 'slalom-finish', time: this.time, cleared, missed, total: this.gates.length });
    }
    return { active: this.active, finished: this.finished, time: this.time, next, cleared, missed, total: this.gates.length, events };
  }

  reset() {
    for (const g of this.gates) { g.state = 'pending'; g.lastD = null; }
    this.startGate.state = 'pending'; this.startGate.lastD = null;
    this.finishGate.state = 'pending'; this.finishGate.lastD = null;
    this.active = false;
    this.finished = false;
    this.time = 0;
  }
}
