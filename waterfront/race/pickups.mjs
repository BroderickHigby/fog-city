// Race Dax, milestone M3: the pickups on the race course (race plan 2.5). Pure: no three.js, no DOM.
// Boost cells (+25, one pip) stand in 15 rows of three across the road; three gold cells (they fill
// the meter) stand on risky lines: on the Embarcadero at 1,580 (the old median jog), mid hill on Bay St
// at 3,288, inside the corner at 4,807. A car collects a cell by driving through it (2.2 m from the car's centre); Dax
// collects them too. A boost cell is back 8 s later, a gold cell 20 s later (sim ticks).
// Placement rules: on the carriageway only (1.2 m kept from each kerb; one cell in the lane where
// the road is too narrow for three), never within 6 m of a crosswalk line (a row slides along the
// route until all its cells are clear of every crosswalk), never inside a collider (the spec checks the city).

export const PICKUPS = Object.freeze({
  radius: 2.2,
  types: Object.freeze({
    boost: Object.freeze({ units: 25, respawn: 8 * 60, colour: '#5ad1ff' }),
    gold: Object.freeze({ units: 100, respawn: 20 * 60, colour: '#ffcf3a' }),
  }),
  // (route metres after the Embarcadero's median joins, 2026-11-29: the rows stand where they stood)
  rows: Object.freeze([420, 800, 1240, 1730, 2097, 2427, 2737, 3027, 3497, 3877, 4277, 4577, 4977, 5377, 5777]),
  offsets: Object.freeze([-3.2, 0, 3.2]),
  gold: Object.freeze([1580, 3288, 4807]),
  kerb: 1.2, // m kept from each edge of the carriageway
  crosswalk: 6, // m kept from a crosswalk line
  cell: .6, // m: a cell's own half size
  goldReach: 5.5, // m from the centre line at most
  slide: 45, // m a row may move along the route to clear a crosswalk
});

/**
 * The crosswalks near the route, from the game's street-markings.json junctions (each leg:
 * [edge, ux, uz, ox, oz, half, mouth, style, from, to, ...]: the crosswalk covers t = from..to metres
 * along u from node + (ox, oz), across the leg's carriageway, half to each side). Returns rectangles
 * { x, z, ux, uz, along, across } (centre, unit axis, half sizes).
 */
export function crosswalksNear(route, junctions, from = 0, to = route.length, reach = 40) {
  const out = [];
  for (const j of junctions ?? []) {
    const near = route.nearest(j.x, j.z);
    if (near.s < from - reach || near.s > to + reach || near.dist > reach) continue;
    for (const leg of j.legs ?? []) {
      const [, ux, uz, ox, oz, half, , style, a, b] = leg;
      if (!style || !(b > a)) continue;
      const t = (a + b) / 2;
      out.push({ x: j.x + ox + ux * t, z: j.z + oz + uz * t, ux, uz, along: (b - a) / 2, across: half });
    }
  }
  return out;
}
/** Distance from a point to a crosswalk rectangle (0 inside). */
export function crosswalkDistance(cw, x, z) {
  const dx = x - cw.x, dz = z - cw.z;
  const a = Math.abs(dx * cw.ux + dz * cw.uz) - cw.along, c = Math.abs(dx * -cw.uz + dz * cw.ux) - cw.across;
  return Math.hypot(Math.max(0, a), Math.max(0, c));
}
/** True when a cell at (x, z) keeps 6 m (plus the cell's own size) from every crosswalk. */
export function clearOfCrosswalks(x, z, crosswalks) {
  return crosswalks.every((cw) => crosswalkDistance(cw, x, z) >= PICKUPS.crosswalk + PICKUPS.cell);
}

/** The turn of the route around metre s (rad, + right). */
function turnAt(route, s, span = 25) {
  const a = route.at(s - span).heading, b = route.at(s + span).heading;
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * The cells of leg 1 on `route`: [{ id, type, s, offset, x, z, heading }]. `crosswalks` from
 * crosswalksNear (or [] to skip the crosswalk rule); `blocked(x, z)`: true where a cell would stand
 * in a collider (a row then slides on too).
 */
export function layoutPickups(route, crosswalks = [], { rows = PICKUPS.rows, gold = PICKUPS.gold, blocked = null } = {}) {
  const cells = [];
  const at = (s, offset) => { const p = route.at(s, offset); return { s, offset, x: p.x, z: p.z, heading: p.heading }; };
  const place = (type, c) => cells.push({ id: cells.length, type, ...c });
  /** The row's cells at metre s (three across, or one in the lane where the road is narrow). */
  const rowAt = (s) => {
    const room = route.street(s).width / 2 - PICKUPS.kerb;
    if (room >= Math.max(...PICKUPS.offsets.map(Math.abs))) return PICKUPS.offsets.map((o) => at(s, o));
    return [at(s, Math.max(-room, Math.min(room, route.lane(s))))];
  };
  /** The nearest metre to s0 (within `slide`) where every cell is clear of the crosswalks. */
  const clear = (s0, make) => {
    for (let d = 0; d <= PICKUPS.slide; d += 1) for (const s of d ? [s0 + d, s0 - d] : [s0]) {
      const row = make(s);
      if (row.every((c) => clearOfCrosswalks(c.x, c.z, crosswalks) && !blocked?.(c.x, c.z))) return row;
    }
    return null;
  };
  for (const s0 of rows) for (const c of clear(s0, rowAt) ?? []) place('boost', c);
  for (const s0 of gold) {
    const goldAt = (s) => {
      const room = Math.min(PICKUPS.goldReach, route.street(s).width / 2 - PICKUPS.kerb - 1);
      const turn = turnAt(route, s);
      // Inside a bend; on a straight, the far side from the race lane (the risky line).
      const side = Math.abs(turn) > .15 ? Math.sign(turn) : -Math.sign(route.lane(s) || 1);
      return [at(s, side * room)];
    };
    for (const c of clear(s0, goldAt) ?? goldAt(s0)) place('gold', c);
  }
  return cells;
}

export function createPickups(cells) {
  return { cells, ready: cells.map(() => 0), taken: { player: 0, dax: 0 }, gold: { player: 0, dax: 0 } };
}
export const available = (p, i, tick) => p.ready[i] <= tick;

/**
 * One tick. `cars`: [{ who, x, z }] in priority order (the player first). Returns { pickups, taken }
 * where taken is [{ id, type, who, units, x, z }].
 */
export function stepPickups(p, cars, tick) {
  let ready = p.ready, counts = p.taken, golds = p.gold;
  const taken = [];
  const r2 = PICKUPS.radius * PICKUPS.radius;
  for (const car of cars) {
    if (!car) continue;
    for (let i = 0; i < p.cells.length; i++) {
      const c = p.cells[i];
      if (ready[i] > tick) continue;
      const dx = c.x - car.x, dz = c.z - car.z;
      if (dx * dx + dz * dz > r2) continue;
      if (ready === p.ready) ready = p.ready.slice();
      const type = PICKUPS.types[c.type];
      ready[i] = tick + type.respawn;
      counts = { ...counts, [car.who]: (counts[car.who] ?? 0) + 1 };
      if (c.type === 'gold') golds = { ...golds, [car.who]: (golds[car.who] ?? 0) + 1 };
      taken.push({ id: c.id, type: c.type, who: car.who, units: type.units, x: c.x, z: c.z });
    }
  }
  return { pickups: ready === p.ready && counts === p.taken ? p : { ...p, ready, taken: counts, gold: golds }, taken };
}
