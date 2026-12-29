// The traffic lights that hang over the road (the owner: "Realistic traffic lights that hang over the street"). At five large junctions
// the robot parks at the curb before the lights and looks on: a mast arm must hold a head over the lanes, its light must go from green
// through yellow to red and back to green with one lamp on at a time, and the cars of its street must obey it. The colors are read from
// the drawing itself (signals.page.js), the cars from the traffic.
import { StepFailed } from '../session.mjs';

/** The junctions: the streets, and the node of the road graph (public/tiles/sf/roads.json). */
export const JUNCTIONS = Object.freeze([
  { name: 'Geary Boulevard and Divisadero Street', node: 'n26621000' },
  { name: 'Market Street and Van Ness Avenue', node: 'n30748000' },
  { name: 'Lombard Street and Van Ness Avenue', node: 'n26696000' },
  { name: 'Geary Boulevard and Park Presidio Boulevard', node: 'n27483000' },
  { name: '19th Avenue and Lincoln Way', node: 'n27374000' },
]);
const NEXT = { green: 'yellow', yellow: 'red', red: 'green' };
/** Seconds of red after which nobody may come into the middle any more: the last car of the yellow has left it. */
const CLEAR = 6;
/** The longest red light that the owner wants to wait for, in seconds ("Shorter red lights", issue 470). */
export const RED = 24;

/** One light over time: [[t, lit lamps], ...] as [{ lit, from, to }, ...], a stretch for each color. */
export function phases(looks) {
  const out = [];
  for (const [t, lamps] of looks) {
    const lit = lamps.join('+') || 'none', last = out.at(-1);
    if (last?.lit === lit) last.to = t; else out.push({ lit, from: t, to: t });
  }
  return out;
}

/** The seconds of each red that was seen from its start to its end. */
export const reds = (list) => list.slice(1, -1).map((p, k) => ({ ...p, to: list[k + 2].from })).filter((p) => p.lit === 'red').map((p) => +(p.to - p.from).toFixed(1));

/** What is wrong with a light: two lamps or none at once, or a color that does not follow the one before. */
export function lightFaults(list) {
  const odd = list.filter((p) => !NEXT[p.lit]).map((p) => `lamps on: ${p.lit}`);
  const jumps = list.slice(1).map((p, k) => [list[k].lit, p.lit]).filter(([a, b]) => NEXT[a] && NEXT[b] && NEXT[a] !== b).map(([a, b]) => `${a}, then ${b}`);
  return [...new Set([...odd, ...jumps])];
}

/**
 * The cars that come from a light's street into the middle of the junction: [{ id, t, lit, since }], `since`: seconds that the light
 * has had that color. `looks`: [{ t, cars: [[id, x, z, heading, speed], ...], laid?: the traffic is new since the look before }, ...], `dir`: the way its drivers go.
 */
export function comesIn(looks, { x, z }, dir, list) {
  const near = new Set(), out = [];
  for (const { t, cars, laid } of looks) {
    // (the robot has just gone to the other side of the junction: the traffic was laid again, and nobody drove from there to here)
    if (laid) near.clear();
    for (const [id, cx, cz, heading] of cars) {
      const left = (x - cx) * dir[0] + (z - cz) * dir[1], side = Math.abs((x - cx) * dir[1] - (z - cz) * dir[0]);
      if (left > 14 && left < 70 && side < 20 && Math.sin(heading) * dir[0] - Math.cos(heading) * dir[1] > .8) near.add(id);
      else if (left <= 4 && near.delete(id)) {
        const p = list.findLast((q) => q.from <= t) ?? list[0];
        out.push({ id, t: +t.toFixed(1), lit: p.lit, since: +(t - p.from).toFixed(1) });
      }
    }
  }
  return out;
}

/** The street that comes into the node the way `dir`, 45 m before it, in the lane at the curb; null when none does. */
export function curbBefore(edges, node, dir) {
  let best = null;
  for (const e of edges) {
    if (e.a !== node && e.b !== node) continue;
    // (from the node outwards)
    const list = e.a === node ? e.points : [...e.points].reverse();
    let gone = 0;
    for (let k = 1; k < list.length; k++) {
      const [ax, az] = list[k - 1], [bx, bz] = list[k], length = Math.hypot(bx - ax, bz - az);
      if (gone + length < 45) { gone += length; continue; }
      const f = (45 - gone) / length, way = [(ax - bx) / length, (az - bz) / length], right = [-way[1], way[0]];
      const along = way[0] * dir[0] + way[1] * dir[1], off = e.widthM / 2 - 1.6;
      const at = { x: ax + (bx - ax) * f + right[0] * off, z: az + (bz - az) * f + right[1] * off, heading: Math.atan2(way[0], -way[1]) };
      // (two carriageways with one direction each: the one on the right is the one that comes in)
      const rank = along + ((at.x - list[0][0]) * -dir[1] + (at.z - list[0][1]) * dir[0]) / 100;
      if (along > .9 && (!best || rank > best.rank)) best = { ...at, rank, name: e.name };
      break;
    }
  }
  return best;
}
/** The distance of a point to the middle of the nearest street of the node, less half the street's width: under 0 is over the lanes. */
export function overLanes(edges, node, { x, z }) {
  let least = Infinity;
  for (const e of edges) {
    if (e.a !== node && e.b !== node) continue;
    for (let k = 1; k < e.points.length; k++) {
      const [ax, az] = e.points[k - 1], [bx, bz] = e.points[k], dx = bx - ax, dz = bz - az;
      const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      least = Math.min(least, Math.hypot(x - ax - dx * f, z - az - dz * f) - e.widthM / 2);
    }
  }
  return least;
}

export const scenario = {
  id: 'signals',
  title: 'Traffic lights on arms over the lanes at five large junctions: green, yellow, red, and the cars obey them',
  query: { view: 'inner-sunset', perf: '1' },
  page: new URL('./signals.page.js', import.meta.url),
  task: '#444',
  minutes: 25,
  async run(s) {
    let edges = [];
    const open = await s.step('Open the game and take the wheel', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      const nodes = JUNCTIONS.map((j) => j.node);
      edges = await s.eval((nodes) => window.__waterfront.roadEdges().filter((e) => nodes.includes(e.a) || nodes.includes(e.b)), nodes);
      return { streets: edges.length };
    });
    if (!open.ok) return;
    const waits = [];
    for (const { name, node } of JUNCTIONS) await s.step(name, async () => {
      const e = edges.find((e) => e.a === node || e.b === node);
      if (!e) throw new StepFailed(`No street of the game meets at ${node}`);
      const [x, z] = e.a === node ? e.points[0] : e.points.at(-1), at = { x, z };
      const jump = async (p) => {
        await s.quiet('moved', 3);
        if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading), p)) throw new StepFailed('The game did not take the car to the junction', p);
      };
      // The streets there first, and with them the lights: then the place at the curb from which the first of them is seen.
      const first = edges.filter((e) => e.a === node || e.b === node).map((e) => curbBefore(edges, node, wayIn(e, node))).find(Boolean);
      if (!first) throw new StepFailed(`No street comes to ${node} with 45 m of road`);
      await jump(first);
      const heads = () => s.eval(({ x, z }) => window.__pt.armLights(x, z, 45), at);
      let arms = [];
      for (let n = 0; n < 40 && !arms.length; n++) { await s.pass(.5); arms = (await heads() ?? []).filter((h) => overLanes(edges, node, h) < 0); }
      if (!arms.length) throw new StepFailed('No light hangs over the lanes');
      const seats = arms.map((h) => curbBefore(edges, node, h.dir)).filter(Boolean), seat = seats[0];
      if (seat) await jump(seat);
      await s.pass(3);
      // One look every half second until each light had every color and is back at the first one.
      const looks = [], lights = new Map(), start = (await s.view()).t;
      let other = null, until = Infinity, laid = false;
      for (;;) {
        const now = await s.eval(({ x, z }) => ({ t: window.__pt.view().t, heads: window.__pt.armLights(x, z, 45), cars: window.__pt.carsRound(x, z, 90) }), at);
        looks.push({ t: now.t, cars: now.cars, laid });
        laid = false;
        for (const h of now.heads) if (overLanes(edges, node, h) < 0) {
          const key = h.x + ' ' + h.z, light = lights.get(key) ?? lights.set(key, { ...h, looks: [] }).get(key);
          light.looks.push([now.t, h.lit]);
        }
        const lists = [...lights.values()].map((l) => ({ list: phases(l.looks), dir: l.dir }));
        const done = lists.every((l) => l.list.length > 4), driven = lists.some((l) => comesIn(looks, at, l.dir, l.list).some((c) => c.lit !== 'red'));
        if (looks.length === 30) await s.picture(node);
        if ((done && driven) || now.t - start > 240) break;
        // (all lights were seen and no car came on green: some streets are empty for minutes. The traffic is laid round the player's car, so the
        // rest is looked at from the other side of the junction)
        if (done && !other && now.t - start > 80) {
          other = seats.find((p) => Math.hypot(p.x - seat.x, p.z - seat.z) > 40) ?? null;
          if (other) { until = now.t; laid = true; await jump(other); await s.pass(3); }
          other ??= seat;
        }
        await s.pass(.5);
      }
      const all = [...lights.values()].map((l) => {
        // (the colors and their times from the looks before that jump: a yellow light can come and go in it)
        const list = phases(l.looks.filter(([t]) => t <= until)), cars = comesIn(looks, at, l.dir, phases(l.looks));
        waits.push(...reds(list).map((seconds) => ({ seconds, name })));
        return { over: +(-overLanes(edges, node, l)).toFixed(1), high: l.y, way: Math.round((Math.atan2(l.dir[0], -l.dir[1]) * 180 / Math.PI + 360) % 360), colors: list.map((p) => `${p.lit} ${Math.round(p.to - p.from)} s`), faults: lightFaults(list),
          few: list.length < 4, onGreen: cars.filter((c) => c.lit !== 'red').length, onRed: cars.filter((c) => c.lit === 'red' && c.since > CLEAR) };
      });
      const wrong = all.filter((l) => l.faults.length), still = all.filter((l) => l.few), ran = all.flatMap((l) => l.onRed);
      const seen = new Map();
      for (const { cars } of looks) for (const [id, cx, cz] of cars) { const c = seen.get(id) ?? seen.set(id, { x: cx, z: cz, metres: 0 }).get(id); c.metres = Math.max(c.metres, Math.hypot(cx - c.x, cz - c.z)); }
      const detail = { seconds: Math.round(looks.at(-1).t - start), from: seat?.name, ...(other && { then: other.name }), cars: seen.size, moved: [...seen.values()].filter((c) => c.metres > 5).length, lights: all };
      if (wrong.length) throw new StepFailed(`A light is wrong: ${wrong[0].faults.join('; ')}`, detail);
      if (still.length) throw new StepFailed(`${still.length} of ${all.length} lights did not go through their colors`, detail);
      if (ran.length) throw new StepFailed(`${ran.length} cars drove into the junction on red`, detail);
      if (!all.some((l) => l.onGreen)) throw new StepFailed('No car came on green, so nothing is known about the traffic', detail);
      return detail;
    });
    await s.step(`A red light there lasts ${RED} seconds or less`, async () => {
      if (!waits.length) throw new StepFailed('No red light was seen from its start to its end');
      const worst = waits.reduce((a, b) => (b.seconds > a.seconds ? b : a));
      if (worst.seconds > RED + .5) throw new StepFailed(`A red light lasted ${worst.seconds} s at ${worst.name}`, { waits });
      return { longest: worst.seconds, reds: waits.length };
    }, { task: '#470' });
  },
};
/** The way into the node along a street, from 45 m before it on. */
function wayIn(e, node) {
  const list = e.a === node ? e.points : [...e.points].reverse();
  let gone = 0;
  for (let k = 1; k < list.length; k++) {
    const [ax, az] = list[k - 1], [bx, bz] = list[k], length = Math.hypot(bx - ax, bz - az);
    gone += length;
    if (gone >= 45 || k === list.length - 1) return [(ax - bx) / length, (az - bz) / length];
  }
  return [0, -1];
}
