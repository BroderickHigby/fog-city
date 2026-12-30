// The wires of the city's trolley buses, pure data (no three.js): two contact wires over each direction of the streets
// their lines run on, and a wire across the street at each lamp post that holds them up. Where two lines cross, the
// wires make the dense net that photos of Castro and 18th show. Streets with rails have their own layers (metro/,
// streetcar/). The streets are the lines' main runs, set down from memory of the Muni map: not each turn and loop.
import { wallFrom } from './wood.mjs';

/** [street, x0, x1, z0, z1]: the part of a street the buses use (world metres; Infinity: to its end). */
const ALL = [-Infinity, Infinity, -Infinity, Infinity];
export const TROLLEY_STREETS = Object.freeze([
  ['Castro St', ...ALL], ['Divisadero St', -Infinity, Infinity, 450, Infinity], ['18th St', -4486, -1300, 3000, 4500],
  ['Haight St', ...ALL], ['Fillmore St', ...ALL], ['Mission St', ...ALL], ['Hayes St', ...ALL], ['Balboa St', ...ALL],
  ['Fulton St', -10336, -4300, 0, 3000], ['McAllister St', ...ALL], ['Union St', -4500, -1000, -800, 0],
  ['Columbus Ave', -2279, -1200, -1252, -200], ['Stockton St', -Infinity, Infinity, -500, 180], ['Chestnut St', -4500, -2500, -1100, -400],
  ['Sacramento St', -3500, 0, 0, 1000], ['Clay St', -3500, 0, -100, 1000], ['California St', -7700, -3700, 0, 1400],
]);
const CONTACT_M = 5.7, STEP_M = 17, PAIR_M = 0.3, HOLD_M = 6.6;

/** `near(x, z, r)`: the standing posts. Returns { wires(x, z, r), recheck() }: every wire within about r of a point. */
export function trolleyWires({ roads, world, ground, near }) {
  const lines = [];
  const runs = new Set();
  roads.edges.forEach((e, n) => {
    if (!(e.points?.length > 1)) return;
    const xs = e.points.map((p) => p[0]), zs = e.points.map((p) => p[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, mz = (Math.min(...zs) + Math.max(...zs)) / 2;
    if (!TROLLEY_STREETS.some(([name, x0, x1, z0, z1]) => e.name?.toLowerCase() === name.toLowerCase() && mx > x0 && mx < x1 && mz > z0 && mz < z1)) return;
    lines.push({ e, mx, mz, half: Math.hypot(Math.max(...xs) - mx, Math.max(...zs) - mz), wires: null });
    runs.add(n);
  });
  function contact(line) {
    const { e } = line;
    const out = [], offs = e.oneway ? [0] : [-e.widthM / 5, e.widthM / 5];
    let prev = null, carry = STEP_M;
    const post = (x, z, nx, nz) => {
      const y = ground(x, z);
      if (!Number.isFinite(y)) return;
      const at = offs.flatMap((o) => [o - PAIR_M, o + PAIR_M]).map((o) => [x + nx * o, y + CONTACT_M, z + nz * o]);
      if (prev) at.forEach((p, i) => out.push([...prev[i], ...p, 0.06, 0.011]));
      prev = at;
    };
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], len = Math.hypot(bx - ax, bz - az);
      if (!(len > 0)) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      let s = STEP_M - carry;
      for (; s < len; s += STEP_M) post(ax + (bx - ax) * s / len, az + (bz - az) * s / len, nx, nz);
      carry = len - (s - STEP_M);
      if (i === e.points.length - 1 && carry > 0.5) {
        const previous = prev;
        post(bx, bz, nx, nz);
        // Only the two-way Fillmore spur terminates at this Marina Boulevard node.
        if (e.id === 'c5573000' && e.b === 'n26791000' && !e.oneway && previous && prev !== previous) {
          line.suspension = marinaTurn(prev, out);
        }
      }
    }
    return out;
  }
  /** The 22 turns back on Fillmore at Marina. Join the two pairs at the waterfront end of the short spur. */
  function marinaTurn(tips, out) {
    const [x, y, z] = tips[0].map((v, i) => (v + tips[3][i]) / 2);
    const crowns = [];
    for (let i = 0; i < 2; i++) {
      const from = tips[i], to = tips[3 - i], dx = from[0] - x, dz = from[2] - z;
      let prev = from;
      for (let step = 1; step <= 8; step++) {
        const angle = Math.PI * step / 8, c = Math.cos(angle), s = Math.sin(angle);
        const p = step === 8 ? to : [x + dx * c - dz * s, y, z + dz * c + dx * s];
        out.push([...prev, ...p, 0, 0.011]);
        if (step === 4) crowns.push(p);
        prev = p;
      }
    }

    // The two contacts stay apart below one suspension point. Pull it out to an existing pole on each side.
    const hanger = [(crowns[0][0] + crowns[1][0]) / 2, y + 0.35, (crowns[0][2] + crowns[1][2]) / 2];
    const poles = near(x, z, 60), stays = [];
    // The standing lamps on the Fillmore approach and Marina curb, by road ID and lamp index.
    for (const [edge, index] of [['c5572201', 2], ['c8704101', 5]]) {
      const pole = poles.find((p) => roads.edges[p.edge]?.id === edge && p.i === index);
      if (!pole) continue;
      const h = ground(pole.x, pole.z);
      if (Number.isFinite(h)) stays.push({ pole, wire: [...hanger, pole.x, h + HOLD_M, pole.z, 0.15, 0.009] });
    }
    return { stays, droppers: crowns.map((p) => [...p, ...hanger, 0, 0.009]) };
  }
  /** What holds the wires up at a post: the wall across the street, or else the nearest post there. */
  function hold(l) {
    const wall = wallFrom(world, l, -1, 0, HOLD_M);
    if (wall) return wall;
    let best = null, d = 45;
    for (const o of near(l.x, l.z, 45)) if (o.nx * l.nx + o.nz * l.nz < -0.8 && Math.hypot(o.x - l.x, o.z - l.z) < d) { best = o; d = Math.hypot(o.x - l.x, o.z - l.z); }
    return best && [best.x, ground(best.x, best.z) + HOLD_M, best.z];
  }
  return {
    wires(x, z, r) {
      const out = [];
      let any = false;
      for (const line of lines) {
        if (Math.hypot(line.mx - x, line.mz - z) > r + line.half) continue;
        any = true;
        const spans = line.wires ??= contact(line);
        out.push(...spans);
        if (line.suspension) {
          const { stays, droppers } = line.suspension;
          if (stays.some(({ pole }) => !pole.fall)) out.push(...droppers);
          for (const { pole, wire } of stays) if (!pole.fall) out.push(wire);
        }
      }
      if (any) for (const l of near(x, z, r)) {
        if (l.fall || !runs.has(l.edge)) continue;
        if (l.hold === undefined) l.hold = hold(l);
        if (l.hold) out.push([l.x, ground(l.x, l.z) + HOLD_M, l.z, ...l.hold, 0.45, 0.009]);
      }
      return out;
    },
    recheck() { for (const line of lines) { line.wires = null; line.suspension = null; } },
  };
}
