#!/usr/bin/env node
// Fits the streets between their buildings: node scripts/assets/street-fit-widths.mjs [--check]
//
// The road graph gives every street of a class the same carriageway (residential 11 m, one-way arterial
// 14.7 m, ...), so a narrow street was drawn over the fronts of its houses, and some surveyed lines run
// beside the middle of their street. For each street where a building of the finished city reaches past
// the curb line, this takes the free room on both sides of the center line (every 2 m) and gives the
// street the width that leaves a sidewalk. Where its lanes need it, the line moves sideways between its
// two nodes. The nodes stay.
//
// Written: public/tiles/sf/street-fits.json, the changed records over the survey's street tables
// (waterfront/street-fixes/street-fits.mjs puts them in): the streets, and at their junctions the paint, signals,
// stop signs and street signs, by the pipeline's own functions. The survey's files stay as the pipeline wrote them.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeJunction } from '../../pipeline/build-street-detail.ts';
import { buildFurniture, offStreet, streetIndex } from '../../pipeline/lib/street-furniture.ts';
import { buildMarkings } from '../../pipeline/lib/street-markings.ts';
import { POST_OFFSET_M, cornerClearance, cornerSpot } from '../../pipeline/lib/street-signs.ts';
import { blocksBand, groundHeight, nearbyBuildings, pointInPolygon } from '../../src/sim/world.ts';
import { REPLACED_JUNCTIONS as PRESIDIO } from '../../waterfront/presidio/street-detail.mjs';
import { createHydrantSpot } from '../../waterfront/street-fixes/hydrant-spots.mjs';
import { createJunctionTop } from '../../waterfront/street-fixes/paving-height.mjs';
import { useStations } from '../../waterfront/road-level/index.mjs';
import { FITS_FILE } from '../../waterfront/street-fixes/street-fits.mjs';
import { WIDTH_FIXES } from '../../waterfront/street-fixes/street-widths.mjs';
import { loadCity, objectsInLanes, solidsInLanes, streetsOf } from '../qa/waterfront/route-audit/city-lanes.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const text = (f) => fs.readFileSync(new URL(f, dir), 'utf8');
const r1 = (v) => Math.floor(v * 10 + 1e-6) / 10, r2 = (v) => Math.round(v * 100) / 100;

/** Sidewalk to leave on the narrower side: as much as fits of `best`, at least `least`, metres. */
export const SIDEWALK_M = Object.freeze({ best: 2, least: 0.6 });
/** The narrowest lane of a street with 1, 2, or more lanes, metres (two lanes under 5 m carry no traffic: src/sim/roads.ts). */
export const laneWidth = (lanes) => (lanes === 1 ? 3 : lanes === 2 ? 2.5 : 2.7);
/** The least room between two walls that a street is drawn in, metres. */
export const ALLEY_M = 2.8;
/** A street moves sideways at most this far (for more than its bare lanes only EASY_SHIFT_M), and joins its unmoved ends over TAPER_M. */
export const MOST_SHIFT_M = 5, EASY_SHIFT_M = 1.5, TAPER_M = 9;
const REACH_M = 16, EVERY_M = 2;
/** Streets with a repair of their own: Bay Street and Marine Drive (street-widths.mjs), the upper Great Highway, the Presidio's gate at Mason Street. */
const OWN = (e) => WIDTH_FIXES.some((f) => f.id === e.id) || /^c643[1-6][12]0[1-9]$/.test(e.id) || PRESIDIO[e.a] || PRESIDIO[e.b];

/** Crossings the survey put in the wrong place, [x, z]: Kearny at Hardie (the two ends of Hardie Place were swapped), Crescent at Gates, Everson at Digby (both), Elk at Chenery. */
export const NODES = Object.freeze({
  n24723000: [-901.4, 578.71], n50228000: [-883.95, 575.91], n21053000: [-1815.3, 6741.5], n21950000: [-3331.5, 6343], n33494000: [-3457, 6177.4],
  n22268000: [-4064, 6628],
});
/** Everson Street's points run from its other end. */
const REVERSED = new Set(['c5354000']);
/** Tunnels: the survey's line lies on the hill, over the houses. No street is drawn or driven there. The Broadway Tunnel, and the one under the Golden Gate Bridge's toll plaza. */
export const TUNNELS = new Set(['c3186101', 'c3186201', 'c19939000']);

/**
 * Free room from the centre line to the first building, {left, right}: the least along the street. With
 * `past`, the places where the line itself runs into a building do not count (a survey line that ends in a house).
 */
export function roomBeside(world, e, past = false) {
  let left = REACH_M, right = REACH_M;
  for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az);
    if (!l) continue;
    const tx = (bx - ax) / l, tz = (bz - az) / l;
    for (let t = Math.min(1, l / 2); t < l; t += EVERY_M) {
      const cx = ax + tx * t, cz = az + tz * t, y = groundHeight(world, cx, cz);
      let l0 = left, r0 = right, inside = false;
      for (const q of nearbyBuildings(world, cx, cz, REACH_M)) {
        // Where the line square to the street cuts the footprint: d metres to the right of the centre line.
        const cuts = [], f = q.footprint;
        for (let k = 0, j = f.length - 1; k < f.length; j = k++) {
          const u0 = (f[j][0] - cx) * tx + (f[j][1] - cz) * tz, u1 = (f[k][0] - cx) * tx + (f[k][1] - cz) * tz;
          if (u0 > 0 === u1 > 0) continue;
          const v0 = (f[j][1] - cz) * tx - (f[j][0] - cx) * tz, v1 = (f[k][1] - cz) * tx - (f[k][0] - cx) * tz;
          cuts.push(v0 + (v1 - v0) * u0 / (u0 - u1));
        }
        if (!cuts.length || !blocksBand(q, y + 0.15, y + 1.65)) continue;
        if (pointInPolygon(cx, cz, f)) { inside = true; break; }
        for (const d of cuts) { if (d >= 0) r0 = Math.min(r0, d); else l0 = Math.min(l0, -d); }
      }
      if (inside && !past) return { left: 0, right: 0 };
      if (!inside) { left = l0; right = r0; }
    }
  }
  return { left, right };
}

/**
 * The carriageway for this room: {widthM, shift (metres to the right)}, or null when it is not to change or
 * its lanes do not fit. The street moves only when its lanes need it, and only as far as they need.
 */
export function fitted({ left, right }, lanes, widthM) {
  const least = Math.min(widthM, lanes * laneWidth(lanes)), room = Math.min(left, right), all = left + right, { best, least: thin } = SIDEWALK_M;
  if (2 * (room - thin) >= least) {
    const w = r1(Math.min(widthM, Math.max(least, 2 * (room - best))));
    return w < widthM ? { widthM: w, shift: 0 } : null;
  }
  // (an alley between two walls: what fits, for one car)
  if (all < least + 0.2 && (lanes > 2 || all < ALLEY_M)) return null;
  const w = r1(Math.min(widthM, all - 0.2, Math.max(least, Math.min(all - 2 * best, 2 * (room + EASY_SHIFT_M - best))))), walk = Math.min(best, (all - w) / 2), shift = r2(w / 2 + walk - room);
  return shift <= MOST_SHIFT_M ? { widthM: w, shift: left < right ? shift : -shift } : null;
}

/** A dead end stops in front of the wall that closes it: the line without its last metres (at most 9) inside a building. `ends`: which ends, [first, last]. */
export function shortened(world, points, ends, half) {
  const free = (x, z, nx, nz) => { const y = groundHeight(world, x, z), near = nearbyBuildings(world, x, z, half + 1); return [-half, -half / 2, 0, half / 2, half].every((o) => !near.some((b) => pointInPolygon(x + nx * o, z + nz * o, b.footprint) && blocksBand(b, y + 0.15, y + 1.65))); };
  let out = points;
  for (const last of [false, true]) {
    if (!ends[last ? 1 : 0]) continue;
    const p = last ? [...out].reverse() : out, [a, b] = p, l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
    let t = 0;
    while (t <= 9 && t < l - 4 && !free(a[0] + tx * t, a[1] + tz * t, -tz, tx)) t += 0.5;
    if (!t || t > 9 || t >= l - 4) continue;
    const q = [[r2(a[0] + tx * t), r2(a[1] + tz * t)], ...p.slice(1)];
    out = last ? q.reverse() : q;
  }
  return out;
}

/** The steps of centered(): along and across the street, metres; how far from the survey's line it looks; its steepest turn. */
const ALONG_M = 4, ACROSS_M = 0.25, ASIDE_M = 7, TURN = 0.3;
/**
 * A line for a street that no straight shift frees: from node to node through the middle of the gaps between
 * the houses, near the survey's line. {widthM, points}, or null where there is no gap of ALLEY_M.
 */
export function centered(world, points, lanes, widthM) {
  const at = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / ALONG_M));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) at.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  if (at.length < 4) return null;
  const count = 2 * Math.round(ASIDE_M / ACROSS_M) + 1, off = (k) => (k - (count - 1) / 2) * ACROSS_M, turn = Math.ceil(TURN * ALONG_M / ACROSS_M), need = ALLEY_M / 2;
  const normal = at.map((_, i) => { const a = at[Math.max(0, i - 1)], b = at[Math.min(at.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  const place = (i, k) => [at[i][0] + normal[i][0] * off(k), at[i][1] + normal[i][1] * off(k)];
  // Free room around each place, up to half the widest street here.
  const most = Math.min(widthM, lanes * laneWidth(lanes)) / 2 + SIDEWALK_M.least, reach = Math.ceil(most / ACROSS_M);
  const room = at.map((_, i) => {
    const near = nearbyBuildings(world, ...at[i], ASIDE_M + most), y = groundHeight(world, ...at[i]), wall = (k) => { const [x, z] = place(i, k); return near.some((b) => pointInPolygon(x, z, b.footprint) && blocksBand(b, y + 0.15, y + 1.65)); };
    const blocked = Array.from({ length: count + 2 * reach }, (_, k) => wall(k - reach));
    return Array.from({ length: count }, (_, k) => { let d = 0; while (d < reach && !blocked[k + reach - d] && !blocked[k + reach + d]) d++; return blocked[k + reach] ? 0 : d * ACROSS_M; });
  });
  // The cheapest way along: room first, then near the survey's line and straight. It starts and ends on the nodes.
  let cost = Array.from({ length: count }, (_, k) => (k === (count - 1) / 2 ? 0 : Infinity));
  const back = [];
  for (let i = 1; i < at.length; i++) {
    const next = Array(count).fill(Infinity), from = Array(count).fill(-1), last = i === at.length - 1;
    for (let k = 0; k < count; k++) {
      if (last ? k !== (count - 1) / 2 : room[i][k] < need) continue;
      for (let j = Math.max(0, k - turn); j <= Math.min(count - 1, k + turn); j++) { const c = cost[j] + 0.6 * ((k - j) * ACROSS_M) ** 2; if (c < next[k]) { next[k] = c; from[k] = j; } }
      next[k] += (most - room[i][k]) ** 2 + 0.02 * off(k) ** 2;
    }
    back.push(from); cost = next;
  }
  let k = (count - 1) / 2;
  if (!Number.isFinite(cost[k])) return null;
  const path = [k];
  for (let i = at.length - 2; i >= 0; i--) path.unshift(k = back[i][k]);
  const least = Math.min(...path.slice(1, -1).map((q, i) => room[i + 1][q]));
  const out = path.map((q, i) => place(i, q).map(r2)), keep = [0];
  // (points on a straight piece go)
  for (let i = 1; i < out.length - 1; i++) {
    const a = out[keep.at(-1)], far = out.slice(keep.at(-1) + 1, i + 1), b = out[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (far.some((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l > 0.15)) keep.push(i);
  }
  const line = [...keep, out.length - 1].map((i) => out[i]);
  line[0] = [...points[0]]; line[line.length - 1] = [...points.at(-1)];
  return { widthM: r1(Math.min(widthM, Math.max(ALLEY_M, 2 * (least - 0.3)))), points: line };
}

/** A street's line moved `shift` metres to the right, its two end points where they were. */
export function movedLine(points, shift) {
  if (!shift) return points;
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = at.at(-1), taper = Math.min(TAPER_M, length / 3), stops = [...new Set([0, taper, ...at.filter((s) => s > taper + 1 && s < length - taper - 1), length - taper, length])];
  const seg = (s) => { let i = 1; while (i < at.length - 1 && at[i] < s) i++; return i; };
  const dir = (i) => { const l = at[i] - at[i - 1] || 1; return [(points[i][0] - points[i - 1][0]) / l, (points[i][1] - points[i - 1][1]) / l]; };
  return stops.map((s) => {
    if (s === 0) return [...points[0]];
    if (s === length) return [...points.at(-1)];
    const i = seg(s), t = (s - at[i - 1]) / (at[i] - at[i - 1] || 1), [ax, az] = points[i - 1], [bx, bz] = points[i];
    let [tx, tz] = dir(i);
    if (t > 0.999 && i + 1 < points.length) { const [ux, uz] = dir(i + 1), l = Math.hypot(tx + ux, tz + uz) || 1; tx = (tx + ux) / l; tz = (tz + uz) / l; }
    return [r2(ax + (bx - ax) * t - tz * shift), r2(az + (bz - az) * t + tx * shift)];
  });
}

/**
 * Streets moved by hand: [metres along, metres to the right] of the survey's line. Grant Avenue at California Street:
 * its shop fronts stood on the east curb, with 3 to 4 m of sidewalk across the street.
 */
const BY_HAND = {
  c6397000: [[0, 0], [15, -1.5], [86, -1.5], [98.58, 0]],
  c6398000: [[0, 0], [14, 0], [30, -1.2], [52, -1.2], [63.78, 0]],
  c6399000: [[0, 0], [8, -1.2], [30, -1], [39.72, 0]],
};
/** A straight line (two points) with these steps to its side. */
function steppedLine([[ax, az], [bx, bz]], steps) {
  const l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l;
  return steps.map(([s, off], i) => (i === 0 ? [ax, az] : i === steps.length - 1 ? [bx, bz] : [r2(ax + tx * s - tz * off), r2(az + tz * s + tx * off)]));
}

const replaced = (e, points) => (NODES[e.a] || NODES[e.b] ? [NODES[e.a] ?? points[0], ...(REVERSED.has(e.id) ? points.slice(1, -1).reverse() : points.slice(1, -1)), NODES[e.b] ?? points.at(-1)] : points);

/** Map id → {widthM, points}, for every street of the city that a building reaches into. */
export function fitStreets({ world, roads }, raw) {
  const own = new Map(raw.edges.map((e) => [e.id, e])), out = new Map();
  // Only streets the game takes from roads.json as they are, on the survey's line and width.
  const streets = streetsOf(roads).filter((e) => { const r = own.get(e.id); return r && !OWN(e) && e.widthM === r.widthM && JSON.stringify(e.points) === JSON.stringify(r.points); })
    .map((e) => ({ ...e, points: replaced(e, e.points) }));
  const blocked = new Set(solidsInLanes(world, streets).rows.map((r) => r.edge));
  const met = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) met.set(n, (met.get(n) ?? 0) + 1);
  for (const e of streets) {
    const moved = NODES[e.a] || NODES[e.b];
    if (moved) out.set(e.id, { widthM: e.widthM, points: e.points });
    if (BY_HAND[e.id]) { out.set(e.id, { widthM: e.widthM, points: steppedLine(e.points, BY_HAND[e.id]) }); continue; }
    if (!blocked.has(e.id)) continue;
    const { widthM: baked } = e, line = shortened(world, e.points, [met.get(e.a) === 1, met.get(e.b) === 1], ALLEY_M / 2), room = roomBeside(world, { points: line });
    const clear = (f) => f && !solidsInLanes(world, [{ ...e, ...f }]).rows.length, take = (f) => f && { widthM: f.widthM, points: movedLine(line, f.shift) };
    const straight = take(fitted(room, e.lanes, baked)) ?? take(fitted(roomBeside(world, { points: line }, true), e.lanes, baked)), way = clear(straight) ? null : centered(world, line, e.lanes, baked);
    // (a small street with no way through between the houses: the narrowest one, and no traffic)
    const f = clear(way) ? way : straight ?? (e.lanes <= 2 && e.kind !== 'collector' ? { widthM: ALLEY_M, points: line } : null);
    if (f || line !== e.points) out.set(e.id, f ?? { widthM: baked, points: line });
  }
  for (const id of TUNNELS) if (own.has(id)) { const { widthM, points } = own.get(id); out.set(id, { widthM, points, gradeSeparated: true }); }
  return out;
}

/** How far to the right of (x, z) the line runs, for a point beside it on the old one. */
function sideways(points, x, z) {
  let best = Infinity, off = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, l = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; off = -Math.sign((z - az) * dx - (x - ax) * dz) * d; }
  }
  return off;
}

/** A pole goes no farther than this with its curb (m). */
const MOST_POLE_M = 12;

/** The changed records with these streets (Map id → {widthM, points}): {counts, fits: {table: {list: [records]}}}. */
export function fitRecords(fits) {
  const roads = JSON.parse(text('roads.json')), before = new Map(roads.edges.map((e) => [e.id, e]));
  const line = (p) => JSON.stringify(p), changed = roads.edges.flatMap((e) => {
    const f = fits.get(e.id);
    if (!f || (f.widthM === e.widthM && line(f.points) === line(e.points) && !f.gradeSeparated)) return [];
    const row = { ...e, widthM: f.widthM, points: f.points };
    if (f.gradeSeparated) row.gradeSeparated = true;
    return [row];
  });
  const now = new Map(changed.map((e) => [e.id, e])), ends = new Map(changed.flatMap((e) => [[e.a, e.points[0]], [e.b, e.points.at(-1)]]));
  const movedNodes = roads.nodes.flatMap((n) => { const p = ends.get(n.id); return p && (p[0] !== n.x || p[1] !== n.z) ? [{ ...n, x: p[0], z: p[1] }] : []; }), nodesNow = new Map(movedNodes.map((n) => [n.id, n]));
  const after = { ...roads, nodes: roads.nodes.map((n) => nodesNow.get(n.id) ?? n), edges: roads.edges.map((e) => now.get(e.id) ?? e) };
  const here = new Set(changed.flatMap((e) => [e.a, e.b]));

  // Junction paint and signals, with the facts read back from the shipped records.
  const markings = JSON.parse(text('street-markings.json')), furniture = JSON.parse(text('street-furniture.json')), signs = JSON.parse(text('street-signs.json'));
  const rows = JSON.parse(text('signals.json')).signals.filter((s) => s.kind === 'signal'), shipped = markings.junctions.filter((j) => here.has(j.id)), known = new Set(shipped.map((j) => j.id));
  const facts = {
    continental: new Set(shipped.filter((j) => j.legs.some((l) => l[7] === 'c')).map((j) => j.id)),
    signals: new Set(rows.map((s) => s.node)),
    stopApproaches: new Set(furniture.stopSigns.map((s) => { const [, n, e] = s.id.split(':'); return `${n}|${e}`; })),
  };
  const heights = new Map([...roads.nodes, ...movedNodes].map((n) => [`${n.x},${n.z}`, n.y])), ground = (x, z) => heights.get(`${x},${z}`);
  const build = (g) => buildMarkings({ ...g, nodes: g.nodes.filter((n) => known.has(n.id)) }, facts, ground).junctions;
  const old = build(roads), fresh = build(after), oldBy = new Map(old.map((j) => [j.id, j]));
  // (a junction whose shipped record is not the pipeline's own on the shipped widths was made by hand: it stays)
  const same = new Set(shipped.filter((j) => oldBy.has(j.id) && JSON.stringify(encodeJunction(oldBy.get(j.id))) === JSON.stringify(j)).map((j) => j.id));
  const junctions = fresh.filter((j) => same.has(j.id)), ped = new Map(rows.map((s) => [s.node, { ped: s.ped }]));
  const poles = buildFurniture(after, junctions, ped, facts.stopApproaches);
  // (beside a long mouth the pipeline's search along the curb can end 30 m away: that pole stays, and clearPosts looks at it)
  const movedIds = new Set(movedNodes.map((n) => n.id));
  for (const list of ['signals', 'stopSigns']) {
    const was = new Map(furniture[list].map((p) => [p.id, p]));
    for (const p of poles[list]) { const o = was.get(p.id); if (o && !movedIds.has(p.node) && Math.hypot(o.x - p.x, o.z - p.z) > MOST_POLE_M) Object.assign(p, { x: o.x, z: o.z }); }
  }

  // Corner posts and curb signs: the same place beside the new curb line.
  const clearOld = cornerClearance(streetIndex(roads)), nearNew = streetIndex(after), clearNew = cornerClearance(nearNew), freshBy = new Map(junctions.map((j) => [j.id, j]));
  const corners = signs.corners.flatMap((c) => {
    const j = freshBy.get(c.node), k = Number(c.id.split(':').at(-1));
    if (!j?.legs[k] || !oldBy.get(c.node).legs[k]) return [];
    const was = clearOld(oldBy.get(c.node), cornerSpot(oldBy.get(c.node), k));
    if (!was || Math.hypot(was[0] - c.x, was[1] - c.z) > 0.05) return [];
    const to = clearNew(j, cornerSpot(j, k));
    return to ? [{ ...c, x: r2(to[0]), z: r2(to[1]) }] : [];
  });
  const lines = changed.flatMap((e) => { const old = before.get(e.id); return old.points.slice(1).map((b, i) => ({ a: old.points[i], b, e, half: old.widthM / 2 })); });
  const cells = new Map();
  for (const s of lines) for (let x = Math.floor((Math.min(s.a[0], s.b[0]) - 12) / 64); x <= Math.floor((Math.max(s.a[0], s.b[0]) + 12) / 64); x++)
    for (let z = Math.floor((Math.min(s.a[1], s.b[1]) - 12) / 64); z <= Math.floor((Math.max(s.a[1], s.b[1]) + 12) / 64); z++) { const k = x + ',' + z; cells.set(k, [...(cells.get(k) ?? []), s]); }
  const curb = signs.curb.flatMap((c) => {
    for (const { a, b, e, half } of cells.get(Math.floor(c.x / 64) + ',' + Math.floor(c.z / 64)) ?? []) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l, t = (c.x - a[0]) * tx + (c.z - a[1]) * tz, d = (c.z - a[1]) * tx - (c.x - a[0]) * tz;
      if (t < 0 || t > l || Math.abs(Math.abs(d) - half - POST_OFFSET_M * 0.6) > 0.03) continue;
      const cx = a[0] + tx * t, cz = a[1] + tz * t, off = Math.sign(d) * (e.widthM / 2 + POST_OFFSET_M * 0.6) + sideways(e.points, cx, cz), x = r2(cx - tz * off), z = r2(cz + tx * off);
      return offStreet(nearNew, x, z, 0) ? [{ ...c, x, z }] : [];
    }
    return [];
  });
  return {
    counts: { streets: changed.length, junctions: junctions.length, byHand: shipped.length - same.size, signals: poles.signals.length, stopSigns: poles.stopSigns.length, corners: corners.length, curb: curb.length },
    fits: {
      'roads.json': {
        nodes: movedNodes.map(({ id, x, z }) => ({ id, x, z })),
        edges: changed.map((e) => ({ id: e.id, widthM: e.widthM, ...(line(e.points) === line(before.get(e.id).points) ? {} : { points: e.points }), ...(e.gradeSeparated ? { gradeSeparated: true } : {}) })),
      },
      'street-markings.json': { junctions: moved(markings.junctions, junctions.map(encodeJunction)) },
      'street-furniture.json': { signals: moved(furniture.signals, poles.signals), stopSigns: moved(furniture.stopSigns, poles.stopSigns) },
      'street-signs.json': { corners: moved(signs.corners, corners).map(({ id, x, z }) => ({ id, x, z })), curb: moved(signs.curb, curb).map(({ id, x, z }) => ({ id, x, z })) },
    },
  };
}

/**
 * Buildings with a bridge over a street, whose record is solid down to the asphalt: the record is wrong there, not the
 * street, so the street keeps its width. (src/io/street-spans.ts opens such records, a later change for these five.)
 */
export const BRIDGES = Object.freeze([
  { id: '201006.0000792', name: 'Battery St', x: -576, z: 100 },
  { id: '201006.0000664', name: 'Kearny St', x: -988, z: 47 },
  { id: '201006.0000802', name: 'Howard St', x: -738, z: 1303 },
  { id: '201006.0021341', name: 'Market St', x: -4176, z: 4347.5 },
  { id: '201006.0006661', name: 'Webster St', x: -3312, z: 1155 },
]);
function openBridges(city) {
  for (const { id, x, z } of BRIDGES) for (const b of nearbyBuildings(city.world, x, z, 12)) if (b.id === id) b.underY = b.topY;
  return city;
}

/** The records that are not as shipped, and are in the shipped list. */
function moved(shipped, records) {
  const before = new Map(shipped.map((r) => [r.id, JSON.stringify(r)]));
  return records.filter((r) => before.has(r.id) && before.get(r.id) !== JSON.stringify(r));
}

const POSTS = { signal: ['street-furniture.json', 'signals'], 'stop sign': ['street-furniture.json', 'stopSigns'], 'street sign': ['street-signs.json', 'corners'], 'curb sign': ['street-signs.json', 'curb'] };
/**
 * Signals and signs that stand in a lane, or on the open middle of a junction, go to the nearest sidewalk as the
 * hydrants do (hydrant-spots.mjs). Adds them to `fits`; gives how many moved, and which found no place.
 */
export function clearPosts(fits) {
  const city = loadCity({ fits }), { world, roads, tables } = city, top = createJunctionTop(tables.markings.junctions, () => 0);
  const spot = createHydrantSpot(roads, (x, z) => nearbyBuildings(world, x, z, 0.3).some((b) => pointInPolygon(x, z, b.footprint)), (x, z) => top(x, z) !== null);
  const order = Object.fromEntries(Object.values(POSTS).map(([file, list]) => [list, new Map(JSON.parse(text(file))[list].map((r, i) => [r.id, i]))]));
  const noPlace = [];
  let posts = 0;
  for (const o of objectsInLanes(city, streetsOf(roads)).rows) {
    const [file, list] = POSTS[o.kind] ?? [];
    if (!list || !order[list].has(o.id)) continue;
    const to = spot({ x: o.x, z: o.z });
    if (!to) { noPlace.push(o.id); continue; }
    const records = fits[file][list], known = records.find((r) => r.id === o.id);
    if (known) Object.assign(known, { x: to.x, z: to.z });
    else records.push({ id: o.id, x: to.x, z: to.z });
    posts++;
  }
  for (const [file, list] of Object.values(POSTS)) fits[file][list].sort((a, b) => order[list].get(a.id) - order[list].get(b.id));
  return { posts, noPlace };
}

/** One record a line, so that a change is easy to read. */
const write = (fits) => '{\n' + Object.entries(fits).map(([file, lists]) => `"${file}": {\n` + Object.entries(lists).map(([list, rows]) => `"${list}": [\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`).join(',\n') + '\n}').join(',\n') + '\n}\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // (on the ground as surveyed: the leveling of the streets, road-level/bake.mjs, is worked out from these widths)
  useStations('');
  const { counts, fits } = fitRecords(fitStreets(openBridges(loadCity({ fits: null })), JSON.parse(text('roads.json')))), posts = clearPosts(fits), out = write(fits), url = new URL(FITS_FILE, dir);
  console.log(JSON.stringify({ ...counts, ...posts }));
  if (!process.argv.includes('--check')) fs.writeFileSync(url, out);
  else if (!fs.existsSync(url) || fs.readFileSync(url, 'utf8') !== out) { console.error(`${FITS_FILE} is not up to date: node scripts/assets/street-fit-widths.mjs`); process.exit(1); }
}
