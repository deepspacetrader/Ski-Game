import * as THREE from '../vendor/three.module.js';
import { heightAt, normalAt, onCourse, trees } from './terrain.js';
import { buildSkier, Ragdoll } from './actors.js';
import { makeSkiMesh, makePoleMesh } from './props.js';

const G = 18;

// air rotation: input accelerates angular velocity toward a target rate,
// unpowered spin decays exponentially — rotation has momentum
const ROT_ACCEL = 20;   // rad/s^2
const ROT_DAMP = 0.35;  // 1/s
function stepRot(vel, target, dt) {
  const d = target - vel;
  const m = ROT_ACCEL * dt;
  const nv = Math.abs(d) <= m ? target : vel + Math.sign(d) * m;
  return nv * Math.exp(-ROT_DAMP * dt);
}

export class Player {
  constructor(scene, debris, spray, tracks = null, audio = null, rails = null) {
    this.scene = scene;
    this.debris = debris;
    this.spray = spray;
    this.tracks = tracks;
    this.audio = audio;

    this.colors = { jacket: 0xd93226, pants: 0x1a222d, helmet: 0xf5f7fa, skiColor: 0xd93226 };
    const sk = buildSkier(this.colors);
    this.mesh = sk.group;
    this.slopeGroup = sk.slopeGroup;
    this.airPivot = sk.airPivot;
    this.body = sk.body;
    this.upperBody = sk.upperBody;
    this.parts = sk.parts;
    scene.add(this.mesh);

    this.pos = new THREE.Vector3(0, 0, -665); // feet position
    this.vel = new THREE.Vector3();
    this.heading = Math.PI; // starts facing uphill on chair; 0 => +z downhill
    this.switchStance = false;
    this.state = 'lift'; // lift | unload | ski | air | ragdoll | done
    this.charge = 0;
    this._waitJumpRelease = false;
    this.ragdoll = null;
    this.ragdollAge = 0;
    this.getUpPrompt = 0;
    this.runTime = 0;
    this.crashCount = 0;
    this.tricksLanded = 0;
    this.score = 0;
    this.combo = 0;
    this.mult = 1;
    this.maxSpeed = 0;
    this._unloadF = 0;
    this._unloadL = 0;
    this._chairSeat = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this.finished = false;

    this.anim = { lean: 0, leanV: 0, crouch: 0, crouchV: 0, slopePitch: 0, slopeRoll: 0, tailGrab: 0, noseGrab: 0, cross: 0 };
    this.plantPhase = 0;
    this.onCourse = false;

    // air trick state (applied to airPivot so skis + body rotate together)
    this.airYaw = 0;
    this.airFlip = 0;
    this.airRoll = 0;
    this.airSpinVel = 0;
    this.airFlipVel = 0;
    this.airRollVel = 0;
    this.airTime = 0;
    this.tailGrabTime = 0;
    this.noseGrabTime = 0;
    this.crossTime = 0;
    this.tailGrabbed = false;
    this.noseGrabbed = false;
    this.crossGrabbed = false;
    this.rails = rails || [];
    this.grind = null;
    this.grindTime = 0;
    this.balance = 0;
    this.grindCooldown = 0;
    this._lastGrindRail = null;
    this.lastTrick = null;
    this.lastCrash = null;
    this.treeBumpCd = 0;
  }

  headingVec(out) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  _railSample(r, dist) {
    for (let i = 0; i < r.cum.length - 1; i++) {
      const c0 = r.cum[i], c1 = r.cum[i + 1];
      if (dist <= c1 || i === r.cum.length - 2) {
        const a = r.pts[i], b = r.pts[i + 1];
        const sl = c1 - c0 || 1e-6;
        const t = THREE.MathUtils.clamp((dist - c0) / sl, 0, 1);
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          ux: (b.x - a.x) / sl,
          uz: (b.z - a.z) / sl,
        };
      }
    }
    const p = r.pts[r.pts.length - 1];
    return { x: p.x, y: p.y, z: p.z, ux: 0, uz: 1 };
  }

  _tryGrind() {
    if (this.grindCooldown > 0 || this.rails.length === 0) return;
    const px = this.pos.x, pz = this.pos.z, py = this.pos.y;
    for (const r of this.rails) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len2 = dx * dx + dz * dz;
        if (len2 < 1e-6) continue;
        const segLen = Math.sqrt(len2);
        let t = ((px - a.x) * dx + (pz - a.z) * dz) / len2;
        t = THREE.MathUtils.clamp(t, 0, 1);
        const qx = a.x + dx * t, qz = a.z + dz * t;
        const qy = a.y + (b.y - a.y) * t;
        const lat = Math.hypot(px - qx, pz - qz);
        if (lat > 0.72) continue;
        // rail striking body/legs/head (not skis, not poles) while airborne = crash
        const railAboveFeet = qy - py;
        if (this.state === 'air' && railAboveFeet > 0.55 && railAboveFeet < 1.7 && lat < 0.7) {
          this.crash('rail');
          return;
        }
        // skis must be able to reach the rail: feet near rail-top height
        // (skiing can mount rails floating a bit above the snow; air is tighter)
        const maxAbove = this.state === 'air' ? 0.55 : 0.9;
        if (lat > 0.65 || railAboveFeet < -0.45 || railAboveFeet > maxAbove) continue;
        const ux = dx / segLen, uz = dz / segLen;
        const along = this.vel.x * ux + this.vel.z * uz;
        const sideDot = this.vel.x * -uz + this.vel.z * ux;
        const hSpeed = Math.hypot(this.vel.x, this.vel.z);
        const minSpd = this.state === 'air' ? 1.0 : 2.5;
        if (hSpeed < minSpd) continue; // rail carries the speed; any fast approach connects
        const sideways = Math.abs(sideDot) > Math.abs(along);
        this.state = 'grind';
        this.switchStance = false;
        this.balance = 0;
        const dirSign = Math.sign(along) || (this.vel.z >= 0 ? 1 : -1);
        this.grind = { rail: r, dist: r.cum[i] + t * segLen, sign: dirSign, sideways, sideSign: Math.sign(sideDot) || 1, spd: hSpeed };
        this.grindTime = 0;
        this.vel.y = 0;
        if (this.tracks) this.tracks.breakTrail();
        this.spray.emit(px, py + 0.2, pz, 10, 1.5, 2);
        return;
      }
    }
  }

  // combo multiplier: +0.5x per consecutive scored trick, capped at x4, resets on crash
  _award(pts) {
    const gained = Math.round(pts * this.mult);
    this.score += gained;
    this.tricksLanded++;
    this.combo++;
    this.mult = Math.min(1 + this.combo * 0.5, 4);
    return gained;
  }

  _endGrind() {
    if (this.grindTime > 0.3) {
      const pts = Math.min(160, 40 + Math.round(this.grindTime * 30));
      const m = this.mult;
      const gained = this._award(pts);
      this.lastTrick = `50-50 Grind! +${gained} pts${m > 1 ? ` ×${m}` : ''}`;
      if (this.audio) this.audio.playTrick();
    }
    if (this.grind) {
      this._lastGrindRail = this.grind.rail;
      this.grindCooldown = 0.9;
    }
    this.grind = null;
    this.grindTime = 0;
    this.state = 'ski';
  }

  _resetSeatedPose(sitBlend = 1) {
    const legAng = -1.45 * sitBlend;
    const kneeAng = 1.45 * sitBlend;
    this.body.position.y = -0.78 * sitBlend;
    this.parts.legL.rotation.x = legAng;
    this.parts.legR.rotation.x = legAng;
    this.parts.kneeL.rotation.x = kneeAng;
    this.parts.kneeR.rotation.x = kneeAng;
    this.upperBody.rotation.x = -0.22 * sitBlend;
    this.upperBody.rotation.y = 0;
    this.parts.armL.rotation.set(0.25, 0, -0.08);
    this.parts.armR.rotation.set(0.25, 0, 0.08);

    // skis dangle beneath boots on the lift
    this.parts.skiL.position.set(-0.16, -0.46 * sitBlend, 0.36 * sitBlend);
    this.parts.skiR.position.set(0.16, -0.46 * sitBlend, 0.36 * sitBlend);
    this.parts.skiL.rotation.set(0.16 * sitBlend, 0, 0);
    this.parts.skiR.rotation.set(0.16 * sitBlend, 0, 0);
  }

  sitOnChair(seatPos) {
    this._chairSeat.copy(seatPos);
    this.pos.copy(seatPos);
    this.heading = Math.PI; // chair faces uphill (-z)
    this.switchStance = false;
    this.mesh.position.copy(seatPos);
    this.mesh.rotation.set(0, this.heading, 0);
    this.slopeGroup.rotation.set(0, 0, 0);
    this.airPivot.rotation.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this._resetSeatedPose(1);
  }

  startUnload() {
    if (this.state !== 'lift') return;
    this.state = 'unload';
    this._unloadF = 0;
    this._unloadL = 0;
  }

  crash(cause) {
    if (this.state === 'ragdoll' || this.state === 'done') return;
    this.state = 'ragdoll';
    this.lastCrash = cause;
    this.airYaw = 0; this.airFlip = 0; this.airRoll = 0; this.airSpinVel = 0; this.airFlipVel = 0; this.airRollVel = 0; this.airTime = 0;
    this.tailGrabTime = 0; this.noseGrabTime = 0; this.crossTime = 0;
    this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
    this.grind = null; this.grindTime = 0;
    this.switchStance = false;
    this.crashCount++;
    this.combo = 0;
    this.mult = 1;
    this.charge = 0;
    this.ragdollAge = 0;
    this.getUpPrompt = 0;
    if (this.tracks) this.tracks.breakTrail();
    if (this.audio) {
      this.audio.playCrash();
      this.audio.updateContinuous(0, 0, false);
    }

    const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    for (const key of ['skiL', 'skiR']) {
      const p = this.parts[key];
      p.getWorldPosition(wp); p.getWorldQuaternion(wq);
      const mesh = makeSkiMesh(this.colors.skiColor);
      const v = this.vel.clone();
      v.y += 3 + Math.random() * 3;
      v.x += (Math.random() - 0.5) * 6; v.z += (Math.random() - 0.5) * 6;
      this.debris.spawn({
        mesh, pos: wp, vel: v,
        angVel: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
        radius: 0.9, halfY: 0.06, rest: 0.4,
      });
      mesh.quaternion.copy(wq);
    }
    for (const key of ['poleL', 'poleR']) {
      const p = this.parts[key];
      p.getWorldPosition(wp); p.getWorldQuaternion(wq);
      const mesh = makePoleMesh();
      const v = this.vel.clone();
      v.y += 4 + Math.random() * 4;
      v.x += (Math.random() - 0.5) * 8; v.z += (Math.random() - 0.5) * 8;
      this.debris.spawn({
        mesh, pos: wp, vel: v,
        angVel: new THREE.Vector3((Math.random() - 0.5) * 15, (Math.random() - 0.5) * 15, (Math.random() - 0.5) * 15),
        radius: 0.3, halfY: 0.05, rest: 0.45,
      });
      mesh.quaternion.copy(wq);
    }
    this.ragdoll = new Ragdoll(this.scene, this.pos, this.heading, this.colors);
    this.mesh.visible = false;
    this.spray.emit(this.pos.x, this.pos.y + 0.5, this.pos.z, 45, 4, 4);
    return cause;
  }

  getUp() {
    if (!this.ragdoll) return;
    const pelvis = this.ragdoll.particles.find(p => p.name === 'pelvis');
    if (pelvis) this.pos.copy(pelvis.pos);
    this.ragdoll.dispose();
    this.ragdoll = null;

    // Push cleanly outside any overlapping tree or rock so player never wakes up trapped
    for (const t of trees) {
      const dx = this.pos.x - t.x, dz = this.pos.z - t.z;
      const minD = t.r + 1.2;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD) {
        const d = Math.sqrt(d2) || 0.01;
        this.pos.x = t.x + (dx / d) * minD;
        this.pos.z = t.z + (dz / d) * minD;
      }
    }
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -580, 580);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -780, 770);
    this.pos.y = heightAt(this.pos.x, this.pos.z);

    // Orient toward downhill fall line so skiing resumes immediately
    const e = 3;
    const gx = (heightAt(this.pos.x + e, this.pos.z) - heightAt(this.pos.x - e, this.pos.z)) / (2 * e);
    const gz = (heightAt(this.pos.x, this.pos.z + e) - heightAt(this.pos.x, this.pos.z - e)) / (2 * e);
    const gl = Math.hypot(gx, gz);
    this.heading = gl > 0.03 ? Math.atan2(-gx, -gz) : 0;

    // Give a gentle push-off velocity downhill
    this.vel.set(Math.sin(this.heading) * 2.5, 0, Math.cos(this.heading) * 2.5);
    this.switchStance = false;
    this.charge = 0;
    this._waitJumpRelease = true;
    this.getUpPrompt = 0;
    this.ragdollAge = 0;
    this.treeBumpCd = 1.0;
    this.airYaw = 0; this.airFlip = 0; this.airRoll = 0; this.airSpinVel = 0; this.airFlipVel = 0; this.airRollVel = 0;
    this.tailGrabTime = 0; this.noseGrabTime = 0; this.crossTime = 0;
    this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
    this.grind = null; this.grindTime = 0;
    this.anim.lean = 0; this.anim.leanV = 0;
    this.anim.crouch = 0; this.anim.crouchV = 0;
    this.anim.tailGrab = 0; this.anim.noseGrab = 0; this.anim.cross = 0;
    this.mesh.visible = true;
    this.state = 'ski';
    this.airPivot.rotation.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this._resetSeatedPose(0);
  }

  stationEject(side = 1) {
    this.state = 'ski';
    this.pos.set(side * 4, 0, -692);
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 6);
    this.heading = 0;
    this.switchStance = false;
    this._resetSeatedPose(0);
    this.mesh.visible = true;
  }

  detachFromChair() {
    this.state = 'ski';
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    // Step forward off the uphill-facing chair onto the top snow, gliding forward (-z)
    this.heading = Math.PI;
    this.switchStance = false;
    this.vel.set(0, 0, -5.0);
    this._resetSeatedPose(0);
    this.runTime = 0;
  }

  update(dt, input, chairSeatPos) {
    const st = this.state;

    if (st === 'lift') {
      this.sitOnChair(chairSeatPos);
      if (this.audio) this.audio.updateContinuous(0, 0, false);
      if (input.f) this.startUnload();
      return;
    }

    if (st === 'unload') {
      const seat = chairSeatPos;
      if (input.f) this._unloadF = Math.min(this._unloadF + 4.2 * dt, 2.2);
      if (input.l) this._unloadL = Math.max(this._unloadL - 2.4 * dt, -2.2);
      if (input.r) this._unloadL = Math.min(this._unloadL + 2.4 * dt, 2.2);

      const standBlend = 1 - THREE.MathUtils.clamp(this._unloadF / 1.0, 0, 1);
      this._resetSeatedPose(standBlend);

      // Chair faces uphill (-z): stepping forward moves -z, steering right (+x? no, facing -z right is +x, left is -x)
      this.pos.set(seat.x + this._unloadL, 0, seat.z - this._unloadF);
      const groundY = heightAt(this.pos.x, this.pos.z);
      const drop = THREE.MathUtils.clamp((this._unloadF - 0.4) / 0.75, 0, 1);
      this.pos.y = groundY + (seat.y - groundY) * (1 - drop);
      if (this._unloadF >= 1.15) {
        this.detachFromChair();
      }
      this.mesh.position.copy(this.pos);
      this.mesh.rotation.y = this.heading;
      if (this.audio) this.audio.updateContinuous(3, 0, false);
      return;
    }

    if (st === 'ragdoll') {
      if (this.ragdoll) {
        this.ragdollAge += dt;
        const rSpeed = this.ragdoll.update(dt, heightAt);
        if (this.ragdoll.settled || rSpeed < 1.2 || this.ragdollAge > 1.8) {
          this.getUpPrompt += dt;
        }
        if ((input.jumpPressed || input.f) && this.getUpPrompt > 0.25) {
          this.getUp();
        }
      }
      return;
    }

    if (st === 'done') {
      if (this.audio) this.audio.updateContinuous(0, 0, false);
      return;
    }

    // Wait for Space release after standing up before allowing jump charging
    if (this._waitJumpRelease) {
      if (!input.jumpHeld) this._waitJumpRelease = false;
    }

    // ---- ski / air ----
    this.runTime += dt;
    const n = normalAt(this.pos.x, this.pos.z);
    let turnInput = 0;

    if (st === 'ski') {
      const prevY = this.pos.y;
      this.pos.y = heightAt(this.pos.x, this.pos.z);

      let desired = this._tmp.set(Math.sin(this.heading), 0, Math.cos(this.heading));
      desired.addScaledVector(n, -desired.dot(n)).normalize();
      if (input.s) desired.multiplyScalar(-1);

      const vt = this.vel.clone();
      vt.addScaledVector(n, -vt.dot(n));
      let speed = vt.length();
      let vdir;
      if (speed > 0.05) {
        vdir = vt.clone().normalize();
      } else {
        vdir = desired.clone();
      }

      const g = new THREE.Vector3(0, -G, 0);
      const gT = g.clone().addScaledVector(n, -g.dot(n));
      const slopeAccel = gT.dot(vdir);

      turnInput = (input.r ? 1 : 0) - (input.l ? 1 : 0);
      const turnRate = 1.25 + speed * 0.034;
      this.heading -= turnInput * turnRate * dt * (input.s ? -1 : 1) * (speed > 0.5 ? 1 : 0.65);

      const des2 = this.headingVec(new THREE.Vector3());
      des2.addScaledVector(n, -des2.dot(n)).normalize();
      if (input.s) des2.multiplyScalar(-1);
      const maxCarve = (2.8 + speed * 0.125) * dt;
      const ang = vdir.angleTo(des2);
      if (ang > 1e-4) {
        const t = Math.min(1, maxCarve / ang);
        vdir.lerp(des2, t).normalize();
      }

      let accel = slopeAccel;
      if (input.f || input.s) accel += 2.8;
      if (speed < 2.5 && (input.f || input.s)) accel += 2.6;
      accel -= 0.26 + speed * speed * 0.0032;
      if (input.s) accel -= speed * 0.8;
      speed = Math.max(0, Math.min(39, speed + accel * dt));
      if (speed < 0.08 && !input.f && !input.s) speed = 0;

      this.vel.copy(vdir).multiplyScalar(speed);
      if (speed < 1.2 && (input.f || input.s)) {
        this.vel.addScaledVector(des2, 6.0 * dt);
      }

      const slopeVy = this.vel.y;
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      const newGroundY = heightAt(this.pos.x, this.pos.z);

      const ballisticY = prevY + slopeVy * dt - 0.5 * G * dt * dt;
      const crestLaunch = speed > 13 && (ballisticY - newGroundY > 0.14) && this.charge === 0;
      if (crestLaunch) {
        this.pos.y = ballisticY;
        this.vel.y = slopeVy;
        this.state = 'air';
        this.airYaw = 0;
        this.airFlip = 0;
        this.airRoll = 0;
        this.airSpinVel = 0;
        this.airFlipVel = 0;
        this.airRollVel = 0;
        this.airTime = 0;
        this.tailGrabTime = 0;
        this.noseGrabTime = 0;
        this.crossTime = 0;
        this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
        if (this.tracks) this.tracks.breakTrail();
      } else {
        this.pos.y = newGroundY;
      }

      this.maxSpeed = Math.max(this.maxSpeed, Math.abs(speed));

      // jump charge & release
      if (!this._waitJumpRelease && input.jumpHeld && speed > 0.5) {
        this.charge = Math.min(1, this.charge + dt / 0.5);
      } else if (!input.jumpHeld && this.charge > 0) {
        // cap power so max jump height is the same at any speed
        const power = Math.min((3.8 + this.charge * 4.8) * (1 - Math.min(speed / 39, 1) * 0.3), 7.2);
        this.vel.y = Math.max(this.vel.y, 0) + power;
        this.state = 'air';
        this.charge = 0;
        this.airYaw = 0;
        this.airFlip = 0;
        this.airRoll = 0;
        this.airSpinVel = 0;
        this.airFlipVel = 0;
        this.airRollVel = 0;
        this.airTime = 0;
        this.tailGrabTime = 0;
        this.noseGrabTime = 0;
        this.crossTime = 0;
        this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
        if (this.tracks) this.tracks.breakTrail();
        if (this.audio) this.audio.playJump();
        this.spray.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, 18, 2, 3);
      }

      const carve = Math.abs(turnInput) * speed + ang * speed * 12;
      if (this.state === 'ski' && speed > 1.2 && this.tracks) {
        this.tracks.addSample(this.pos, this.heading + (this.switchStance ? Math.PI : 0), heightAt);
      }
      if (speed > 5 && (carve > 3.5 || Math.abs(slopeAccel) > 3.2)) {
        const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
        const side = turnInput !== 0 ? -Math.sign(turnInput) : (Math.random() > 0.5 ? 1 : -1);
        this.spray.emit(
          this.pos.x - vdir.x * 0.7 + rx * side * 0.2,
          this.pos.y + 0.12,
          this.pos.z - vdir.z * 0.7 + rz * side * 0.2,
          Math.min(5, Math.ceil(speed / 6)),
          1.0,
          1.8 + speed * 0.05,
          rx * side * (1.5 + speed * 0.08),
          rz * side * (1.5 + speed * 0.08)
        );
      }
      if (this.audio) this.audio.updateContinuous(speed, carve, this.state === 'ski');
    } else if (st === 'air') {
      this.airTime += dt;
      this.vel.y -= G * dt;
      this.pos.addScaledVector(this.vel, dt);

      // ---- air tricks: spins, flips, rolls, nose grab (Shift), tail grab (C), ski cross (X) ----
      const spinIn = (input.l ? 1 : 0) - (input.r ? 1 : 0);
      const rollIn = (input.e ? 1 : 0) - (input.q ? 1 : 0);

      // angular momentum: releasing keeps spinning, reversing bleeds off velocity first
      this.airSpinVel = stepRot(this.airSpinVel, spinIn * 7.6, dt);
      this.airFlipVel = stepRot(this.airFlipVel, (input.f ? 7.4 : 0) - (input.s ? 7.4 : 0), dt);
      this.airRollVel = stepRot(this.airRollVel, rollIn * 7.0, dt);
      this.airYaw += this.airSpinVel * dt;
      this.airFlip += this.airFlipVel * dt;
      this.airRoll += this.airRollVel * dt;

      // grabs latch once held ~0.1s so they count on landing even if released early;
      // X (ski cross) suppresses grabs while held
      if (input.x) {
        this.crossTime += dt;
        if (this.crossTime >= 0.1) this.crossGrabbed = true;
        this.tailGrabTime = 0;
        this.noseGrabTime = 0;
      } else {
        this.crossTime = 0;
        if (input.shift) {
          this.noseGrabTime += dt;
          if (this.noseGrabTime >= 0.1) this.noseGrabbed = true;
        } else this.noseGrabTime = 0;
        if (input.c) {
          this.tailGrabTime += dt;
          if (this.tailGrabTime >= 0.1) this.tailGrabbed = true;
        } else this.tailGrabTime = 0;
      }

      if (this.audio) this.audio.updateContinuous(this.vel.length(), 0, false);

      const groundY = heightAt(this.pos.x, this.pos.z);
      if (this.pos.y <= groundY) {
        const impact = -this.vel.y;
        this.pos.y = groundY;
        this.vel.y = 0;
        this.anim.crouchV -= Math.min(impact * 0.035, 0.55);
        this.spray.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, Math.min(55, Math.max(12, impact * 3.5)), 3.2, 4.2);

        const halfTurns = Math.round(this.airYaw / Math.PI);
        const yawRem = this.airYaw - halfTurns * Math.PI;
        // at low speed a partial spin shouldn't be fatal — you can just ski out sideways
        const hs = Math.hypot(this.vel.x, this.vel.z);
        const slow = 1 - Math.min(hs / 6, 1); // 1 at a standstill, 0 at 6+ m/s
        const yawOk = Math.abs(yawRem) < 0.85 + slow * 0.95;

        const flips = Math.round(this.airFlip / (Math.PI * 2));
        const rolls = Math.round(this.airRoll / (Math.PI * 2));
        const flipRem = this.airFlip - flips * Math.PI * 2;
        const rollRem = this.airRoll - rolls * Math.PI * 2;
        const flipOk = Math.abs(flipRem) < 0.9;
        const rollOk = Math.abs(rollRem) < 0.9;

        // Check landed ski axis against downhill (allowing forward OR switch 180 landings!)
        const visualLandHeading = this.heading + (this.switchStance ? Math.PI : 0) + this.airYaw;
        const e = 3;
        const gx = (heightAt(this.pos.x + e, this.pos.z) - heightAt(this.pos.x - e, this.pos.z)) / (2 * e);
        const gz = (heightAt(this.pos.x, this.pos.z + e) - heightAt(this.pos.x, this.pos.z - e)) / (2 * e);
        const gl = Math.hypot(gx, gz);
        let axisOk = true;
        if (gl > 0.03) {
          const dot = (-gx / gl) * Math.sin(visualLandHeading) + (-gz / gl) * Math.cos(visualLandHeading);
          // slow landings tolerate up to ~160° off-axis; full speed keeps the ~68° limit
          axisOk = Math.abs(dot) > Math.cos(1.18 + slow * 1.6);
        }

        const trickMsg = [];
        let pts = 0;
        const absHalf = Math.abs(halfTurns);
        if (absHalf > 0) {
          const deg = absHalf * 180;
          const spinPts = absHalf * 50; // 180 = 50, 360 = 100, 540 = 150, 720 = 200
          pts += spinPts;
          trickMsg.push(`${deg}° Spin`);
        }
        if (flips > 0) { pts += flips * 100; trickMsg.push(flips === 1 ? 'Frontflip' : `${flips}x Frontflip`); }
        if (flips < 0) { pts += (-flips) * 100; trickMsg.push(flips === -1 ? 'Backflip' : `${-flips}x Backflip`); }
        if (rolls !== 0) { pts += Math.abs(rolls) * 100; trickMsg.push(Math.abs(rolls) === 1 ? 'Cork Roll' : `${Math.abs(rolls)}x Cork`); }
        if (this.tailGrabbed) { pts += 50; trickMsg.push('Tail Grab'); }
        if (this.noseGrabbed) { pts += 50; trickMsg.push('Nose Grab'); }
        if (this.crossGrabbed) { pts += 75; trickMsg.push('Ski Cross'); }

        // still holding a grab/cross at touchdown = crash
        if (input.shift || input.c || input.x) {
          this.lastTrick = 'LANDED STILL GRABBING!';
          this.crash('landed holding grab');
        } else if (!flipOk || !rollOk) {
          this.lastTrick = 'UNDER-ROTATED!';
          this.crash('under-rotated flip');
        } else if (!yawOk || !axisOk) {
          this.lastTrick = 'SKIS SIDEWAYS!';
          this.crash('landed sideways');
        } else {
          this.state = 'ski';
          if (absHalf % 2 === 1) this.switchStance = !this.switchStance;
          // Keep travel heading aligned with downhill travel + any slight drift
          this.heading = Math.atan2(Math.sin(this.heading + yawRem), Math.cos(this.heading + yawRem));
          this.airYaw = 0; this.airFlip = 0; this.airRoll = 0; this.airSpinVel = 0; this.airFlipVel = 0; this.airRollVel = 0; this.airTime = 0;
          this.tailGrabTime = 0; this.noseGrabTime = 0; this.crossTime = 0;
    this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
          this.vel.multiplyScalar(0.92);
          if (this.audio) {
            this.audio.playLand();
            if (pts > 0) this.audio.playTrick();
          }
          if (pts > 0) {
            const m = this.mult;
            const gained = this._award(pts);
            this.lastTrick = `${trickMsg.join(' + ')}! +${gained} pts${m > 1 ? ` ×${m}` : ''}`;
          }
        }
        this.maxSpeed = Math.max(this.maxSpeed, this.vel.length());
      }
    } else if (st === 'grind') {
      const g = this.grind;
      if (g) {
        // carry entry speed with light rail friction (~25% loss over a full rail)
        let spd = g.spd;
        spd -= (0.35 + spd * 0.02) * dt;
        g.spd = Math.max(spd, 0);
        spd = Math.max(1.5, spd);

        // balance meter: wobble grows with speed; A/D pushes needle back to center
        const wobble = Math.sin(this.grindTime * 2.3) * 0.9 + Math.sin(this.grindTime * 5.7 + 1.7) * 0.5;
        const balIn = (input.r ? 1 : 0) - (input.l ? 1 : 0);
        const tilt = g.sideways ? 1.6 : 1.0;
        this.balance += (wobble * 0.55 * tilt * (0.4 + spd * 0.05) + balIn * 2.0) * dt;
        this.balance = THREE.MathUtils.clamp(this.balance, -1.3, 1.3);

        if (Math.abs(this.balance) > 1) {
          // slipped off the rail
          this._endGrind();
          this.state = 'air';
          this.airYaw = 0; this.airFlip = 0; this.airRoll = 0; this.airSpinVel = 0; this.airFlipVel = 0; this.airRollVel = 0; this.airTime = 0;
          this.tailGrabTime = 0; this.noseGrabTime = 0; this.crossTime = 0;
    this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
          this.vel.multiplyScalar(0.7);
          this.vel.y = 2.2;
          this.lastTrick = 'Slipped Out!';
          this.spray.emit(this.pos.x, this.pos.y + 0.3, this.pos.z, 20, 2.5, 3);
          if (this.tracks) this.tracks.breakTrail();
        } else {
        g.dist += spd * dt * g.sign;
        if (g.dist <= 0 || g.dist >= g.rail.total || g.spd < 0.6) {
          this._endGrind();
        } else {
          const s = this._railSample(g.rail, g.dist);
          this.pos.set(s.x, s.y, s.z);
          const dirX = s.ux * g.sign, dirZ = s.uz * g.sign;
          this.vel.set(dirX * spd, 0, dirZ * spd);
          if (g.sideways) {
            // boardslide: body faces across the rail
            this.heading = Math.atan2(-s.uz * g.sideSign, s.ux * g.sideSign);
          } else {
            this.heading = Math.atan2(dirX, dirZ);
          }
          this.grindTime += dt;
          this.spray.emit(this.pos.x, this.pos.y + 0.15, this.pos.z, 2, 1.2, 1.5);
          if (input.jumpPressed) {
            this._endGrind();
            this.state = 'air';
            this.airYaw = 0; this.airFlip = 0; this.airRoll = 0; this.airSpinVel = 0; this.airFlipVel = 0; this.airRollVel = 0; this.airTime = 0;
            this.tailGrabTime = 0; this.noseGrabTime = 0; this.crossTime = 0;
    this.tailGrabbed = false; this.noseGrabbed = false; this.crossGrabbed = false;
            this.vel.y = 3.4;
            if (this.tracks) this.tracks.breakTrail();
          }
        }
        }
      } else {
        this.state = 'ski';
      }
    }

    // rail grab check after ski/air physics moved the player
    if (this.state === 'ski' || this.state === 'air') this._tryGrind();
    if (this.grindCooldown > 0) this.grindCooldown -= dt;

    // ---- collisions & bounds ----
    if (this.state === 'ski' || this.state === 'air' || this.state === 'grind') {
      if (this.treeBumpCd > 0) this.treeBumpCd -= dt;
      for (const t of trees) {
        if (t.top !== undefined && this.pos.y > t.top) continue; // airborne above a rock/boulder
        const dx = this.pos.x - t.x, dz = this.pos.z - t.z;
        if (dx * dx + dz * dz < (t.r + 0.55) * (t.r + 0.55)) {
          const sp = this.vel.length();
          if (sp > 9) { this.crash('tree'); break; }
          if (sp > 1 && this.treeBumpCd <= 0) {
            this.treeBumpCd = 0.7;
            this.vel.multiplyScalar(0.45);
            this.heading += (Math.random() - 0.5) * 0.9;
            this.spray.emit(this.pos.x, this.pos.y + 0.5, this.pos.z, 14, 3, 3);
          }
        }
      }
      const bx = THREE.MathUtils.clamp(this.pos.x, -585, 585);
      if (bx !== this.pos.x) {
        this.pos.x = bx;
        this.vel.x *= -0.3;
        this.heading = Math.atan2(this.vel.x, this.vel.z);
      }
      this.pos.z = Math.min(this.pos.z, 782);
      if (this.pos.z > 772 && this.state === 'ski') {
        this.state = 'done';
        this.finished = true;
      }
    }

    // ---- visuals: unified skier + skis animation ----
    if (this.state === 'ski' || this.state === 'air' || this.state === 'done' || this.state === 'grind') {
      this.mesh.visible = true;
      this.mesh.position.copy(this.pos);
      const visualYaw = this.heading + (this.switchStance ? Math.PI : 0);
      this.mesh.rotation.y = visualYaw;

      const speed = this.vel.length();
      const A = this.anim;

      const fwdX = Math.sin(visualYaw), fwdZ = Math.cos(visualYaw);
      const rightX = Math.cos(visualYaw), rightZ = -Math.sin(visualYaw);
      const nFwd = n.x * fwdX + n.z * fwdZ;
      const nRight = n.x * rightX + n.z * rightZ;
      const targetPitch = this.state === 'air' ? 0.08 : Math.atan2(nFwd, n.y);
      const targetRoll = this.state === 'air' ? 0 : -Math.atan2(nRight, n.y);
      const sLerp = Math.min(1, dt * (this.state === 'air' ? 4 : 14));
      A.slopePitch += (targetPitch - A.slopePitch) * sLerp;
      A.slopeRoll += (targetRoll - A.slopeRoll) * sLerp;
      this.slopeGroup.rotation.x = A.slopePitch;
      this.slopeGroup.rotation.z = A.slopeRoll;

      if (this.state === 'air') {
        this.airPivot.rotation.set(this.airFlip, this.airYaw, this.airRoll);
      } else {
        this.airPivot.rotation.set(0, 0, 0);
      }

      const leanTarget = (this.switchStance ? -1 : 1) * turnInput * THREE.MathUtils.clamp(speed / 14, 0, 1) * 0.55
        - (input.s ? 0.15 : 0);
      A.leanV += (leanTarget - A.lean) * 28 * dt;
      A.leanV *= Math.exp(-7.5 * dt);
      A.lean += A.leanV * dt;
      A.lean = THREE.MathUtils.clamp(A.lean, -0.7, 0.7);

      const crossHeld = this.state === 'air' && input.x;
      const tailTarget = (this.state === 'air' && input.c && !crossHeld) ? 1 : 0;
      const noseTarget = (this.state === 'air' && input.shift && !crossHeld) ? 1 : 0;
      const crossTarget = crossHeld ? 1 : 0;
      A.tailGrab += (tailTarget - A.tailGrab) * Math.min(1, dt * 16);
      A.noseGrab += (noseTarget - A.noseGrab) * Math.min(1, dt * 16);
      A.cross += (crossTarget - A.cross) * Math.min(1, dt * 10);

      const crouchTarget = Math.max(
        this.charge * 0.92,
        THREE.MathUtils.clamp((speed - 6) / 32, 0, 1) * 0.52,
        this.state === 'air' ? 0.42 : 0,
        this.state === 'grind' ? 0.8 : 0,
        A.tailGrab * 0.75,
        A.noseGrab * 0.85,
        A.cross * 0.4,
        input.jumpHeld && this.state === 'ski' && !this._waitJumpRelease ? 0.55 : 0
      );
      A.crouchV += (crouchTarget - A.crouch) * 65 * dt;
      A.crouchV *= Math.exp(-9.5 * dt);
      A.crouch += A.crouchV * dt;
      A.crouch = THREE.MathUtils.clamp(A.crouch, -0.25, 1);

      const c = Math.max(0, A.crouch);
      this.body.rotation.z = A.lean;
      this.body.rotation.x += ((input.f && this.state === 'ski' ? 0.18 : 0) - this.body.rotation.x) * Math.min(1, dt * 8);
      this.body.position.y = -c * 0.22
        + (this.state === 'ski' ? Math.sin(performance.now() * 0.02 + this.pos.z * 0.05) * Math.min(speed * 0.004, 0.035) : 0);

      // Upper body tuck + switch look-back + tail/nose grab reach
      const baseTorsoX = c * 0.55 + (input.f && this.state === 'ski' ? 0.32 : 0);
      const torsoGrab = THREE.MathUtils.lerp(baseTorsoX, -0.18, A.tailGrab);
      this.upperBody.rotation.x = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(torsoGrab, 0.92, A.noseGrab),
        -0.32,
        A.cross
      );
      this.upperBody.rotation.y = this.switchStance ? 0.42 : 0;

      // Legs & knees
      const baseLegX = -c * 0.65;
      const baseKneeX = c * 1.15;
      this.parts.legL.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(baseLegX, -0.55, A.tailGrab), -1.25, A.noseGrab);
      this.parts.legR.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(baseLegX, -0.55, A.tailGrab), -1.25, A.noseGrab);
      this.parts.kneeL.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(baseKneeX, 1.72, A.tailGrab), 1.48, A.noseGrab);
      this.parts.kneeR.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(baseKneeX, 1.72, A.tailGrab), 1.48, A.noseGrab);

      // Skis: edge when carving, tail-up on C tail grab, tip-up on Shift nose grab, crossed on X
      const edge = A.lean * 0.52;
      const grabPitch = (A.tailGrab * 0.42 - A.noseGrab * 0.36) * (1 - A.cross);
      const grabLiftY = (A.tailGrab + A.noseGrab) * 0.18 + A.cross * 0.1;
      const crossYaw = A.cross * 0.6;
      this.parts.skiL.position.set(-0.16, grabLiftY + A.cross * 0.1, A.cross * 0.1);
      this.parts.skiR.position.set(0.16, grabLiftY, -A.cross * 0.1);
      this.parts.skiL.rotation.set(grabPitch, crossYaw, edge + A.cross * 0.22);
      this.parts.skiR.rotation.set(grabPitch, -crossYaw, edge - A.cross * 0.22);

      // Arms: tail grab reaches back to ski tails, nose grab reaches forward to ski tips
      if (this.state === 'air') {
        let airArmLx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.2, -0.95, A.tailGrab), 1.25, A.noseGrab);
        let airArmRx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.2, -1.05, A.tailGrab), 1.25, A.noseGrab);
        let airArmLz = THREE.MathUtils.lerp(-0.35, -0.15, Math.max(A.tailGrab, A.noseGrab));
        let airArmRz = THREE.MathUtils.lerp(0.35, 0.15, Math.max(A.tailGrab, A.noseGrab));
        airArmLx = THREE.MathUtils.lerp(airArmLx, -0.35, A.cross);
        airArmRx = THREE.MathUtils.lerp(airArmRx, -0.35, A.cross);
        airArmLz = THREE.MathUtils.lerp(airArmLz, -0.85, A.cross);
        airArmRz = THREE.MathUtils.lerp(airArmRz, 0.85, A.cross);
        this.parts.armL.rotation.set(airArmLx, 0, airArmLz);
        this.parts.armR.rotation.set(airArmRx, 0, airArmRz);
      } else if (this.state === 'grind') {
        // arms out for balance on the rail
        this.parts.armL.rotation.set(-0.55, 0, -0.95);
        this.parts.armR.rotation.set(-0.55, 0, 0.95);
      } else {
        this.parts.armL.rotation.z = -0.08;
        this.parts.armR.rotation.z = 0.08;
        if (Math.abs(turnInput) > 0 && speed > 6) {
          this.plantPhase += dt * (3 + speed * 0.25);
        } else {
          this.plantPhase *= 1 - 4 * dt;
        }
        const plant = Math.sin(this.plantPhase) * 0.45 * turnInput * Math.min(speed / 12, 1);
        this.parts.armL.rotation.x = 0.35 + plant;
        this.parts.armR.rotation.x = 0.35 - plant * 0.7;
      }
    }

    this.onCourse = onCourse(this.pos.x, this.pos.z);
  }
}
