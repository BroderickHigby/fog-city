// The street itself: the brick roadway on its eight bends, the concrete kerbs and retaining walls, the planted
// ground of the beds, the clipped box hedges, the two stairways with their handrails, the Montclair Terrace mouth
// and the brick walks at the two ends. Everything stands on the hill as the game's ground gives it, lifted to the
// plane the tyres run on (site.mjs ROAD_LIFT), so a car drives on the pavers that are drawn.
import { PAT } from './materials.js';
import { rgb, tone, hash } from './mesher.js';
import {
  CENTRE, ROAD_LIFT, KERB_WIDTH, HYDE_KERB_U, LEAVENWORTH_KERB_U, BLOCK_U0, BLOCK_U1, STAIR_NORTH, STAIR_SOUTH, MONTCLAIR, MONTCLAIR_STAIR_GAP,
  fromUV, halfWidthAt, northEdge, southEdge, bedSpan, bedLift, montclairSpan, montclairA, montclairB, BOLLARDS, BOLLARD_R, END_WALLS,
} from './site.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export const COL = Object.freeze({
  paver: [0.31, 0.078, 0.055], concrete: rgb('#b7b2a7'), concreteDark: rgb('#9c978c'), tread: rgb('#bdb8ad'),
  mulch: [0.13, 0.22, 0.08], hedge: rgb('#4a6f36'), hedgeTop: rgb('#64893f'), asphalt: rgb('#4a4b4d'), rail: rgb('#17191b'), post: rgb('#23382f'), band: rgb('#d9d4c4'),
  ivy: rgb('#3f5f2e'), walk: [0.31, 0.078, 0.055],
});

/** What the builders share: the world point of a street position, `lift` metres over the tyre plane. */
export function makeFrame(ground) {
  const P = (u, v, lift = 0) => { const [x, z] = fromUV(u, v); return [x, ground(x, z) + ROAD_LIFT + lift, z]; };
  return { P, ground };
}

/** Height of the planted ground over the tyre plane at a bed's edge (the top of the kerb or wall there). */
function kerbTop(side, u, v) {
  if (u < BLOCK_U0 || u > BLOCK_U1) return 0;
  if (side > 0 && u > MONTCLAIR.road[0] && u < MONTCLAIR.road[1]) return 0; // the Montclair mouth is flush
  return bedLift(side, u, v);
}

/** The roadway: a ribbon five points wide, pattern coordinates along each course of pavers. */
function roadway(m, { P }) {
  const rows = [-1, -0.5, 0, 0.5, 1];
  let theta0 = null, prev = null;
  for (const p of CENTRE) {
    if (p.u < HYDE_KERB_U - 0.05 || p.u > LEAVENWORTH_KERB_U + 0.05) continue;
    const half = halfWidthAt(p.s), theta = Math.atan2(p.dv, p.du);
    if (theta0 === null) theta0 = theta;
    const cur = rows.map((r) => { const d = r * half; return { pt: P(p.u - p.dv * d, p.v + p.du * d), uv: [p.s - d * (theta - theta0), d] }; });
    if (prev) for (let k = 0; k < rows.length - 1; k++) m.paving.quad(prev[k].pt, cur[k].pt, cur[k + 1].pt, prev[k + 1].pt, COL.paver, PAT.paver, [prev[k].uv, cur[k].uv, cur[k + 1].uv, prev[k + 1].uv]);
    prev = cur;
  }
}

/** The kerb on both roadway edges: its face from the pavers up to the planted ground, and its top. */
function kerbs(m, { P }) {
  for (const side of [1, -1]) {
    let prev = null;
    for (const p of CENTRE) {
      if (p.u < BLOCK_U0 - 0.6 || p.u > BLOCK_U1 + 0.6) { prev = null; continue; }
      const half = halfWidthAt(p.s), d0 = side * half, d1 = side * (half + KERB_WIDTH);
      const eu = p.u - p.dv * d0, ev = p.v + p.du * d0, ou = p.u - p.dv * d1, ov = p.v + p.du * d1;
      const top = kerbTop(side, ou, ov);
      const cur = { foot: P(eu, ev), in: P(eu, ev, top), out: P(ou, ov, top), top, s: p.s };
      if (prev && (prev.top > 0.01 || cur.top > 0.01)) {
        const toRoad = fromUVd(p.dv * side, -p.du * side);
        m.stone.quadFacing(prev.foot, cur.foot, cur.in, prev.in, COL.concrete, [toRoad[0], 0, toRoad[1]], PAT.concrete, [[prev.s, 0], [cur.s, 0], [cur.s, cur.top], [prev.s, prev.top]]);
        m.stone.quadFacing(prev.in, cur.in, cur.out, prev.out, tone(COL.concrete, 1.06), [0, 1, 0], PAT.concrete);
      }
      prev = cur;
    }
  }
}

/** The planted ground of the two strips, and the low kerb between each strip and its stairway. */
function beds(m, { P }) {
  const STEP = 0.5, K = 4;
  for (const side of [1, -1]) {
    let prev = null;
    for (let u = BLOCK_U0; u <= BLOCK_U1 + 1e-6; u += STEP) {
      const span = bedSpan(side, u);
      if (!span) { prev = null; continue; }
      const cur = [];
      for (let k = 0; k <= K; k++) { const v = span[0] + (span[1] - span[0]) * k / K; const pt = P(u, v, bedLift(side, u, v)); cur.push({ pt, uv: [pt[0], pt[2]] }); }
      if (prev) for (let k = 0; k < K; k++) m.planting.quad(prev[k].pt, cur[k].pt, cur[k + 1].pt, prev[k + 1].pt, COL.mulch, PAT.mulch, [prev[k].uv, cur[k].uv, cur[k + 1].uv, prev[k + 1].uv]);
      prev = cur;
    }
    // the kerb beside the stairway: 12 cm of concrete, a hand over the planted ground
    const [a, b] = side > 0 ? [STAIR_NORTH[0] - 0.12, STAIR_NORTH[0]] : [STAIR_SOUTH[1], STAIR_SOUTH[1] + 0.12];
    const bedV = side > 0 ? a : b, stairV = side > 0 ? b : a;
    let last = null;
    for (let u = BLOCK_U0; u <= BLOCK_U1 + 1e-6; u += 1) {
      if (side > 0 && u > MONTCLAIR_STAIR_GAP[0] && u < MONTCLAIR_STAIR_GAP[1]) { last = null; continue; }
      const lift = (bedSpan(side, u) ? bedLift(side, u, bedV) : 0.15) + 0.07;
      const cur = { bedTop: P(u, bedV, lift), stairTop: P(u, stairV, lift), stairFoot: P(u, stairV, -0.2), bedFoot: P(u, bedV, -0.05) };
      if (last) {
        m.stone.quadFacing(last.bedTop, cur.bedTop, cur.stairTop, last.stairTop, tone(COL.concrete, 1.05), [0, 1, 0], PAT.concrete);
        m.stone.quadFacing(last.stairFoot, cur.stairFoot, cur.stairTop, last.stairTop, COL.concrete, [NORTHX * side, 0, NORTHZ * side], PAT.concrete);
        m.stone.quadFacing(last.bedFoot, cur.bedFoot, cur.bedTop, last.bedTop, COL.concrete, [-NORTHX * side, 0, -NORTHZ * side], PAT.concrete);
      }
      last = cur;
    }
  }
}
const [NORTHX, NORTHZ] = (() => { const a = fromUV(0, 0), b = fromUV(0, 1); return [b[0] - a[0], b[1] - a[1]]; })();

/** A clipped hedge along a line of {u, v, lift} points: a rounded box section, leaf pattern along and round it. */
export function hedge(m, { P }, line, width, height, col = COL.hedge) {
  if (line.length < 2) return;
  const section = [[-0.5, 0], [-0.5, 0.78], [-0.34, 1], [0.34, 1], [0.5, 0.78], [0.5, 0]];
  const girth = [0]; for (let k = 1; k < section.length; k++) girth.push(girth[k - 1] + Math.hypot((section[k][0] - section[k - 1][0]) * width, (section[k][1] - section[k - 1][1]) * height));
  let prev = null, along = 0;
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    let du = b.u - a.u, dv = b.v - a.v; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    if (i) along += Math.hypot(p.u - line[i - 1].u, p.v - line[i - 1].v);
    // taper the two ends into the ground
    const end = Math.min(1, Math.min(i, line.length - 1 - i) / 2 + 0.35), w = width * (0.6 + 0.4 * end), h = height * end;
    const ring = section.map(([x, y], k) => ({ pt: P(p.u - dv * x * w, p.v + du * x * w, (p.lift ?? 0) + y * h - (y === 0 ? 0.08 : 0)), uv: [along, girth[k]], top: y > 0.9 }));
    if (prev) for (let k = 0; k < section.length - 1; k++) {
      const shade = k === 2 ? COL.hedgeTop : tone(col, k === 0 || k === 4 ? 0.85 : 0.95);
      // each face of the section looks away from the hedge's middle line
      const sx = (section[k][0] + section[k + 1][0]) / 2, sy = (section[k][1] + section[k + 1][1]) / 2 - 0.45;
      const o = fromUVd(-dv * sx, du * sx);
      m.planting.quadFacing(prev[k].pt, ring[k].pt, ring[k + 1].pt, prev[k + 1].pt, shade, [o[0], Math.max(0, sy) * 0.6 + (k === 2 ? 1 : 0), o[1]], PAT.hedge, [prev[k].uv, ring[k].uv, ring[k + 1].uv, prev[k + 1].uv]);
    }
    prev = ring;
  });
}

/**
 * The hedges: inside the kerb along both roadway edges, and along the stairways, wherever the bed has room.
 * [{ line: [{u, v, lift}], width, height }]
 */
export function hedgeRuns() {
  const out = [];
  for (const side of [1, -1]) {
    let run = [];
    const flush = (width, height) => { if (run.length > 2) out.push({ line: run, width, height }); run = []; };
    for (const p of CENTRE) {
      if (p.u < BLOCK_U0 + 0.6 || p.u > BLOCK_U1 - 0.4) { flush(0.5, 0.55); continue; }
      const d = side * (halfWidthAt(p.s) + KERB_WIDTH + 0.38), u = p.u - p.dv * d, v = p.v + p.du * d;
      const span = bedSpan(side, u);
      // room for the hedge and at least a hand of bed behind it, and not across the Montclair mouth
      const room = span && v > span[0] + 0.2 && v < span[1] - 0.2 && !(side > 0 && u > MONTCLAIR.road[0] - 0.4 && u < MONTCLAIR.gap[1] && montclairSpan(u) && v > montclairSpan(u)[0] - 0.4);
      if (!room) { flush(0.5, 0.55); continue; }
      if (run.length && Math.hypot(u - run[run.length - 1].u, v - run[run.length - 1].v) < 0.28) continue;
      run.push({ u, v, lift: bedLift(side, u, v) });
    }
    flush(0.5, 0.55);
    // along the stairway
    const v = side > 0 ? STAIR_NORTH[0] - 0.12 - 0.26 : STAIR_SOUTH[1] + 0.12 + 0.26;
    for (let u = BLOCK_U0 + 0.4; u < BLOCK_U1 - 0.4; u += 1.5) {
      const span = bedSpan(side, u), wide = span && span[1] - span[0] > 2.3 && !(side > 0 && u > MONTCLAIR_STAIR_GAP[0] - 3.5 && u < MONTCLAIR_STAIR_GAP[1] + 1);
      if (!wide) { flush(0.46, 0.62); continue; }
      run.push({ u, v, lift: bedLift(side, u, v) });
    }
    flush(0.46, 0.62);
  }
  return out;
}

const TREAD = 0.5;
const railV = (side) => (side > 0 ? STAIR_NORTH[0] + 0.07 : STAIR_SOUTH[1] - 0.07);
const treadCount = Math.floor((BLOCK_U1 - BLOCK_U0) / TREAD);
/** Does tread k carry a post of the handrail? */
const railAt = (side, k) => k % 4 === 0 && !(side > 0 && BLOCK_U0 + (k + 1) * TREAD > MONTCLAIR_STAIR_GAP[0] && BLOCK_U0 + k * TREAD < MONTCLAIR_STAIR_GAP[1]);
/** The posts of the two handrails: [{u, v}]. */
export function railPosts() {
  const out = [];
  for (const side of [1, -1]) for (let k = 0; k < treadCount; k++) if (railAt(side, k)) out.push({ u: BLOCK_U0 + (k + 0.5) * TREAD, v: railV(side) });
  return out;
}

/** The stairways: 50 cm treads down the hill (about 250 a side, as on the real street), skirts, and a handrail. */
function stairs(m, { P }) {
  const T = TREAD;
  for (const [side, [a, b]] of [[1, STAIR_NORTH], [-1, STAIR_SOUTH]]) {
    const rv = railV(side), n = treadCount;
    let rail = [];
    const flushRail = () => {
      for (let i = 0; i + 1 < rail.length; i++) {
        const p = rail[i], q = rail[i + 1];
        m.metal.tube([p[0], p[1] + 0.95, p[2]], [q[0], q[1] + 0.95, q[2]], 0.024, COL.rail, 5);
        m.metal.tube([p[0], p[1] + 0.5, p[2]], [q[0], q[1] + 0.5, q[2]], 0.016, COL.rail, 4);
      }
      for (const p of rail) m.metal.tube([p[0], p[1] - 0.1, p[2]], [p[0], p[1] + 0.95, p[2]], 0.02, COL.rail, 4);
      rail = [];
    };
    for (let k = 0; k < n; k++) {
      const u0 = BLOCK_U0 + k * T, u1 = u0 + T;
      if (side > 0 && u1 > MONTCLAIR_STAIR_GAP[0] && u0 < MONTCLAIR_STAIR_GAP[1]) { flushRail(); continue; }
      // a tread is level along the hill at the height of its lower end
      const lift = 0.03;
      const A0 = P(u1, a, lift), B0 = P(u1, b, lift);
      const A = P(u0, a), Bq = P(u0, b);
      const p00 = [A[0], A0[1], A[2]], p01 = [Bq[0], B0[1], Bq[2]];
      m.stone.quadFacing(p00, A0, B0, p01, k % 2 ? COL.tread : tone(COL.tread, 0.97), [0, 1, 0], PAT.concrete, null);
      // the riser down to the next tread
      const A1 = P(u1 + T, a, lift), B1 = P(u1 + T, b, lift);
      const drop = Math.max(0.02, Math.max(A0[1] - A1[1], B0[1] - B1[1]));
      m.stone.quadFacing([A0[0], A0[1] - drop - 0.02, A0[2]], [B0[0], B0[1] - drop - 0.02, B0[2]], B0, A0, tone(COL.concreteDark, 0.92), [fromUV(1, 0)[0] - fromUV(0, 0)[0], 0, fromUV(1, 0)[1] - fromUV(0, 0)[1]], PAT.concrete);
      // skirts on both sides
      for (const [q0, q1, dir] of [[p00, A0, -1], [p01, B0, 1]]) m.stone.quadFacing([q0[0], q0[1] - 0.45, q0[2]], [q1[0], q1[1] - 0.45, q1[2]], q1, q0, COL.concreteDark, [NORTHX * dir, 0, NORTHZ * dir], PAT.concrete);
      if (railAt(side, k)) rail.push(P(u0 + T / 2, rv, lift + (P(u1, rv, lift)[1] - P(u0 + T / 2, rv, lift)[1])));
    }
    flushRail();
  }
}

/** Montclair Terrace's mouth: asphalt from the roadway edge to the gap between the houses, and its concrete walk. */
function montclair(m, { P }) {
  let prev = null;
  const K = 4;
  for (let u = MONTCLAIR.road[0]; u <= MONTCLAIR.gap[1] + 1e-6; u += 0.6) {
    const span = montclairSpan(Math.min(MONTCLAIR.gap[1] - 0.02, Math.max(MONTCLAIR.road[0] + 0.02, u)));
    if (!span) { prev = null; continue; }
    const cur = [];
    for (let k = 0; k <= K; k++) { const pt = P(u, span[0] + (span[1] + 1.6 * Math.min(1, Math.max(0, (u - MONTCLAIR.gap[0]) / 1.5)) * (span[1] >= MONTCLAIR.v - 0.01 ? 1 : 0) - span[0]) * k / K, 0.005); cur.push({ pt, uv: [pt[0], pt[2]] }); }
    if (prev) for (let k = 0; k < K; k++) m.paving.quad(prev[k].pt, cur[k].pt, cur[k + 1].pt, prev[k + 1].pt, COL.asphalt, PAT.asphalt, [prev[k].uv, cur[k].uv, cur[k + 1].uv, prev[k + 1].uv]);
    prev = cur;
  }
  // kerbs along the mouth's two sides
  for (const [u0, u1, fn, dir] of [[MONTCLAIR.road[0], MONTCLAIR.gap[0], montclairA, -1], [MONTCLAIR.road[1], MONTCLAIR.gap[1], montclairB, 1]]) {
    let last = null;
    for (let i = 0; i <= 8; i++) {
      const u = u0 + (u1 - u0) * i / 8, v = fn(u), w = dir * KERB_WIDTH;
      const cur = { foot: P(u, v), in: P(u, v, 0.15), out: P(u + w, v, 0.15), back: P(u + w, v, -0.1) };
      if (last) {
        m.stone.quadFacing(last.foot, cur.foot, cur.in, last.in, COL.concrete, [-dir * fromUVd(1, 0)[0], 0, -dir * fromUVd(1, 0)[1]], PAT.concrete);
        m.stone.quadFacing(last.in, cur.in, cur.out, last.out, tone(COL.concrete, 1.06), [0, 1, 0], PAT.concrete);
        m.stone.quadFacing(last.back, cur.back, cur.out, last.out, COL.concrete, [dir * fromUVd(1, 0)[0], 0, dir * fromUVd(1, 0)[1]], PAT.concrete);
      }
      last = cur;
    }
  }
}
const fromUVd = (du, dv) => { const a = fromUV(0, 0), b = fromUV(du, dv); return [b[0] - a[0], b[1] - a[1]]; };

/**
 * The ground beside the stairways up to the house fronts (planting and paving), and the brick walks at the two
 * ends where the street meets Hyde and Leavenworth.
 */
function margins(m, { P }, frontLine) {
  // the house side of the stairs: where a house stands back, a brick garden wall with a tall hedge and shrubs
  // behind it on raised ground; where it stands at the stairs, a strip of paving
  for (const side of [1, -1]) {
    const edge = side > 0 ? STAIR_NORTH[1] : STAIR_SOUTH[0], open = side > 0 ? 19.5 : -15.5;
    let prev = null, run = [];
    const flush = () => { if (run.length > 2) hedge(m, { P }, run, 0.7, 1.15, rgb('#3e6a30')); run = []; };
    for (let u = BLOCK_U0; u <= BLOCK_U1 + 1e-6; u += 1) {
      if (side > 0 && u > MONTCLAIR.gap[0] - 0.3 && u < MONTCLAIR.gap[1] + 0.3) { prev = null; flush(); continue; }
      const line = frontLine?.(side, u) ?? open, depth = Math.min(9.5, Math.abs(line - edge)), garden = depth > 1.7;
      const lift = garden ? 0.72 : 0.05, far = edge + side * (depth + 0.4);
      const cur = { garden, lift, a: P(u, edge + side * (garden ? 0.3 : 0), lift), b: P(u, far, lift), foot: P(u, edge, 0.02), top: P(u, edge, 0.84), back: P(u, edge + side * 0.3, 0.84) };
      if (prev && prev.garden === garden) {
        const col = garden ? COL.ivy : COL.concrete, pat = garden ? PAT.ivy : PAT.concrete, key = garden ? m.planting : m.stone;
        key.quadFacing(prev.a, cur.a, cur.b, prev.b, col, [0, 1, 0], pat, [[prev.a[0], prev.a[2]], [cur.a[0], cur.a[2]], [cur.b[0], cur.b[2]], [prev.b[0], prev.b[2]]]);
        if (garden) {
          m.wall.quadFacing(prev.foot, cur.foot, cur.top, prev.top, rgb('#8a4f3d'), [-side * NORTHX, 0, -side * NORTHZ], PAT.brick);
          m.stone.quadFacing(prev.top, cur.top, cur.back, prev.back, tone(COL.concrete, 1.05), [0, 1, 0], PAT.concrete);
        }
      }
      if (garden) {
        run.push({ u, v: edge + side * 0.75, lift: lift });
        // a shrub now and then in the deeper gardens
        if (depth > 3.6 && hash(u, side, 7) < 0.4) {
          const r = 0.7 + 0.7 * hash(u, side, 8), v = edge + side * (1.9 + (depth - 2.6) * hash(u, side, 9)), bloom = hash(u, side, 10);
          const at = P(u + hash(u, side, 11) - 0.5, v, lift + r * 0.55);
          (m.blobs ??= []).push({ p: at, s: [r, r * 0.8, r], c: bloom < 0.12 ? '#d9a9bd' : bloom < 0.2 ? '#ece6da' : bloom < 0.6 ? '#3f6b2f' : '#4f7a35', k: 0.8 + 0.4 * hash(u, side, 12) });
        }
      } else flush();
      prev = cur;
    }
    flush();
  }
  // the brick walks at the ends: from the cross street's kerb to the block, either side of the roadway mouth
  for (const [u0, u1] of [[HYDE_KERB_U, BLOCK_U0], [BLOCK_U1, LEAVENWORTH_KERB_U]]) {
    const n = 5;
    for (const side of [1, -1]) {
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const u = u0 + (u1 - u0) * i / n;
        const edge = side > 0 ? northEdge(u) : southEdge(u), far = side > 0 ? STAIR_NORTH[1] + 0.3 : STAIR_SOUTH[0] - 0.3;
        const cur = [edge, (edge + far) / 2, far].map((v) => { const pt = P(u, v, 0.165); return { pt, uv: [pt[0], pt[2]] }; });
        cur.foot = P(u, edge, 0);
        if (prev) {
          for (let k = 0; k < 2; k++) m.paving.quadFacing(prev[k].pt, cur[k].pt, cur[k + 1].pt, prev[k + 1].pt, COL.walk, [0, 1, 0], PAT.herringbone, [prev[k].uv, cur[k].uv, cur[k + 1].uv, prev[k + 1].uv]);
          m.stone.quadFacing(prev.foot, cur.foot, cur[0].pt, prev[0].pt, COL.concrete, [-side * NORTHX, 0, -side * NORTHZ], PAT.concrete);
        }
        prev = cur;
      }
    }
  }
}

/** The posts that keep cars off the walks at the two ends, and the brick walls at the gardens' open ends. */
function closures(m, { P }) {
  const r = BOLLARD_R;
  for (const [u, v] of BOLLARDS) {
    const [x, y, z] = P(u, v, 0.15);
    m.metal.lathe(x, z, [[r * 1.35, y], [r * 1.35, y + 0.07], [r, y + 0.13], [r, y + 0.78]], COL.post, 12);
    m.metal.lathe(x, z, [[r * 1.02, y + 0.62], [r * 1.02, y + 0.7]], COL.band, 12);
    m.metal.lathe(x, z, [[r, y + 0.78], [r * 1.2, y + 0.81], [r * 1.2, y + 0.85], [r * 0.85, y + 0.92], [r * 0.3, y + 0.95]], COL.post, 12);
  }
  for (const [[u0, v0], [u1, v1]] of END_WALLS) {
    const l = Math.hypot(u1 - u0, v1 - v0), n = Math.ceil(l / 1.2), nu = -(v1 - v0) / l * 0.14, nv = (u1 - u0) / l * 0.14;
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const u = u0 + (u1 - u0) * i / n, v = v0 + (v1 - v0) * i / n;
      const cur = [[1, -0.3], [1, 1.25], [-1, 1.25], [-1, -0.3]].map(([k, h]) => P(u + nu * k, v + nv * k, h));
      if (prev) [[0, 1, 1], [3, 2, -1]].forEach(([a, b, k]) => { const o = fromUVd(nu * k, nv * k); m.wall.quadFacing(prev[a], cur[a], cur[b], prev[b], rgb('#8a4f3d'), [o[0], 0, o[1]], PAT.brick); });
      if (prev) m.stone.quadFacing(prev[1], cur[1], cur[2], prev[2], tone(COL.concrete, 1.05), [0, 1, 0], PAT.concrete);
      if (i === 0 || i === n) { const o = fromUVd(i ? u1 - u0 : u0 - u1, i ? v1 - v0 : v0 - v1); m.wall.quadFacing(...cur, rgb('#8a4f3d'), [o[0], 0, o[1]], PAT.brick); }
      prev = cur;
    }
  }
}

/** Build the street into the meshers m = { paving, stone, planting, metal }. */
export function* streetSteps(m, ground, { frontLine = null } = {}) {
  const frame = makeFrame(ground);
  roadway(m, frame);
  yield;
  kerbs(m, frame);
  yield;
  beds(m, frame);
  yield;
  for (const h of hedgeRuns()) hedge(m, frame, h.line, h.width, h.height);
  yield;
  stairs(m, frame);
  yield;
  montclair(m, frame);
  yield;
  margins(m, frame, frontLine);
  yield;
  closures(m, frame);
  return frame;
}
/** buildStreet, all its steps at once. */
export function buildStreet(...args) { return runSteps(streetSteps(...args)); }

/** The far tier of the street: the roadway, the beds as two flowered strips, the stairs. A few hundred triangles. */
export function buildStreetFar(m, ground) {
  const { P } = makeFrame(ground);
  let prev = null;
  CENTRE.forEach((p, i) => {
    if (p.u < HYDE_KERB_U || p.u > LEAVENWORTH_KERB_U || (i % 3 && p.k !== 0 && i % 2)) return;
    const half = halfWidthAt(p.s), cur = [-1, 1].map((r) => P(p.u - p.dv * r * half, p.v + p.du * r * half, 0.35));
    if (prev) m.far.quadFacing(prev[0], cur[0], cur[1], prev[1], COL.paver, [0, 1, 0]);
    prev = cur;
  });
  for (const side of [1, -1]) {
    let last = null;
    for (let u = BLOCK_U0; u <= BLOCK_U1; u += 2.5) {
      const span = bedSpan(side, u);
      if (!span || span[1] - span[0] < 0.5) { last = null; continue; }
      const r = hash(u, side), flower = r < 0.4 ? rgb('#c9a3b8') : r < 0.7 ? rgb('#d8d2c6') : rgb('#6f9a52');
      const cur = [P(u, span[0], 0.6), P(u, span[1], 0.6)];
      if (last) m.far.quadFacing(last[0], cur[0], cur[1], last[1], tone(rgb('#5d8f47'), 1, flower, 0.55), [0, 1, 0]);
      last = cur;
    }
    const [a, b] = side > 0 ? STAIR_NORTH : STAIR_SOUTH;
    for (let u = BLOCK_U0; u < BLOCK_U1 - 1; u += 21.2) m.far.quadFacing(P(u, a, 0.2), P(u + 21.2, a, 0.2), P(u + 21.2, b, 0.2), P(u, b, 0.2), COL.concrete, [0, 1, 0]);
  }
}
