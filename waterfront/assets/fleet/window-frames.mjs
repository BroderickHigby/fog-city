// node waterfront/assets/fleet/window-frames.mjs
// Run it last, after restyle.mjs and build-waterfront-variants.mjs. It writes shapes only, so it needs no ImageMagick.
//
// The middle bodies have no black frame around the windscreen and the rear window: their paint and glass share
// one border, which jumps in steps of some 6 cm between the inner and the outer edge of that frame. A phone draws
// the race rivals with these bodies, 3 m from the camera. Here they get the frames of the near body, simplified,
// in the vertex-coloured trim (so no new draw and no picture), and the stepped border goes under them. The front wheel
// arch of the vans also has a step: its corners move onto the near body's arch. A second run changes nothing.
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const folder = new URL('../../../public/models/waterfront-fleet/', import.meta.url);
/** Each middle body and the family whose near body it follows. The electric cars have the base family's vertices in a new pose. */
export const FOLLOWS = {
  sedan: 'sedan', 'compact-hatch': 'compact-hatch', 'utility-suv': 'utility-suv', 'short-pickup': 'short-pickup',
  'cargo-van': 'cargo-van', 'cargo-van-rack': 'cargo-van-rack',
  'surf-wagon': 'utility-suv', 'service-van': 'cargo-van', 'bay-fastback': 'sedan', 'bay-crossover': 'utility-suv',
};
/** The pickup's side windows have steps too; on the other bodies the paint picture carries a clean dark edge there. */
const SIDES = new Set(['short-pickup']);
/** How far the frame stands over the middle body, which is flatter than the near one (metres). */
const LIFT = 0.008;
/** The frame may leave its near shape by this much when it is simplified (metres). */
const SLACK = 0.0012;
/** The surf wagon carries boards too: coarser frames keep it under 7,000 triangles. */
const COARSE = { 'surf-wagon': 0.005 };
/** The old border goes this far outside the near glass, and this deep (metres). */
const UNDER = 0.045, SINK = 0.018;
/** Corners of an outline closer together than this count as one, rounded (metres). */
const CORNER = 0.09;
/** The fascia's black (restyle.mjs, 0x12171c), as the trim stores it. */
const BLACK = [2, 2, 3];
const ARCH_REACH = 0.06;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const distance = (a, b) => Math.hypot(...sub(a, b));
const key = (p) => p.map((v) => Math.round(v * 1e4)).join();
const points = (prim) => {
  const pos = prim.getAttribute('POSITION');
  return Array.from({ length: pos.getCount() }, (_, i) => pos.getElement(i, []));
};

/** The pieces of the near trim that touch its glass: the window frames, each as { indices, side }. */
export function windowFrames(plastic, glass) {
  const at = points(plastic), keys = at.map(key), onGlass = new Set(points(glass).map(key));
  const up = new Map(keys.map((k) => [k, k]));
  const top = (k) => { while (up.get(k) !== k) k = up.get(k); return k; };
  const idx = plastic.getIndices().getArray(), pieces = new Map();
  for (let i = 0; i < idx.length; i += 3) for (const j of [1, 2]) up.set(top(keys[idx[i + j]]), top(keys[idx[i]]));
  for (let i = 0; i < idx.length; i += 3) {
    const name = top(keys[idx[i]]);
    if (!pieces.has(name)) pieces.set(name, { indices: [], glazed: false, x: 0 });
    const piece = pieces.get(name);
    for (let j = 0; j < 3; j++) {
      const v = idx[i + j];
      piece.indices.push(v); piece.x += at[v][0];
      piece.glazed ||= onGlass.has(keys[v]);
    }
  }
  return [...pieces.values()].filter((p) => p.glazed).map((p) => ({ indices: p.indices, side: Math.abs(p.x / p.indices.length) > 0.3 }));
}

/** One frame as its own small mesh, simplified and lifted: { positions, normals, indices }. */
export function lightFrame(plastic, indices, slack = SLACK) {
  const pos = plastic.getAttribute('POSITION'), nor = plastic.getAttribute('NORMAL');
  // Corners at one place become one vertex with the mean normal: the frame is a smooth band.
  const ids = new Map(), at = [], normals = [], shape = [];
  for (const v of indices) {
    const p = pos.getElement(v, []), k = key(p);
    if (!ids.has(k)) { ids.set(k, at.length); at.push(p); normals.push([0, 0, 0]); }
    const id = ids.get(k);
    nor.getElement(v, []).forEach((n, i) => { normals[id][i] += n; });
    shape.push(id);
  }
  const [slim] = MeshoptSimplifier.simplify(new Uint32Array(shape), new Float32Array(at.flat()), 3, 0, slack, ['ErrorAbsolute']);
  const out = { positions: [], normals: [], indices: [] }, used = new Map();
  for (const v of slim) {
    if (!used.has(v)) {
      const n = normals[v].map((c) => c / (Math.hypot(...normals[v]) || 1));
      used.set(v, used.size);
      out.positions.push(...at[v].map((c, i) => c + n[i] * LIFT)); out.normals.push(...n);
    }
    out.indices.push(used.get(v));
  }
  return out;
}

/** Add the meshes to the vertex-coloured trim. */
function addTrim(prim, frames) {
  const grow = (accessor, extra) => {
    const old = accessor.getArray(), array = new old.constructor(old.length + extra.length);
    array.set(old); array.set(extra, old.length);
    accessor.setArray(array);
  };
  for (const { positions, normals, indices } of frames) {
    const first = prim.getAttribute('POSITION').getCount();
    grow(prim.getAttribute('POSITION'), positions);
    grow(prim.getAttribute('NORMAL'), normals);
    grow(prim.getAttribute('COLOR_0'), positions.map((_, i) => BLACK[i % 3]));
    grow(prim.getIndices(), indices.map((v) => v + first));
  }
}

/** Open edges of a primitive (corners at one place count as one), as pairs of points. */
function openEdges(prim) {
  const at = points(prim), idx = prim.getIndices().getArray(), seen = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const pair = [at[idx[i + k]], at[idx[i + ((k + 1) % 3)]]], keys = pair.map(key);
      if (keys[0] === keys[1]) continue;
      const id = keys.sort().join('|');
      seen.set(id, seen.has(id) ? null : pair);
    }
  }
  return [...seen.values()].filter(Boolean);
}

/** The nearest point to `p` on a set of segments, and its distance. */
function nearest(p, segments) {
  let best = { gap: Infinity, point: p };
  for (const [a, b] of segments) {
    const ab = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
    const point = a.map((v, i) => v + ab[i] * t), gap = distance(p, point);
    if (gap < best.gap) best = { gap, point };
  }
  return best;
}

/** The closed outlines made by open edges: arrays of points in order. */
function outlines(edges) {
  const at = new Map(), place = new Map();
  for (const [a, b] of edges) {
    for (const [p, q] of [[a, b], [b, a]]) { place.set(key(p), p); at.set(key(p), [...(at.get(key(p)) ?? []), key(q)]); }
  }
  const left = new Set(at.keys()), loops = [];
  while (left.size) {
    let k = left.values().next().value;
    const loop = [];
    while (k) { left.delete(k); loop.push(place.get(k)); k = at.get(k).find((n) => left.has(n)); }
    loops.push(loop);
  }
  return loops;
}
const centre = (loop) => loop.reduce((s, p) => s.map((v, i) => v + p[i] / loop.length), [0, 0, 0]);
const unit = (v) => v.map((n) => n / (Math.hypot(...v) || 1));

/** A closed outline moved `by` metres outward, away from its centre and square to its own edges. */
function grown(loop, by) {
  const middle = centre(loop);
  return loop.map((p, i) => {
    const along = unit(sub(loop[(i + 1) % loop.length], loop.at(i - 1))), out = sub(p, middle);
    const side = unit(sub(out, along.map((n) => n * dot(out, along))));
    return p.map((v, k) => v + side[k] * by);
  });
}

/**
 * Lay the loop's vertices on the closed `target`: each to its nearest place, but the sharpest corners of the
 * target first take the nearest free vertex that keeps the order round the loop.
 */
export function layOn(loop, target) {
  const n = loop.length, starts = [];
  let length = 0;
  target.forEach((p, i) => { starts.push(length); length += distance(p, target[(i + 1) % target.length]); });
  const edges = target.map((p, i) => [p, target[(i + 1) % target.length]]);
  const hits = loop.map((p) => {
    let best = { gap: Infinity };
    edges.forEach((e, i) => { const { gap, point } = nearest(p, [e]); if (gap < best.gap) best = { gap, point, s: starts[i] + distance(e[0], point) }; });
    return best;
  });
  const turn = (d) => ((d % length) + length * 1.5) % length - length / 2; // the short way round
  if (hits.reduce((sum, h, i) => sum + turn(hits[(i + 1) % n].s - h.s), 0) < 0) return layOn([...loop].reverse(), target).reverse();
  const held = new Map(); // vertex -> place along the target
  const inOrder = (k, s) => [-1, 1].every((step) => {
    for (let j = 1; j < n; j++) {
      const other = (k + step * j + n * j) % n;
      if (held.has(other)) return turn(s - held.get(other)) * -step > 0;
    }
    return true;
  });
  const corners = target.map((point, i) => {
    const u = unit(sub(point, target.at(i - 1))), v = unit(sub(target[(i + 1) % target.length], point));
    return { s: starts[i], point, bend: Math.acos(Math.min(1, dot(u, v))) };
  }).filter((c) => c.bend > 0.1).sort((a, b) => b.bend - a.bend);
  for (const c of corners) {
    if ([...held.values()].some((s) => Math.abs(turn(s - c.s)) < CORNER)) continue;
    const pick = loop.map((p, k) => [Math.abs(turn(hits[k].s - c.s)) + 0.2 * distance(p, c.point), k])
      .filter(([d, k]) => d < 0.25 && !held.has(k)).sort((a, b) => a[0] - b[0]).find(([, k]) => inOrder(k, c.s));
    if (pick) { held.set(pick[1], c.s); hits[pick[1]].point = c.point; }
  }
  return hits.map((h) => h.point);
}

/**
 * Tuck the stepped border of paint and glass under the frames: Map(key of the old place -> new place).
 * The windscreen's and the rear window's go under the middle of the frame; a side opening (which can stand
 * for several windows of the near body) keeps its outline. All sink a little, so nothing shows through.
 */
export function borderMoves(paint, glass, nearGlass, sides) {
  const inward = new Map(), nor = paint.getAttribute('NORMAL');
  points(paint).forEach((p, i) => inward.set(key(p), nor.getElement(i, [])));
  const across = (l) => Math.abs(centre(l)[0]) < 0.2, moves = new Map();
  const targets = outlines(openEdges(nearGlass)).filter((l) => l.length > 3 && across(l));
  for (const loop of outlines(openEdges(glass)).filter((l) => l.length > 3 && (sides || across(l)))) {
    const middle = centre(loop);
    const target = across(loop) && targets.reduce((a, b) => (distance(centre(a), middle) < distance(centre(b), middle) ? a : b));
    const to = target ? layOn(loop, grown(target, UNDER)) : loop;
    loop.forEach((p, i) => {
      const n = inward.get(key(p)) ?? [0, 0, 0];
      moves.set(key(p), to[i].map((v, k) => v - n[k] * SINK));
    });
  }
  return moves;
}

/** Where the stepped corners of a wheel arch go: Map(key of the old place -> new place). `hubs`: wheel centres. */
export function archMoves(paint, nearPaint, hubs) {
  const moves = new Map(), arch = (p) => hubs.some((h) => {
    const r = Math.hypot(p[1] - h[1], p[2] - h[2]);
    return p[0] * h[0] > 0 && r > 0.3 && r < 0.52 && p[1] > h[1];
  });
  const round = openEdges(nearPaint).filter((e) => e.every(arch));
  for (const p of openEdges(paint).flat()) {
    if (!arch(p)) continue;
    const { gap, point } = nearest(p, round);
    if (gap > 0.004 && gap < ARCH_REACH) moves.set(key(p), point);
  }
  return moves;
}

/** Move every vertex that lies at an old place. */
function move(prims, moves) {
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION');
    points(prim).forEach((p, i) => { const to = moves.get(key(p)); if (to) pos.setElement(i, to); });
  }
}

/** Bring a base family's frame into the pose of `mid`, which has the vertices of `base` moved to new places. */
function repose(frame, base, mid) {
  const from = points(base), to = points(mid);
  for (let i = 0; i < frame.positions.length; i += 3) {
    const p = frame.positions.slice(i, i + 3), shift = [0, 0, 0];
    const near = from.map((q, k) => [distance(p, q), k]).sort((a, b) => a[0] - b[0]).slice(0, 6);
    let sum = 0;
    for (const [d, k] of near) { const w = 1 / (d * d + 1e-6); sum += w; sub(to[k], from[k]).forEach((v, a) => { shift[a] += v * w; }); }
    p.forEach((v, a) => { frame.positions[i + a] = v + shift[a] / sum; });
  }
  return frame;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const path = (name) => fileURLToPath(new URL(name + '.glb', folder));
  const bodies = (doc) => Object.fromEntries(doc.getRoot().listNodes()
    .filter((n) => n.getMesh() && n.getName().startsWith('body_')).map((n) => [n.getName(), n.getMesh().listPrimitives()[0]]));
  // (the electric cars come first: they are compared with their base family's middle body as restyle.mjs wrote it)
  for (const [id, base] of Object.entries(FOLLOWS).sort((a, b) => b[0].startsWith('bay-') - a[0].startsWith('bay-'))) {
    const doc = await io.read(path(id)), top = doc.getRoot().listScenes()[0].listChildren()[0];
    if (top.getExtras().fcWindowFrames) { console.log(id, 'has its frames'); continue; }
    const parts = bodies(doc), near = bodies(await io.read(path(base + '.lod0')));
    let glass = near.body_glass;
    let frames = windowFrames(near.body_plastic, near.body_glass).filter((f) => !f.side || SIDES.has(id))
      .map((f) => lightFrame(near.body_plastic, f.indices, COARSE[id]));
    if (id.startsWith('bay-')) {
      const paint = bodies(await io.read(path(base))).body_paint;
      frames = frames.map((f) => repose(f, paint, parts.body_paint));
      const posed = repose({ positions: points(glass).flat() }, paint, parts.body_paint).positions;
      glass = glass.clone().setAttribute('POSITION', glass.getAttribute('POSITION').clone().setArray(new Float32Array(posed)));
    }
    move(Object.values(parts), borderMoves(parts.body_paint, parts.body_glass, glass, SIDES.has(id)));
    addTrim(parts.body_lamp_cover, frames);
    if (id.includes('van')) {
      const hubs = doc.getRoot().listNodes().filter((n) => /^wheel_[FR][LR]$/.test(n.getName())).map((n) => n.getTranslation());
      move(Object.values(parts), archMoves(parts.body_paint, near.body_paint, hubs));
    }
    top.setExtras({ ...top.getExtras(), fcWindowFrames: true });
    await io.write(path(id), doc);
    console.log(id, frames.map((f) => f.indices.length / 3).join(' + '), 'triangles');
  }
}
