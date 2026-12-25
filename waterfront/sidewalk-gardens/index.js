// Draws the sidewalk gardens (plan.mjs) near the viewer: stone edges, soil and plants, three draws in all. A garden
// stands only where the streamed sidewalk stone is, and only once the houses of its tile are planned (their garage
// doors keep their way out). `?gardens=0` leaves the sidewalks bare; none at Low.
import * as T from 'three';
import { bushGeometry, bushMaterial } from '../landscape/bush.js';
import { GREENS } from '../golden-gate-park/undergrowth.mjs';
import { ACCENTS, KINDS, PATH_M, gardenPlants, gardenSide, gardensOf, innerSides, lineOf } from './plan.mjs';

export const REACH_M = 135;
const PLANT_ROOM = 1100, SIDES_AT_ONCE = 3, MOVED_M = 8, CELL = 160, RIM = 0.07, RIM_TOP = 0.13, SOIL = 0.07, COLORS = [...GREENS, ...ACCENTS];

/** Corners of the stone edge and the soil of gardens; each row carries `y`, the stone under it. */
export function gardenShapes(gardens) {
  const rim = { xyz: [], index: [] }, soil = { xyz: [], index: [] };
  const face = (to, a, b, c, d) => { const i = to.xyz.length / 3; to.xyz.push(...a, ...b, ...c, ...d); to.index.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  for (const { rows } of gardens) {
    // Wound so that faces look up and out whichever side of the street this is.
    const last = rows.length - 1, turned = (rows[1].x - rows[0].x) * rows[0].nz - (rows[1].z - rows[0].z) * rows[0].nx > 0;
    const p = (r, across, up) => [r.x + r.nx * across, r.y + up, r.z + r.nz * across];
    const put = (to, a, b, c, d) => (turned ? face(to, a, d, c, b) : face(to, a, b, c, d));
    for (let i = 0; i < last; i++) {
      const a = rows[i], b = rows[i + 1], h = a.half;
      put(soil, p(a, -h, SOIL), p(b, -h, SOIL), p(b, h, SOIL), p(a, h, SOIL));
      for (const s of [-1, 1]) {
        const o = s * h, n = s * (h - RIM), q = (r, across, up) => p(r, across, up);
        const wall = s < 0 ? [q(b, o, -0.05), q(b, o, RIM_TOP), q(a, o, RIM_TOP), q(a, o, -0.05)] : [q(a, o, -0.05), q(a, o, RIM_TOP), q(b, o, RIM_TOP), q(b, o, -0.05)];
        put(rim, ...wall);
        put(rim, ...(s < 0 ? [q(a, o, RIM_TOP), q(b, o, RIM_TOP), q(b, n, RIM_TOP), q(a, n, RIM_TOP)] : [q(a, n, RIM_TOP), q(b, n, RIM_TOP), q(b, o, RIM_TOP), q(a, o, RIM_TOP)]));
      }
    }
    for (const [r, next, s] of [[rows[0], rows[1], 1], [rows[last], rows[last - 1], -1]]) {
      const l = Math.hypot(next.x - r.x, next.z - r.z) || 1, ix = (next.x - r.x) / l * RIM, iz = (next.z - r.z) / l * RIM, h = r.half, inner = (q) => [q[0] + ix, q[1], q[2] + iz];
      const a = p(r, -h, RIM_TOP), b = p(r, h, RIM_TOP), low = [p(r, -h, -0.05), p(r, h, -0.05)];
      if (s > 0) { put(rim, a, b, low[1], low[0]); put(rim, a, inner(a), inner(b), b); } else { put(rim, low[0], low[1], b, a); put(rim, b, inner(b), inner(a), a); }
    }
  }
  return { rim, soil };
}

export function createSidewalkGardens(scene, roads, { stone, houses, clear = () => () => true, things = () => [], material = null } = {}) {
  // (the left curb of a divided street's half is its middle strip: planted-medians/)
  const inner = innerSides(roads);
  const cells = new Map(), root = new T.Group();
  root.name = 'Sidewalk gardens'; scene.add(root);
  for (const edge of roads.edges) if (KINDS[edge.kind]) {
    const seen = new Set(), line = lineOf(edge.points), n = Math.ceil(line.length / 40) || 1;
    for (let i = 0; i <= n; i++) { const { x, z } = line.point(line.length * i / n); seen.add(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); }
    for (const key of seen) { if (!cells.has(key)) cells.set(key, []); cells.get(key).push(edge); }
  }
  let rim = null, soil = null, plants = null, shown = '', near = [], left = 0, lastX = Infinity, lastZ = Infinity, waiting = false, frame = 0;
  const sides = new Map(), m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color(), up = new T.Vector3(0, 1, 0);
  function build() {
    const mesh = (name, color, roughness) => { const o = new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial({ name: 'sidewalk-garden:' + name, color, roughness, metalness: 0 })); o.name = 'sidewalk garden ' + name; o.receiveShadow = true; root.add(o); return o; };
    rim = mesh('edge', 0x8b857a, 0.9); soil = mesh('soil', 0x3a2f25, 1);
    plants = new T.InstancedMesh(bushGeometry(44, true), material ?? bushMaterial(REACH_M, { gone: true }), PLANT_ROOM);
    plants.instanceColor = new T.InstancedBufferAttribute(new Float32Array(PLANT_ROOM * 3), 3);
    plants.name = 'sidewalk garden plants'; plants.count = 0; plants.receiveShadow = true; root.add(plants);
  }
  /** The gardens of one street side, or null while its houses are not planned yet. */
  function planned(edge, dir) {
    const key = edge.id + ':' + dir;
    if (sides.has(key)) return sides.get(key);
    const line = lineOf(edge.points), mid = line.point(line.length / 2), district = houses.district(mid.x, mid.z);
    if (district === undefined) return null;
    if (!gardenSide(edge, dir, district)) { sides.set(key, []); return []; }
    const doors = left > 0 && houses.doors(edge.points);
    if (!doors) return null;
    left--;
    const open = clear(), list = gardensOf(edge, dir, (x, z, r) => !doors(x, z, r) && open(x, z, r));
    sides.set(key, list);
    return list;
  }
  /** The height of the stone under each row, once the sidewalk there is streamed in; a cut or crossing leaves the garden out. */
  function stands(g) {
    if (g.stands !== undefined) return g.stands;
    const first = g.rows[0], last = g.rows.at(-1);
    if (stone(g.x, g.z) == null) return undefined;
    for (const r of g.rows) {
      const y = stone(r.x, r.z), path = stone(r.x + r.nx * (r.half + PATH_M * 0.8), r.z + r.nz * (r.half + PATH_M * 0.8)), curb = stone(r.x - r.nx * (r.half + 0.1), r.z - r.nz * (r.half + 0.1));
      if (y == null || path == null || curb == null) return (g.stands = false);
      r.y = y;
    }
    // (a step in the stone is a ramp or a stair, no place for a bed)
    g.stands = Math.abs(first.y - last.y) < g.half * 2 * 0.32;
    return g.stands;
  }
  return {
    root,
    update(eye) {
      if (Math.hypot(eye.x - lastX, eye.z - lastZ) < MOVED_M && !(waiting && ++frame % 10 === 0)) return;
      lastX = eye.x; lastZ = eye.z; waiting = false; near = []; left = SIDES_AT_ONCE;
      const seen = new Set();
      for (let i = Math.floor((eye.x - REACH_M) / CELL); i <= Math.floor((eye.x + REACH_M) / CELL); i++) for (let k = Math.floor((eye.z - REACH_M) / CELL); k <= Math.floor((eye.z + REACH_M) / CELL); k++) for (const edge of cells.get(i + ',' + k) ?? []) {
        if (seen.has(edge)) continue;
        seen.add(edge);
        for (const dir of inner.has(edge.id) ? [1] : [1, -1]) {
          const list = planned(edge, dir);
          if (!list) { waiting = true; continue; }
          for (const g of list) {
            const d = Math.hypot(g.x - eye.x, g.z - eye.z);
            if (d > REACH_M) continue;
            const ok = stands(g);
            if (ok === undefined) waiting = true; else if (ok) near.push([d, g]);
          }
        }
      }
      near.sort((a, b) => a[0] - b[0]);
      // Benches, bins and hydrants are planned with the streamed stone: a garden gives way to them.
      const held = things().filter((t) => Math.hypot(t.x - eye.x, t.z - eye.z) < REACH_M + 10);
      near = near.map(([, g]) => g).filter((g) => !held.some((t) => Math.hypot(t.x - g.x, t.z - g.z) < g.half + 1.2 && g.rows.some((r) => Math.hypot(t.x - r.x, t.z - r.z) < r.half + 0.75)));
      const key = near.map((g) => g.id).sort().join();
      root.visible = near.length > 0;
      if (key === shown || !near.length) return;
      if (!plants) build();
      shown = key;
      const shapes = gardenShapes(near);
      for (const [mesh, { xyz, index }] of [[rim, shapes.rim], [soil, shapes.soil]]) {
        mesh.geometry.dispose(); mesh.geometry = new T.BufferGeometry();
        mesh.geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3)); mesh.geometry.setIndex(index); mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingSphere();
      }
      let n = 0;
      for (const g of near) for (const b of g.plants ??= gardenPlants(g)) {
        if (n >= PLANT_ROOM) break;
        const r = g.rows[b.row], e = g.rows[b.row + 1], x = r.x + (e.x - r.x) * b.t + r.nx * b.across, z = r.z + (e.z - r.z) * b.t + r.nz * b.across, w = b.wide / 1.3, l = COLORS[b.color];
        plants.setMatrixAt(n, m.compose(p.set(x, r.y + (e.y - r.y) * b.t + SOIL - 0.02, z), q.setFromAxisAngle(up, b.turn), s.set(w, b.height, w)));
        plants.setColorAt(n++, c.setRGB(l[0] * b.light, l[1] * b.light, l[2] * b.light));
      }
      plants.count = n; plants.instanceMatrix.needsUpdate = true; plants.instanceColor.needsUpdate = true;
      if (n) plants.computeBoundingSphere();
    },
    near: () => near,
    info: () => ({ sides: sides.size, gardens: near.length, plants: plants?.count ?? 0, waiting }),
  };
}
