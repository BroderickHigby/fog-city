// The streets as the game has them, and a street route between two places for the bot's `points` goal.
// Node side, pure but for loadRoads(). Used by the daily shift and album scenarios: the daily shift
// and the postcards have no route of the game's own (no arrow the `route` goal can follow), so the bot
// plans one as a player reads the map: dispatch streets only, one-way streets the legal way, no U-turn,
// no turn sharper than the dispatcher's (daily.mjs DAILY.sharpest).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../../../../..');

let roadsCache = null;
/** The game's road graph: roads.json with the corrections waterfront/world.mjs prepareWorld makes. */
export async function loadRoads(root = ROOT) {
  if (roadsCache) return roadsCache;
  const w = (p) => path.join(root, 'waterfront', p);
  const imp = async (p) => import(new URL('file://' + w(p)).href);
  const [{ correctEmbarcaderoRoads }, { correctHillstoneKerb }, { correctStreetWidths }, { correctPresidioRoads }, { correctLombardRoads }] = await Promise.all([
    imp('embarcadero/junctions.mjs'), imp('street-fixes/hillstone-kerb.mjs'), imp('street-fixes/street-widths.mjs'), imp('presidio/mason.mjs'), imp('lombard/site.mjs')]);
  const raw = JSON.parse(readFileSync(path.join(root, 'public/tiles/sf/roads.json'), 'utf8'));
  roadsCache = correctLombardRoads(correctStreetWidths(correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(raw)))));
  return roadsCache;
}

const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const headingOf = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]);
const lineLength = (line) => { let n = 0; for (let i = 1; i < line.length; i++) n += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return n; };

/** The directions of travel of the streets that pass `keep(edge)`: { dirs, exits }. */
export function streetGraph(roads, keep = () => true) {
  const dirs = [];
  for (const edge of roads.edges) {
    if (!keep(edge) || edge.points.length < 2) continue;
    for (const forward of edge.oneway ? [true] : [true, false]) {
      const line = forward ? edge.points : edge.points.slice().reverse();
      dirs.push({ id: edge.id + (forward ? ':f' : ':r'), edge, start: forward ? edge.a : edge.b, end: forward ? edge.b : edge.a, line,
        length: lineLength(line), enter: headingOf(line[0], line[1]), leave: headingOf(line.at(-2), line.at(-1)) });
    }
  }
  const exits = new Map();
  for (const d of dirs) { if (!exits.has(d.start)) exits.set(d.start, []); exits.get(d.start).push(d); }
  return { dirs, exits, byId: new Map(dirs.map((d) => [d.id, d])) };
}

/** The nearest point of a line to (x, z): { metres along it, off (m), heading there }. */
export function nearestOn(line, x, z) {
  let best = { metres: 0, off: Infinity, heading: 0 }, run = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (!len) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
    const off = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (off < best.off) best = { metres: run + t * len, off, heading: Math.atan2(dx, -dz) };
    run += len;
  }
  return best;
}

/** The direction of travel a pose is on: nearest, and facing within 70 degrees when a heading is given. */
export function dirAt(graph, pose, { within = 40 } = {}) {
  let best = null;
  for (const d of graph.dirs) {
    const n = nearestOn(d.line, pose.x, pose.z);
    if (n.off > within) continue;
    const turn = Number.isFinite(pose.heading) ? angle(n.heading, pose.heading) : 0;
    if (turn > 1.22) continue;
    const score = n.off + 8 * turn;
    if (!best || score < best.score) best = { dir: d, metres: n.metres, off: n.off, score };
  }
  return best;
}

/** The part of a line from metre a to metre b (a < b). */
export function slice(line, a, b) {
  const out = [];
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], len = Math.hypot(bx - ax, bz - az);
    const at = (m) => { const t = len ? (m - run) / len : 0; return [ax + (bx - ax) * t, az + (bz - az) * t]; };
    if (run + len >= a && run <= b) {
      if (!out.length) out.push(at(Math.max(a, run)));
      out.push(at(Math.min(b, run + len)));
    }
    run += len;
    if (run > b) break;
  }
  return out;
}

/**
 * A street route from a pose { x, z, heading } to a place { x, z } (or to a direction id and metre on it,
 * `to.dir` and `to.metres`): { points: [[x, z], ...], metres, dirs: [ids] }, or null when there is none.
 * Rules: a junction gap of 18 m or less, no turn sharper than 2.2 rad, no U-turn on one street.
 */
export function planRoute(graph, from, to, { sharpest = 2.2, gap = 18, limit = 20000, uTurn = false } = {}) {
  const a = from.dir ? { dir: graph.byId.get(from.dir), metres: from.metres ?? 0 } : dirAt(graph, from);
  // (a U-turn where the bot stands: on the same street the other way, from the same place)
  if (uTurn && a?.dir) {
    const other = graph.byId.get(a.dir.edge.id + (a.dir.id.endsWith(':f') ? ':r' : ':f'));
    if (other) {
      const straight = planRoute(graph, { dir: a.dir.id, metres: a.metres }, to, { sharpest, gap, limit });
      const back = planRoute(graph, { dir: other.id, metres: Math.max(0, other.length - a.metres) }, to, { sharpest, gap, limit });
      if (back && (!straight || back.metres + 40 < straight.metres)) return { ...back, uTurn: true };
      if (straight) return straight;
    }
  }
  const b = to.dir ? { dir: graph.byId.get(to.dir), metres: to.metres ?? graph.byId.get(to.dir).length / 2 } : dirAt(graph, { x: to.x, z: to.z, heading: to.heading });
  if (!a?.dir || !b?.dir) return null;
  if (a.dir === b.dir && b.metres >= a.metres) return { points: slice(a.dir.line, a.metres, b.metres), metres: b.metres - a.metres, dirs: [a.dir.id] };
  // Dijkstra over directions: the cost of a direction is the metres to its end.
  const best = new Map([[a.dir, a.dir.length - a.metres]]), back = new Map(), open = [[a.dir.length - a.metres, a.dir]];
  let found = null;
  while (open.length) {
    open.sort((x, y) => y[0] - x[0]);
    const [metres, d] = open.pop();
    if (metres > (best.get(d) ?? Infinity)) continue;
    if (metres > limit) break;
    for (const next of graph.exits.get(d.end) ?? []) {
      if ((next.edge === d.edge && !(uTurn && d === a.dir)) || angle(d.leave, next.enter) > sharpest) continue;
      const g = Math.hypot(d.line.at(-1)[0] - next.line[0][0], d.line.at(-1)[1] - next.line[0][1]);
      if (g > gap) continue;
      if (next === b.dir) {
        const total = metres + g + b.metres;
        if (!found || total < found.metres) { found = { metres: total, last: d }; }
      }
      const through = metres + g + next.length;
      if (through < (best.get(next) ?? Infinity)) { best.set(next, through); back.set(next, d); open.push([through, next]); }
    }
    if (found && metres > found.metres) break;
  }
  if (!found) return null;
  const chain = [b.dir];
  for (let d = found.last; d; d = d === a.dir ? null : back.get(d)) chain.push(d);
  chain.reverse();
  const points = [];
  chain.forEach((d, k) => {
    const part = k === 0 ? slice(d.line, a.metres, d.length) : k === chain.length - 1 ? slice(d.line, 0, b.metres) : d.line;
    for (const p of part) if (!points.length || Math.hypot(p[0] - points.at(-1)[0], p[1] - points.at(-1)[1]) > .5) points.push([+p[0].toFixed(2), +p[1].toFixed(2)]);
  });
  return { points, metres: Math.round(found.metres), dirs: chain.map((d) => d.id) };
}

/**
 * The way on from a pose { x, z, heading }, `metres` long: along its street, and at each crossing into the street that turns least (as
 * somebody drives who only drives on). { points, metres } (shorter where the streets end), or null off the streets.
 */
export function wayOn(graph, pose, metres = 300, { sharpest = 1.2, gap = 18, within = 40 } = {}) {
  const a = dirAt(graph, pose, { within });
  if (!a) return null;
  const points = [], seen = new Set();
  let d = a.dir, from = a.metres, left = metres;
  while (d) {
    const to = Math.min(d.length, from + left);
    for (const p of slice(d.line, from, to)) if (!points.length || Math.hypot(p[0] - points.at(-1)[0], p[1] - points.at(-1)[1]) > .5) points.push([+p[0].toFixed(2), +p[1].toFixed(2)]);
    left -= to - from;
    if (left <= .5) break;
    seen.add(d.edge);
    const at = d.line.at(-1), turn = (n) => angle(d.leave, n.enter);
    d = (graph.exits.get(d.end) ?? []).filter((n) => !seen.has(n.edge) && turn(n) <= sharpest && Math.hypot(at[0] - n.line[0][0], at[1] - n.line[0][1]) <= gap).sort((x, y) => turn(x) - turn(y))[0] ?? null;
    from = 0;
  }
  return points.length > 1 ? { points, metres: Math.round(metres - left) } : null;
}

/** Points every `step` m or closer: the bot's `points` goal measures from the nearest point, so a long gap misleads it. */
export function densify(points, step = 4) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (i) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
      for (let k = 1; k < n; k++) out.push([+(ax + (bx - ax) * k / n).toFixed(2), +(az + (bz - az) * k / n).toFixed(2)]);
    }
    out.push(points[i]);
  }
  return out;
}

// ------------------------------------------------------------------ the San Francisco calendar
const PT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
/** The instant (epoch ms) of a wall time in San Francisco: sfTime('2026-12-14', '23:59:00'). */
export function sfTime(day, time = '12:00:00') {
  const [y, m, d] = day.split('-').map(Number), [hh, mm, ss = 0] = time.split(':').map(Number);
  for (const offset of [8, 7]) {
    const ms = Date.UTC(y, m - 1, d, hh + offset, mm, ss);
    const p = Object.fromEntries(PT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === day && Number(p.hour) === hh && Number(p.minute) === mm) return ms;
  }
  throw new Error('No such San Francisco time: ' + day + ' ' + time);
}
