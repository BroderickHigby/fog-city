// The runaway of California Street on the screen: the city's own cable car parts (cable-car/model.js) in one draw, with a
// robot at the grip that has let go of everything. Nobody rides it.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCablecarParts } from '../cable-car/model.js';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

const plain = (g) => { const h = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(h.attributes)) if (!['position', 'normal', 'color'].includes(k)) h.deleteAttribute(k); return h; };
/** The gripman: a tin box of a robot in a cap, a bow tie and white gloves; arms apart from the body, to wave with. */
function robot() {
  const b = new Builder(), tin = rgb('#b9c4c9'), dark = rgb('#22282e'), cap = rgb('#1f3357'), gold = rgb('#d3a640'), eye = rgb('#7df0ff'), red = rgb('#c23a2e');
  for (const s of [-1, 1]) { b.rod([s * 0.13, 0, 0], [s * 0.13, 0.62, 0], 0.06, dark, 8); b.box(s * 0.13, 0, -0.05, 0.3, 0.16, 0.1, 0, dark); }
  b.box(0, 0.6, 0, 0.36, 0.52, 0.62, 0, tin); b.box(0, 0.86, -0.19, 0.03, 0.3, 0.2, 0, dark);
  for (let i = 0; i < 3; i++) b.ball(-0.09 + i * 0.09, 0.96, -0.215, 0.028, [red, gold, eye][i], 1, 0);
  b.box(0, 1.26, -0.2, 0.05, 0.2, 0.09, 0, red);
  b.rod([0, 1.2, 0], [0, 1.34, 0], 0.07, dark, 8);
  b.box(0, 1.32, 0, 0.42, 0.52, 0.4, 0, tin);
  for (const s of [-1, 1]) { b.ball(s * 0.12, 1.57, -0.2, 0.085, eye, 1, 1); b.ball(s * 0.12, 1.57, -0.27, 0.035, dark, 1, 0); b.ball(s * 0.29, 1.52, 0, 0.06, gold, 1, 0); }
  b.box(0, 1.39, -0.215, 0.02, 0.24, 0.05, 0, dark);
  b.box(0, 1.72, 0, 0.44, 0.54, 0.14, 0, cap); b.box(0, 1.71, -0.27, 0.16, 0.46, 0.03, 0, dark); b.box(0, 1.76, -0.23, 0.02, 0.1, 0.07, 0, gold);
  return b.geometry();
}
function arm() {
  const b = new Builder(), tin = rgb('#9aa6ac'), glove = rgb('#f4f1ea');
  b.rod([0, 0, 0], [0, 0.34, 0], 0.05, tin, 8); b.ball(0, 0.34, 0, 0.06, tin, 1, 0); b.rod([0, 0.34, 0], [0, 0.66, 0], 0.045, tin, 8); b.ball(0, 0.74, 0, 0.1, glove, 1, 1);
  return b.geometry();
}

export function createRunawayBody() {
  const root = new T.Group(); root.name = 'wild runaway'; root.rotation.order = 'YXZ';
  const parts = buildCablecarParts(), material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: T.DoubleSide, name: 'wild runaway' });
  const car = new T.Mesh(mergeGeometries([parts.paint, parts.metal, parts.glass].map(plain)), material), man = new T.Mesh(plain(robot()), material), wing = plain(arm()), arms = [-1, 1].map((s) => { const m = new T.Mesh(wing, material); m.position.set(s * 0.36, 1.06, 0); man.add(m); return m; });
  car.castShadow = man.castShadow = true; man.position.set(0, 0.72, -2.32);
  root.add(car, man);
  let t = 0, y = null, pitch = 0, squash = 0, wave = 0;
  return {
    root,
    land() { squash = 1; },
    /** s: the brain's state; at: line.at(s.s); floor(x, z). */
    frame(dt, s, at, floor, p) {
      t += dt;
      const f = 2.4, a = floor(at.x + at.dx * f, at.z + at.dz * f), b = floor(at.x - at.dx * f, at.z - at.dz * f), want = (a + b) / 2, k = 1 - Math.exp(-dt * 14);
      y = y === null || Math.abs(y - want) > 4 ? want : y + (want - y) * k;
      // (nose up as it leaves the ground, down as it comes back)
      const nose = Math.atan2(a - b, 2 * f) + (s.up > 0 ? s.vy * 0.016 : 0);
      pitch += (nose - pitch) * k; squash *= Math.exp(-dt * 7);
      const run = s.mode === 'run', rock = run ? Math.sin(t * 7.1) * 0.022 * Math.min(1, s.v / 12) : 0;
      root.position.set(at.x, y + s.up + 0.1 - 0.12 * squash, at.z);
      root.rotation.set(pitch + (s.mode === 'wait' ? Math.sin(t * 1.6) * 0.008 : 0), Math.atan2(-at.dx, -at.dz), rock);
      // the robot: both arms up on the way down, a bow when it is stopped
      wave += ((run ? 1 : 0) - wave) * (1 - Math.exp(-dt * 5));
      arms.forEach((m, i) => { const side = i ? -1 : 1, up = side * (0.35 + 0.35 * Math.sin(t * 11 + i * 1.7)), down = Math.PI - side * 0.12; m.rotation.set(wave < 0.5 ? 0.35 : 0, 0, wave * up + (1 - wave) * down * (i ? 1 : -1)); });
      man.position.y = 0.72 + (run ? Math.abs(Math.sin(t * 9)) * 0.07 : 0) + Math.min(0.3, s.up * 0.12);
      man.rotation.x = s.mode === 'caught' ? -0.25 - 0.2 * Math.sin(t * 2) : 0;
      if (p) { const turn = Math.atan2(-(p.x - at.x), -(p.z - at.z)) - root.rotation.y, w = Math.atan2(Math.sin(turn), Math.cos(turn)); man.rotation.y += (Math.max(-1.9, Math.min(1.9, w)) - man.rotation.y) * (1 - Math.exp(-dt * 4)); }
    },
    at: root.position,
    dispose() { root.removeFromParent(); for (const m of [car, man]) m.geometry.dispose(); wing.dispose(); material.dispose(); },
  };
}
