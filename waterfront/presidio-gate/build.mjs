// Geometry of the Lombard Gate (site.mjs) as flat-shaded triangles with vertex colours. Pure: no three.js, so the
// node tests read the same shapes the game draws. Every piece is placed on its baked ground height (gate.json).
import { gatePoint, wallSteps, ALONG, ACROSS, PIERS, WALLS, CANNONS, STONE, STONE_DARK, BRONZE, WOOD, IRON, SHIELD } from './site.mjs';

/** A collector of triangles in the gate frame: points are [u, y, v] and land in world [x, y, z]. */
export function mesh() {
  const pos = [], nor = [], col = [];
  const world = ([u, y, v]) => { const [x, z] = gatePoint(u, v); return [x, y, z]; };
  function tri(a, b, c, colour) {
    const A = world(a), B = world(c), C = world(b); // (the gate frame u, y, v is mirrored from x, y, z in winding terms)
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((k) => k / l);
    for (const p of [A, B, C]) { pos.push(...p); nor.push(...n); col.push(...colour); }
  }
  // (both windings drawn the same way: callers give quads counter-clockwise seen from outside)
  const quad = (a, b, c, d, colour) => { tri(a, b, c, colour); tri(a, c, d, colour); };
  /** Box centred on (u, v), from y0 up by h, half sizes hu and hv. `faces` may colour single sides. */
  function box(u, v, y0, hu, hv, h, colour, faces = {}) {
    const y1 = y0 + h, c = (k) => faces[k] ?? colour;
    const p = (su, sy, sv) => [u + su * hu, sy ? y1 : y0, v + sv * hv];
    quad(p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), c('top'));
    quad(p(-1, 0, -1), p(-1, 1, -1), p(-1, 1, 1), p(-1, 0, 1), c('north'));
    quad(p(1, 0, 1), p(1, 1, 1), p(1, 1, -1), p(1, 0, -1), c('south'));
    quad(p(1, 0, -1), p(1, 1, -1), p(-1, 1, -1), p(-1, 0, -1), c('out'));
    quad(p(-1, 0, 1), p(-1, 1, 1), p(1, 1, 1), p(1, 0, 1), c('in'));
  }
  /** A cylinder of `n` sides along the v axis from v0 to v1 (radii r0, r1) at height y and across u. */
  function barrel(u, y, v0, v1, r0, r1, n, colour, caps = true) {
    const ring = (v, r, k) => { const a = (k / n) * Math.PI * 2; return [u + Math.cos(a) * r, y + Math.sin(a) * r, v]; };
    for (let k = 0; k < n; k++) {
      quad(ring(v1, r1, k), ring(v1, r1, k + 1), ring(v0, r0, k + 1), ring(v0, r0, k), colour);
      if (caps) { tri([u, y, v0], ring(v0, r0, k), ring(v0, r0, k + 1), colour); tri([u, y, v1], ring(v1, r1, k + 1), ring(v1, r1, k), colour); }
    }
  }
  /** A wheel: a disc of `n` sides in the v-y plane at across position u, thickness t. */
  function wheel(u, y, v, r, t, colour) {
    const p = (s, k) => { const a = (k / 10) * Math.PI * 2; return [u + s * t, y + Math.sin(a) * r, v + Math.cos(a) * r]; };
    for (let k = 0; k < 10; k++) {
      tri([u + t, y, v], p(1, k), p(1, k + 1), colour); tri([u - t, y, v], p(-1, k + 1), p(-1, k), colour);
      quad(p(-1, k), p(-1, k + 1), p(1, k + 1), p(1, k), colour);
    }
  }
  return { pos, nor, col, tri, quad, box, barrel, wheel };
}

/** One pier: plinth, shaft, cornice, the carved block and its lamp post; returns the globe's centre. */
function pier(m, p, y) {
  const s = p.side, darker = STONE_DARK;
  m.box(p.u, 0, y - 0.3, p.plinth, p.plinth, 0.3 + 0.42, STONE);
  m.box(p.u, 0, y + 0.42, p.plinth - 0.05, p.plinth - 0.05, 0.08, darker);
  m.box(p.u, 0, y + 0.5, s, s, p.shaft - 0.5, STONE);
  const corniceY = y + p.shaft;
  m.box(p.u, 0, corniceY, s + 0.1, s + 0.1, 0.16, darker);
  const blockY = corniceY + 0.16, blockH = p.top - p.shaft - 0.16 - 0.14;
  m.box(p.u, 0, blockY, s - 0.04, s - 0.04, blockH, STONE);
  // carvings: a relief panel on all four faces of the block (eagle outward, Victory inward to the road, emblems)
  const r = s - 0.02, h0 = blockY + 0.08, h1 = blockY + blockH - 0.08, w = s * 0.62;
  m.quad([p.u + w, h0, -r], [p.u + w, h1, -r], [p.u - w, h1, -r], [p.u - w, h0, -r], darker);
  m.quad([p.u - w, h0, r], [p.u - w, h1, r], [p.u + w, h1, r], [p.u + w, h0, r], darker);
  const sideU = p.u < 0 ? p.u + r : p.u - r, dir = p.u < 0 ? 1 : -1;
  m.quad([sideU, h0, w * dir], [sideU, h1, w * dir], [sideU, h1, -w * dir], [sideU, h0, -w * dir], darker);
  m.box(p.u, 0, blockY + blockH, s + 0.06, s + 0.06, 0.14, darker);
  const capY = blockY + blockH + 0.14;
  m.box(p.u, 0, capY, 0.05, 0.05, 0.34, IRON);
  if (p.road) {
    // the red, white and blue Presidio shield on the shaft's outward face
    const f = -(s + 0.012), y0 = y + 1.55, y1 = y + 2.25, half = 0.26;
    m.quad([p.u + half, y1 - 0.2, f], [p.u + half, y1, f], [p.u - half, y1, f], [p.u - half, y1 - 0.2, f], SHIELD.blue);
    for (let i = 0; i < 5; i++) {
      const a = -half + (i * 2 * half) / 5, b = a + (2 * half) / 5;
      m.quad([p.u + b, y0 + 0.14, f], [p.u + b, y1 - 0.2, f], [p.u + a, y1 - 0.2, f], [p.u + a, y0 + 0.14, f], i % 2 ? SHIELD.white : SHIELD.red);
    }
    m.tri([p.u + half, y0 + 0.14, f], [p.u - half, y0 + 0.14, f], [p.u, y0 - 0.06, f], SHIELD.red);
  }
  return [p.u, capY + 0.34 + 0.17, 0];
}

function cannon(m, c, y) {
  const { u, v } = c, axle = y + 0.62;
  // carriage cheeks and trail (wood), resting on the trail end and the wheels
  for (const s of [-1, 1]) m.box(u + s * 0.26, v + 0.35, y + 0.12, 0.05, 1.05, 0.55, WOOD);
  m.box(u, v + 1.25, y, 0.28, 0.28, 0.16, WOOD);
  m.box(u, v - 0.05, axle - 0.06, 0.4, 0.06, 0.12, IRON);
  for (const s of [-1, 1]) m.wheel(u + s * 0.42, axle, v - 0.05, 0.6, 0.05, WOOD);
  // the bronze barrel, breech inside the gate line, muzzle toward the city (-v)
  const by = axle + 0.18;
  m.barrel(u, by, -0.15 + v + 0.55, v - 1.95, 0.24, 0.16, 10, BRONZE);
  m.barrel(u, by, v - 1.95, v - 2.12, 0.19, 0.19, 10, BRONZE);
  m.barrel(u, by, v + 0.4, v + 0.62, 0.13, 0.06, 8, BRONZE); // the cascabel knob
}

/** All the gate's triangles plus the globe centres (world). `ground` maps piece id to its baked height. */
export function buildGate(ground) {
  const m = mesh();
  const globes = [];
  for (const p of PIERS) {
    const [u, y, v] = pier(m, p, ground[p.id]);
    const [x, z] = gatePoint(u, v);
    globes.push([x, y, z]);
  }
  for (const w of WALLS) wallSteps(w).forEach(([a, b], i) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), y = ground[w.id][i];
    m.box((lo + hi) / 2, 0, y - 0.35, (hi - lo) / 2, w.half, w.height + 0.35, STONE);
    m.box((lo + hi) / 2, 0, y + w.height, (hi - lo) / 2 + 0.02, w.half + 0.05, 0.1, STONE_DARK);
  });
  for (const c of CANNONS) cannon(m, c, ground[c.id]);
  return { pos: m.pos, nor: m.nor, col: m.col, globes };
}

/** Collision footprints (world) of the solid parts: piers, walls and cannons. */
export function gateFootprints(ground) {
  const rect = (u0, v0, u1, v1) => [gatePoint(u0, v0), gatePoint(u1, v0), gatePoint(u1, v1), gatePoint(u0, v1)];
  const out = [];
  for (const p of PIERS) out.push({ id: p.id, footprint: rect(p.u - p.plinth, -p.plinth, p.u + p.plinth, p.plinth), baseY: ground[p.id] - 0.3, topY: ground[p.id] + p.top + 0.48 });
  for (const w of WALLS) wallSteps(w).forEach(([a, b], i) => out.push({ id: `${w.id}-${i}`, footprint: rect(Math.min(a, b), -w.half - 0.05, Math.max(a, b), w.half + 0.05), baseY: ground[w.id][i] - 0.35, topY: ground[w.id][i] + w.height + 0.1 }));
  for (const c of CANNONS) out.push({ id: c.id, footprint: rect(c.u - 0.5, c.v - 2.15, c.u + 0.5, c.v + 1.55), baseY: ground[c.id] - 0.2, topY: ground[c.id] + 1.3 });
  return out;
}
export { ALONG, ACROSS };
