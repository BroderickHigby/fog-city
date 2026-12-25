// The shrubs of the city parks: round bushes in the planted beds, in drifts, and a row along the foot and the top of
// each wall. `shrubsOf` is the rule (pure, so Node can check it); createShrubs draws the bushes near the viewer,
// one square of CELL metres a frame, as one instanced mesh a square (210 triangles a bush).
import * as T from 'three';
import { groundNoise } from '../landscape/park-noise.mjs';
import { bushGeometry, bushMaterial } from '../landscape/bush.js';
import { hash } from '../twin-peaks/plan.mjs';

export const CELL = 40, SHRUB_REACH = Object.freeze({ high: 95, low: 50 });
const STEP = 2.7, BED = 160, PATH = 100, SOLID = 60;
const LEAF = [[0.062, 0.092, 0.034], [0.085, 0.115, 0.045], [0.05, 0.078, 0.036], [0.115, 0.13, 0.06], [0.13, 0.105, 0.05]];

/** Every bush of a plan as [x, z, height, turn, tint], from its picture (`rgba`, `width` pixels wide). */
export function shrubsOf(plan, rgba, width, cell = 0.5) {
  const out = [], height = rgba.length / 4 / width;
  const at = (x, z) => {
    const i = Math.floor((x - plan.x0) / cell), k = Math.floor((z - plan.z0) / cell);
    return i < 0 || k < 0 || i >= width || k >= height ? null : (k * width + i) * 4;
  };
  const near = (x, z, [[ax, az], [bx, bz]]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  };
  const onStair = (x, z, r) => (plan.stairs ?? []).some((s) => s.line.slice(1).some((b, i) => near(x, z, [s.line[i], b]) < s.width / 2 + r + 0.4));
  /** Clear of paths, courts and stairs out to the bush's own radius; in a bed where `bed` asks for one. */
  const free = (x, z, r, bed) => {
    for (let q = 0; q < 9; q++) {
      const o = at(x + (q ? Math.cos(q * Math.PI / 4) * r : 0), z + (q ? Math.sin(q * Math.PI / 4) * r : 0));
      if (o === null || rgba[o] > PATH || (rgba[o + 2] > SOLID && (bed || rgba[o + 2] > 150)) || (bed && rgba[o + 1] < BED)) return false;
    }
    return !onStair(x, z, r) && !(plan.huts ?? []).some((h) => h.ring.some((a, i) => near(x, z, [a, h.ring[(i + 1) % h.ring.length]]) < r + 0.3));
  };
  for (let gz = Math.floor(plan.z0 / STEP); gz * STEP < plan.z1; gz++) for (let gx = Math.floor(plan.x0 / STEP); gx * STEP < plan.x1; gx++) {
    const x = (gx + hash(gx, gz, 41)) * STEP, z = (gz + hash(gx, gz, 42)) * STEP, o = at(x, z);
    if (o === null || rgba[o + 1] < BED) continue;
    const drift = groundNoise(x * 0.06 + 31, z * 0.06 + 7);
    if (hash(gx, gz, 43) > 0.12 + 0.95 * Math.max(0, drift - 0.38) / 0.4) continue;
    const h = 0.5 + 0.95 * hash(gx, gz, 44) ** 1.6;
    if (free(x, z, h * 1.2, true)) out.push([x, z, h, hash(gx, gz, 45) * 6.283, Math.floor(hash(Math.floor(x / 9), Math.floor(z / 9), 46) * LEAF.length)]);
  }
  (plan.walls ?? []).forEach(({ line, edge }, w) => {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az) || 1;
      // Behind a wall on the street only: before it lies the sidewalk.
      for (const s of [-1, 1]) {
        if (hash(i, w * 2 + s, 51) > (groundNoise(ax * 0.09, az * 0.09 + w) > 0.42 ? 0.85 : 0.15)) continue;
        const h = 0.45 + 0.45 * hash(i, w * 2 + s, 52), d = 0.35 + h * 1.15, x = ax - (bz - az) / l * d * s, z = az + (bx - ax) / l * d * s;
        if (edge && Math.hypot(x - (plan.x0 + plan.x1) / 2, z - (plan.z0 + plan.z1) / 2) > Math.hypot(ax - (plan.x0 + plan.x1) / 2, az - (plan.z0 + plan.z1) / 2)) continue;
        if (free(x, z, h * 0.9, false)) out.push([x, z, h, hash(i, w, 53) * 6.283, w % 3]);
      }
    }
  });
  return out;
}

let shape = null;
const looks = new Map();
export function createShrubs(root, list, ground, { quality = 'high' } = {}) {
  const reach = SHRUB_REACH[quality === 'low' ? 'low' : 'high'], squares = new Map(), live = new Map();
  for (const s of list) { const k = Math.floor(s[0] / CELL) + ',' + Math.floor(s[1] / CELL); (squares.get(k) ?? squares.set(k, []).get(k)).push(s); }
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), v = new T.Vector3(), c = new T.Color(), up = new T.Vector3(0, 1, 0);
  const gap = (key, { x, z }) => { const [cx, cz] = key.split(',').map(Number); return Math.hypot(Math.max(cx * CELL - x, 0, x - (cx + 1) * CELL), Math.max(cz * CELL - z, 0, z - (cz + 1) * CELL)); };
  return {
    update(viewer) {
      for (const [key, mesh] of live) if (gap(key, viewer) > reach + CELL / 2) { root.remove(mesh); mesh.dispose(); live.delete(key); }
      let next = null, best = reach;
      for (const key of squares.keys()) if (!live.has(key)) { const d = gap(key, viewer); if (d < best) { best = d; next = key; } }
      if (!next) return;
      shape ??= bushGeometry(90, true);
      if (!looks.has(reach)) looks.set(reach, bushMaterial(reach, { gone: true }));
      const own = squares.get(next), mesh = new T.InstancedMesh(shape, looks.get(reach), own.length);
      own.forEach(([x, z, h, turn, tint], i) => {
        const t = 0.8 + 0.45 * hash(i, Math.round(x), 61), wide = h * (0.85 + 0.3 * hash(i, Math.round(z), 62));
        mesh.setMatrixAt(i, m.compose(p.set(x, ground(x, z) - 0.08, z), q.setFromAxisAngle(up, turn), v.set(wide, h, wide)));
        mesh.setColorAt(i, c.setRGB(LEAF[tint][0] * t, LEAF[tint][1] * t, LEAF[tint][2] * t));
      });
      mesh.name = 'City park shrubs'; mesh.receiveShadow = true; mesh.computeBoundingSphere();
      root.add(mesh); live.set(next, mesh);
    },
    dispose() { for (const mesh of live.values()) mesh.dispose(); live.clear(); },
  };
}
