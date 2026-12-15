// The waypoint in the world: a band of chevrons on the road along the way (they run toward the waypoint), and a
// light column with a ring where it ends. Purple: no other marker in the game is (fares are green and gold, the
// playground's own kinds have their colours).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { AIR_LITE } from '../air-perf/lite.js';

const COLOUR = '#a56bff', STEP = 3, HALF = 1.15, AHEAD = 420, BEHIND = 6, COLUMN_H = 80;

function chevrons() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(165,107,255,.34)'; g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#f1e6ff';
  // (v runs along the way: the point of each chevron is toward the waypoint)
  for (const y of [0, 64]) { g.beginPath(); g.moveTo(6, y + 40); g.lineTo(32, y + 8); g.lineTo(58, y + 40); g.lineTo(58, y + 58); g.lineTo(32, y + 26); g.lineTo(6, y + 58); g.closePath(); g.fill(); }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace; tex.wrapT = T.RepeatWrapping; tex.anisotropy = roleAnisotropy('ground',4);
  return tex;
}

export function createRouteGuide(scene, ground) {
  const root = new T.Group();
  root.name = 'playground-waypoint';
  root.visible = false;
  scene.add(root);
  const tex = chevrons();
  const bandMat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  let band = null, samples = [];
  const glow = (opacity) => new T.MeshBasicMaterial({ color: COLOUR, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, forceSinglePass: AIR_LITE });
  const end = new T.Group();
  const columns = [[1.5, 0.24], [0.45, 0.6]].map(([r, o]) => { const m = new T.Mesh(new T.CylinderGeometry(r, r, COLUMN_H, 20, 1, true).translate(0, COLUMN_H / 2, 0), glow(o)); m.renderOrder = 5; m.userData.opacity = o; return m; });
  const ring = new T.Mesh(new T.RingGeometry(4.2, 5.4, 48).rotateX(-Math.PI / 2), glow(0.85));
  ring.position.y = 0.15; ring.renderOrder = 5;
  end.add(...columns, ring);
  root.add(end);
  let clock = 0;

  function clear() {
    if (band) { root.remove(band); band.geometry.dispose(); band = null; }
    samples = [];
    root.visible = false;
  }

  /** The way: `route` { points, cum, length } from waypoint.mjs, ending at `at` { x, z }. */
  function set(route, at) {
    clear();
    const { points, cum, length } = route, pos = [], uv = [], idx = [];
    let seg = 1;
    for (let s = 0; ; s = Math.min(length, s + STEP)) {
      while (seg < points.length - 1 && cum[seg] < s) seg++;
      const a = points[seg - 1], b = points[seg], l = cum[seg] - cum[seg - 1] || 1, t = (s - cum[seg - 1]) / l;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
      samples.push({ s, x, z, tx, tz });
      if (s >= length) break;
    }
    // (corners: the band's sides follow the mean of the directions before and after, so it does not pinch)
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i], q = samples[Math.min(samples.length - 1, i + 1)], o = samples[Math.max(0, i - 1)];
      let tx = q.x - o.x, tz = q.z - o.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const y = ground(p.x, p.z) + 0.2;
      pos.push(p.x + tz * HALF, y, p.z - tx * HALF, p.x - tz * HALF, y, p.z + tx * HALF);
      uv.push(0, p.s / 7, 1, p.s / 7);
      if (i) { const n = i * 2; idx.push(n - 2, n - 1, n, n - 1, n + 1, n); }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    band = new T.Mesh(geo, bandMat);
    band.renderOrder = 4; band.frustumCulled = false;
    root.add(band);
    end.position.set(at.x, ground(at.x, at.z), at.z);
    root.visible = true;
  }

  /** Each frame: `s` the car's metre along the way; `eye` the camera; `shown` false hides it (a run, a race, a fare). */
  function update(dt, s, eye, shown = true) {
    clock += dt;
    root.visible = shown && Boolean(band);
    if (!root.visible) return;
    // (only the stretch just behind the car to a few blocks ahead is drawn)
    const first = Math.max(0, Math.floor((s - BEHIND) / STEP)), last = Math.min(samples.length - 1, Math.ceil((s + AHEAD) / STEP));
    band.geometry.setDrawRange(first * 6, Math.max(0, last - first) * 6);
    tex.offset.y = -(clock * 0.9) % 1;
    bandMat.opacity = 0.8 + 0.12 * Math.sin(clock * 3);
    const d = Math.hypot(end.position.x - eye.x, end.position.z - eye.z), w = Math.max(1, Math.min(6, d / 150)), near = T.MathUtils.smoothstep(d, 14, 45);
    for (const m of columns) { m.scale.set(w, 1, w); m.material.opacity = m.userData.opacity * near; }
    ring.material.opacity = 0.6 + 0.3 * Math.sin(clock * 4);
  }

  return { set, clear, update, root, info: () => ({ shown: root.visible, samples: samples.length, drawn: band ? band.geometry.drawRange.count / 6 : 0 }) };
}
