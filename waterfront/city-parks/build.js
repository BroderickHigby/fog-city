// The shapes of a city park: its draped ground, and walls, stairs, court lines, fences, a playground, lamps and
// benches as a few merged meshes (Alamo Square's triangle collector and materials).
import * as T from 'three';
import { Mesher, rgb, tone } from '../alamo-square/mesher.js';
import { wallRun, parkLamp, COL } from '../alamo-square/park-kit.js';
import { PAT, meshSteps } from '../alamo-square/materials.js';
import { wallAt } from './site.mjs';
import { column, kiosk } from './square.js';

/** The game's ground is a 10 m lattice of triangles split from (x + 10, z) to (x, z + 10): half of it lies on them. */
const STEP = 5, LIFT = 0.04;
const LINE = rgb('#d9dcd6'), COURT = rgb('#34617f'), RISER = 0.16;
/** Old retaining walls: weathered pale concrete, or brown field stone. */
const PALE = rgb('#aba291'), STONE = rgb('#857a68'), GRANITE = rgb('#b9b4a8');

export function planGround(plan, ground) {
  const x0 = Math.floor(plan.x0 / STEP) * STEP, z0 = Math.floor(plan.z0 / STEP) * STEP;
  const nx = Math.ceil((plan.x1 - x0) / STEP), nz = Math.ceil((plan.z1 - z0) / STEP);
  const position = new Float32Array((nx + 1) * (nz + 1) * 3), index = [];
  for (let k = 0, o = 0; k <= nz; k++) for (let i = 0; i <= nx; i++, o += 3) {
    const x = Math.min(plan.x1, Math.max(plan.x0, x0 + i * STEP)), z = Math.min(plan.z1, Math.max(plan.z0, z0 + k * STEP));
    position[o] = x; position[o + 1] = ground(x, z) + LIFT; position[o + 2] = z;
    if (i < nx && k < nz) { const a = k * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; index.push(a, c, b, b, c, d); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3)); g.setIndex(index);
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

/** Points about `step` apart along a polyline, each with its direction. */
export function along(line, step) {
  const out = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], length = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(length / step));
    for (let k = i > 1 ? 1 : 0; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, (bx - ax) / length, (bz - az) / length]);
  }
  return out;
}

/**
 * A stair that lies on the slope: level treads, and a riser wherever the ground has climbed one step. On a gentle
 * slope the treads are long, as park stairs are. Returns the treads [{ from, to, y }] in points of `along`.
 */
export function treads(points, width, ground) {
  const level = ([x, z, dx, dz]) => Math.max(...[-1, 0, 1].map((s) => ground(x - dz * s * width / 2, z + dx * s * width / 2)));
  const out = [];
  let from = 0, y = null;
  for (let i = 0; i + 1 < points.length; i++) {
    const need = Math.ceil((Math.max(level(points[i]), level(points[i + 1])) + 0.03) / RISER) * RISER;
    if (y === null) y = need;
    if (Math.abs(need - y) > 1e-6) { out.push({ from, to: i, y }); from = i; y = need; }
  }
  if (y !== null) out.push({ from, to: points.length - 1, y });
  return out;
}

// The steps go to the ground's mesh, which throws no shadow: in the shadow map's coarse grid they shaded themselves dark.
function stair(m, { line, width, cheek }, ground) {
  const points = along(line, 0.36), steps = treads(points, width, ground), col = COL.concrete;
  const P = ([x, z, dx, dz], s, y) => [x - dz * s * width / 2, y, z + dx * s * width / 2];
  steps.forEach((t, i) => {
    const [, , dx, dz] = points[t.from];
    for (let k = t.from; k < t.to; k += Math.max(1, Math.min(6, t.to - k))) {
      const e = Math.min(t.to, k + 6), a = points[k], b = points[e];
      m.ground.quadFacing(P(a, -1, t.y), P(a, 1, t.y), P(b, 1, t.y), P(b, -1, t.y), col, [0, 1, 0]);
      for (const s of [-1, 1]) m.ground.quadFacing(P(a, s, t.y - 0.6), P(b, s, t.y - 0.6), P(b, s, t.y), P(a, s, t.y), tone(col, 0.86), [-dz * s, 0, dx * s]);
    }
    const next = steps[i + 1];
    // A riser with its worn, lighter edge on top: from below a stair is risers only, all in the same shade.
    const face = (p, low, high, s) => {
      const edge = high - 0.045, side = (y0, y1, shade) => m.ground.quadFacing(P(p, -1, y0), P(p, 1, y0), P(p, 1, y1), P(p, -1, y1), tone(col, shade), [dx * s, 0, dz * s]);
      side(low, edge, 1); side(edge, high, 1.75);
    };
    if (next) face(points[t.to], Math.min(t.y, next.y), Math.max(t.y, next.y), next.y > t.y ? -1 : 1);
    if (i === 0) face(points[0], t.y - 0.5, t.y, -1);
    if (!next) face(points.at(-1), t.y - 0.5, t.y, 1);
  });
  if (!cheek) return steps.length;
  for (const s of [-1, 1]) wallRun(m, along(line, 1.4).map(([x, z, dx, dz]) => {
    const px = x - dz * s * (width / 2 + 0.17), pz = z + dx * s * (width / 2 + 0.17), y = ground(px, pz);
    return [px, pz, y - 0.5, y + 0.55];
  }), 0.32, col, COL.coping);
  return steps.length;
}

/** A capped wall on a slope: its top follows the higher side of the ground, and the lower side shows its face. */
function wall(m, { line, top, stone }, ground) {
  wallRun(m, along(line, 1.6).map((p) => [p[0], p[1], ...wallAt(p, top, ground)]), 0.34, stone === 2 ? GRANITE : stone ? STONE : PALE, stone === 2 ? tone(GRANITE, 1.1) : stone ? tone(STONE, 1.25) : COL.coping);
}

/** Court paint and net: the ring runs along one long side first. */
function court(m, fence, { ring }, ground) {
  const [a, b, , d] = ring, A = Math.hypot(b[0] - a[0], b[1] - a[1]), D = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const long = A > D ? [b[0] - a[0], b[1] - a[1], A] : [d[0] - a[0], d[1] - a[1], D], wide = A > D ? [d[0] - a[0], d[1] - a[1], D] : [b[0] - a[0], b[1] - a[1], A];
  const cx = (ring[0][0] + ring[2][0]) / 2, cz = (ring[0][1] + ring[2][1]) / 2;
  const u = [long[0] / long[2], long[1] / long[2]], v = [wide[0] / wide[2], wide[1] / wide[2]];
  const P = (s, t, dy) => { const x = cx + u[0] * s + v[0] * t, z = cz + u[1] * s + v[1] * t; return [x, ground(x, z) + dy, z]; };
  const patch = (s0, s1, t0, t1, col, dy) => {
    const ns = Math.max(1, Math.ceil((s1 - s0) / 2.5)), nt = Math.max(1, Math.ceil((t1 - t0) / 2.5));
    for (let i = 0; i < ns; i++) for (let k = 0; k < nt; k++) {
      const [p, q, r, w] = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]].map(([e, f]) => P(s0 + (s1 - s0) * e / ns, t0 + (t1 - t0) * f / nt, dy));
      m.ground.quadFacing(p, q, r, w, col, [0, 1, 0]);
    }
  };
  const L = 11.89, W = 5.49, S = 4.11, F = 6.4, e = 0.04;
  patch(-L, L, -W, W, COURT, 0.075);
  for (const s of [-L, L]) patch(s - e, s + e, -W, W, LINE, 0.095);
  for (const t of [-W, W, -S, S]) patch(-L, L, t - e, t + e, LINE, 0.095);
  for (const s of [-F, F]) patch(s - e, s + e, -S, S, LINE, 0.095);
  patch(-F, F, -e, e, LINE, 0.095);
  const net = [P(0, -W - 0.9, 0), P(0, W + 0.9, 0)];
  for (const [x, y, z] of net) m.metal.box(x - 0.05, x + 0.05, y, y + 1.07, z - 0.05, z + 0.05, COL.iron);
  fence.panel(net[0], net[1], 1, true);
  const corners = [...ring, ring[0]];
  for (let i = 0; i < 4; i++) {
    const side = along([corners[i], corners[i + 1]], 3.1);
    side.forEach(([x, z], k) => {
      const y = ground(x, z);
      m.metal.box(x - 0.035, x + 0.035, y, y + 3.05, z - 0.035, z + 0.035, COL.fenceGreen, 0, 'bottom');
      const next = side[k + 1];
      if (next) for (const f of [-1, 1]) {
        const top = [next[0], ground(next[0], next[1]) + 3.02, next[1]];
        m.metal.quadFacing([x, y + 2.98, z], [top[0], top[1] - 0.04, top[2]], [top[0], top[1] + 0.02, top[2]], [x, y + 3.04, z], COL.fenceGreen, [-next[3] * f, 0, next[2] * f]);
      }
      if (next && !(i === 1 && k === 1)) fence.panel([x, y, z], [next[0], ground(next[0], next[1]), next[1]], 3);
    });
  }
}

/** Chain link: a 6 cm diamond of 5 mm wire close by, and the share of the view it covers farther off. */
function wire() {
  const material = new T.MeshLambertMaterial({ name: 'city-park:fence', vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 linkAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nlinkAt = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 linkAt;').replace('#include <color_fragment>', `#include <color_fragment>
      vec2 link = vec2(linkAt.x + linkAt.y, linkAt.x - linkAt.y) / .06;
      float linkPixel = max(length(dFdx(link)), length(dFdy(link)));
      vec2 toWire = abs(fract(link) - .5);
      float wires = smoothstep(.5 - .06 - linkPixel, .5 - .06 + linkPixel, max(toWire.x, toWire.y));
      diffuseColor.a = mix(wires, .08, smoothstep(.2, .6, linkPixel));`);
  };
  material.customProgramCacheKey = () => 'city-park-link-v2';
  return material;
}

function fences() {
  const p = [], c = [], w = [];
  return {
    panel(a, b, h, net = false) {
      const v = [a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]], col = net ? [0.03, 0.03, 0.03] : [0.05, 0.085, 0.065];
      const long = Math.hypot(b[0] - a[0], b[2] - a[2]), at = [[0, 0], [long, 0], [long, h], [0, h]];
      for (const i of [0, 1, 2, 0, 2, 3]) { p.push(...v[i]); c.push(...col); w.push(...at[i]); }
    },
    mesh() {
      if (!p.length) return null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(w, 2));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const mesh = new T.Mesh(g, (fences.material ??= wire()));
      mesh.name = 'City park fences'; mesh.renderOrder = 2;
      return mesh;
    },
  };
}

/** A slatted park bench at (x, z), its seat looking along the compass heading h. */
function bench(m, [x, z, h], ground) {
  const y = ground(x, z), f = [Math.sin(h), -Math.cos(h)], r = [Math.cos(h), Math.sin(h)];
  const P = (across, up, ahead) => [x + r[0] * across + f[0] * ahead, y + up, z + r[1] * across + f[1] * ahead];
  const slab = (a0, a1, u0, u1, d0, d1, lean, col, mesh, pat) => {
    const c = [P(a0, u0, d0), P(a1, u0, d0), P(a1, u1, d1), P(a0, u1, d1)];
    mesh.quadFacing(...c, col, lean, pat); mesh.quadFacing(...[...c].reverse(), tone(col, 0.7), lean.map((n) => -n), pat);
  };
  for (const [d0, d1] of [[-0.2, -0.07], [-0.03, 0.1], [0.14, 0.27]]) slab(-0.9, 0.9, 0.45, 0.45, d0, d1, [0, 1, 0], COL.wood, m.paint, PAT.boards);
  for (const [u0, u1] of [[0.55, 0.67], [0.73, 0.86]]) slab(-0.9, 0.9, u0, u1, -0.24, -0.29, [f[0], 0.2, f[1]], COL.wood, m.paint, PAT.boards);
  for (const a of [-0.75, 0.75]) {
    slab(a - 0.03, a + 0.03, 0, 0.45, 0.2, 0.2, [f[0], 0, f[1]], COL.iron, m.metal);
    slab(a - 0.03, a + 0.03, 0, 0.86, -0.2, -0.3, [f[0], 0, f[1]], COL.iron, m.metal);
  }
}

/** Tower with a roof, slide and swings, inside a low fence. */
function playground(m, { at: [x, z], r }, ground) {
  const y = ground(x, z);
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2, b = ((i + 1) / 44) * Math.PI * 2;
    if (i % 22 === 5) continue;
    const p = [x + Math.cos(a) * r, z + Math.sin(a) * r], q = [x + Math.cos(b) * r, z + Math.sin(b) * r], yp = ground(...p), yq = ground(...q);
    m.metal.box(p[0] - 0.03, p[0] + 0.03, yp, yp + 1.1, p[1] - 0.03, p[1] + 0.03, COL.iron, 0, 'bottom');
    for (const h of [0.2, 0.6, 1]) for (const s of [-1, 1]) m.metal.quadFacing([p[0], yp + h, p[1]], [q[0], yq + h, q[1]], [q[0], yq + h + 0.05, q[1]], [p[0], yp + h + 0.05, p[1]], COL.iron, [Math.cos(a) * s, 0, Math.sin(a) * s]);
  }
  const tx = x - 2.5, tz = z, ty = ground(tx, tz);
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.paint.box(tx + dx - 0.07, tx + dx + 0.07, ty, ty + 3.2, tz + dz - 0.07, tz + dz + 0.07, COL.wood, PAT.boards);
  m.paint.box(tx - 1.1, tx + 1.1, ty + 1.45, ty + 1.57, tz - 1.1, tz + 1.1, COL.wood, PAT.boards);
  for (const s of [-1, 1]) m.paint.box(tx - 1.1, tx + 1.1, ty + 1.57, ty + 2.35, tz + s * 1.05 - 0.03, tz + s * 1.05 + 0.03, COL.blue, PAT.boards);
  const roof = [[-1.35, -1.35], [1.35, -1.35], [1.35, 1.35], [-1.35, 1.35]].map(([dx, dz]) => [tx + dx, ty + 3.2, tz + dz]);
  roof.forEach((p, i) => { const q = roof[(i + 1) % 4]; m.paint.tri(q, p, [tx, ty + 4.7, tz], COL.red, PAT.boards); m.paint.tri(p, q, [tx, ty + 4.7, tz], tone(COL.red, 0.6), PAT.boards); });
  for (const s of [-1, 1]) m.paint.quadFacing([tx + 1.1, ty + 1.5, tz - 0.35], [tx + 4.4, ty + 0.25, tz - 0.35], [tx + 4.4, ty + 0.25, tz + 0.35], [tx + 1.1, ty + 1.5, tz + 0.35], COL.yellow, [0, s, 0]);
  const wx = x + 3.5, wz = z - r * 0.45, wy = ground(wx, wz);
  for (const s of [-1.9, 1.9]) for (const t of [-0.8, 0.8]) for (const f of [-1, 1]) m.metal.quadFacing([wx + s - 0.05, wy, wz + t], [wx + s + 0.05, wy, wz + t], [wx + s + 0.05, wy + 2.5, wz], [wx + s - 0.05, wy + 2.5, wz], COL.blue, [0, 0, t * f]);
  m.metal.box(wx - 1.95, wx + 1.95, wy + 2.45, wy + 2.55, wz - 0.05, wz + 0.05, COL.blue);
  for (const s of [-0.8, 0.8]) {
    for (const c of [-0.24, 0.24]) m.metal.box(wx + s + c - 0.012, wx + s + c + 0.012, wy + 0.5, wy + 2.45, wz - 0.012, wz + 0.012, COL.iron);
    m.paint.box(wx + s - 0.26, wx + s + 0.26, wy + 0.46, wy + 0.52, wz - 0.1, wz + 0.1, COL.iron);
  }
  return y;
}

/** A small stucco house with a flat roof, a door and a high window band: tools, or toilets. */
function hut(m, { ring, high }, ground) {
  const n = ring.length, cx = ring.reduce((s, p) => s + p[0], 0) / n, cz = ring.reduce((s, p) => s + p[1], 0) / n;
  const heights = ring.map((p) => ground(...p)), low = Math.min(...heights) - 0.5, top = Math.max(...heights) + high - 0.6;
  let door = true;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const s = u[1] * ((a[0] + b[0]) / 2 - cx) - u[0] * ((a[1] + b[1]) / 2 - cz) < 0 ? -1 : 1, out = [u[1] * s, 0, -u[0] * s];
    const P = (d, y, o = 0) => [a[0] + u[0] * d + out[0] * o, y, a[1] + u[1] * d + out[2] * o];
    const face = (d0, d1, y0, y1, o, col, mesh = m.paint, pat) => mesh.quadFacing(P(d0, y0, o), P(d1, y0, o), P(d1, y1, o), P(d0, y1, o), col, out, pat);
    face(0, l, low, top, 0, COL.stucco, m.paint, PAT.stone);
    // The roof's edge stands out a hand's width.
    face(-0.2, l + 0.2, top - 0.05, top + 0.2, 0.2, COL.roofEdge);
    m.paint.quadFacing(P(-0.2, top - 0.05, 0.2), P(l + 0.2, top - 0.05, 0.2), P(l, top - 0.05), P(0, top - 0.05), tone(COL.roofEdge, 0.6), [0, -1, 0]);
    m.paint.tri(P(-0.2, top + 0.2, 0.2), P(l + 0.2, top + 0.2, 0.2), [cx, top + 0.2, cz], COL.roofEdge); m.paint.tri(P(l + 0.2, top + 0.2, 0.2), P(-0.2, top + 0.2, 0.2), [cx, top + 0.2, cz], COL.roofEdge);
    if (l < 3) return;
    const y = Math.max(ground(...a), ground(...b));
    if (door || l > 6) { face(l / 2 - 0.5, l / 2 + 0.5, y - 0.1, y + 2.05, 0.03, COL.door); door = false; }
    for (const d of [l * 0.2, l * 0.8]) face(d - 0.45, d + 0.45, top - 0.95, top - 0.5, 0.03, tone(COL.iron, 1.4));
  });
}

export function* parkSteps(group, plan, ground, materials, { shadows = true } = {}) {
  const origin = [plan.x0, 0, plan.z0], kit = () => new Mesher(origin);
  const m = { paint: kit(), metal: kit(), glass: kit(), ground: kit() }, fence = fences();
  for (const w of plan.walls ?? []) { wall(m, w, ground); yield; }
  for (const s of plan.stairs ?? []) { stair(m, s, ground); yield; }
  for (const c of plan.courts ?? []) { court(m, fence, c, ground); yield; }
  for (const h of plan.huts ?? []) if (h.kind !== 'gone') (h.kind === 'column' ? column : h.kind === 'kiosk' ? kiosk : hut)(m, h, ground);
  if (plan.play) playground(m, plan.play, ground);
  for (const [x, z] of plan.lamps) parkLamp(m, x, ground(x, z) - 0.05, z);
  yield;
  for (const b of plan.benches) bench(m, b, ground);
  yield;
  yield* meshSteps(group, m, materials, 'City park ' + plan.id, { shadows });
  const wire = fence.mesh();
  if (wire) group.add(wire);
}
