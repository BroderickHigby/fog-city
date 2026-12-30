// Placement plan for the south waterfront: pure, deterministic, no three.js, DOM, clock or
// network. planSouthWaterfront() turns sites.mjs into placed parts with heights read from the
// drawn ground, the collision circles, the walkable decks and the stats the tests read.
//
// Rules every part follows (the tests check each one):
//  - An added surface stands at least GAP above the drawn ground wherever both exist, so no new
//    surface lies on (or z-fights with) the ground. Skins on building walls stand FACE_OFFSET out.
//  - Nothing solid stands within CLEAR_ROAD_M of a carriageway; such parts are dropped and counted.
//  - Land parts stay north of the ballpark line and clear of the public-art sites (sites EXCLUDE).
import landmarksDoc from '../../content/landmarks.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { SEAWALL, FERRY, PIER_ONE, PIER14, PIERS, PIER_DECKS, GREENS, HARBOR, EXCLUDE } from './sites.mjs';
import landingOutlines from './landing-outlines.json' with { type: 'json' };
import { runSteps } from '../air-perf/steps.mjs';

export const GAP = 0.04;
export const FACE_OFFSET = 0.12;
export const CLEAR_ROAD_M = 1.0;
/** Promenade strips: the least and greatest width over the game's coarse shore (metres). */
export const STRIP_MIN_M = 3.5, STRIP_MAX_M = 24, STRIP_TOLERANCE = 0.1;
export const RAIL_HEIGHT = 1.07, COPING = 0.14;
export const LAMP_SPACING_M = 30, BENCH_SPACING_M = 46, RAIL_COLLIDER_STEP = 0.9;
export const FLOAT_FREEBOARD = 0.55, DOCK_TOP = 0.42;
export const APRON_M = 2.6, GREEN_RISE = 0.08;

const finite = Number.isFinite;
export function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Unit direction a->b and its left normal (the bay side for south-going lines). */
export function frame(a, b) {
  const L = dist(a, b) || 1, dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  return { L, dx, dz, nx: dz, nz: -dx };
}
export const bearingOf = (dx, dz) => Math.atan2(dx, -dz);
export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function bbox(poly) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0, z0, x1, z1];
}
/** Points every `step` metres along a polyline, with the local frame. */
export function resample(line, step) {
  const out = [];
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const f = frame(line[i - 1], line[i]);
    for (let t = i === 1 ? 0 : (step - ((s) % step)) % step; t < f.L - 1e-6; t += step) out.push({ x: line[i - 1][0] + f.dx * t, z: line[i - 1][1] + f.dz * t, ...f, s: s + t });
    s += f.L;
  }
  const f = frame(line.at(-2), line.at(-1));
  out.push({ x: line.at(-1)[0], z: line.at(-1)[1], ...f, s });
  return out;
}
export const lineLength = (line) => line.slice(1).reduce((n, p, i) => n + dist(line[i], p), 0);

/** Carriageway segments (surface streets only: the I-80 decks pass overhead) with half widths. */
export function streetSegments(roads, box = [-250, -250, 1000, 2100]) {
  const out = [];
  for (const e of roads?.edges ?? []) {
    if (['freeway', 'ramp', 'path', 'stairs'].includes(e.kind) || /^I-80/.test(e.name ?? '')) continue;
    const half = (e.widthM ?? 8) / 2;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i];
      if (Math.max(a[0], b[0]) < box[0] || Math.min(a[0], b[0]) > box[2] || Math.max(a[1], b[1]) < box[1] || Math.min(a[1], b[1]) > box[3]) continue;
      out.push({ a, b, half, id: e.id, name: e.name });
    }
  }
  return out;
}
/** Metres from (x, z) to the nearest carriageway edge (negative inside a carriageway). */
export function streetClearance(streets, x, z) {
  let best = Infinity;
  for (const s of streets) {
    if (Math.abs(x - s.a[0]) > 120 && Math.abs(x - s.b[0]) > 120) continue;
    best = Math.min(best, segmentDistance(x, z, s.a, s.b) - s.half);
  }
  return best;
}

/** The Ferry Building placement from content/landmarks.json: origin, rotation and its model->world map. */
export function ferryTransform(doc = landmarksDoc) {
  const e = (doc?.landmarks ?? []).find((l) => l.id === 'ferry-building');
  if (!e) return null;
  const o = toLocal(e.lat, e.lon), th = (-e.headingDeg * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  return { x: o.x, z: o.z, headingDeg: e.headingDeg, rotationY: th, toWorld: (mx, mz) => [o.x + mx * c + mz * s, o.z - mx * s + mz * c] };
}

/**
 * Build the plan. ground(x, z): the drawn ground height (required). water(x, z): true over open
 * water (default: ground at most waterY + 0.05). building(id): { baseY, topY } of a footprint record.
 */
export const planSouthWaterfront = (options) => runSteps(planSouthWaterfrontSteps(options));
/** The same in steps (air-perf/steps.mjs). */
export function* planSouthWaterfrontSteps({ ground, water = null, roads = null, building = () => null, landmarks = landmarksDoc, waterY = 0, include = {} } = {}) {
  if (typeof ground !== 'function') throw TypeError('planSouthWaterfront needs ground(x, z)');
  const isWater = water ?? ((x, z) => ground(x, z) <= waterY + 0.05);
  const g = (x, z) => { const h = ground(x, z); return finite(h) ? h : waterY; };
  const drawn = (x, z) => !isWater(x, z);
  const streets = streetSegments(roads);
  const want = { ferry: true, pier14: true, seawall: true, piers: true, pier30: true, greens: true, harbor: true, flags: true, ...include };
  const stats = { dropped: { road: 0, ballpark: 0, art: 0, dry: 0 }, raised: {}, snaps: {}, strips: {}, toe: {} };
  const plan = { decks: [], strips: [], toes: [], rocks: [], rails: [], lamps: [], benches: [], bollards: [], piles: [], terraces: [], gangways: [], floats: [], facades: [], skins: [], aprons: [], flags: [], greens: [], docks: [], boats: [], colliders: [], walkable: [], stats };
  const ballparkZ = EXCLUDE.find((e) => e.id === 'ballpark')?.z ?? Infinity;
  const artCircles = EXCLUDE.filter((e) => e.kind === 'circle');
  /** Land parts: clear of carriageways, north of the ballpark, off the public-art sites. */
  function landOk(x, z, r = 0) {
    if (z > ballparkZ) { stats.dropped.ballpark++; return false; }
    if (artCircles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + r)) { stats.dropped.art++; return false; }
    if (streets.length && streetClearance(streets, x, z) < CLEAR_ROAD_M + r) { stats.dropped.road++; return false; }
    return true;
  }
  const collide = (x, z, r, id) => plan.colliders.push({ x: +x.toFixed(3), z: +z.toFixed(3), r, id });
  /**
   * The highest drawn ground under a polygon. The drawn ground is planar on each triangle of its
   * 10 m lattice, so its maximum lies on a lattice vertex inside the polygon or on the polygon's
   * outline: sample those (outline every 0.5 m) plus a 2.5 m grid.
   */
  function maxGroundIn(poly) {
    const [x0, z0, x1, z1] = bbox(poly);
    let hi = -Infinity;
    const take = (x, z) => { if (drawn(x, z)) hi = Math.max(hi, g(x, z)); };
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], L = dist(a, b), n = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k <= n; k++) take(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
    }
    for (let x = Math.ceil(x0 / 10) * 10; x <= x1; x += 10) for (let z = Math.ceil(z0 / 10) * 10; z <= z1; z += 10) if (pointInPolygon(x, z, poly)) take(x, z);
    for (let x = x0; x <= x1; x += 2.5) for (let z = z0; z <= z1; z += 2.5) if (pointInPolygon(x, z, poly)) take(x, z);
    return hi;
  }

  /** A deck polygon: a slab, fascia and dark under-deck on water edges, piles, railing. */
  function addDeck(id, poly, top, { landEdges = [], kind = 'deck', rail = true, gaps = [], walk = true } = {}) {
    const ccw = polygonArea(poly) > 0 ? poly : poly.slice().reverse();
    const hi = maxGroundIn(ccw);
    const want = top;
    if (hi > top - GAP) top = hi + GAP;
    if (top - want > 0.005) stats.raised[id] = +(top - want).toFixed(3);
    const flipped = ccw !== poly, n = poly.length;
    const land = new Set(landEdges.map(([i, j]) => (flipped ? `${n - 1 - j},${n - 1 - i}` : `${i},${j}`)));
    const edges = [];
    for (let i = 0; i < ccw.length; i++) {
      const a = ccw[i], b = ccw[(i + 1) % ccw.length], key = `${i},${(i + 1) % ccw.length}`;
      // Positive shoelace area in x/z (+z south) puts the inside on the right of each edge, so the
      // outside is the left normal.
      const f = frame(a, b), ox = f.nx, oz = f.nz;
      const mx = (a[0] + b[0]) / 2 + ox * 1.6, mz = (a[1] + b[1]) / 2 + oz * 1.6;
      const wet = !land.has(key) && (isWater(mx, mz) || g(mx, mz) < top - 1.2);
      edges.push({ a, b, wet, outward: [ox, oz] });
    }
    const deck = { id, kind, polygon: ccw.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3)]), top: +top.toFixed(3), edges };
    plan.decks.push(deck);
    if (walk) plan.walkable.push({ id, polygon: deck.polygon, top: deck.top });
    for (const e of edges) {
      if (!e.wet) continue;
      const f = frame(e.a, e.b);
      if (kind !== 'boarding-float') for (let t = 2; t < f.L - 1; t += 4.2) plan.piles.push({ x: e.a[0] + f.dx * t - e.outward[0] * 0.5, z: e.a[1] + f.dz * t - e.outward[1] * 0.5, top: top - 0.55 });
      if (!rail) continue;
      let runs = [[0, f.L]];
      for (const gp of gaps) {
        const along = (gp[0] - e.a[0]) * f.dx + (gp[1] - e.a[1]) * f.dz, off = segmentDistance(gp[0], gp[1], e.a, e.b);
        if (off > 2.5 || along < -2 || along > f.L + 2) continue;
        runs = runs.flatMap(([s0, s1]) => [[s0, Math.min(s1, along - 2.4)], [Math.max(s0, along + 2.4), s1]]).filter(([s0, s1]) => s1 - s0 > 1);
      }
      for (const [s0, s1] of runs) {
        const inset = 0.35, p = (s) => [e.a[0] + f.dx * s - e.outward[0] * inset, e.a[1] + f.dz * s - e.outward[1] * inset];
        addRail(`${id}-rail`, [p(s0 + 0.2), p(s1 - 0.2)], top, false);
      }
    }
    return deck;
  }
  /** A railing on a deck or coping. Colliders only where drawn land lies past it (else the shore wall stops the cab). */
  function addRail(id, line, top, coping) {
    const rail = { id, line: line.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3)]), base: +(top + (coping ? COPING : 0)).toFixed(3), height: RAIL_HEIGHT };
    plan.rails.push(rail);
    for (const st of resample(line, RAIL_COLLIDER_STEP)) {
      if (!drawn(st.x + st.nx * 1.5, st.z + st.nz * 1.5)) continue;
      if (st.z > ballparkZ || (streets.length && streetClearance(streets, st.x, st.z) < CLEAR_ROAD_M)) continue;
      collide(st.x, st.z, 0.1, id);
    }
  }
  function addLamp(id, x, z, y, heading) {
    if (!landOk(x, z, 0.2)) return false;
    plan.lamps.push({ id, x, z, y, heading });
    collide(x, z, 0.18, id);
    return true;
  }
  function addBench(id, x, z, y, heading) {
    if (!landOk(x, z, 1)) return false;
    plan.benches.push({ id, x, z, y, heading });
    const sx = Math.cos(heading) * 0.55, sz = Math.sin(heading) * 0.55;
    collide(x + sx, z + sz, 0.42, id); collide(x - sx, z - sz, 0.42, id);
    return true;
  }

  yield;
  // ---- Seawall promenade strips (deck over the coarse shore, seawall face, coping, railing).
  if (want.seawall) for (const run of SEAWALL) {
    yield;
    const st = resample(run.line, 2);
    const rows = st.map((p) => {
      // Promenade level: the upper quartile of the drawn ground 6-26 m inland, past the game's
      // shore slope (a single hump does not set it).
      const hs = [];
      for (let w = 6; w <= 26; w += 2) { const x = p.x - p.nx * w, z = p.z - p.nz * w; if (drawn(x, z)) hs.push(g(x, z)); }
      hs.sort((a, b) => a - b);
      return { p, level: hs.length ? hs[Math.floor(hs.length * 0.75)] : -Infinity };
    });
    const known = rows.filter((r) => finite(r.level)).map((r) => r.level);
    const base = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 3.2;
    for (const r of rows) if (!finite(r.level)) r.level = base;
    // Smooth the level along the run (+-8 m), then find how far inland the deck must reach.
    const level = rows.map((_, i) => { const w = rows.slice(Math.max(0, i - 4), i + 5); return w.reduce((a, b) => a + b.level, 0) / w.length; });
    const width = rows.map(({ p }, i) => {
      let w = STRIP_MIN_M;
      for (let t = 0.5; t <= STRIP_MAX_M; t += 0.5) {
        const x = p.x - p.nx * t, z = p.z - p.nz * t;
        if (drawn(x, z) && g(x, z) >= level[i] - STRIP_TOLERANCE) { w = Math.max(STRIP_MIN_M, t + 0.5); break; }
        w = t + 0.5;
      }
      return Math.min(STRIP_MAX_M, w);
    });
    // Widths: a running max over +-3 stations so the inner edge does not saw back and forth.
    const W0 = width.map((_, i) => Math.max(...width.slice(Math.max(0, i - 3), i + 4)));
    // Never onto a carriageway: the inner edge keeps 2 m from the nearest one.
    const W1 = W0.map((_, i) => { const w = W0.slice(Math.max(0, i - 4), i + 5); return w.reduce((a, b) => a + b, 0) / w.length; });
    const W = W1.map((w, i) => { const { p } = rows[i]; while (w > STRIP_MIN_M && streets.length && streetClearance(streets, p.x - p.nx * w, p.z - p.nz * w) < 2) w -= 0.5; return w; });
    // Deck top: the level, raised where the drawn ground under the strip would reach it.
    // Each station covers the run +-1.1 m either side, out to the widest neighbouring width, so the
    // deck between two stations (which takes the lower of their tops) still clears the ground.
    const top = rows.map(({ p }, i) => {
      let hi = -Infinity;
      const wMax = Math.max(...W.slice(Math.max(0, i - 1), i + 2));
      for (const u of [-1.1, -0.55, 0, 0.55, 1.1]) for (let t = 0; t <= wMax; t += 0.4) {
        const x = p.x + p.dx * u - p.nx * t, z = p.z + p.dz * u - p.nz * t;
        if (drawn(x, z)) hi = Math.max(hi, g(x, z));
      }
      return Math.max(level[i], hi + GAP + 0.005);
    });
    const topS = top.map((_, i) => Math.max(...top.slice(Math.max(0, i - 1), i + 2)));
    const strip = { id: run.id, name: run.name, outer: [], inner: [], top: [] };
    rows.forEach(({ p }, i) => {
      strip.outer.push([+p.x.toFixed(3), +p.z.toFixed(3)]);
      strip.inner.push([+(p.x - p.nx * W[i]).toFixed(3), +(p.z - p.nz * W[i]).toFixed(3)]);
      strip.top.push(+topS[i].toFixed(3));
    });
    plan.strips.push(strip);
    // Rock toe: where the game's coarse shore slope runs on past the seawall, a riprap revetment
    // (a bumpy slope 0.3-0.5 m over the drawn ground, from the seawall foot into the water) and
    // loose rocks on it. Rincon's edge shows surf on rock in the photo.
    const toe = { id: run.id, cols: 13, rows: [] };
    rows.forEach(({ p }, i) => {
      if (run.id === 'rincon') {
        // The photographed waterline follows the surveyed wall. The ten-metre terrain
        // cell boundaries behind it would otherwise create square shelves in the bay.
        const reach = 3.7 + .55*Math.sin(i*.19) + .24*Math.sin(i*.63);
        const points = [];
        for (let k=0; k<toe.cols; k++) {
          const t=k/(toe.cols-1);
          const y=waterY + .98 - 1.65*t + (hash01(run.id+i+'-'+k)-.5)*.19;
          points.push([p.x+p.nx*t*reach,y,p.z+p.nz*t*reach]);
        }
        toe.rows.push({reach,points});
        for (let j=0; j<2; j++) {
          const key=run.id+'-revetment-'+i+'-'+j;
          const t=.2+.36*j+.14*hash01(key);
          plan.rocks.push({x:p.x+p.nx*t*reach,z:p.z+p.nz*t*reach,
            y:waterY+.95-1.65*t,s:.51+.33*hash01(key+'s'),r:hash01(key+'r')*6.283,tone:hash01(key+'t')});
        }
        stats.toe[run.id]=Math.max(stats.toe[run.id] ?? 0,reach);
        return;
      }
      let end = 0;
      for (let t = 0.5; t <= 22; t += 0.5) { const x = p.x + p.nx * t, z = p.z + p.nz * t; if (isWater(x, z) && g(x, z) <= waterY + 0.05) break; end = t; }
      // The drawn mesh slopes on to the next lattice point (up to 10 m past the water flag), so the
      // revetment runs 8 m past it and its last column dives under the water.
      const reach = end >= 1 ? end + 8 : 0, row = [];
      for (let k = 0; k < toe.cols; k++) {
        const t = (k / (toe.cols - 1)) * reach, x = p.x + p.nx * t, z = p.z + p.nz * t;
        // The drawn mesh slopes on past the lattice water flag, so follow its height, not the flag;
        // where it has reached the sea the revetment dives under the surface.
        const h = g(x, z), above = h > waterY + 0.03, base = above ? h : waterY - 0.75;
        let y = base + 0.32 + (hash01(`${run.id}-toe-${i}-${k}`) - 0.5) * 0.3;
        if (k === 0) y = Math.min(topS[i] - 0.7, Math.max(y, base + 0.45));
        if (k === toe.cols - 1) y = waterY - 0.6;
        row.push([+x.toFixed(3), +y.toFixed(3), +z.toFixed(3)]);
      }
      toe.rows.push({ reach, points: row });
      if (end < 1) return;
      stats.toe[run.id] = Math.max(stats.toe[run.id] ?? 0, end);
      for (let t = 0.9; t <= end + 1.2; t += 1.45) {
        const key = `${run.id}-${i}-${t.toFixed(1)}`, j = hash01(key) - 0.5, k = hash01(key + 'z') - 0.5;
        const x = p.x + p.nx * t + p.dx * j * 1.4, z = p.z + p.nz * t + p.dz * j * 1.4 + k * 0.3;
        const y = Math.max(waterY - 0.7, g(x, z)) + 0.42;
        if (y > topS[i] - 0.5) continue;
        plan.rocks.push({ x, z, y, s: 0.8 + hash01(key + 's') * 0.8, r: hash01(key + 'r') * 6.283, tone: hash01(key + 't') });
      }
    });
    plan.toes.push(toe);
    plan.walkable.push({ id: run.id, polygon: [...strip.outer, ...strip.inner.slice().reverse()], top: Math.min(...strip.top), strip: true });
    stats.strips[run.id] = { length: +lineLength(run.line).toFixed(1), widthMax: Math.max(...W), widthMean: +(W.reduce((a, b) => a + b, 0) / W.length).toFixed(2), top: [+Math.min(...topS).toFixed(2), +Math.max(...topS).toFixed(2)] };
    // Railing on the coping: one run per seawall, a hair inside the edge.
    const railLine = rows.map(({ p }) => [p.x - p.nx * 0.3, p.z - p.nz * 0.3]);
    addRail(`${run.id}-rail`, railLine, Math.max(...topS) > 0 ? topS.reduce((a, b) => Math.max(a, b)) : base, true);
    plan.rails.at(-1).profile = topS.map((v) => +(v + COPING).toFixed(3));
    // Twin-lantern lamps 1.4 m in from the edge, benches 3.2 m in, facing the bay.
    for (const q of resample(run.line, LAMP_SPACING_M)) {
      const i = Math.min(rows.length - 1, Math.round(q.s / 2));
      addLamp(`${run.id}-lamp-${Math.round(q.s)}`, q.x - q.nx * 1.4, q.z - q.nz * 1.4, topS[i], bearingOf(q.nx, q.nz));
    }
    for (const q of resample(run.line, BENCH_SPACING_M).slice(1)) {
      const i = Math.min(rows.length - 1, Math.round((q.s + 15) / 2));
      if (W[i] < 5.5) continue;
      const s = q.s + 15; if (s > lineLength(run.line) - 3) continue;
      const at = st[i];
      addBench(`${run.id}-bench-${Math.round(s)}`, at.x - at.nx * 3.2, at.z - at.nz * 3.2, topS[i], Math.atan2(at.dz, at.dx));
    }
  }

  yield;
  // ---- Ferry Building bay side, ferry gates, plaza, flags.
  const fb = ferryTransform(landmarks);
  if (want.ferry && fb) {
    const floor = g(fb.x, fb.z);
    const gaps = FERRY.gates.map((gt) => gt.gangway[0]);
    addDeck('pier-one', PIER_ONE.polygon, PIER_ONE.deckY, { kind: 'finger-pier', landEdges: PIER_ONE.landEdges });
    const landings = new Map();
    for (const {id, polygon, floating} of landingOutlines) {
      const landing = addDeck(id, polygon, floating ? waterY + .8 : PIER_ONE.deckY,
        {kind:floating ? 'boarding-float' : 'finger-pier', rail:false});
      landings.set(id, landing);
    }
    for (const [from, to, a, b] of [
      ['pier-one-half', 'tideline-float', [-109.6,-209.94], [-91.02,-223.17]],
      ['hornblower-landing', 'hornblower-float-1', [-58.568,-298.866], [-33.55,-312.42]],
    ]) {
      plan.gangways.push({id:to+'-gangway', a:[...a,landings.get(from).top], b:[...b,landings.get(to).top], width:1.9, canopy:false});
    }
    const ferryDecks = FERRY.decks.map((d) => addDeck(d.id, d.polygon, floor, { landEdges: d.landEdges, kind: d.kind, gaps }));
    const deck = { top: Math.max(...ferryDecks.map((d) => d.top)), edges: ferryDecks.flatMap((d) => d.edges.filter((e) => e.wet).map((e) => ({ ...e, top: d.top }))) };
    for (const gt of FERRY.gates) {
      // Snap the gangway root onto the nearest deck edge.
      let best = null;
      for (const e of deck.edges) {
        const f = frame(e.a, e.b), t = Math.min(f.L, Math.max(0, (gt.gangway[0][0] - e.a[0]) * f.dx + (gt.gangway[0][1] - e.a[1]) * f.dz));
        const p = [e.a[0] + f.dx * t, e.a[1] + f.dz * t], d = dist(p, gt.gangway[0]);
        if (!best || d < best.d) best = { p, d, top: e.top };
      }
      stats.snaps[gt.id] = +best.d.toFixed(2);
      best.p = best.p.map((v) => +v.toFixed(3));
      const fl = gt.float, b = (fl.bearing * Math.PI) / 180, fx = Math.sin(b), fz = -Math.cos(b);
      // The gangway lands on the float's near end.
      const ends = [[fl.x - fx * fl.length / 2, fl.z - fz * fl.length / 2], [fl.x + fx * fl.length / 2, fl.z + fz * fl.length / 2]];
      const landing = dist(ends[0], best.p) < dist(ends[1], best.p) ? ends[0] : ends[1];
      const tip = [landing[0] + (fl.x - landing[0]) * 0.12, landing[1] + (fl.z - landing[1]) * 0.12];
      const floatTop = waterY + FLOAT_FREEBOARD;
      plan.gangways.push({ id: gt.id, a: [...best.p, best.top], b: [...tip, floatTop + 0.05], width: 3.2, canopy: gt.canopy });
      plan.floats.push({ id: gt.id, x: fl.x, z: fl.z, heading: b, length: fl.length, width: fl.width, top: floatTop, canopy: gt.canopy, name: gt.name });
      for (const k of [-0.42, 0, 0.42]) plan.piles.push({ x: fl.x + fx * fl.length * k + Math.cos(b) * (fl.width / 2 + 0.5), z: fl.z + fz * fl.length * k + Math.sin(b) * (fl.width / 2 + 0.5), top: floatTop + 3.4 });
    }
    // The open stepped seating appears in the Port's 2024 existing site plan
    // and in the organizer's WETA Plaza installation photographs.
    const plaza = FERRY.plaza;
    const terracePoint = (x,z) => [
      plaza.x+x*Math.cos(plaza.yaw)+z*Math.sin(plaza.yaw),
      plaza.z-x*Math.sin(plaza.yaw)+z*Math.cos(plaza.yaw),
    ];
    const terrace = (id,x0,x1,z0,z1,h) => {
      const polygon = [[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(([x,z])=>terracePoint(x,z));
      const tier = {id, polygon, base:ferryDecks[1].top, top:ferryDecks[1].top+h};
      plan.terraces.push(tier);
      plan.walkable.push({id,polygon,top:tier.top});
    };
    for(let i=0;i<3;i++) {
      const outer=4.2-i*.9;
      terrace('weta-seat-left-'+i,-11,-1.5,outer-.9,outer,(i+1)*.35);
      terrace('weta-seat-right-'+i,1.5,11,outer-.9,outer,(i+1)*.35);
    }
    for(let i=0;i<6;i++) {
      const outer=4.2-i*.45;
      terrace('weta-stair-'+i,-1.5,1.5,outer-.45,outer,(i+1)*.175);
    }
    terrace('weta-upper-landing',-11,11,-3.8,1.5,1.05);
    for (const e of deck.edges) {
      const f = frame(e.a, e.b);
      for (let t = 8; t < f.L - 6; t += 26) {
        const x = e.a[0] + f.dx * t - e.outward[0] * 1.3, z = e.a[1] + f.dz * t - e.outward[1] * 1.3;
        if (gaps.some((gp) => Math.hypot(gp[0] - x, gp[1] - z) < 5)) continue;
        addLamp(`ferry-lamp-${plan.lamps.length}`, x, z, e.top, bearingOf(e.outward[0], e.outward[1]));
      }
    }
    // Keep the path through the center of the WETA forecourt open.
    for (const station of [-152, -119]) {
      const [x, z] = fb.toWorld(station, 4);
      addLamp(`weta-light${station}`, x, z, ferryDecks[1].top, Math.PI / 2 - fb.rotationY);
      const [bx, bz] = fb.toWorld(station + 2.5, 4);
      addBench(`weta-bench${station}`, bx, bz, ferryDecks[1].top, -fb.rotationY);
    }
    if (want.flags) for (const [mx, my, mz] of FERRY.flags) {
      const [x, z] = fb.toWorld(mx, mz);
      plan.flags.push({ x, z, y: floor + my - 0.3, height: 8.5, heading: fb.rotationY });
    }
  }

  yield;
  // ---- Pier 14: walkway on piles with a round end, railings, lamps.
  if (want.pier14) {
    const f = frame(PIER14.root, PIER14.end), h = PIER14.widthM / 2, out = [];
    const root = [PIER14.root[0] - f.dx * 2, PIER14.root[1] - f.dz * 2];
    out.push([root[0] + f.nx * h, root[1] + f.nz * h]);
    // Round end: from the left edge's tangent round the far side to the right edge.
    const c = PIER14.end, r = PIER14.endRadiusM, al = Math.PI - Math.asin(Math.min(1, h / r));
    for (let k = 0; k <= 16; k++) { const ph = al - (k / 16) * 2 * al; out.push([c[0] + r * (Math.cos(ph) * f.dx + Math.sin(ph) * f.nx), c[1] + r * (Math.cos(ph) * f.dz + Math.sin(ph) * f.nz)]); }
    out.push([root[0] - f.nx * h, root[1] - f.nz * h]);
    const level = Math.max(...[12, 18, 24].map((t) => g(PIER14.root[0] - f.dx * t, PIER14.root[1] - f.dz * t)));
    const walk = addDeck('pier-14', out, Math.max(level, waterY + 2.6), { kind: 'pier' });
    for (let t = 20; t < f.L - 4; t += 24) for (const side of [1, -1]) addLamp(`pier14-lamp-${t}-${side}`, PIER14.root[0] + f.dx * t + f.nx * side * (h - 0.5), PIER14.root[1] + f.dz * t + f.nz * side * (h - 0.5), walk.top, bearingOf(f.nx * side, f.nz * side));
    for (let t = 32; t < f.L - 10; t += 36) addBench(`pier14-bench-${t}`, PIER14.root[0] + f.dx * t, PIER14.root[1] + f.dz * t, walk.top, Math.atan2(f.dz, f.dx));
  }

  yield;
  // ---- Historic piers: bulkhead fronts, slip-side skins, aprons with fascia and piles.
  if (want.piers) for (const pier of PIERS) {
    yield;
    const rec = building(pier.building);
    const front = pier.front;
    // Deck level: the sidewalk in front of the bulkhead, else the pier deck 10 m inside its land end.
    const side = pier.sides[1], sf = frame(side[0], side[1]);
    const deckTop = front ? g(...offsetPoint(front.slice(0, 2), 0.5, 4)) : g(side[0][0] - sf.dx * 10, side[0][1] - sf.dz * 10);
    const top = rec && finite(rec.topY) ? rec.topY : deckTop + 9;
    if (front && pier.style) {
      const f = frame(front[0], front[1]);
      plan.facades.push({ id: pier.id, style: pier.style, label: pier.label, a: front[0], b: front[1], front: front.map((p) => [...p]), base: +deckTop.toFixed(3), roof: +top.toFixed(3), normal: [f.nx, f.nz], offset: pier.frontOffset ?? FACE_OFFSET, length: f.L });
      // Bollards on the sidewalk in front of the portal (as photographed at Pier 28).
      const mid = front.length > 2 ? front[1] : [(front[0][0] + front[1][0]) / 2, (front[0][1] + front[1][1]) / 2];
      for (let k = -2; k <= 2; k++) {
        const x = mid[0] + f.dx * k * 1.6 + f.nx * 2.2, z = mid[1] + f.dz * k * 1.6 + f.nz * 2.2;
        if (!landOk(x, z, 0.12)) continue;
        plan.bollards.push({ x, z, y: g(x, z) }); collide(x, z, 0.11, `${pier.id}-bollard`);
      }
    }
    for (const [i, side] of pier.sides.entries()) {
      const f = frame(side[0], side[1]);
      plan.skins.push({ id: `${pier.id}-side-${i}`, a: side[0], b: side[1], base: +deckTop.toFixed(3), top: +(top - 0.08).toFixed(3), normal: [f.nx, f.nz], offset: FACE_OFFSET, length: f.L, doorPitch: 11.4 });
      if (pier.apron === false) continue;
      // Apron: a narrow deck along the slip wall, the wall's own length, from the wall out.
      const ax = f.nx * APRON_M, az = f.nz * APRON_M, e0 = 1.2;
      const poly = [[side[0][0] + f.dx * e0, side[0][1] + f.dz * e0], [side[1][0] - f.dx * e0, side[1][1] - f.dz * e0], [side[1][0] - f.dx * e0 + ax, side[1][1] - f.dz * e0 + az], [side[0][0] + f.dx * e0 + ax, side[0][1] + f.dz * e0 + az]];
      const apron = addDeck(`${pier.id}-apron-${i}`, poly, deckTop, { kind: 'apron', rail: false, walk: false });
      plan.aprons.push({ id: apron.id, a: side[0], b: side[1], normal: [f.nx, f.nz], top: apron.top });
      for (let t = 6; t < f.L - 4; t += 12) plan.bollards.push({ x: side[0][0] + f.dx * t + ax * 0.86, z: side[0][1] + f.dz * t + az * 0.86, y: apron.top });
    }
  }
  function offsetPoint(line, tFrac, off) {
    const f = frame(line[0], line[1]), t = f.L * tFrac;
    return [line[0][0] + f.dx * t + f.nx * off, line[0][1] + f.dz * t + f.nz * off];
  }

  yield;
  // ---- Pier decks the game draws as water (Pier 30-32's east half, Pier 40).
  if (want.pier30) for (const d of PIER_DECKS) {
    yield;
    const deck = addDeck(d.id, d.polygon, g(...d.level), { kind: 'pier', landEdges: d.landEdges });
    stats[d.id] = deck.top;
  }

  yield;
  // ---- Landscaped greens: turf beds 12 cm above their ground, with a low curb.
  if (want.greens) for (const gr of GREENS) {
    yield;
    const poly = gr.polygon;
    const ccw = polygonArea(poly) > 0 ? poly : poly.slice().reverse();
    // The bed sits on whichever is higher: the drawn ground or a promenade strip under it.
    let hi = maxGroundIn(ccw);
    for (const s of plan.strips) for (const [x, z] of ccw) if (pointInPolygon(x, z, [...s.outer, ...s.inner.slice().reverse()])) hi = Math.max(hi, Math.max(...s.top));
    if (!finite(hi)) { stats.dropped.dry++; continue; }
    plan.greens.push({ id: gr.id, name: gr.name, polygon: ccw, top: +(hi + GREEN_RISE).toFixed(3) });
  }

  yield;
  // ---- South Beach Harbor: docks, fingers, boats.
  if (want.harbor) {
    const top = waterY + DOCK_TOP;
    /** The part of a->b over open water (docks never ride up the game's coarse shore slope). */
    const wetSpan = (a, b) => {
      const f = frame(a, b); let t0 = null, t1 = null;
      for (let t = 0; t <= f.L; t += 0.5) if (isWater(a[0] + f.dx * t, a[1] + f.dz * t) && isWater(a[0] + f.dx * t + f.nx * 1.5, a[1] + f.dz * t + f.nz * 1.5) && isWater(a[0] + f.dx * t - f.nx * 1.5, a[1] + f.dz * t - f.nz * 1.5)) { t0 ??= t; t1 = t; }
      if (t0 === null || t1 - t0 < 4) return null;
      t0 = Math.min(t1, t0 + 1);
      return [[a[0] + f.dx * t0, a[1] + f.dz * t0], [a[0] + f.dx * t1, a[1] + f.dz * t1]];
    };
    const dockRect = (id, a0, b0, width, kind) => {
      const span = wetSpan(a0, b0);
      if (!span) { stats.dropped.dry++; return; }
      const [a, b] = span, f = frame(a, b);
      plan.docks.push({ id, kind, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, heading: bearingOf(f.dx, f.dz), length: f.L, width, top });
    };
    HARBOR.docks.forEach((line, di) => {
      const [a, b] = line, f = frame(a, b);
      dockRect(`dock-${di}`, a, b, 2.4, 'main');
      const fingerWet = (x, z) => isWater(x, z);
      for (let t = 6, k = 0; t < f.L - 2; t += HARBOR.slipPitchM, k++) {
        for (const side of [1, -1]) {
          const key = `sbh-${di}-${k}-${side}`, u = hash01(key);
          // A finger between every second slip.
          if (k % 2 === 0) {
            const fx = a[0] + f.dx * (t - HARBOR.slipPitchM / 2), fz = a[1] + f.dz * (t - HARBOR.slipPitchM / 2);
            const L = 8.4, cx = fx + f.nx * side * (1.2 + L / 2), cz = fz + f.nz * side * (1.2 + L / 2);
            if (fingerWet(cx, cz) && fingerWet(cx + f.nx * side * L / 2, cz + f.nz * side * L / 2) && fingerWet(cx - f.nx * side * L / 2, cz - f.nz * side * L / 2)) plan.docks.push({ id: `${key}-finger`, kind: 'finger', x: fx + f.nx * side * (1.2 + L / 2), z: fz + f.nz * side * (1.2 + L / 2), heading: bearingOf(f.nx, f.nz), length: L, width: 0.75, top: top - 0.04 });
          }
          if (u > HARBOR.occupancy) continue;
          const kind = hash01(key + 'k') < HARBOR.sailShare ? 'sail' : 'motor';
          const length = kind === 'sail' ? 8.2 + hash01(key + 'l') * 4.4 : 8.8 + hash01(key + 'l') * 4.2;
          const off = 1.2 + 0.7 + length / 2, x = a[0] + f.dx * t + f.nx * side * off, z = a[1] + f.dz * t + f.nz * side * off;
          // Bow toward the dock.
          const heading = bearingOf(-f.nx * side, -f.nz * side);
          const hx = Math.sin(heading), hz = -Math.cos(heading);
          const beam = length * (kind === 'sail' ? 0.33 : 0.36), rx = -hz, rz = hx;
          const wet = [-0.5, 0, 0.5].every((q) => [-0.5, 0, 0.5].every((w) => isWater(x + hx * length * q + rx * beam * w, z + hz * length * q + rz * beam * w)));
          if (!wet) { stats.dropped.dry++; continue; }
          plan.boats.push({ id: key, kind, x, z, heading, length, beam, hull: Math.floor(hash01(key + 'h') * 11), canvas: Math.floor(hash01(key + 'c') * 8), phase: hash01(key + 'p') * 6.283, flybridge: kind === 'motor' && hash01(key + 'f') < 0.4 });
        }
      }
      for (let t = 4; t < f.L; t += 18) plan.piles.push({ x: a[0] + f.dx * t + f.nx * 1.5 * (t % 36 < 18 ? 1 : -1), z: a[1] + f.dz * t + f.nz * 1.5 * (t % 36 < 18 ? 1 : -1), top: waterY + 3.2 });
    });
    dockRect('headwalk', HARBOR.headwalk[0], HARBOR.headwalk[1], 3.6, 'headwalk');
    dockRect('south-walkway', HARBOR.walkway[0], HARBOR.walkway[1], 5, 'fixed');
    const fixed = plan.docks.find((d) => d.id === 'south-walkway'); if (fixed) fixed.top = waterY + 2.4;
    for (let i = 1; i < HARBOR.breakwater.length; i++) dockRect(`breakwater-${i}`, HARBOR.breakwater[i - 1], HARBOR.breakwater[i], 3.2, 'breakwater');
  }
  stats.counts = Object.fromEntries(Object.entries(plan).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]));
  return plan;
}

/** A short fingerprint of a plan for regression tests: counts and rounded sums. */
export function planDigest(plan) {
  const sum = (a, f) => +a.reduce((n, v) => n + f(v), 0).toFixed(1);
  return { ...plan.stats.counts, boatX: sum(plan.boats, (b) => b.x), lampZ: sum(plan.lamps, (l) => l.z) };
}
