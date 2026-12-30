// Upper Market Street from Octavia Boulevard to Castro Street (issue 733): where the F-line's rails, its overhead
// wires and the rainbow flag over the plaza at Castro stand. Pure data from the road graph; index.js draws it.
//
// Market here is two one-way carriageways (…201 westbound, …101 eastbound) whose centre lines run a few metres
// apart. The F Market & Wharves streetcars run in the inner lanes out to Castro Street (sfmta.com, "F Market &
// Wharves", route map; read 2026-12-29). The rails lie in the asphalt; the wires hang from span wires strung
// between poles at the curbs. The flag flies over the plaza on the south side of Market, west of Castro.
import { createPoleCheck } from '../street-fixes/poles-off-road.mjs';
import { createRoadDepth } from '../street-fixes/road-depth.mjs';

/** The westbound carriageway, Octavia Boulevard (the freeway's end) to Castro Street, in order. */
export const WESTBOUND = ['c8760202', 'c8760203', 'c8761201', 'c8762201', 'c8762202', 'c8763201', 'c8764201', 'c8765201', 'c8766201', 'c8767201'];
/** The eastbound carriageway over the same blocks. */
export const EASTBOUND = ['c8767101', 'c8766101', 'c8765101', 'c8764101', 'c8763101', 'c8762102', 'c8762101', 'c8761101', 'c8760102', 'c8760101'];

export const TRACK = Object.freeze({
  /** Metres from the middle of the street to each track's centre: the inner lane of each carriageway. */
  offset: 1.9,
  /** Metres from a carriageway's inner edge to the track's centre. */
  inner: 1.8,
  gauge: 1.435,
  /** Metres between samples along the street. */
  step: 2,
});
export const WIRE = Object.freeze({ contact: 5.6, span: 6.6, poleTop: 7.4, poleEvery: 36, clearOfCorner: 14, curbSetback: 0.55 });
export const FLAG = Object.freeze({ pole: 21, width: 9.1, height: 6.1, stripes: ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'] });

const chain = (roads, ids) => {
  const by = new Map(roads.edges.map((e) => [e.id, e])), out = [];
  for (const id of ids) {
    const e = by.get(id);
    if (!e) throw new Error('upper Market: no edge ' + id);
    for (const p of e.points) { const q = out.at(-1); if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5) out.push([p[0], p[1]]); }
  }
  return out;
};
const nearestOn = (line, x, z) => {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0, px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) best = { x: px, z: pz, d };
  }
  return best;
};
/** A polyline resampled every `step` metres: [{ x, z, tx, tz, s }] with (tx, tz) the unit direction. */
function resample(line, step) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const len = cum.at(-1), n = Math.max(1, Math.round(len / step)), out = [];
  let k = 1;
  for (let i = 0; i <= n; i++) {
    const s = (len * i) / n;
    while (k < line.length - 1 && cum[k] < s) k++;
    const [ax, az] = line[k - 1], [bx, bz] = line[k], seg = cum[k] - cum[k - 1] || 1, t = (s - cum[k - 1]) / seg;
    out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s });
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out[i].tx = (b.x - a.x) / l; out[i].tz = (b.z - a.z) / l;
  }
  return out;
}

/** Everything index.js draws, from the road graph: { middle, tracks, poles, spans, flag, castro }. `blocked(x, z, r)`: a building there (circleBlocked). */
export function upperMarketSite(roads, blocked = () => false) {
  const steps = upperMarketSiteSteps(roads, blocked);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** The same in steps (a generator returning the site), for the start queue: no step takes more than a few milliseconds. */
export function* upperMarketSiteSteps(roads, blocked = () => false) {
  const west = chain(roads, WESTBOUND), east = chain(roads, EASTBOUND);
  // only the streets round this stretch: the road indexes then take milliseconds, not the whole city's 80 each
  const all = [...west, ...east], PAD = 90;
  const box = [Math.min(...all.map((q) => q[0])) - PAD, Math.min(...all.map((q) => q[1])) - PAD, Math.max(...all.map((q) => q[0])) + PAD, Math.max(...all.map((q) => q[1])) + PAD];
  const near = { ...roads, edges: roads.edges.filter((e) => e.points.some(([x, z]) => x > box[0] && x < box[2] && z > box[1] && z < box[3])
    || e.points.some(([x], i) => i > 0 && Math.min(x, e.points[i - 1][0]) < box[2] && Math.max(x, e.points[i - 1][0]) > box[0] && Math.min(e.points[i][1], e.points[i - 1][1]) < box[3] && Math.max(e.points[i][1], e.points[i - 1][1]) > box[1])) };
  yield;
  // the middle of the street: halfway between the two carriageways' centre lines, smoothed over 4 m
  const middle = resample(west.map(([x, z]) => { const q = nearestOn(east, x, z); return [(x + q.x) / 2, (z + q.z) / 2]; }), TRACK.step);
  yield;
  const by = new Map(roads.edges.map((e) => [e.id, e])), half = by.get(WESTBOUND[0]).widthM / 2;
  // Each track in its carriageway's inner lane, TRACK.inner metres in from that carriageway's inner edge; where the two
  // carriageways overlap, TRACK.offset either side of the middle. The middle is re-centred on the two centre lines here.
  for (const p of middle) {
    const a = nearestOn(west, p.x, p.z), b = nearestOn(east, p.x, p.z), apart = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.ux = (b.x - a.x) / apart; p.uz = (b.z - a.z) / apart; p.x = (a.x + b.x) / 2; p.z = (a.z + b.z) / 2;
    p.track = Math.max(TRACK.offset, apart / 2 - half + TRACK.inner); p.apart = apart;
  }
  // where the two carriageways meet in one point (the ends), the across direction of the nearest sample where they part
  for (let i = 0; i < middle.length; i++) if (middle[i].apart <= 1.05 || !(middle[i].ux || middle[i].uz)) {
    let k = 1;
    while (k < middle.length && !(middle[i + k]?.apart > 1.05) && !(middle[i - k]?.apart > 1.05)) k++;
    const q = middle[i + k]?.apart > 1.05 ? middle[i + k] : middle[i - k];
    if (q) { middle[i].ux = q.ux; middle[i].uz = q.uz; }
  }
  yield;
  // smooth the middle, the across direction and the track offset over 20 m either way: the carriageways' centre
  // lines jog at each junction, and the rails must bend gently through it (a streetcar cannot swerve)
  const raw = middle.map((p) => ({ x: p.x, z: p.z, ux: p.ux, uz: p.uz, track: p.track })), W = 10;
  for (let i = 0; i < middle.length; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(middle.length - 1, i + W), n = hi - lo + 1, m = { x: 0, z: 0, ux: 0, uz: 0, track: 0 };
    for (let k = lo; k <= hi; k++) for (const key in m) m[key] += raw[k][key] / n;
    const l = Math.hypot(m.ux, m.uz) || 1;
    Object.assign(middle[i], { x: m.x, z: m.z, ux: m.ux / l, uz: m.uz / l, track: Math.max(TRACK.offset, m.track) });
  }
  // (x, z) => the point `d` metres from the middle toward the eastbound carriageway (negative: toward the westbound)
  const aside = (p, d) => [p.x + p.ux * d, p.z + p.uz * d];
  // each rail a full lane-width from any curb: where the smoothed track runs close to the median's nose, push it out
  // and widen the bend smoothly (the most over 10 m either way, then the mean over the same)
  const roadDepth = createRoadDepth(near, { reach: 12 });
  yield;
  const CLEAR = TRACK.gauge / 2 + 0.7;
  const offsets = [];
  for (const side of [-1, 1]) {
    const need = middle.map((p) => { let d = p.track; while (d < p.track + 2.5 && roadDepth(...aside(p, side * d)) < CLEAR) d += 0.1; return d; });
    const wide = need.map((_, i) => Math.max(...need.slice(Math.max(0, i - 5), i + 6)));
    offsets.push(wide.map((_, i) => { const w = wide.slice(Math.max(0, i - 5), i + 6); return Math.max(need[i], w.reduce((a, b) => a + b, 0) / w.length); }));
    yield;
  }
  yield;
  const tracks = [-1, 1].map((side, k) => middle.map((p, i) => { const [x, z] = aside(p, side * offsets[k][i]); return { ...p, track: offsets[k][i], x, z }; }));
  // the corners: where another street meets Market
  const names = new Set([...WESTBOUND, ...EASTBOUND]), others = new Set(roads.edges.filter((e) => e.name !== 'Market St').flatMap((e) => [e.a, e.b]));
  const cornerPoints = [];
  for (const id of names) { const m = by.get(id); if (others.has(m.a)) cornerPoints.push(m.points[0]); if (others.has(m.b)) cornerPoints.push(m.points.at(-1)); }
  const depth = roadDepth, inRoad = createPoleCheck(near);
  yield;
  const poles = [], spans = [];
  // a pair of poles across the street at sample p, or null where a corner, a building or the road is in the way
  const station = (p) => {
    if (!p || cornerPoints.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < WIRE.clearOfCorner)) return null;
    // walk out from the middle on each side to the first metre past the curb, then the setback onto the sidewalk
    const pair = [];
    for (const side of [-1, 1]) {
      let d = p.track + 1;
      while (d < 30 && depth(...aside(p, side * d)) > 0) d += 0.25;
      const [x, z] = aside(p, side * (d + WIRE.curbSetback));
      pair.push({ x, z, side });
    }
    return pair.every((q) => depth(q.x, q.z) < 0 && depth(q.x, q.z) > -2.5 && !blocked(q.x, q.z, 0.3) && !inRoad(q.x, q.z)) ? pair : null;
  };
  for (let s = WIRE.poleEvery / 2; s < middle.at(-1).s; s += WIRE.poleEvery) {
    // the station, or the nearest one up to half a span either way that passes (no stretch of wire left unheld)
    const at = Math.round(s / TRACK.step), reach = Math.round(WIRE.poleEvery / 2 / TRACK.step);
    for (let k = 0; k <= 2 * reach; k++) {
      const i = k % 2 ? at + Math.ceil(k / 2) : at - k / 2;
      const p = middle[Math.min(middle.length - 1, Math.max(0, i))], pair = station(p);
      if (pair) { poles.push(...pair); spans.push({ at: p, poles: pair }); break; }
    }
    yield;
  }
  // The flag: in the corner west of Castro Street and south of Market (between Market running southwest and Castro running
  // south from their corner), the nearest spot at least 4 m from any road and clear of buildings.
  const castro = west.at(-1), last = middle.at(-1), node = by.get(WESTBOUND.at(-1)).b;
  const castroSt = roads.edges.find((e) => e.name === 'Castro St' && (e.a === node || e.b === node) && (e.a === node ? e.points[1][1] > e.points[0][1] : e.points.at(-2)[1] > e.points.at(-1)[1]));
  const away = castroSt.a === node ? castroSt.points[1] : castroSt.points.at(-2), al = Math.hypot(away[0] - castro[0], away[1] - castro[1]);
  const cx = (away[0] - castro[0]) / al, cz = (away[1] - castro[1]) / al;
  let flag = null;
  for (let r = 6; r <= 45 && !flag; r += 1) for (let f = 0.15; f <= 0.85 && !flag; f += 0.1) {
    const x = castro[0] + r * (last.tx * (1 - f) + cx * f), z = castro[1] + r * (last.tz * (1 - f) + cz * f);
    if (depth(x, z) < -4 && !blocked(x, z, 1.5)) flag = { x, z };
  }
  return { middle, tracks, poles, spans, flag, castro: { x: castro[0], z: castro[1] } };
}
