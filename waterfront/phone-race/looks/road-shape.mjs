// The race street as plain numbers: the carriageway in stations along the race line, and the curbs beside it.
// No three.js here, so it is tested in node. route: route.json; ground(x, z): height; curbs: readPhoneRace().curbs.
import { CURB_HEIGHT } from '../../curbs.mjs';

export const STATION_M = 2.5, ACROSS = 8, LINE_PAST = 40;

/** Where cross streets meet the race street: [{ from, to, signal }] in metres of the race. */
export function crossings(route, segments, props = []) {
  const last = route.length, sides = [new Uint8Array(last + 1), new Uint8Array(last + 1)], near = finder(route);
  for (const it of segments) {
    const a = near(it.a.x, it.a.z), b = near(it.b.x, it.b.z);
    if (!a || !b || Math.abs(a.s - b.s) > 30) continue;
    for (let s = Math.floor(Math.min(a.s, b.s)); s <= Math.max(a.s, b.s) && s <= last; s++) sides[a.lat > 0 ? 1 : 0][s] = 1;
  }
  const lights = props.filter((p) => p.kind === 'signal').map((p) => near(p.x, p.z)).filter(Boolean).map((p) => p.s), out = [];
  for (let s = 0, open = -1; s <= last; s++) {
    if (!sides[0][s]) { if (open < 0) open = s; continue; }
    if (open > 30 && s - open >= 10 && s - open <= 80) out.push({ from: open, to: s, signal: lights.some((l) => l > open - 12 && l < s + 12) });
    open = -1;
  }
  return out;
}

/** near(x, z) -> { s, lat } on the race line (lat: metres to the right), or null when more than 16 m away. */
export function finder({ points, step }) {
  const grid = new Map(), key = (x, z) => Math.floor(x / 32) * 4096 + Math.floor(z / 32);
  points.forEach((p, i) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(p[0] + a * 32, p[1] + b * 32); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  return (x, z) => {
    let best = null, reach = 16;
    for (const i of grid.get(key(x, z)) ?? []) {
      const a = points[i], b = points[i + 1];
      if (!b) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l / l)), ex = x - a[0] - dx * t, ez = z - a[1] - dz * t, d = Math.hypot(ex, ez);
      if (d < reach) { reach = d; best = { s: (i + t) * step, lat: (ez * dx - ex * dz) / l }; }
    }
    return best;
  };
}

/**
 * The carriageway. Per corner: position; road = [metres from the right curb, metre of the race, metres to the next
 * crossing (below 0: inside one, and how deep), code]. code: width in metres, below 0 for a two-way street; +100 with signals.
 */
export function roadShape(route, ground, cross, { lift = .2 } = {}) {
  const { points, step } = route, position = [], road = [], index = [], chunks = [];
  const at = (s) => { const i = Math.min(points.length - 2, Math.floor(s / step)), t = s / step - i, a = points[i], b = points[i + 1]; let turn = b[3] - a[3]; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[3] + turn * t, a[4] + (b[4] - a[4]) * t, a[5] + (b[5] - a[5]) * t]; };
  const oneWay = (s) => { let m = 0; for (const e of route.itinerary.edges) { for (let i = 1; i < e.points.length; i++) m += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]); if (m >= s) return e.oneway; } return false; };
  const cuts = [0, ...cross.flatMap((c) => [c.from, c.to]), Math.floor(route.length)];
  let chunk = null;
  for (let c = 1; c < cuts.length; c++) {
    const from = cuts[c - 1], to = cuts[c], inside = c % 2 === 0, next = cross[(c - 1) >> 1], n = Math.max(1, Math.round((to - from) / STATION_M));
    for (let k = 0; k <= n; k++) {
      const s = from + (to - from) * k / n, [x, z, h, left, right] = at(s), row = position.length / 3, back = Math.min(s - from, to - s);
      for (let j = 0; j <= ACROSS; j++) {
        const lat = -left + (left + right) * j / ACROSS, px = x + Math.cos(h) * lat, pz = z + Math.sin(h) * lat;
        position.push(px, ground(px, pz) + lift, pz);
        road.push(right - lat, s, inside ? -back : next ? to - s : 1e3, ((left + right) + (next?.signal ? 100 : 0)) * (oneWay(s) ? 1 : -1));
      }
      if (k === 0) continue;
      if (!chunk || chunk.count > 6 * ACROSS * 130) chunks.push(chunk = { start: index.length, count: 0 });
      for (let j = 0; j < ACROSS; j++) {
        const a = row - ACROSS - 1 + j, b = a + 1, d = row + j, e = d + 1;
        index.push(a, b, d, b, e, d); chunk.count += 6;
      }
    }
  }
  return { position, road, index, chunks };
}

/**
 * The curb stones: face, rounded edge and top strip, from the same segments the wheels feel (their y is the foot of the stone,
 * CURB_HEIGHT under its top). They lie 1 cm over the packed street's own. tone: 0 face, 1 edge, 2 walk.
 */
export function curbShape(segments, reach) {
  const position = [], normal = [], data = [];
  let along = 0, before = null;
  for (const { a: from, b: to, len, width } of segments) {
    if (from !== before) along = 0;
    before = to;
    const start = along; along += len;
    if (reach && !reach(from, to)) continue;
    const { x: ax, z: az, nx: anx, nz: anz } = from, { x: bx, z: bz, nx: bnx, nz: bnz } = to, up = CURB_HEIGHT + .01, ay = from.y + up, by = to.y + up, aOuter = from.outerY + up, bOuter = to.outerY + up;
    const strip = (o0, y0a, y0b, o1, y1a, y1b, n, tone) => {
      const a = [ax + anx * o0, y0a, az + anz * o0], b = [bx + bnx * o0, y0b, bz + bnz * o0], c = [bx + bnx * o1, y1b, bz + bnz * o1], d = [ax + anx * o1, y1a, az + anz * o1];
      const u = start, v = start + len;
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const facing = (e1[1] * e2[2] - e1[2] * e2[1]) * n(anx, anz)[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n(anx, anz)[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n(anx, anz)[2];
      const corners = [[a, u, o0, anx, anz], [b, v, o0, bnx, bnz], [c, v, o1, bnx, bnz], [d, u, o1, anx, anz]];
      for (const i of facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { const [p, m, o, nx, nz] = corners[i]; position.push(...p); normal.push(...n(nx, nz)); data.push(o, m, tone, 0); }
    };
    strip(-.01, ay - .3, by - .3, .01, ay - .025, by - .025, (x, z) => [-x, 0, -z], 0);
    strip(.01, ay - .025, by - .025, .04, ay, by, (x, z) => [-x * .6, .8, -z * .6], 1);
    strip(.04, ay, by, width, aOuter, bOuter, () => [0, 1, 0], 2);
  }
  return { position, normal, data };
}

/**
 * Triangles without a list of corners, sorted along the race: { position, normal, data, pieces: [{ start, count }] }, one piece
 * for each of `points` ([x, z, ...], in the order of the race) that has some next to it.
 */
export function inPieces({ position, normal, data }, points) {
  const bins = points.map(() => []), out = { position: [], normal: [], data: [], pieces: [] };
  for (let i = 0; i < position.length; i += 9) {
    const x = (position[i] + position[i + 3] + position[i + 6]) / 3, z = (position[i + 2] + position[i + 5] + position[i + 8]) / 3;
    let best = 0, far = Infinity;
    for (let k = 0; k < points.length; k++) { const d = (points[k][0] - x) ** 2 + (points[k][1] - z) ** 2; if (d < far) { far = d; best = k; } }
    bins[best].push(i / 9);
  }
  for (const bin of bins) {
    if (!bin.length) continue;
    out.pieces.push({ start: out.position.length / 3, count: bin.length * 3 });
    for (const t of bin) for (const [key, from, items] of [['position', position, 3], ['normal', normal, 3], ['data', data, 4]]) for (let i = t * 3 * items; i < (t + 1) * 3 * items; i++) out[key].push(from[i]);
  }
  return out;
}
