// Real leaves on the hedge opposite Pier 5: sprays of small leaves over the swept core of index.js, one patch every
// PATCH metres, as one instanced mesh for each part of about 24 m. A part past LEAF_REACH draws nothing.
import * as T from 'three';
import { bushMaterial } from '../landscape/bush.js';
import { PIER5_HEDGE } from './sites.mjs';
import { seeded } from './paint.mjs';

export const PATCH = 1.5, LEAF_REACH = 55;
const PART = 16, FACE = 118, TOP = 62, BACK = 40;

/** The hedge's height over the ground at `along` metres: clipped by hand, so never quite level. */
export const hedgeHeight = (along) => PIER5_HEDGE.lift + PIER5_HEDGE.scale[1] + 0.05 * Math.sin(along * 0.21) + 0.04 * Math.sin(along * 0.73 + 1.3);

/** One patch: x along the hedge, y from 0 (ground) to 1 (top), z from the street face (-) to the back (+). */
export function hedgeSprays(seed = 17) {
  const rnd = seeded(seed), out = { position: [], normal: [], shade: [], spray: [] }, w = PIER5_HEDGE.scale[2] / 2, h = PIER5_HEDGE.lift + PIER5_HEDGE.scale[1];
  const total = FACE + TOP + BACK;
  for (let i = 0; i < total; i++) {
    const face = i < FACE ? -1 : i < FACE + TOP ? 0 : 1, x = (((i * 0.61803) % 1) - 0.5) * PATCH, r = rnd();
    // The faces round over into the top; the back shows only its upper half.
    const y = face === 0 ? 1 : face < 0 ? 0.06 + 0.93 * r : 0.55 + 0.44 * r, round = Math.max(0, (y - 0.9) / 0.1);
    const z = face === 0 ? (r * 2 - 1) * w * 0.9 : face * (w - 0.16 * round * round), n = face === 0 ? [0, 1, (r * 2 - 1) * 0.4] : [0, 0.25 + round * 0.8, face];
    const size = 0.105 + 0.05 * rnd(), turn = rnd() * 6.283, lean = 0.55 + 0.4 * rnd();
    // A stem leans out of the face and up; its leaves spread across it.
    const tip = [Math.cos(turn) * 0.75, (n[1] * lean + 0.45 + 0.3 * Math.sin(turn)), n[2] * lean], tl = Math.hypot(...tip), t = tip.map((q) => q / tl);
    const side = [t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]], sl = Math.hypot(...side) || 1;
    const at = (u, v) => [x + (t[0] * (v * 1.7 - 0.7) + side[0] / sl * u * 0.66) * size, y + (t[1] * (v * 1.7 - 0.7) + side[1] / sl * u * 0.66) * size / h, z + (t[2] * (v * 1.7 - 0.7) + side[2] / sl * u * 0.66) * size];
    // Young leaves at the top catch the sky; the foot of the hedge is in its own shade.
    const light = (0.5 + 0.5 * y ** 1.5 + (face === 0 ? 0.18 : 0)) * (0.72 + 0.55 * rnd()), nl = Math.hypot(...n);
    // A leaf seldom faces exactly as the hedge does.
    const m = [n[0] / nl + Math.cos(turn) * 0.35, n[1] / nl + 0.2 * Math.sin(turn), n[2] / nl], ml = Math.hypot(...m);
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { out.position.push(...at(u, v)); out.normal.push(...m.map((q) => q / ml)); out.shade.push(light); out.spray.push(u, v); }
  }
  return out;
}

/** Where the patches stand on the hedge's runs: { x, y, z, turn, height, along }. */
export function hedgePatches(runs, ground) {
  const out = [];
  for (const run of runs) {
    const legs = run.slice(1).map((b, i) => [run[i], b, Math.hypot(b.x - run[i].x, b.z - run[i].z)]), length = legs.reduce((n, l) => n + l[2], 0);
    for (let s = PATCH / 2; s < length; s += PATCH) {
      let rest = s, leg = legs[0];
      for (leg of legs) { if (rest <= leg[2]) break; rest -= leg[2]; }
      const [a, b, l] = leg, f = rest / l, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
      out.push({ x, y: ground(x, z) + 0.05, z, turn: Math.atan2(-(b.z - a.z), b.x - a.x), height: hedgeHeight(s), along: s });
    }
  }
  return out;
}

export function hedgeLeaves(runs, ground) {
  const root = new T.Group(), patches = hedgePatches(runs, ground), sprays = hedgeSprays(), rnd = seeded(23), g = new T.BufferGeometry();
  for (const [k, n] of [['position', 3], ['normal', 3], ['shade', 1], ['spray', 2]]) g.setAttribute(k, new T.Float32BufferAttribute(sprays[k], n));
  const material = bushMaterial(LEAF_REACH, { gone: true }), up = new T.Vector3(0, 1, 0), m = new T.Matrix4(), q = new T.Quaternion(), c = new T.Color();
  for (let i = 0; i < patches.length; i += PART) {
    const own = patches.slice(i, i + PART), mid = own[own.length >> 1], mesh = new T.InstancedMesh(g, material, own.length);
    own.forEach((p, k) => {
      mesh.setMatrixAt(k, m.compose(new T.Vector3(p.x - mid.x, p.y - mid.y, p.z - mid.z), q.setFromAxisAngle(up, p.turn), new T.Vector3(1, p.height, 1)));
      const t = 0.9 + 0.2 * rnd();
      mesh.setColorAt(k, c.setRGB(0.135 * t, 0.168 * t, 0.062 * t));
    });
    mesh.name = 'Hedge leaves opposite Pier 5'; mesh.receiveShadow = true; mesh.computeBoundingSphere();
    const part = new T.LOD();
    part.position.set(mid.x, mid.y, mid.z);
    part.addLevel(mesh, 0); part.addLevel(new T.Object3D(), LEAF_REACH + PART * PATCH / 2 + 2);
    root.add(part);
  }
  root.name = 'Leaves of the hedge opposite Pier 5';
  return root;
}
