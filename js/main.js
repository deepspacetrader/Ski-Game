import * as THREE from '../vendor/three.module.js';
import { buildTerrain, heightAt, COURSE } from './terrain.js';
import { Gates } from './gates.js';
import { Slalom } from './slalom.js';
import { DebrisSystem, SnowSpray, SkiTracks } from './props.js';
import { Player } from './player.js';
import { Chairlift } from './chairlift.js';
import { Park } from './park.js';
import { NPC } from './actors.js';
import { SkiAudio } from './audio.js';
import { Snowfall } from './snow.js';

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd6e6f5, 0.00062);

const sunDir = new THREE.Vector3(-0.52, 0.72, -0.46).normalize();

// alpine sky dome: gradient + sun glow + drifting cirrus clouds
let skyMat;
{
  const geo = new THREE.SphereGeometry(3200, 28, 16);
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x1668b8) },
      mid: { value: new THREE.Color(0x7ab4e4) },
      bot: { value: new THREE.Color(0xe8f2fa) },
      sunDir: { value: sunDir },
      uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,bot,sunDir; uniform float uTime;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 d = normalize(vP);
        float h = d.y;
        vec3 c = h>0.12 ? mix(mid,top,smoothstep(0.12,0.72,h)) : mix(bot,mid,smoothstep(-0.08,0.12,h));
        // thin cirrus band: projected noise on a high-altitude shell
        if (d.y > 0.05) {
          vec2 cuv = d.xz / (d.y + 0.35) * 1.4;
          cuv += vec2(uTime * 0.006, uTime * 0.002);
          float n = vnoise(cuv * 2.0) * 0.6 + vnoise(cuv * 5.3) * 0.4;
          float band = smoothstep(0.25, 0.85, n) * smoothstep(0.08, 0.3, d.y) * smoothstep(0.9, 0.45, d.y);
          c = mix(c, vec3(0.98, 0.99, 1.0), band * 0.4);
        }
        float sunAmt = max(dot(d, normalize(sunDir)), 0.0);
        c += vec3(1.0, 0.94, 0.8) * (pow(sunAmt, 16.0) * 0.28 + pow(sunAmt, 380.0) * 1.1);
        gl_FragColor=vec4(c,1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, skyMat));
}

scene.add(new THREE.HemisphereLight(0xd9ecff, 0xa8c2dc, 0.92));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.85);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 520;
const SC = 95;
sun.shadow.camera.left = -SC;
sun.shadow.camera.right = SC;
sun.shadow.camera.top = SC;
sun.shadow.camera.bottom = -SC;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);

// ---------- world ----------
buildTerrain(scene);
const lift = new Chairlift(scene);
const debris = new DebrisSystem(scene, heightAt);
const spray = new SnowSpray(scene);
const snowfall = new Snowfall(scene);
const tracks = new SkiTracks(scene);
const park = new Park(scene, lift);
const audio = new SkiAudio();
const player = new Player(scene, debris, spray, tracks, audio, park.rails, lift.towers);

// pick the chair nearest the top station for the player (short ride to unload)
let playerChair = 0, bestZ = 1e9;
{
  const tr = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  for (let i = 0; i < lift.count; i++) {
    lift.chairTransform(i, tr);
    const d = Math.abs(tr.position.z - (-715));
    if (d < bestZ) { bestZ = d; playerChair = i; }
  }
}
lift.setEmptyChair(playerChair); // the player's chair carries no other passenger

// ---------- NPCs: rival racers on the course + freeriders ----------
const courseXZ = COURSE.pts.map(p => [p.x, p.z]);
// freerider routes: random waypoints inside an x-band, spaced ~200m apart downhill.
// band keeps them in their region; dz/dx jitter keeps turns reasonable.
// z range spans the full run: just below the top station (-728) to past the bottom (748).
function freerideRoute(xMin, xMax, top = -730, bottom = 790) {
  const pts = [];
  for (let z = top; z <= bottom; z += 190 + Math.random() * 60) {
    pts.push([xMin + Math.random() * (xMax - xMin), z]);
  }
  pts.push([xMin + Math.random() * (xMax - xMin), bottom + 15]);
  return pts;
}
const npcDefs = [
  { r: courseXZ, s0: 35, v: 9, max: 23 },
  { r: courseXZ, s0: 110, v: 10, max: 24 },
  { r: courseXZ, s0: 195, v: 11, max: 25 },
  { r: courseXZ, s0: 290, v: 12, max: 26 },
  { r: courseXZ, s0: 410, v: 12.5, max: 27 },
  // freeriders — randomized paths within their side of the mountain
  { r: freerideRoute(15, 20), count: 3, v: 10, max: 24 },
  { r: freerideRoute(20, 30), count: 3, v: 11, max: 25 },
  { r: freerideRoute(30, 40), count: 3, v: 10.5, max: 25 },
  { r: freerideRoute(7, 12), count: 3, v: 11, max: 25 },
  { r: freerideRoute(10, 15), count: 3, v: 10, max: 24 },
];
// Freeriders get `count` NPCs clustered near the top of the route — they
// descend as a loose group and re-cluster on each lap, keeping the area
// around the top station populated.
const npcs = [];
for (const nr of npcDefs) {
  if (!nr.count) { npcs.push(new NPC(scene, nr.r, { s0: nr.s0, speed0: nr.v, maxSpeed: nr.max })); continue; }
  let len = 0;
  for (let i = 1; i < nr.r.length; i++) {
    const [ax, az] = nr.r[i - 1], [bx, bz] = nr.r[i];
    len += Math.hypot(bx - ax, heightAt(bx, bz) - heightAt(ax, az), bz - az);
  }
  for (let i = 0; i < nr.count; i++) {
    const spd = 0.85 + Math.random() * 0.89; // ±15% speed variation per skier
    // ~5% outliers spawn mid-mountain in the trees instead of the top cluster
    const outlier = Math.random() < 0.25;
    npcs.push(new NPC(scene, nr.r, {
      s0: outlier ? Math.random() * len : Math.random() * 120, // top ~120m of the route
      speed0: nr.v * spd, maxSpeed: nr.max * spd,
      sessionTop: outlier ? 0 : 300, // linger/weave in the top 300m near the station
      weave: 1.2 + Math.random() * 2.6,       // tight carvers ↔ wide turners
      weaveFreq: 0.7 + Math.random() * 0.8,   // slow rhythm ↔ quick flicks
    }));
  }
}
const gates = new Gates(scene);
const slalom = new Slalom(scene);
window.__game = { player, npcs, lift, gates };

// ---------- input ----------
const keys = {};
window.__keys = keys;
let jumpPressedFlag = false;
const titleEl = document.getElementById('title');
titleEl.style.transition = 'opacity 1.2s';
const hideTitle = () => { titleEl.style.opacity = 0; setTimeout(() => titleEl.remove(), 1300); };
setTimeout(hideTitle, (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) ? 3500 : 9000);
addEventListener('keydown', () => { hideTitle(); audio.unlock(); }, { once: true });
addEventListener('pointerdown', () => { audio.unlock(); hideTitle(); }, { once: true });

let helpHidden = false;
addEventListener('keydown', e => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') jumpPressedFlag = true;
  if (e.code === 'KeyH') helpHidden = !helpHidden;
  if (e.code === 'KeyR') restartGame();
  if (e.code === 'Escape' && player.state === 'station') player.resumeStation();
  if (e.code === 'KeyM') {
    const m = audio.toggleMute();
    showMsg(m ? 'Audio Muted' : 'Audio On', 1.2);
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });

// drag-to-orbit camera: hold click + drag to look around, release to return
let camDragging = false, camMX = 0, camMY = 0;
let camYaw = 0, camPitch = 0, camYawTgt = 0, camPitchTgt = 0;
addEventListener('pointerdown', e => {
  if (e.target !== renderer.domElement) return;
  camDragging = true; camMX = e.clientX; camMY = e.clientY;
});
addEventListener('pointerup', () => {
  camDragging = false;
  camYawTgt = 0; camPitchTgt = 0; // ease back to chase cam
});
addEventListener('pointermove', e => {
  if (!camDragging) return;
  camYawTgt -= (e.clientX - camMX) * 0.0055;
  camPitchTgt = THREE.MathUtils.clamp(camPitchTgt - (e.clientY - camMY) * 0.004, -0.85, 0.85);
  camMX = e.clientX; camMY = e.clientY;
});

// ---------- touch controls (joystick + buttons, coarse pointers only) ----------
const isTouch = matchMedia('(pointer: coarse) and (max-width: 900px)').matches
  || ('ontouchstart' in window && Math.min(innerWidth, innerHeight) < 900);
const stick = { x: 0, y: 0 }; // -1..1, y+ = pushed down
if (isTouch) {
  document.body.classList.add('touch');
  const knob = document.getElementById('stick-knob'), base = document.getElementById('stick');
  const RANGE = 52;
  let stickId = null;
  const moveStick = e => {
    const r = base.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / RANGE;
    let dy = (e.clientY - (r.top + r.height / 2)) / RANGE;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    stick.x = dx; stick.y = dy;
    knob.style.transform = `translate(calc(-50% + ${dx * RANGE * 0.55}px), calc(-50% + ${dy * RANGE * 0.55}px))`;
  };
  const endStick = e => {
    if (e.pointerId !== stickId) return;
    stickId = null; stick.x = stick.y = 0;
    knob.style.transform = 'translate(-50%,-50%)';
  };
  base.addEventListener('pointerdown', e => {
    stickId = e.pointerId; base.setPointerCapture(e.pointerId); moveStick(e);
  });
  base.addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
  base.addEventListener('pointerup', endStick);
  base.addEventListener('pointercancel', endStick);

  document.querySelectorAll('#tbtns button, #btn-restart').forEach(btn => {
    const k = btn.dataset.k;
    const on = e => {
      e.preventDefault(); audio.unlock();
      if (k === 'Ride') { restartGame(); return; }
      keys[k] = true;
      if (k === 'Space') jumpPressedFlag = true;
    };
    const off = e => { e.preventDefault(); if (k !== 'Ride') keys[k] = false; };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('pointerleave', off);
  });
}

const DEAD = 0.35; // joystick deadzone
const input = () => ({
  f: !!(keys.KeyW || keys.ArrowUp) || stick.y < -DEAD,   // push up = tuck
  b: !!(keys.KeyS || keys.ArrowDown),
  l: !!(keys.KeyA || keys.ArrowLeft) || stick.x < -DEAD,
  r: !!(keys.KeyD || keys.ArrowRight) || stick.x > DEAD,
  s: !!(keys.KeyS || keys.ArrowDown) || stick.y > DEAD,   // push down = brake/back
  jumpHeld: !!keys.Space,
  jumpPressed: jumpPressedFlag,
  q: !!keys.KeyQ, e: !!keys.KeyE,
  c: !!keys.KeyC, x: !!keys.KeyX,
  shift: !!(keys.ShiftLeft || keys.ShiftRight),
  up: !!keys.ArrowUp, down: !!keys.ArrowDown,
});

// ---------- camera ----------
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(0, 30, -680);
const camPos = new THREE.Vector3(0, 30, -690);
const camLook = new THREE.Vector3();
const orbitQ = new THREE.Quaternion();
const orbitE = new THREE.Euler(0, 0, 0, 'YXZ');
const orbitPivot = new THREE.Vector3();
const orbitPos = new THREE.Vector3();
const orbitLook = new THREE.Vector3();
let camShake = 0;
const _fwd = new THREE.Vector3();

// ---------- HUD ----------
const $ = id => document.getElementById(id);
const promptEl = $('prompt'), msgEl = $('msg'), speedEl = $('speed'),
      trailEl = $('trail'), timeEl = $('time'), helpEl = $('help'), scoreEl = $('score'),
      chargeWrap = $('charge-wrap'), chargeFill = $('charge-fill'),
      balanceWrap = $('balance-wrap'), balanceMarker = $('balance-marker'),
      debugEl = $('debug');

// cache DOM writes — skip textContent/style updates when the value hasn't changed
const _setText = (el, v) => { if (el.__t !== v) { el.__t = v; el.textContent = v; } };
const _setStyle = (el, p, v) => { const k = '__' + p; if (el[k] !== v) { el[k] = v; el.style[p] = v; } };
let msgTimer = 0;
function showMsg(text, dur = 2.6) {
  msgEl.textContent = text;
  msgEl.style.opacity = 1;
  msgTimer = dur;
}
showMsg('Hold W to step off the chair early!', 6);

// ---------- loop ----------
const clock = new THREE.Clock();
const chairOut = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const seatPos = new THREE.Vector3();
let ejectSide = 1;
let racing = false, raceTime = 0, raceDone = false, raceStats = null;
let raceMisses = 0;          // escalating downhill penalty: nth miss adds n seconds
let slMisses = 0, slPenalty = 0; // same for slalom (accumulated, added to displayed time)
const _rv = new THREE.Vector3();

function restartGame() {
  // same spawn as a fresh page load: lift at its initial phase, player on the
  // chair nearest the top station (short ride to the unload point)
  lift.t = 0.5;
  let bestZ = 1e9;
  const tr = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  for (let i = 0; i < lift.count; i++) {
    lift.chairTransform(i, tr);
    const d = Math.abs(tr.position.z - (-715));
    if (d < bestZ) { bestZ = d; playerChair = i; }
  }
  lift.setEmptyChair(playerChair);
  player.resetRun(); // wipes run state and puts the skier on the lift — works from any state
  racing = false; raceDone = false; raceStats = null;
  raceTime = 0; raceMisses = 0; slMisses = 0; slPenalty = 0;
  gates.reset();
  slalom.reset();
  camYaw = 0; camPitch = 0; camYawTgt = 0; camPitchTgt = 0;
  showMsg('Back to the lift — have another run!', 2.5);
}

function startRace() {
  racing = true; raceTime = 0; raceMisses = 0;
  gates.reset();
  gates.startGate.state = 'done';
  if (gates.startArch) gates.startArch.wandOpen = true;
  audio.playStart();
  showMsg('GO! Race started!', 1.5);
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const inp = input();
  jumpPressedFlag = false;

  lift.update(dt);

  lift.chairTransform(playerChair, chairOut);
  seatPos.set(chairOut.position.x, chairOut.position.y - 2.31, chairOut.position.z);

  player.update(dt, inp, seatPos);

  if (player.lastTrick) { showMsg(player.lastTrick, 1.6); player.lastTrick = null; }

  // gates & race state
  const onSkis = player.state === 'ski' || player.state === 'air';
  const gateInfo = gates.update(player.pos, racing, dt);
  for (const ev of gateInfo.events) {
    if (ev.type === 'start' && onSkis && !racing && !raceDone) {
      startRace();
    } else if (ev.type === 'clear' && racing) {
      audio.playGateClear();
    } else if (ev.type === 'finish') {
      if (racing) {
        racing = false; raceDone = true;
        audio.playFinish();
        const topKmh = Math.round(player.maxSpeed * 3.6);
        raceStats = {
          cleared: gateInfo.cleared,
          missed: gateInfo.missed,
          total: gateInfo.total,
          topKmh,
          tricks: player.tricksLanded,
        };
        showMsg(
          `FINISH! ${raceTime.toFixed(1)}s · ${raceStats.cleared}/${raceStats.total} gates · Top ${topKmh} km/h · Press R to ride again`,
          9999
        );
      } else if (msgTimer <= 0) {
        showMsg('Free ski complete! Press R to ride again', 4);
      }
    } else if (ev.type === 'miss' && racing) {
      raceMisses++;
      raceTime += raceMisses; // 1st miss +1s, 2nd +2s, 3rd +3s...
      audio.playGateMiss();
      showMsg(`MISSED GATE ${ev.index}! +${raceMisses}s`, 1.4);
      camShake = Math.max(camShake, 0.25);
    }
  }
  if (racing) raceTime += dt;

  // slalom course (right side near the top) — independent of the downhill race
  const slInfo = slalom.update(player.pos, onSkis, dt);
  for (const ev of slInfo.events) {
    if (ev.type === 'slalom-start') {
      slMisses = 0; slPenalty = 0;
      showMsg('SLALOM! Blue = pass LEFT of flag · Red = pass RIGHT', 3);
    } else if (ev.type === 'slalom-clear') {
      audio.playGateClear();
      showMsg(`Slalom gate ${ev.index + 1}/${slInfo.total} clear!`, 1.1);
    } else if (ev.type === 'slalom-miss') {
      slMisses++;
      slPenalty += slMisses; // 1st miss +1s, 2nd +2s, 3rd +3s...
      audio.playGateMiss();
      showMsg(`Slalom gate ${ev.index + 1} missed — wrong side! +${slMisses}s`, 1.4);
      camShake = Math.max(camShake, 0.25);
    } else if (ev.type === 'slalom-finish') {
      audio.playFinish();
      showMsg(`SLALOM FINISH! ${(ev.time + slPenalty).toFixed(1)}s · ${ev.cleared}/${ev.total} gates`, 5);
    }
  }

  // fallback if already inside start arch mouth on unload
  if (!racing && !raceDone && onSkis) {
    const sg = gates.startGate;
    _rv.subVectors(player.pos, sg.pos);
    if (_rv.dot(sg.tangent) > 0 && _rv.dot(sg.tangent) < 6 && Math.abs(_rv.dot(sg.perp)) < sg.halfWidth) {
      startRace();
    }
  }

  // if still seated/unloading at top station, eject
  if ((player.state === 'lift' || player.state === 'unload') && chairOut.position.z < -716) {
    player.stationEject(ejectSide);
    lift.clearEmptyChair(); // chair is passenger-free again once you step off
    ejectSide *= -1;
    showMsg('Unloaded at top station — ski toward the START arch!', 3);
  }

  // bottom station menu: skiing into the lift station pauses for upload/keep-skiing
  if (player.state === 'station') {
    // waiting on R / Esc
  } else if (player.state === 'ski' && !racing) {
    const sx = player.pos.x - 2.3, sz = player.pos.z - 752;
    if (sx * sx + sz * sz < 15 * 15 && player.vel.length() < 14) {
      player.enterStation();
    }
  }

  // NPCs
  for (const n of npcs) {
    n.update(dt);
    if ((player.state === 'ski' || player.state === 'air' || player.state === 'unload') && !player.finished) {
      const dx = player.pos.x - n.mesh.position.x;
      const dz = player.pos.z - n.mesh.position.z;
      const dy = (player.pos.y + 1) - (n.mesh.position.y + 1);
      if (dx * dx + dz * dz < 1.65 && Math.abs(dy) < 2.5) {
        player.crash('skier');
        n.stumbleHit();
        camShake = 0.6;
        showMsg('CRASH! Press SPACE to get up', 3);
      }
    }
  }

  debris.update(dt);
  spray.update(dt);
  snowfall.update(dt, camera.position);
  skyMat.uniforms.uTime.value += dt;

  // Move sun shadow frustum with the player for crisp local shadows
  sun.target.position.copy(player.pos);
  sun.position.copy(player.pos).addScaledVector(sunDir, 220);

  // camera
  player.headingVec(_fwd);
  const speed = player.vel.length();
  const dist = 7.4 + speed * 0.055;
  const height = 3.2 + speed * 0.02;
  let tx, ty, tz, lx, ly, lz;
  if (player.state === 'lift' || player.state === 'unload') {
    // chair faces uphill (-z): camera stays behind the player on the downhill (+z) side
    tx = player.pos.x; ty = player.pos.y + height; tz = player.pos.z + dist;
    lx = player.pos.x; ly = player.pos.y + 1.2; lz = player.pos.z - 8;
  } else {
    tx = player.pos.x - _fwd.x * dist;
    ty = player.pos.y + height;
    tz = player.pos.z - _fwd.z * dist;
    lx = player.pos.x + _fwd.x * 5.5;
    ly = player.pos.y + 1.35;
    lz = player.pos.z + _fwd.z * 5.5;
  }
  const k = Math.min(1, dt * 5.0);
  camPos.x += (tx - camPos.x) * k;
  camPos.y += (ty - camPos.y) * k;
  camPos.z += (tz - camPos.z) * k;
  camLook.set(lx, ly, lz);
  camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 1.5);

  // drag orbit: ease yaw/pitch toward drag targets (0 on release), rotate around the look pivot
  const orbitK = Math.min(1, dt * 9);
  camYaw += (camYawTgt - camYaw) * orbitK;
  camPitch += (camPitchTgt - camPitch) * orbitK;
  let renderPos = camPos, renderLook = camLook;
  if (Math.abs(camYaw) > 1e-4 || Math.abs(camPitch) > 1e-4) {
    orbitE.set(camPitch, camYaw, 0);
    orbitQ.setFromEuler(orbitE);
    orbitPivot.copy(camLook);
    orbitPos.copy(camPos).sub(orbitPivot).applyQuaternion(orbitQ).add(orbitPivot);
    orbitPos.y = Math.max(orbitPos.y, heightAt(orbitPos.x, orbitPos.z) + 1.0);
    renderPos = orbitPos;
    renderLook = orbitPivot; // keep looking at the same point — pure orbit
  }

  if (camShake > 0) {
    camShake = Math.max(0, camShake - dt * 2);
    camera.position.set(
      renderPos.x + (Math.random() - 0.5) * camShake,
      renderPos.y + (Math.random() - 0.5) * camShake,
      renderPos.z + (Math.random() - 0.5) * camShake
    );
  } else {
    camera.position.copy(renderPos);
  }
  camera.lookAt(renderLook);
  const targetFov = 60 + Math.min(speed * 0.48, 15);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();

  // HUD
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) _setStyle(msgEl, 'opacity', 0); }
  if (player.state === 'lift') {
    _setText(promptEl, '');
    _setStyle(promptEl, 'opacity', 1);
  // } else if (player.state === 'unload') {
  //   promptEl.textContent = player._unloadF > 0.2 ? 'Ski! A/D to steer toward START!' : 'Keep holding W…';
  //   promptEl.style.opacity = 1;
  // } else if (player.state === 'station') {
  //   promptEl.textContent = 'R — RIDE LIFT UP · ESC — KEEP SKIING';
  //   promptEl.style.opacity = 1;
  } else if (player.state === 'ragdoll') {
    _setText(promptEl, player.ragdoll && player.ragdoll.settled ? 'PRESS SPACE TO GET UP' : 'CRASHED!');
    _setStyle(promptEl, 'opacity', 1);
  } else {
    _setStyle(promptEl, 'opacity', 0);
  }

  if (player.charge > 0.02) {
    _setStyle(chargeWrap, 'opacity', 1);
    _setStyle(chargeFill, 'height', `${Math.round(player.charge * 100)}%`);
  } else {
    _setStyle(chargeWrap, 'opacity', 0);
  }

  if (player.state === 'grind') {
    _setStyle(balanceWrap, 'opacity', 1);
    _setStyle(balanceMarker, 'left', `${Math.max(3, Math.min(97, 50 + player.balance * 38))}%`);
  } else {
    _setStyle(balanceWrap, 'opacity', 0);
  }

  _setText(scoreEl, racing
    ? `${raceTime.toFixed(1)}s`
    : (onSkis && slInfo.active && !slInfo.finished)
      ? `${(slInfo.time + slPenalty).toFixed(1)}s`
      : `Score: ${player.score}${player.mult > 1 ? `  ×${player.mult}` : ''}`);
  _setText(speedEl, Math.round(speed * 3.6) + ' km/h');
  _setText(debugEl, `X ${player.pos.x.toFixed(1)}\nY ${player.pos.y.toFixed(1)}\nZ ${player.pos.z.toFixed(1)}`);
  if (racing) {
    _setText(trailEl, gateInfo.nextIndex === -1
      ? `🏁 Finish ahead · ${gateInfo.missed} missed`
      : `🚩 Gate ${gateInfo.nextIndex}/${gateInfo.total} · missed ${gateInfo.missed}`);
    _setText(timeEl, ''); // race clock shows top-center in place of score
  } else if (onSkis && !raceDone) {
    _setText(trailEl, '');
    _setText(timeEl, '');
  } else if (raceDone && raceStats) {
    _setText(trailEl, `Race: ${raceStats.cleared}/${raceStats.total} gates · ${raceStats.missed} missed`);
    _setText(timeEl, raceTime.toFixed(1) + 's');
  } else {
    _setText(trailEl, '');
    _setText(timeEl, '');
  }
  // slalom progress rides along in the top-right readout
  let trail = trailEl.textContent;
  if (onSkis && slInfo.active && !slInfo.finished) {
    trail += `${trail ? ' · ' : ''}Slalom gate ${slInfo.next}/${slInfo.total}`;
    _setText(trailEl, trail);
  } else if (onSkis && slInfo.finished) {
    trail += `${trail ? ' · ' : ''}Slalom ${(slInfo.time + slPenalty).toFixed(1)}s`;
    _setText(trailEl, trail);
  }
  _setStyle(helpEl, 'opacity', (!helpHidden && (player.state === 'ski' || player.state === 'air')) ? 0.8 : 0);

  renderer.render(scene, camera);
}
tick();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
