import * as THREE from '../vendor/three.module.js';
import { heightAt } from './terrain.js';
import { RAILS } from './parkdef.js';

const RAIL_W = 0.4;   // as wide as the player's ski pair, no wider
const RAIL_T = 0.1;
const STEP = 9;       // metres between rail joints so boxes follow terrain curvature

// Builds grindable rails (rectangular boxes, no supports) and exposes
// each rail as a polyline for the player's grind detection.
export class Park {
  constructor(scene) {
    this.rails = [];
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xd7dee8, roughness: 0.3, metalness: 0.85 });

    for (const r of RAILS) {
      // joints every ~STEP metres along +z; each sits r.h above the snow
      const pts = [];
      let z = r.z0;
      for (let i = 0; i < r.segs.length; i++) {
        const segEnd = z + r.segs[i];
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
      this.rails.push({ pts, cum, total: cum[cum.length - 1] });

      // one rectangular box per ~STEP piece, pitched to the local slope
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

    this._buildSign(scene);
  }

  // Big fork sign at the top of the lift: RACE arrow left, PARK arrow right.
  // Faces +z so it's readable to chairs/skjers approaching the top station.
  _buildSign(scene) {
    const SX = 16, SZ = -712;
    const gy = heightAt(SX, SZ);

    const c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    const ctx = c.getContext('2d');

    const drawHalf = (x0, bg, fg, label, dir) => {
      ctx.fillStyle = bg;
      ctx.fillRect(x0, 0, 512, 256);
      // arrow
      ctx.fillStyle = fg;
      const cx = x0 + 256, cy = 128;
      ctx.beginPath();
      if (dir < 0) { // points left
        ctx.moveTo(cx + 90, cy - 70); ctx.lineTo(cx - 90, cy);
        ctx.lineTo(cx + 90, cy + 70); ctx.lineTo(cx + 40, cy + 70);
        ctx.lineTo(cx + 40, cy + 110); ctx.lineTo(cx - 60, cy + 110);
        ctx.lineTo(cx - 60, cy - 110); ctx.lineTo(cx + 40, cy - 110);
        ctx.lineTo(cx + 40, cy - 70);
      } else { // points right
        ctx.moveTo(cx - 90, cy - 70); ctx.lineTo(cx + 90, cy);
        ctx.lineTo(cx - 90, cy + 70); ctx.lineTo(cx - 40, cy + 70);
        ctx.lineTo(cx - 40, cy + 110); ctx.lineTo(cx + 60, cy + 110);
        ctx.lineTo(cx + 60, cy - 110); ctx.lineTo(cx - 40, cy - 110);
        ctx.lineTo(cx - 40, cy - 70);
      }
      ctx.closePath();
      ctx.fill();
      // label
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 84px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, 205);
    };
    drawHalf(0, '#155e9e', '#ffffff', 'RACE', -1);
    drawHalf(512, '#d35400', '#ffffff', 'PARK', 1);
    // center divider
    ctx.fillStyle = '#f4f8ff';
    ctx.fillRect(506, 0, 12, 256);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const g = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(11, 2.75, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x2c3642, roughness: 0.7 })
    );
    board.position.y = 4.6;
    board.castShadow = true;
    board.receiveShadow = true;
    g.add(board);

    // textured face on the downhill (+z) side; the back stays plain like a real sign
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(10.8, 2.6),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })
    );
    face.position.set(0, 4.6, 0.095);
    g.add(face);

    const postMat = new THREE.MeshStandardMaterial({ color: 0x6c7785, roughness: 0.8, metalness: 0.3 });
    for (const px of [-4.4, 4.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 4.4, 8), postMat);
      post.position.set(px, 2.2, -0.05);
      post.castShadow = true;
      g.add(post);
    }

    g.position.set(SX, gy, SZ);
    scene.add(g);
  }
}
