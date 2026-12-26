#!/usr/bin/env node
// Sets the houses along Bay Street on the sidewalk, and makes the sidewalk level from the curb to their walls.
// The map of the city has one height every 10 m. So a hill of Bay Street began at the curb and not behind the houses: up to
// 1.5 m of ground lay on the sidewalk like a heap. And a house has one height for its whole lot: where the lot climbs behind
// the street, garage doors hung up to 5.6 m over the sidewalk.
// The first step after a full bake, before phone-street-things.mjs and phone-strip-street.mjs:
//   node scripts/assets/phone-level.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';
import { WIDE_M, WRONG_M } from './phone-bay-street.mjs';
import { FILES, readPhoneRace } from '../../waterfront/phone-race/data/read.mjs';
import { replaced } from '../../waterfront/phone-race/looks/fronts-kit.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';

/** Metres of the race whose houses are set down, and whose sidewalks are made level (behind them the map is flat enough). */
export const HOUSES = Object.freeze([2857, 4560]), WALKS = Object.freeze([2857, 3900]);
/** The curb is CURB_M from the race line. From there the walk rises by RISE of its width; its top lies WALK_M over the map's ground. */
export const CURB_M = WIDE_M / 2, RISE = .02, WALK_M = .385;
/** How far from the race line the ground is made level on that side: to the walls, which stand further back on the right. */
export const backOf = (d) => (d > 0 ? 17.6 : 14.2);
const EASE_M = 4, SLAB = [184, 172, 154], POLE = [140, 144, 140], OLD_CURB_M = CURB_M + WRONG_M - WIDE_M;
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** place(x, z) -> { s, d }: metres along the race and to its right, of anything up to `reach` m from it; at(s, d) goes back. */
export function along({ points, step }, [from, to] = HOUSES, reach = 60) {
  const first = Math.max(0, Math.floor(from / step) - 4), last = Math.min(points.length - 2, Math.ceil(to / step) + 4);
  return {
    place(x, z) {
      let far = reach * reach, out = null;
      for (let i = first; i <= last; i++) {
        const [ax, az] = points[i], [bx, bz] = points[i + 1], ex = bx - ax, ez = bz - az;
        if (Math.abs(ax - x) > reach + step || Math.abs(az - z) > reach + step) continue;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1), dx = x - ax - ex * t, dz = z - az - ez * t, q = dx * dx + dz * dz;
        if (q < far) { far = q; out = { s: (i + t) * step, d: Math.sign(ex * dz - ez * dx) * Math.sqrt(q) }; }
      }
      return out;
    },
    at(s, d) {
      const i = clamp(Math.floor(s / step), 0, points.length - 2), t = s / step - i, [ax, az, , ah] = points[i], [bx, bz, , bh] = points[i + 1], h = ah + Math.atan2(Math.sin(bh - ah), Math.cos(bh - ah)) * t;
      return [mix(ax, bx, t) + Math.cos(h) * d, mix(az, bz, t) + Math.sin(h) * d];
    },
  };
}

/**
 * The level sidewalk. ground(x, z): the map's height; curbs: readPhoneRace().curbs. lift(x, z): how much higher (or lower, below
 * 0) the ground beside the race becomes. Side streets keep their hill: near them the walk goes back to the map.
 */
export function levelWalk({ race, curbs, ground }) {
  const { place, at } = along(race, HOUSES), [from, to] = WALKS, length = to - from + 1, stone = [new Uint8Array(length), new Uint8Array(length)];
  for (const { a, b } of curbs.segments) {
    const p = place(a.x, a.z), q = place(b.x, b.z);
    if (!p || !q || Math.sign(p.d) !== Math.sign(q.d) || Math.max(Math.abs(p.d), Math.abs(q.d)) > CURB_M + .6 || Math.abs(p.s - q.s) > 30) continue;
    for (let s = Math.ceil(Math.min(p.s, q.s)); s <= Math.max(p.s, q.s); s++) if (s >= from && s <= to) stone[p.d > 0 ? 1 : 0][s - from] = 1;
  }
  // (how far each metre is from the end of its curb)
  const inside = stone.map((row) => { const out = new Float32Array(length); let n = 0; for (let i = 0; i < length; i++) out[i] = n = row[i] ? n + 1 : 0; n = 0; for (let i = length - 1; i >= 0; i--) { n = row[i] ? n + 1 : 0; out[i] = Math.min(out[i], n); } return out; });
  const edge = (s, side) => ground(...at(s, side * CURB_M)), flat = (s, d) => edge(s, Math.sign(d)) + RISE * (Math.abs(d) - CURB_M);
  const whole = (s, d) => (s < from || s > to ? 0 : clamp(inside[d > 0 ? 1 : 0][Math.round(s) - from] / EASE_M, 0, 1));
  return { place, at, flat, whole, lift(x, z) { const p = place(x, z); return !p || Math.abs(p.d) <= CURB_M ? 0 : whole(p.s, p.d) * (flat(p.s, p.d) - ground(x, z)); } };
}

/**
 * The houses at the street: { ids (corners), base, height, side, d0, d1, s0, s1, shift }. mesh: the class `building`. The wall
 * program draws doors on the ground where that lies over the base of the house, never below it: so a house whose base is
 * higher than the lowest walk at its front goes down to it (`shift`).
 */
export function housesOf({ streams: { p, bu } }, walk, taken = () => false) {
  const by = new Map(), rows = [];
  for (let i = 0; i < p.length / 3; i++) { const key = bu.subarray(i * 4, i * 4 + 4).join(); if (!by.has(key)) by.set(key, []); by.get(key).push(i); }
  for (const ids of by.values()) {
    const [, base, height] = bu.subarray(ids[0] * 4, ids[0] * 4 + 4), spots = ids.map((i) => walk.place(p[i * 3], p[i * 3 + 2])).filter(Boolean);
    if (!spots.length || ids.some((i) => taken(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]))) continue;
    const near = spots.reduce((a, b) => (Math.abs(b.d) < Math.abs(a.d) ? b : a)), d0 = Math.abs(near.d), side = Math.sign(near.d), front = spots.filter((q) => Math.sign(q.d) === side && Math.abs(q.d) < d0 + 2.5);
    if (d0 < 6 || d0 > 17 || near.s < HOUSES[0] || near.s > HOUSES[1]) continue;
    const s0 = Math.min(...front.map((q) => q.s)), s1 = Math.max(...front.map((q) => q.s)), n = Math.max(1, Math.ceil(s1 - s0));
    const low = Math.min(...Array.from({ length: n + 1 }, (_, k) => walk.flat(mix(s0, s1, k / n), side * d0))) + WALK_M;
    rows.push({ ids, base, height, side, d0, d1: Math.max(...spots.map((q) => Math.abs(q.d))), s0, s1, shift: base > low + .1 ? low - base : 0 });
  }
  return rows;
}

/** Loose parts of a mesh near the race: [{ ids (corners), lo, hi, color }]. */
function parts({ streams: { p, c }, index }, near) {
  const ids = new Map(), corner = new Int32Array(p.length / 3).fill(-1), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const point = (v) => { if (corner[v] < 0) { const key = [0, 1, 2].map((d) => Math.round(p[v * 3 + d] * 500)).join(); if (!ids.has(key)) { ids.set(key, up.length); up.push(up.length); } corner[v] = ids.get(key); } return corner[v]; };
  const used = [];
  for (let i = 0; i < index.length; i += 3) { const [a, b, d] = [index[i], index[i + 1], index[i + 2]]; if (!near(p[a * 3], p[a * 3 + 2])) continue; used.push(a, b, d); const r = root(point(a)); up[root(point(b))] = r; up[root(point(d))] = root(r); }
  const out = new Map();
  for (const v of new Set(used)) {
    const key = root(corner[v]); let part = out.get(key); if (!part) out.set(key, part = { ids: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], color: [...c.subarray(v * 4, v * 4 + 3)] });
    part.ids.push(v); for (let d = 0; d < 3; d++) { part.lo[d] = Math.min(part.lo[d], p[v * 3 + d]); part.hi[d] = Math.max(part.hi[d], p[v * 3 + d]); }
  }
  return [...out.values()];
}
/** Parts whose boxes touch are one thing: a pole with its board, a lamp post with its arm. */
function things(list) {
  const up = list.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, cells = new Map(), GAP = .06, CELL = 3;
  list.forEach((q, i) => { for (let x = Math.floor((q.lo[0] - GAP) / CELL); x <= Math.floor((q.hi[0] + GAP) / CELL); x++) for (let z = Math.floor((q.lo[2] - GAP) / CELL); z <= Math.floor((q.hi[2] + GAP) / CELL); z++) { const k = `${x},${z}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); } });
  for (const here of cells.values()) for (let a = 0; a < here.length; a++) for (let b = a + 1; b < here.length; b++) { const q = list[here[a]], r = list[here[b]]; if (root(here[a]) !== root(here[b]) && [0, 1, 2].every((d) => q.lo[d] < r.hi[d] + GAP && r.lo[d] < q.hi[d] + GAP)) up[root(here[b])] = root(here[a]); }
  const out = new Map(); list.forEach((q, i) => { const k = root(i); if (!out.has(k)) out.set(k, []); out.get(k).push(q); });
  return [...out.values()];
}

/** The ground in small triangles where it changes, cut along the back of the walk. Corners are shared, so nothing tears. entry: { chunks } */
export function levelGround({ streams, index }, entry, walk) {
  const { p, nr, c } = streams, own = { p: [...p], nr: [...nr], c: [...c] }, middles = new Map(), FINE_M = 1.6;
  const spot = (v) => walk.place(own.p[v * 3], own.p[v * 3 + 2]), deep = (q) => (q ? Math.abs(q.d) - backOf(q.d) : 1), size = (a, b) => Math.hypot(own.p[a * 3] - own.p[b * 3], own.p[a * 3 + 2] - own.p[b * 3 + 2]);
  const between = (a, b, t) => { const v = own.p.length / 3; for (let d = 0; d < 3; d++) own.p.push(mix(own.p[a * 3 + d], own.p[b * 3 + d], t)); for (let d = 0; d < 4; d++) { own.nr.push(Math.round(mix(own.nr[a * 4 + d], own.nr[b * 4 + d], t))); own.c.push(Math.round(mix(own.c[a * 4 + d], own.c[b * 4 + d], t))); } return v; };
  const kept = (a, b, how) => { const key = `${how}:${Math.min(a, b)}:${Math.max(a, b)}`; if (!middles.has(key)) middles.set(key, how === 'half' ? between(a, b, .5) : (() => { const [lo, hi] = a < b ? [a, b] : [b, a], f = deep(spot(lo)), g = deep(spot(hi)); return between(lo, hi, clamp(f / (f - g), 0, 1)); })()); return middles.get(key); };
  // (an edge is halved by its own place and length alone, so both of its triangles halve it alike)
  const known = new Map(), touches = (a, b) => {
    const key = `${Math.min(a, b)}:${Math.max(a, b)}`; if (known.has(key)) return known.get(key);
    let yes = false; const n = Math.ceil(size(a, b));
    for (let k = 0; k <= n && !yes; k++) { const q = walk.place(mix(own.p[a * 3], own.p[b * 3], k / n), mix(own.p[a * 3 + 2], own.p[b * 3 + 2], k / n)); yes = Boolean(q) && Math.abs(q.d) > CURB_M - 2 && Math.abs(q.d) < backOf(q.d) + 2 && q.s > WALKS[0] - 5 && q.s < WALKS[1] + 5; }
    known.set(key, yes); return yes;
  };
  const split = (tri, out, depth = 0) => {
    const cut = [0, 1, 2].map((k) => { const a = tri[k], b = tri[(k + 1) % 3]; return depth < 40 && size(a, b) > FINE_M && touches(a, b) ? kept(a, b, 'half') : -1; }), n = cut.filter((v) => v >= 0).length;
    const next = (...t) => split(t, out, depth + 1);
    if (!n) out.push(tri);
    else if (n === 3) { next(tri[0], cut[0], cut[2]); next(cut[0], tri[1], cut[1]); next(cut[2], cut[1], tri[2]); next(...cut); }
    else {
      const k = cut.findIndex((v) => (n === 1 ? v >= 0 : v < 0)), [a, b, d] = [tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]], bd = cut[(k + 1) % 3], da = cut[(k + 2) % 3];
      if (n === 1) { next(a, cut[k], d); next(cut[k], b, d); } else { next(a, b, bd); next(a, bd, da); next(da, bd, d); }
    }
  };
  const all = [], chunks = [], lifted = new Map();
  // The part of the walk has corners of its own along the cut: they are level, the others stay on the hill.
  const level = (v) => { if (!lifted.has(v)) { const by = walk.lift(own.p[v * 3], own.p[v * 3 + 2]); if (Math.abs(by) < .004) lifted.set(v, v); else { const w = between(v, v, 0); own.p[w * 3 + 1] += by; own.nr[w * 4] = 0; own.nr[w * 4 + 1] = 127; own.nr[w * 4 + 2] = 0; lifted.set(v, w); } } return lifted.get(v); };
  // (the small triangles are needed only where the walk bends: flat stretches get large ones again, with the same edges)
  const fewer = (ids) => {
    const from = [...new Set(ids)], at = new Map(from.map((v, i) => [v, i])), paint = new Float32Array(from.length * 6);
    from.forEach((v, i) => { for (let d = 0; d < 3; d++) { paint[i * 6 + d] = own.nr[v * 4 + d] / 127; paint[i * 6 + 3 + d] = own.c[v * 4 + d] / 255; } });
    const [kept] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(ids, (v) => at.get(v)), Float32Array.from(from.flatMap((v) => own.p.slice(v * 3, v * 3 + 3))), 3, paint, 6, [.05, .05, .05, .2, .2, .2], null, 0, .025, ['LockBorder', 'ErrorAbsolute']);
    return Array.from(kept, (i) => from[i]);
  };
  for (const [start, count, ...rest] of entry.chunks) {
    const first = all.length, walkway = [], hill = [];
    for (let i = start; i < start + count; i += 3) {
      const small = []; split([index[i], index[i + 1], index[i + 2]], small);
      if (small.length === 1) { all.push(...small[0]); continue; }
      for (const tri of small) {
        const side = tri.map((v) => deep(spot(v)) <= 0), n = side.filter(Boolean).length;
        if (n === 3) { walkway.push(...tri.map(level)); continue; }
        if (!n) { hill.push(...tri); continue; }
        const near = [], far = [];
        for (let k = 0; k < 3; k++) { const a = tri[k], b = tri[(k + 1) % 3]; (side[k] ? near : far).push(a); if (side[k] !== side[(k + 1) % 3]) { const v = kept(a, b, 'cut'); near.push(v); far.push(v); } }
        for (let k = 1; k + 1 < near.length; k++) walkway.push(level(near[0]), level(near[k]), level(near[k + 1]));
        for (let k = 1; k + 1 < far.length; k++) hill.push(far[0], far[k], far[k + 1]);
      }
    }
    for (const ids of [walkway, hill]) if (ids.length) all.push(...fewer(ids));
    chunks.push([first, all.length - first, ...rest]);
  }
  const used = new Map(), order = []; for (const v of all) if (!used.has(v)) { used.set(v, order.length); order.push(v); }
  const pick = (a, n) => { const out = new Array(order.length * n); order.forEach((v, i) => { for (let d = 0; d < n; d++) out[i * n + d] = a[v * n + d]; }); return out; };
  return { mesh: { streams: { p: Float32Array.from(pick(own.p, 3)), nr: Int8Array.from(pick(own.nr, 4)), c: Uint8Array.from(pick(own.c, 4)) }, index: all.map((v) => used.get(v)) }, chunks };
}

/** Where no house stands and the hill goes on behind the walk: [{ side, from, to }] of a low wall that holds it. */
export function openHills({ streams: { p }, index }, walk, ground) {
  const seen = [new Uint8Array(WALKS[1] - WALKS[0] + 1), new Uint8Array(WALKS[1] - WALKS[0] + 1)], out = [];
  for (let i = 0; i < index.length; i += 3) {
    const v = [0, 1, 2].map((k) => index[i + k] * 3); if (!walk.place(p[v[0]], p[v[0] + 2])) continue;
    for (const [a, b] of [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]]) { const n = Math.max(1, Math.ceil(Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]) * 2)); for (let k = 0; k <= n; k++) { const q = walk.place(mix(p[a], p[b], k / n), mix(p[a + 2], p[b + 2], k / n)), s = q && Math.round(q.s) - WALKS[0]; if (q && Math.abs(q.d) < backOf(q.d) + .3 && s >= 0 && s < seen[0].length) seen[q.d > 0 ? 1 : 0][s] = 1; } }
  }
  for (const side of [-1, 1]) {
    let run = null;
    for (let s = WALKS[0]; s <= WALKS[1]; s++) {
      const high = !seen[side > 0 ? 1 : 0][s - WALKS[0]] && walk.whole(s, side) === 1 && ground(...walk.at(s, side * (backOf(side) + .4))) - walk.flat(s, side * backOf(side)) > .3;
      if (!high) run = null; else if (run) run.to = s; else out.push(run = { side, from: s, to: s });
    }
  }
  return out.filter((it) => it.to > it.from);
}

export async function levelStreet(dir, out) {
  await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
  const { list, load } = await openStreet(dir), shapes = fs.readFileSync(`${dir}/street-shapes.bin`), result = structuredClone(list), blocks = [], said = {};
  const file = (name) => fs.readFileSync(new URL(`../../waterfront/phone-race/data/${name}`, import.meta.url)), [pack, boundary, street, race] = FILES.map((name, i) => (i ? JSON.parse(file(name)) : new Uint8Array(file(name))));
  const data = readPhoneRace({ pack, boundary, street, race }), ground = (x, z) => meshGroundHeight(data.world, x, z), walk = levelWalk({ race, curbs: data.curbs, ground }), { place } = walk;
  const meshes = Object.fromEntries(['building', 'solid', 'solid2', 'decal', 'ground'].map((cls) => [cls, load(cls)])), pieces = Object.fromEntries(Object.keys(meshes).map((cls) => [cls, list.classes[cls].chunks]));

  // 1. A house over the walk goes down as a whole, and every front learns how high the level walk covers it: its doors open there.
  const { p, bu, gr } = meshes.building.streams, houses = housesOf(meshes.building, walk, (x, y, z) => replaced(x, y, z, 'building')), moved = houses.filter((h) => h.shift), hills = openHills(meshes.building, walk, ground);
  for (const h of houses) for (const i of h.ids) {
    p[i * 3 + 1] += h.shift; bu[i * 4 + 1] += h.shift;
    const q = place(p[i * 3], p[i * 3 + 2]), front = q && Math.abs(q.d) < backOf(q.d);
    if (front || h.shift) gr[i * 4] = clamp(Math.round(((front ? walk.flat(q.s, q.d) + WALK_M : ground(p[i * 3], p[i * 3 + 2])) - bu[i * 4 + 1]) * 10), 0, 255);
  }
  said.houses = { street: houses.length, moved: moved.length, most: Math.min(...moved.map((h) => h.shift)) };

  // 2. What stands on the walk goes with it, and what hangs on a house goes with the house.
  const near = (x, z) => { const q = place(x, z); return Boolean(q) && q.s > HOUSES[0] - 5 && q.s < HOUSES[1] + 5 && Math.abs(q.d) < 50; };
  const shiftBy = (streams, ids, x, y, z) => { for (const i of ids) { streams.p[i * 3] += x; streams.p[i * 3 + 1] += y; streams.p[i * 3 + 2] += z; } };
  let onWalk = 0, onHouse = 0, signs = 0; const left = [];
  for (const group of things(parts(meshes.solid, near))) {
    const foot = group.reduce((a, b) => (b.lo[1] < a.lo[1] ? b : a)), mid = (q) => [(q.lo[0] + q.hi[0]) / 2, (q.lo[2] + q.hi[2]) / 2], [fx, fz] = mid(foot), at = place(fx, fz), streams = meshes.solid.streams;
    if (!at) continue;
    if (foot.lo[1] < ground(fx, fz) + 1.6) {
      const far = Math.abs(at.d), by = far > CURB_M && far < backOf(at.d) ? walk.lift(fx, fz) : 0;
      if (at.d < 0 && at.s < WALKS[1] && Math.abs(far - OLD_CURB_M) < .9 && foot.color.join() === POLE.join() && Math.abs(foot.hi[1] - foot.lo[1] - 3) < .05) {
        // (a parking sign at Bay Street's old left curb goes to the real one; masts, lamps and bins: bayThings() in phone-bay-street.mjs)
        const [tx, tz] = walk.at(at.s, at.d + WRONG_M - WIDE_M); for (const q of group) shiftBy(streams, q.ids, tx - fx, ground(tx, tz) + walk.lift(tx, tz) - ground(fx, fz), tz - fz); signs++;
      } else if (Math.abs(by) > .004) { for (const q of group) shiftBy(streams, q.ids, 0, by, 0); onWalk++; }
      continue;
    }
    for (const q of group) {
      const [x, z] = mid(q), it = place(x, z), y = (q.lo[1] + q.hi[1]) / 2;
      if (!it) continue;
      const mine = houses.filter((h) => Math.sign(it.d) === h.side && it.s > h.s0 - 1.5 && it.s < h.s1 + 1.5 && Math.abs(it.d) > h.d0 - 1.6 && Math.abs(it.d) < h.d1 + 1.5 && y > h.base + 1 && y < h.base + h.height + 6).sort((a, b) => Math.abs(y - a.base - a.height) - Math.abs(y - b.base - b.height))[0];
      if (!mine) { if (Math.abs(it.d) < 17 && Math.abs(it.d) > 9) left.push(`${it.s.toFixed(0)}/${it.d.toFixed(1)} ${y.toFixed(1)} ${q.color.join()}`); continue; }
      if (mine.shift) { shiftBy(streams, q.ids, 0, mine.shift, 0); onHouse++; }
    }
  }
  Object.assign(said, { onWalk, onHouse, signs, left });

  // 3. The walk itself: its slabs, the marks on it, and the open ground up to the houses.
  for (const cls of ['solid2', 'decal']) {
    const { p: q, c } = meshes[cls].streams;
    for (let i = 0; i < q.length / 3; i++) if (cls === 'decal' || SLAB.every((v, d) => c[i * 4 + d] === v)) { const at = place(q[i * 3], q[i * 3 + 2]); if (at && Math.abs(at.d) > CURB_M && Math.abs(at.d) < backOf(at.d)) q[i * 3 + 1] += walk.lift(q[i * 3], q[i * 3 + 2]); }
  }
  const before = meshes.ground.index.length / 3, level = levelGround(meshes.ground, list.classes.ground, walk);
  meshes.ground = level.mesh; pieces.ground = level.chunks; said.ground = [before, level.mesh.index.length / 3];
  for (const tree of result.trees.places) { const [x, , z] = tree.slice(13, 16), q = near(x, z) && place(x, z), by = q && Math.abs(q.d) < backOf(q.d) ? walk.lift(x, z) : 0; if (by) tree[14] = +(tree[14] + by).toFixed(3); }

  // 4. A low concrete wall holds the hill where no house does.
  const solid = meshes.solid, add = { p: [], nr: [], c: [], m: [], uv: [] }, more = [], corners = solid.streams.p.length / 3, TONE = [189, 185, 174, 255], THICK_M = .3;
  const face = (points, normal) => { const n = corners + add.p.length / 3; for (const q of points) { add.p.push(...q); add.nr.push(...normal.map((v) => Math.round(v * 127)), 0); add.c.push(...TONE); add.m.push(0, 0, 219, 0); add.uv.push(0, 0); } const [a, b, c] = points, e = [0, 1, 2].map((d) => b[d] - a[d]), f = [0, 1, 2].map((d) => c[d] - a[d]), front = (e[1] * f[2] - e[2] * f[1]) * normal[0] + (e[2] * f[0] - e[0] * f[2]) * normal[1] + (e[0] * f[1] - e[1] * f[0]) * normal[2] > 0; more.push(...(front ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => n + k)); };
  for (const { side, from, to } of hills) for (let s = from - .5; s < to + .5; s += 2) {
    const e = Math.min(to + .5, s + 2), d = side * backOf(side), [ax, az] = walk.at(s, d), [bx, bz] = walk.at(e, d), [cx, cz] = walk.at(e, d + side * THICK_M), [gx, gz] = walk.at(s, d + side * THICK_M), l = Math.hypot(ax - gx, az - gz), normal = [(ax - gx) / l, 0, (az - gz) / l];
    const top = (at) => Math.max(walk.flat(at, d) + .5, ground(...walk.at(at, d + side * (THICK_M + .1))) + .12), foot = (at) => walk.flat(at, d) - .3, y0 = top(s), y1 = top(e);
    face([[ax, foot(s), az], [bx, foot(e), bz], [bx, y1, bz], [ax, y0, az]], normal); face([[ax, y0, az], [bx, y1, bz], [cx, y1, cz], [gx, y0, gz]], [0, 1, 0]);
  }
  said.hills = hills;
  if (more.length) {
    const start = solid.index.length, grown = (key) => { const from = solid.streams[key], a = new from.constructor(from.length + add[key].length); a.set(from); a.set(add[key], from.length); return a; }, seen = pieces.solid.filter(([, , x0, , z0, x1, , z1]) => hills.some(({ side, from, to }) => { const [x, z] = walk.at((from + to) / 2, side * backOf(side)); return x > x0 - 5 && x < x1 + 5 && z > z0 - 5 && z < z1 + 5; }));
    solid.streams = Object.fromEntries(Object.keys(solid.streams).map((key) => [key, grown(key)])); solid.index = [...solid.index, ...more];
    pieces.solid = [...pieces.solid, [start, more.length, 0, 0, 0, 0, 0, 0, seen.reduce((b, q) => b | q[8], 0), seen.reduce((b, q) => b | q[9], 0), ...(pieces.solid[0].slice(10))]];
  }

  // Written like every other step: the changed classes anew, the others as they were.
  let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  for (const [cls, entry] of Object.entries(result.classes)) {
    if (!meshes[cls]) { for (const stream of Object.values(entry.streams)) stream.splice(2, 2, ...put(shapes.subarray(stream[2], stream[2] + stream[3]))); entry.index.splice(1, 2, ...put(shapes.subarray(entry.index[1], entry.index[1] + entry.index[2]))); continue; }
    const { streams, index } = meshes[cls], q = streams.p, wide = q.length / 3 > 65535, ids = wide ? Uint32Array.from(index) : Uint16Array.from(index);
    entry.corners = q.length / 3;
    entry.chunks = pieces[cls].map(([start, count, , , , , , , ...rest]) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = start; i < start + count; i++) for (let d = 0; d < 3; d++) { const v = q[index[i] * 3 + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; } return [start, count, ...lo.map((v) => Math.floor(v * 10) / 10), ...hi.map((v) => Math.ceil(v * 10) / 10), ...rest]; });
    for (const [key, a] of Object.entries(streams)) { const [type, items] = entry.streams[key]; entry.streams[key] = [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), entry.corners, items * a.BYTES_PER_ELEMENT))]; }
    entry.index = [ids.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ids.buffer), ids.length, wide ? 4 : 2))];
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result)); fs.copyFileSync(`${dir}/street-pictures.bin`, `${out}/street-pictures.bin`);
  return said;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-level.mjs STREET_DIR OUT_DIR (another folder)');
  const { houses, onWalk, onHouse, signs, left, ground, hills } = await levelStreet(dir, out);
  console.log(`${houses.moved} of ${houses.street} houses set on the sidewalk (up to ${(-houses.most).toFixed(2)} m down), with ${onHouse} parts that hang on them`);
  console.log(`${onWalk} things on the walk went with it, ${signs} parking signs moved to the real curb; ground ${ground.join(' -> ')} triangles`);
  console.log(`walls that hold a hill: ${hills.map(({ side, from, to }) => `${side < 0 ? 'left' : 'right'} ${from}-${to}`).join(', ') || 'none'}`);
  if (left.length) console.log(`${left.length} high parts belong to no house: ${left.slice(0, 12).join(' | ')}`);
}
