// Golden Gate Park sidewalks and kerbs, dressed over the game's own raised strips (the side-street
// curbs of neighborhood-curbs.mjs, drawn by roadside.js): the car's contact is unchanged.
//
// For each strip segment inside the park (dressParkWalks, called by roadside.js for every chunk):
//  - the walk: scored concrete panels (1.5 m), a sealed expansion joint every 6 m, a precast kerb
//    band with its own joints along the road edge, a worn and uneven tone, darker edges, soil at the
//    back, leaves and dirt under the trees (the park mask). Where the park has no sidewalk on that
//    side (OpenStreetMap, walks.json) the strip top is a planted verge behind the kerb band.
//  - the kerb: its face carried down below the asphalt (no gap under it), a chamfered lit top edge,
//    a band of road grime in the gutter at its foot, closed ends where a strip stops.
//  - the verge behind: turf rising from the lawn to the back of the walk over 1.5 m, so a walker
//    never meets the old 0.3 m drop and a path that reaches the walk climbs onto it.
// Road shoulders (static, by tiles near the eye): turf from just under the asphalt edge down to the
// lawn, so lawn and paths meet every drive without a step where no strip stands (crosswalk mouths,
// junctions). Profiles: walk-profile.mjs (tested by walk-profile.spec-node.mjs).
import * as T from 'three';
import walks from './walks.json' with { type: 'json' };
import { MASK } from './mask-codec.mjs';
import { insidePolygon, nearestOnLine } from './site.mjs';
import { CURB_HEIGHT, CURB_BASE_LIFT } from '../curbs.mjs';
import { SHOULDER, VERGE, KERB, ROAD_LIFT, LAWN_LIFT, shoulderRows, vergeRows, otherRoadBelow } from './walk-profile.mjs';
import { stripUV } from '../panhandle/site.mjs';

let ctx = null;
const SIDE_CELL = 16;
let sideGrid = null;
/** Does the park have a walk along the strip whose middle is at (x, z)? (a walks.json walk-side point within 4.5 m) */
function sidewalkNear(x, z) {
  if (!sideGrid) {
    sideGrid = new Map();
    const s = walks.walkSides;
    for (let i = 0; i < s.length; i += 2) { const k = Math.floor(s[i] / SIDE_CELL) + ',' + Math.floor(s[i + 1] / SIDE_CELL); if (!sideGrid.has(k)) sideGrid.set(k, []); sideGrid.get(k).push(s[i], s[i + 1]); }
  }
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const b = sideGrid.get((Math.floor(x / SIDE_CELL) + i) + ',' + (Math.floor(z / SIDE_CELL) + j)) ?? [];
    for (let k = 0; k < b.length; k += 2) if ((b[k] - x) ** 2 + (b[k + 1] - z) ** 2 < 4.5 * 4.5) return true;
  }
  return false;
}
const inFrame = (x, z) => x > MASK.x0 && x < MASK.x1 && z > MASK.z0 && z < MASK.z1;
export const inGoldenGatePark = (x, z) => inFrame(x, z) && insidePolygon(x, z, walks.outline);
/**
 * The Panhandle's own walks (park-polish, 2026-11-30): the strips on the park side of Fell Street and
 * Oak Street and along the cross streets inside the strip, Baker to Stanyan. Every one is a walk (the
 * park has a sidewalk all round). In strip coordinates (panhandle/site.mjs): u along the park from
 * Baker, v across from the Fell centre line (Oak's centre line is near v = 103).
 */
export function inPanhandle(x, z) {
  const [u, v] = stripUV(x, z);
  return u > -12 && u < 1172 && v > 3 && v < 99;
}

/**
 * The park's ground pieces outside the patches (index.js calls it once). `makeMaterials()` returns
 * { lawn, walk, gutter } (walk-material.js), made on first use.
 */
export function setParkGround(scene, ground, makeMaterials) {
  if (ctx) return ctx.api;
  ctx = { scene, ground, lawn: null, walk: null, gutter: null, tiles: new Map(), dressed: 0 };
  ctx.materials = () => {
    if (!ctx.lawn) Object.assign(ctx, makeMaterials());
    return ctx;
  };
  ctx.api = { update: updateShoulders, info: () => ({ dressedSegments: ctx.dressed, shoulderTiles: ctx.tiles.size }) };
  return ctx.api;
}

// --- strip dressing (roadside.js hook) ---------------------------------------------------------------
/**
 * Dress the park's strip segments of one chunk mesh. Called by roadside.js with the chunk's mesh and
 * segments; adds one child mesh for the walks and faces, one for the verges, one for the gutter grime,
 * disposed with the chunk. Segments outside the park are left alone.
 */
export function dressParkWalks(mesh, segments) {
  if (!ctx || !segments?.length) return;
  const mid = (g) => [(g.a.x + g.b.x) / 2, (g.a.z + g.b.z) / 2];
  const park = segments.filter((g) => inGoldenGatePark(...mid(g)));
  const pan = segments.filter((g) => !inGoldenGatePark(...mid(g)) && inPanhandle(...mid(g)));
  if (park.length) dressRun(mesh, park, null, 'Golden Gate Park');
  if (pan.length) dressRun(mesh, pan, 1, 'Panhandle');
}
function dressRun(mesh, mine, fixedKind, label) {
  const m = ctx.materials(), { ground, gutter } = m;
  // the Panhandle lies outside the park mask: its walk has no mask, its verges are its own lawn
  const walk = fixedKind == null ? m.walk : m.walkFree ?? m.walk, lawn = fixedKind == null ? m.lawn : m.panhandleLawn ?? m.lawn;
  const W = { pos: [], attr: [], idx: [] }, V = { pos: [], idx: [] }, G = { pos: [], across: [], idx: [] };
  const ends = new Set(mine.map((g) => key(g.a))), starts = new Set(mine.map((g) => key(g.b)));
  for (const g of mine) {
    const { a, b, width } = g, len = g.len, tx = g.dx / len, tz = g.dz / len;
    const sa = a.s ?? (a.x * tx + a.z * tz), sb = b.s ?? sa + len;
    const kind = fixedKind ?? (sidewalkNear((a.x + b.x) / 2 + a.nx * 1.2, (a.z + b.z) / 2 + a.nz * 1.2) ? 1 : 0);
    const topA = a.y + CURB_HEIGHT + KERB.overlay, topB = b.y + CURB_HEIGHT + KERB.overlay;
    const backA = a.outerY + CURB_HEIGHT + KERB.overlay, backB = b.outerY + CURB_HEIGHT + KERB.overlay;
    // walk top: front edge, the chamfer, back edge
    quad(W, [a.x + a.nx * KERB.chamfer, topA, a.z + a.nz * KERB.chamfer], [b.x + b.nx * KERB.chamfer, topB, b.z + b.nz * KERB.chamfer],
      [a.x + a.nx * width, backA, a.z + a.nz * width], [b.x + b.nx * width, backB, b.z + b.nz * width],
      [sa, KERB.chamfer, kind, width], [sb, KERB.chamfer, kind, width], [sa, width, kind, width], [sb, width, kind, width]);
    // chamfered nose (lit, it faces up and out)
    const fo = -KERB.faceOut;
    quad(W, [a.x + a.nx * fo, topA - KERB.chamfer, a.z + a.nz * fo], [b.x + b.nx * fo, topB - KERB.chamfer, b.z + b.nz * fo],
      [a.x + a.nx * KERB.chamfer, topA, a.z + a.nz * KERB.chamfer], [b.x + b.nx * KERB.chamfer, topB, b.z + b.nz * KERB.chamfer],
      [sa, 0, 1, width], [sb, 0, 1, width], [sa, KERB.chamfer, 1, width], [sb, KERB.chamfer, 1, width], [-a.nx, 1, -a.nz]);
    // kerb face, carried below the asphalt
    const lowA = a.y - CURB_BASE_LIFT + ROAD_LIFT - KERB.below, lowB = b.y - CURB_BASE_LIFT + ROAD_LIFT - KERB.below;
    quad(W, [a.x + a.nx * fo, lowA, a.z + a.nz * fo], [b.x + b.nx * fo, lowB, b.z + b.nz * fo],
      [a.x + a.nx * fo, topA - KERB.chamfer, a.z + a.nz * fo], [b.x + b.nx * fo, topB - KERB.chamfer, b.z + b.nz * fo],
      [sa, 0, 2, 0], [sb, 0, 2, 0], [sa, 0, 2, 0.16], [sb, 0, 2, 0.16], [-a.nx, 0, -a.nz]);
    // gutter grime on the road at the kerb's foot
    const roadA = a.y - CURB_BASE_LIFT + ROAD_LIFT + KERB.gutterLift, roadB = b.y - CURB_BASE_LIFT + ROAD_LIFT + KERB.gutterLift;
    quadG(G, [a.x + a.nx * fo, roadA, a.z + a.nz * fo], [b.x + b.nx * fo, roadB, b.z + b.nz * fo],
      [a.x - a.nx * KERB.gutter, roadA, a.z - a.nz * KERB.gutter], [b.x - b.nx * KERB.gutter, roadB, b.z - b.nz * KERB.gutter], 0, KERB.gutter);
    // the verge behind the walk, down to the lawn
    const rowsA = vergeRows(a, width, backA, ground), rowsB = vergeRows(b, width, backB, ground);
    for (let r = 1; r < rowsA.length; r++) quad(V, rowsA[r - 1], rowsB[r - 1], rowsA[r], rowsB[r]);
    // closed ends where a run of strips stops
    if (!starts.has(key(a))) endCap(W, V, a, -1, width, topA, backA, lowA, sa, kind, ground, tx, tz, rowsA);
    if (!ends.has(key(b))) endCap(W, V, b, 1, width, topB, backB, lowB, sb, kind, ground, tx, tz, rowsB);
  }
  const add = (geo, material, name) => {
    geo.computeBoundingSphere();
    const m = new T.Mesh(geo, material); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false;
    mesh.add(m);
    mesh.geometry.addEventListener('dispose', () => geo.dispose());
  };
  add(build(W.pos, W.idx, { ggWalk: [W.attr, 4] }), walk, label + ' walks');
  add(build(V.pos, V.idx, {}), lawn, label + ' verges');
  add(build(G.pos, G.idx, { ggAcross: [G.across, 1] }), gutter, label + ' gutters');
  ctx.dressed += mine.length;
}
const key = (p) => Math.round(p.x * 20) + ',' + Math.round(p.z * 20);
const UP = [0, 1, 0];
/** Wind a triangle so its face points along `want` (three.js draws front faces only). */
function tri(B, base, i, j, k, want) {
  const P = (n) => B.pos.slice((base + n) * 3, (base + n) * 3 + 3);
  const a = P(i), b = P(j), c = P(k), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) B.idx.push(base + i, base + j, base + k); else B.idx.push(base + i, base + k, base + j);
}
function quad(B, p0, p1, p2, p3, a0, a1, a2, a3, want = UP) {
  // p0-p1 one edge (along), p2-p3 the other
  const base = B.pos.length / 3;
  B.pos.push(...p0, ...p1, ...p2, ...p3);
  if (a0) B.attr.push(...a0, ...a1, ...a2, ...a3);
  tri(B, base, 0, 2, 1, want); tri(B, base, 1, 2, 3, want);
}
function quadG(B, p0, p1, p2, p3, c0, c1) {
  const base = B.pos.length / 3;
  B.pos.push(...p0, ...p1, ...p2, ...p3); B.across.push(c0, c0, c1, c1);
  tri(B, base, 0, 2, 1, UP); tri(B, base, 1, 2, 3, UP);
}
function endCap(W, V, p, dir, width, top, back, low, s, kind, ground, tx, tz, rows) {
  // where a run of strips stops (a crosswalk, a junction): a kerb ramp down to the road over
  // KERB.ramp metres, its side faces in kerb stone, then the verge tapers into the lawn
  const nx = p.nx, nz = p.nz, L = KERB.ramp, ex = tx * dir * L, ez = tz * dir * L;
  const f = [p.x, p.z], r = [p.x + nx * width, p.z + nz * width];
  const road = low + KERB.below + 0.006, lawn = ground(r[0] + ex, r[1] + ez) + LAWN_LIFT - 0.004;
  const f2 = [f[0] + ex, Math.max(road, low + KERB.below), f[1] + ez], r2 = [r[0] + ex, Math.max(lawn, road), r[1] + ez];
  const sOut = s + dir * L;
  quad(W, [f[0], top, f[1]], [r[0], back, r[1]], f2, r2, [s, 0, kind, width], [s, width, kind, width], [sOut, 0, kind, width], [sOut, width, kind, width], UP);
  // the ramp's road side: a triangle of kerb face, its lower edge under the asphalt
  const base = W.pos.length / 3;
  W.pos.push(f[0] - nx * KERB.faceOut, top, f[1] - nz * KERB.faceOut, f[0] - nx * KERB.faceOut, low, f[1] - nz * KERB.faceOut, f2[0] - nx * KERB.faceOut, low, f2[2] - nz * KERB.faceOut);
  W.attr.push(s, 0, 2, 0.16, s, 0, 2, 0, sOut, 0, 2, 0);
  tri(W, base, 0, 1, 2, [-nx, 0, -nz]);
  // the verge tapers into the lawn past the end of the ramp
  const tx2 = tx * dir * VERGE.taper, tz2 = tz * dir * VERGE.taper;
  const tip = [r[0] + tx2, ground(r[0] + tx2, r[1] + tz2) + LAWN_LIFT - 0.004, r[1] + tz2];
  const vb = V.pos.length / 3;
  V.pos.push(...rows[0], ...rows.at(-1), ...tip, ...r2);
  tri(V, vb, 0, 1, 2, UP); tri(V, vb, 0, 2, 3, UP);
}
function build(pos, idx, attrs) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  for (const [name, [data, size]] of Object.entries(attrs)) g.setAttribute(name, new T.Float32BufferAttribute(data, size));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// --- road shoulders ---------------------------------------------------------------------------------
const TILE = 256;
let shoulderPlan = null;
function planShoulders() {
  // every drive side sampled every SHOULDER.step metres, the samples binned by tile
  const tiles = new Map();
  walks.drives.forEach((d, di) => {
    const pts = d.points, cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum.at(-1); if (!(L > 1)) return;
    const at = (s) => { let i = 1; while (i < pts.length - 1 && cum[i] < s) i++; const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; };
    for (const side of [-1, 1]) {
      const run = [];
      for (let s = 0; s <= L + 1e-6; s += Math.min(SHOULDER.step, L)) {
        const p = at(s), q0 = at(Math.max(0, s - 4)), q1 = at(Math.min(L, s + 4)), l = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) || 1;
        const nx = (-(q1[1] - q0[1]) / l) * side, nz = ((q1[0] - q0[0]) / l) * side;
        run.push({ x: p[0] + nx * d.half, z: p[1] + nz * d.half, nx, nz });
      }
      for (let i = 1; i < run.length; i++) {
        const m = run[i - 1], k = Math.floor((m.x + run[i].x) / 2 / TILE) + ',' + Math.floor((m.z + run[i].z) / 2 / TILE);
        if (!tiles.has(k)) tiles.set(k, []);
        tiles.get(k).push({ a: run[i - 1], b: run[i], drive: di });
      }
    }
  });
  return tiles;
}
function* shoulderTileSteps(list) {
  const { ground, lawn } = ctx.materials();
  const B = { pos: [], idx: [] };
  let n = 0;
  for (const { a, b, drive } of list) {
    if (++n % 8 === 0) yield;
    if (!inGoldenGatePark(a.x + a.nx * 1.5, a.z + a.nz * 1.5) && !inGoldenGatePark(b.x + b.nx * 1.5, b.z + b.nz * 1.5)) continue;
    const ra = shoulderRows(a, ground, (x, z) => otherRoadBelow(walks.drives, drive, x, z)), rb = shoulderRows(b, ground, (x, z) => otherRoadBelow(walks.drives, drive, x, z));
    for (let r = 1; r < ra.length; r++) quad(B, ra[r - 1], rb[r - 1], ra[r], rb[r]);
  }
  if (!B.idx.length) return null;
  const g = build(B.pos, B.idx, {});
  g.computeBoundingSphere();
  const m = new T.Mesh(g, lawn); m.name = 'Golden Gate Park road shoulders'; m.receiveShadow = true; m.matrixAutoUpdate = false;
  ctx.scene.add(m);
  return m;
}
/** Build the shoulder tiles near the eye (BUILD_MS a call, one after the other), show them within SHOULDER.show metres. */
const BUILD_MS = 2;
let building = null; // { k, steps }
function updateShoulders(eye) {
  if (!ctx) return;
  shoulderPlan ??= planShoulders();
  if (building) {
    const t0 = performance.now();
    do { const r = building.steps.next(); if (r.done) { ctx.tiles.set(building.k, r.value); building = null; } } while (building && performance.now() - t0 < BUILD_MS);
  }
  let next = null, nearest = SHOULDER.build;
  for (const [k, list] of shoulderPlan) {
    const [cx, cz] = k.split(',').map(Number), d = Math.hypot(Math.max(0, Math.abs(eye.x - (cx + 0.5) * TILE) - TILE / 2), Math.max(0, Math.abs(eye.z - (cz + 0.5) * TILE) - TILE / 2), Math.max(0, eye.y - 120));
    const tile = ctx.tiles.get(k);
    if (tile === undefined && d < nearest) { nearest = d; next = { k, list }; }
    if (tile) tile.visible = d < SHOULDER.show;
  }
  if (!building && next) building = { k: next.k, steps: shoulderTileSteps(next.list) };
}
