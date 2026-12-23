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

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd6e6f5, 0.00062);

const sunDir = new THREE.Vector3(-0.52, 0.72, -0.46).normalize();

// alpine sky dome with subtle sun glow
{
  const geo = new THREE.SphereGeometry(3200, 28, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x1e5aa8) },
      mid: { value: new THREE.Color(0x8ec0e8) },
      bot: { value: new THREE.Color(0xe6f1fa) },
      sunDir: { value: sunDir },
    },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,bot,sunDir;
      void main(){
        vec3 d = normalize(vP);
        float h = d.y;
        vec3 c = h>0.12 ? mix(mid,top,smoothstep(0.12,0.72,h)) : mix(bot,mid,smoothstep(-0.08,0.12,h));
        float sunAmt = max(dot(d, normalize(sunDir)), 0.0);
        c += vec3(1.0, 0.94, 0.8) * (pow(sunAmt, 16.0) * 0.22 + pow(sunAmt, 380.0) * 0.9);
        gl_FragColor=vec4(c,1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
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
const npcDefs = [
  { r: courseXZ, s0: 35, v: 9, max: 23 },
  { r: courseXZ, s0: 110, v: 10, max: 24 },
  { r: courseXZ, s0: 195, v: 11, max: 25 },
  { r: courseXZ, s0: 290, v: 12, max: 26 },
  { r: courseXZ, s0: 410, v: 12.5, max: 27 },
  { r: [[-260, -620], [-350, -380], [-310, 0], [-390, 380], [-320, 720], [-300, 782]], s0: 0, v: 10, max: 24 },
  { r: [[260, -560], [340, -320], [290, 80], [360, 420], [330, 700], [310, 782]], s0: 0, v: 11, max: 25 },
];
const npcs = npcDefs.map(nr => new NPC(scene, nr.r, { s0: nr.s0, speed0: nr.v, maxSpeed: nr.max }));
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
setTimeout(hideTitle, 9000);
addEventListener('keydown', () => { hideTitle(); audio.unlock(); }, { once: true });
addEventListener('pointerdown', () => audio.unlock(), { once: true });

let helpHidden = false;
addEventListener('keydown', e => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') jumpPressedFlag = true;
  if (e.code === 'KeyH') helpHidden = !helpHidden;
  if (e.code === 'KeyR') {
    if (player.state === 'station') uploadPlayer();
    else location.reload();
  }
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

const input = () => ({
  f: !!(keys.KeyW || keys.ArrowUp),
  b: !!(keys.KeyS || keys.ArrowDown),
  l: !!(keys.KeyA || keys.ArrowLeft),
  r: !!(keys.KeyD || keys.ArrowRight),
  s: !!(keys.KeyS || keys.ArrowDown),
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
      balanceWrap = $('balance-wrap'), balanceMarker = $('balance-marker');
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
const _rv = new THREE.Vector3();

function uploadPlayer() {
  // board the chair nearest the bottom station
  let best = 1e9;
  const tr = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  for (let i = 0; i < lift.count; i++) {
    lift.chairTransform(i, tr);
    const d = Math.abs(tr.position.z - 748);
    if (d < best) { best = d; playerChair = i; }
  }
  lift.setEmptyChair(playerChair);
  player.boardLift();
  racing = false; raceDone = false; raceStats = null;
  gates.reset();
  slalom.reset();
  showMsg('Upload! Enjoy the ride.', 2);
}

function startRace() {
  racing = true; raceTime = 0;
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
      audio.playGateMiss();
      showMsg(`MISSED GATE ${ev.index}!`, 1.4);
      camShake = Math.max(camShake, 0.25);
    }
  }
  if (racing) raceTime += dt;

  // slalom course (right side near the top) — independent of the downhill race
  const slInfo = slalom.update(player.pos, onSkis, dt);
  for (const ev of slInfo.events) {
    if (ev.type === 'slalom-start') {
      showMsg('SLALOM! Blue = pass LEFT of flag · Red = pass RIGHT', 3);
    } else if (ev.type === 'slalom-clear') {
      audio.playGateClear();
      showMsg(`Slalom gate ${ev.index + 1}/${slInfo.total} clear!`, 1.1);
    } else if (ev.type === 'slalom-miss') {
      audio.playGateMiss();
      showMsg(`Slalom gate ${ev.index + 1} missed — wrong side!`, 1.4);
      camShake = Math.max(camShake, 0.25);
    } else if (ev.type === 'slalom-finish') {
      audio.playFinish();
      showMsg(`SLALOM FINISH! ${ev.time.toFixed(1)}s · ${ev.cleared}/${ev.total} gates`, 5);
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
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) msgEl.style.opacity = 0; }
  if (player.state === 'lift') {
    promptEl.textContent = '';
    promptEl.style.opacity = 1;
  // } else if (player.state === 'unload') {
  //   promptEl.textContent = player._unloadF > 0.2 ? 'Ski! A/D to steer toward START!' : 'Keep holding W…';
  //   promptEl.style.opacity = 1;
  // } else if (player.state === 'station') {
  //   promptEl.textContent = 'R — RIDE LIFT UP · ESC — KEEP SKIING';
  //   promptEl.style.opacity = 1;
  } else if (player.state === 'ragdoll') {
    promptEl.textContent = player.ragdoll && player.ragdoll.settled ? 'PRESS SPACE TO GET UP' : 'CRASHED!';
    promptEl.style.opacity = 1;
  } else {
    promptEl.opacity = 0;
    promptEl.style.opacity = 0;
  }

  if (player.charge > 0.02) {
    chargeWrap.style.opacity = 1;
    chargeFill.style.height = `${Math.round(player.charge * 100)}%`;
  } else {
    chargeWrap.style.opacity = 0;
  }

  if (player.state === 'grind') {
    balanceWrap.style.opacity = 1;
    balanceMarker.style.left = `${Math.max(3, Math.min(97, 50 + player.balance * 38))}%`;
  } else {
    balanceWrap.style.opacity = 0;
  }

  scoreEl.textContent = racing
    ? `${raceTime.toFixed(1)}s`
    : (onSkis && slInfo.active && !slInfo.finished)
      ? `${slInfo.time.toFixed(1)}s`
      : `Score: ${player.score}${player.mult > 1 ? `  ×${player.mult}` : ''}`;
  speedEl.textContent = Math.round(speed * 3.6) + ' km/h';
  if (racing) {
    trailEl.textContent = gateInfo.nextIndex === -1
      ? `🏁 Finish ahead · ${gateInfo.missed} missed`
      : `🚩 Gate ${gateInfo.nextIndex}/${gateInfo.total} · missed ${gateInfo.missed}`;
    timeEl.textContent = ''; // race clock shows top-center in place of score
  } else if (onSkis && !raceDone) {
    trailEl.textContent = '';
    timeEl.textContent = '';
  } else if (raceDone && raceStats) {
    trailEl.textContent = `Race: ${raceStats.cleared}/${raceStats.total} gates · ${raceStats.missed} missed`;
    timeEl.textContent = raceTime.toFixed(1) + 's';
  } else {
    trailEl.textContent = '';
    timeEl.textContent = '';
  }
  // slalom progress rides along in the top-right readout
  if (onSkis && slInfo.active && !slInfo.finished) {
    trailEl.textContent += `${trailEl.textContent ? ' · ' : ''}Slalom gate ${slInfo.next}/${slInfo.total}`;
  } else if (onSkis && slInfo.finished) {
    trailEl.textContent += `${trailEl.textContent ? ' · ' : ''}Slalom ${slInfo.time.toFixed(1)}s`;
  }
  helpEl.style.opacity = (!helpHidden && (player.state === 'ski' || player.state === 'air')) ? 0.8 : 0;

  renderer.render(scene, camera);
}
tick();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
