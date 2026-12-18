// The stored tour (tour.json) laid out on the game's roads as one long polyline, with the
// lookups the ride needs: position and heading at a ride metre, the street and its cross
// streets, district spans, the nearest ride metre to a point, and stations for the agent run.
// Pure (no three.js, no DOM): waterfront/qa-ride/index.js and the node specs share it.
import { decodeStep, drivableEdge, polylineLength } from './tour-plan.mjs';

const GRID = 60;

/**
 * tour: the tour.json document; roads: {nodes, edges} as the game holds them.
 * Returns the ride path. Cuts ("jumps") take no ride metres: s does not grow across them.
 */
export function buildRidePath(tour, roads) {
  const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const xs = [], zs = [], ss = [], stepAt = [];
  const steps = [], districts = [], missing = [];
  let s = 0, lastX = null, lastZ = null, cut = false;
  const add = (x, z, step) => {
    if (lastX !== null && !cut) s += Math.hypot(x - lastX, z - lastZ);
    if (lastX !== null && x === lastX && z === lastZ && !cut) return;
    xs.push(x); zs.push(z); ss.push(s); stepAt.push(step);
    lastX = x; lastZ = z; cut = false;
  };
  let streetsSeen = 0;
  for (const d of tour.districts) {
    const span = { id: d.id, name: d.name, s0: s, s1: s, steps0: steps.length, steps1: steps.length, streets: 0, streetsBefore: streetsSeen, streetM: 0 };
    for (const code of d.steps) {
      const st = decodeStep(code);
      if (st.jump) {
        const n = nodes.get(st.jump);
        if (n) { cut = lastX !== null; steps.push({ jump: true, s0: s, s1: s, district: districts.length, node: n.id }); add(n.x, n.z, steps.length - 1); }
        continue;
      }
      const e = byId.get(st.edge);
      if (!e) { missing.push(st.edge); continue; }
      const pts = st.forward ? e.points : [...e.points].reverse();
      const index = steps.length, from = st.forward ? e.a : e.b, to = st.forward ? e.b : e.a;
      // An edge that does not start where the last one ended (a road the game corrected): cut to it.
      if (lastX !== null && Math.hypot(pts[0][0] - lastX, pts[0][1] - lastZ) > 2) cut = true;
      const step = { edge: e.id, name: e.name || 'Unnamed street', forward: st.forward, repeat: st.repeat, from, to, s0: s, s1: s, district: districts.length, street: st.repeat ? -1 : streetsSeen };
      steps.push(step);
      for (const [x, z] of pts) add(x, z, index);
      step.s1 = s;
      if (!st.repeat) { streetsSeen++; span.streets++; span.streetM += step.s1 - step.s0; }
    }
    span.s1 = s; span.steps1 = steps.length;
    districts.push(span);
  }
  const covered = new Set(steps.filter((t) => t.edge && !t.repeat).map((t) => t.edge));
  const uncovered = roads.edges.filter((e) => drivableEdge(e) && !covered.has(e.id)).map((e) => e.id);
  const path = { x: Float64Array.from(xs), z: Float64Array.from(zs), s: Float64Array.from(ss), stepAt: Int32Array.from(stepAt), steps, districts, total: s, streets: streetsSeen, missing, uncovered, grid: null, cross: crossNames(roads), byId };
  path.grid = pointGrid(path);
  return path;
}

/** Junction id -> the street names that meet there (drivable streets only). */
function crossNames(roads) {
  const at = new Map();
  for (const e of roads.edges) {
    if (!drivableEdge(e) || !e.name) continue;
    for (const n of [e.a, e.b]) { if (!at.has(n)) at.set(n, new Set()); at.get(n).add(e.name); }
  }
  return at;
}

function pointGrid(path) {
  const grid = new Map();
  for (let i = 0; i < path.x.length; i++) {
    const key = Math.floor(path.x[i] / GRID) + ',' + Math.floor(path.z[i] / GRID);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  return grid;
}

/** Index of the last path point at or before ride metre s (binary search). */
export function pointIndex(path, s) {
  const a = path.s;
  let lo = 0, hi = a.length - 1;
  if (s <= a[0]) return 0;
  if (s >= a[hi]) return hi;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (a[mid] <= s) lo = mid; else hi = mid; }
  // Several points share s at a cut: the later one is where the ride is.
  while (lo + 1 < a.length && a[lo + 1] === s) lo++;
  return lo;
}

/** Position, heading (compass radians, clockwise from north) and step at ride metre s. */
export function sampleAt(path, s) {
  s = Math.max(0, Math.min(path.total, s));
  const i = pointIndex(path, s), j = Math.min(i + 1, path.x.length - 1);
  const s0 = path.s[i], s1 = path.s[j], t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
  const x = path.x[i] + (path.x[j] - path.x[i]) * t, z = path.z[i] + (path.z[j] - path.z[i]) * t;
  let dx = path.x[j] - path.x[i], dz = path.z[j] - path.z[i];
  if (Math.hypot(dx, dz) < 1e-6 && i > 0) { dx = path.x[i] - path.x[i - 1]; dz = path.z[i] - path.z[i - 1]; }
  const stepIndex = path.stepAt[s1 > s0 && t < 1 ? j : i];
  return { s, x, z, heading: Math.atan2(dx, -dz), stepIndex, step: path.steps[stepIndex], point: i };
}

/** The step a ride metre is on, with its street, cross streets and district. */
export function placeAt(path, s) {
  const at = sampleAt(path, s), step = at.step ?? {};
  const district = path.districts[step.district ?? 0] ?? path.districts[0];
  const names = (node) => [...(path.cross.get(node) ?? [])].filter((n) => n !== step.name);
  const from = names(step.from), to = names(step.to);
  const doneStreets = streetsDone(path, s);
  return {
    ...at, street: step.name ?? '', edge: step.edge ?? null, repeat: Boolean(step.repeat),
    crossFrom: from[0] ?? null, crossTo: to[0] ?? null,
    district: district?.id ?? null, districtName: district?.name ?? null,
    districtDone: Math.max(0, doneStreets - (district?.streetsBefore ?? 0)), districtStreets: district?.streets ?? 0,
    streetsDone: doneStreets, streets: path.streets, share: path.total ? s / path.total : 0, left: path.total - s,
  };
}

/** First-pass streets finished (or under way) at ride metre s. */
export function streetsDone(path, s) {
  const at = sampleAt(path, s);
  for (let k = at.stepIndex; k >= 0; k--) { const st = path.steps[k]; if (st && st.street >= 0) return st.street + (s >= st.s1 ? 1 : 0); }
  return 0;
}

/** The ride metre nearest to (x, z), within `reach` metres (null when none). */
export function nearestS(path, x, z, reach = 400) {
  const cx = Math.floor(x / GRID), cz = Math.floor(z / GRID), r = Math.ceil(reach / GRID);
  let best = null, bestD = reach * reach;
  for (let gx = cx - r; gx <= cx + r; gx++) for (let gz = cz - r; gz <= cz + r; gz++) {
    for (const i of path.grid.get(gx + ',' + gz) ?? []) {
      const j = i + 1;
      if (j >= path.x.length || path.s[j] === path.s[i]) continue;
      const ax = path.x[i], az = path.z[i], bx = path.x[j], bz = path.z[j];
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
      const d = (ax + (bx - ax) * t - x) ** 2 + (az + (bz - az) * t - z) ** 2;
      // Prefer a first pass of the street over a repeat of it.
      const step = path.steps[path.stepAt[j]], score = d + (step?.repeat ? 25 : 0);
      if (score < bestD) { bestD = score; best = path.s[i] + (path.s[j] - path.s[i]) * t; }
    }
  }
  return best;
}

/** The ride metre where the next street (by name) begins after s; the next district's start at the end of one. */
export function nextStreetS(path, s) {
  const at = sampleAt(path, s), name = at.step?.name;
  for (let k = at.stepIndex + 1; k < path.steps.length; k++) {
    const st = path.steps[k];
    if (!st.jump && !st.repeat && st.name !== name && st.s1 > st.s0) return st.s0;
  }
  return path.total;
}

/** Start metre of a district (by id), or null. */
export function districtStart(path, id) {
  return path.districts.find((d) => d.id === id)?.s0 ?? null;
}

/**
 * Stations for the agent run: every `every` metres of first-pass street in a district (or all),
 * and at least one per street block of 12 m or more. Each is {s, step, street, block}.
 */
export function stations(path, districtId = null, every = 40) {
  const out = [];
  let carry = every / 2;
  for (let k = 0; k < path.steps.length; k++) {
    const st = path.steps[k];
    if (st.jump || st.repeat) continue;
    const d = path.districts[st.district];
    if (districtId && d.id !== districtId) continue;
    const len = st.s1 - st.s0;
    let placed = 0;
    for (let m = carry; m <= len; m += every) { out.push({ s: st.s0 + m, step: k, street: st.name, edge: st.edge, district: d.id }); placed++; }
    if (!placed && len >= 12) out.push({ s: st.s0 + len / 2, step: k, street: st.name, edge: st.edge, district: d.id });
    carry = placed ? every - ((len - carry) % every) : Math.max(0, carry - len);
  }
  return out;
}

/** Length of first-pass street and of the whole ride, metres. */
export function rideLengths(path) {
  let street = 0, repeat = 0, jumps = 0;
  for (const st of path.steps) { if (st.jump) jumps++; else if (st.repeat) repeat += st.s1 - st.s0; else street += st.s1 - st.s0; }
  return { street, repeat, jumps, total: path.total };
}

export { polylineLength };
